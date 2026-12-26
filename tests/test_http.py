"""HTTP 集成回归测试：真实起服务（临时目录、随机端口），覆盖全部接口与安全校验。"""
import http.client
import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zipfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from writerapp.httpapi import create_server


class HttpTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.web = tempfile.TemporaryDirectory()
        with open(os.path.join(cls.web.name, "index.html"), "w", encoding="utf-8") as f:
            f.write("<!doctype html><meta charset=utf-8><title>写作导演工作台</title>")
        with open(os.path.join(cls.web.name, "app.js"), "w", encoding="utf-8") as f:
            f.write("console.log('ok')")
        cls.httpd = create_server(port=0,
                                  data_dir=os.path.join(cls.tmp.name, "data"),
                                  web_root=cls.web.name, quiet=True)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=5)
        cls.tmp.cleanup()
        cls.web.cleanup()

    # ---- 工具 ----
    def url(self, path):
        return f"http://127.0.0.1:{self.port}{path}"

    def call(self, path, obj=None, headers=None, method=None, raw=False):
        data = None
        h = {}
        if obj is not None:
            data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            h["Content-Type"] = "application/json"
        if headers:
            h.update(headers)
        req = urllib.request.Request(self.url(path), data=data, headers=h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                body = resp.read()
                return resp.status, (body if raw else json.loads(body.decode("utf-8"))), dict(resp.headers)
        except urllib.error.HTTPError as e:
            body = e.read()
            try:
                parsed = json.loads(body.decode("utf-8"))
            except Exception:
                parsed = body
            return e.code, parsed, dict(e.headers)

    def raw_request(self, method, path, headers=None, body=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request(method, path, body=body, headers=headers or {})
        resp = conn.getresponse()
        data = resp.read()
        conn.close()
        return resp.status, data

    def current_state(self):
        status, s, _ = self.call("/api/state")
        self.assertEqual(status, 200)
        return s

    # ---- 静态页面 ----
    def test_index(self):
        status, body = self.raw_request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn("写作导演工作台", body.decode("utf-8"))

    def test_static_js_and_404(self):
        status, body = self.raw_request("GET", "/app.js")
        self.assertEqual(status, 200)
        self.assertIn(b"console.log", body)
        status, body = self.raw_request("GET", "/nope.js")
        self.assertEqual(status, 404)

    def test_traversal_blocked(self):
        for raw in ("/../server.py", "/%2e%2e/server.py", "/..%2f..%2fserver.py",
                    "/%2e%2e%2fwriterapp%2fstorage.py"):
            status, _ = self.raw_request("GET", raw)
            self.assertIn(status, (400, 403, 404), raw)

    # ---- 安全校验 ----
    def test_host_rejected(self):
        status, body = self.raw_request("GET", "/api/state", headers={"Host": "evil.example.com"})
        self.assertEqual(status, 403)
        status, body = self.raw_request("GET", "/api/state")
        self.assertEqual(status, 200)

    def test_origin_rejected_and_accepted(self):
        state = self.current_state()
        status, body, _ = self.call("/api/state", obj=state,
                                    headers={"Origin": "http://evil.example.com"})
        self.assertEqual(status, 403)
        self.assertIn("error", body)
        status, body, _ = self.call(
            "/api/state", obj=state,
            headers={"Origin": f"http://127.0.0.1:{self.port}"})
        self.assertEqual(status, 200)

    def test_sec_fetch_cross_site_rejected(self):
        status, body = self.raw_request(
            "POST", "/api/state",
            headers={"Host": f"127.0.0.1:{self.port}", "Content-Type": "application/json",
                     "Sec-Fetch-Site": "cross-site"},
            body=b'{"rev": 0}')
        self.assertEqual(status, 403)

    def test_content_type_required(self):
        status, body = self.raw_request(
            "POST", "/api/state",
            headers={"Content-Type": "text/plain"}, body=b'{"rev": 0}')
        self.assertEqual(status, 415)

    def test_no_cors_header(self):
        _, _, headers = self.call("/api/state")
        self.assertNotIn("Access-Control-Allow-Origin", headers)

    def test_method_not_allowed(self):
        status, body, _ = self.call("/api/state", obj={"rev": 0}, method="PUT")
        self.assertEqual(status, 405)
        status, body = self.raw_request("GET", "/api/nope")
        self.assertEqual(status, 404)

    # ---- 状态流 ----
    def test_state_flow(self):
        s = self.current_state()
        self.assertIsInstance(s["rev"], int)
        for k in ("profile", "days", "tasks", "chapters", "cards", "rules",
                  "terms", "submissions", "payments", "notices"):
            self.assertIn(k, s)
        s["profile"] = {"pen": "测试笔名"}
        s["前端扩展字段"] = [1, 2, 3]
        status, s2, _ = self.call("/api/state", obj=s)
        self.assertEqual(status, 200)
        self.assertEqual(s2["rev"], s["rev"] + 1)
        self.assertEqual(s2["前端扩展字段"], [1, 2, 3])
        # 旧 rev 再提交 → 409 + 中文错误
        status, body, _ = self.call("/api/state", obj=s)
        self.assertEqual(status, 409)
        self.assertIn("error", body)

    # ---- 导入 ----
    def test_import_api(self):
        status, r, _ = self.call("/api/import", obj={
            "filename": "卷一.txt", "text": "散稿开头。\n第十三章 风雪\n风雪正文。\n"})
        self.assertEqual(status, 200)
        self.assertEqual(len(r["chapters"]), 2)
        self.assertEqual(r["chapters"][0]["number"], "")
        self.assertEqual(r["chapters"][1]["number"], "第十三章")
        self.assertEqual(r["chapters"][1]["source"], "卷一.txt")
        self.assertEqual(len(r["chapters"][1]["hash"]), 64)
        status, body, _ = self.call("/api/import", obj={"filename": "a.exe", "base64": "eA=="})
        self.assertEqual(status, 415)

    # ---- 检查 ----
    def test_check_api(self):
        sent = "这句话足够长可以检测重复。"
        status, r, _ = self.call("/api/check", obj={
            "text": "今天打卡。" + sent + sent,
            "terms": [{"word": "打卡", "type": "style", "reason": "口语化", "enabled": True}],
            "chapters": [{"id": "c1", "number": "第一章", "text": sent}],
            "excludeId": "cur",
        })
        self.assertEqual(status, 200)
        types = [h["type"] for h in r["hits"]]
        self.assertIn("style", types)
        self.assertIn("repeat", types)
        self.assertEqual(r["words"], len("今天打卡。" + sent + sent))

    # ---- 出处 ----
    def test_evidence_api(self):
        status, r, _ = self.call("/api/evidence", obj={
            "text": "第一段。\n\n第二段有目标词。", "quote": "目标词"})
        self.assertEqual(status, 200)
        self.assertEqual(r["matches"][0]["paragraph"], 2)
        status, body, _ = self.call("/api/evidence", obj={"text": "x", "quote": ""})
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    # ---- 导出 ----
    def test_export_api(self):
        status, data, headers = self.call("/api/export", raw=True, obj={
            "title": "作品暂名",
            "files": [{"name": "说明.md", "text": "# 设定\n内容"}, {"name": "人物.txt", "text": "张三"}],
        })
        self.assertEqual(status, 200)
        self.assertIn("application/zip", headers.get("Content-Type", ""))
        self.assertIn("UTF-8''", headers.get("Content-Disposition", ""))
        zf = zipfile.ZipFile(io.BytesIO(data))
        self.assertEqual(sorted(zf.namelist()), ["人物.txt", "说明.md"])
        self.assertEqual(zf.read("说明.md").decode("utf-8"), "# 设定\n内容")
        # 目录穿越被拒绝
        status, body, _ = self.call("/api/export", obj={
            "title": "x", "files": [{"name": "../evil.txt", "text": "x"}]})
        self.assertEqual(status, 400)
        self.assertIn("error", body)

    # ---- 备份与恢复 ----
    def test_backups_and_restore_api(self):
        cur = self.current_state()
        cur["profile"] = {"tag": "restore-me"}
        status, s1, _ = self.call("/api/state", obj=cur)
        self.assertEqual(status, 200)
        s1["profile"] = {"tag": "changed"}
        status, s2, _ = self.call("/api/state", obj=s1)
        self.assertEqual(status, 200)
        status, bl, _ = self.call("/api/backups")
        self.assertEqual(status, 200)
        self.assertIn("items", bl)
        self.assertTrue(bl["items"])
        for it in bl["items"]:
            self.assertIsInstance(it["size"], int)
            self.assertRegex(it["time"], r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$")
        # 找到内容是 restore-me 的备份
        target = None
        for it in bl["items"]:
            status, r, _ = self.call("/api/restore", obj={"name": it["name"], "rev": s2["rev"]})
            if status == 200 and r.get("profile", {}).get("tag") == "restore-me":
                target = r
                break
            # 恢复会推进 rev，失败/成功都要取最新 rev 再试
            s2 = self.current_state()
        self.assertIsNotNone(target)
        self.assertEqual(target["rev"], s2["rev"] if s2["rev"] > target["rev"] else target["rev"])
        # rev 不匹配 → 409
        status, body, _ = self.call("/api/restore",
                                    obj={"name": bl["items"][0]["name"], "rev": 99999})
        self.assertEqual(status, 409)
        # 名字不合法 → 400
        status, body, _ = self.call("/api/restore", obj={"name": "../state.json", "rev": 0})
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main()
