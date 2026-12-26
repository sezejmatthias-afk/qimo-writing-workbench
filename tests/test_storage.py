"""持久化的回归测试：rev 流、未知字段保留、备份/恢复/轮换、损坏自愈。

全部使用临时目录，绝不接触真实数据目录。
"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from writerapp.errors import ApiError, ConflictError
from writerapp.storage import StateStore


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = StateStore(self.tmp.name, max_backups=5)

    def _backup_payload(self, name):
        p = Path(self.tmp.name) / "backups" / name
        return json.loads(p.read_text(encoding="utf-8"))

    def test_initial_state_shape(self):
        s = self.store.get_state()
        self.assertEqual(s["rev"], 0)
        self.assertEqual(s["profile"], {})
        self.assertEqual(s["days"], {})
        for k in ("tasks", "chapters", "cards", "rules", "terms",
                  "submissions", "payments", "notices"):
            self.assertEqual(s[k], [], k)

    def test_save_flow_keeps_unknown_fields(self):
        s0 = self.store.get_state()
        s0["profile"] = {"pen": "某某"}
        s0["自定义新字段"] = {"a": 1}
        s1 = self.store.save_state(s0)
        self.assertEqual(s1["rev"], 1)
        self.assertEqual(s1["自定义新字段"], {"a": 1})
        # 用旧 rev 重复提交 → 409
        with self.assertRaises(ConflictError):
            self.store.save_state(dict(s0))
        s1b = self.store.save_state(s1)
        self.assertEqual(s1b["rev"], 2)
        # 落盘内容与返回一致
        on_disk = json.loads((Path(self.tmp.name) / "state.json").read_text(encoding="utf-8"))
        self.assertEqual(on_disk["rev"], 2)
        self.assertEqual(on_disk["profile"], {"pen": "某某"})

    def test_save_rejects_bad_rev(self):
        for bad in (True, "1", 1.5, -1, None):
            with self.assertRaises(ApiError):
                self.store.save_state({"rev": bad})

    def test_persist_across_instances(self):
        s = self.store.get_state()
        s["profile"] = {"v": "x"}
        self.store.save_state(s)
        store2 = StateStore(self.tmp.name)
        s2 = store2.get_state()
        self.assertEqual(s2["rev"], 1)
        self.assertEqual(s2["profile"], {"v": "x"})

    def test_backups_and_restore(self):
        s = self.store.get_state()
        s["profile"] = {"v": "第一版"}
        s1 = self.store.save_state(s)          # rev1
        s1["profile"] = {"v": "第二版"}
        s2 = self.store.save_state(s1)         # rev2
        items = self.store.list_backups()
        self.assertGreaterEqual(len(items), 2)
        for it in items:
            self.assertGreater(it["size"], 0)
            self.assertRegex(it["time"], r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$")
        # 找到内容为“第一版”的那份备份并恢复
        target = next((it["name"] for it in items
                       if self._backup_payload(it["name"]).get("profile", {}).get("v") == "第一版"),
                      None)
        self.assertIsNotNone(target)
        restored = self.store.restore(target, s2["rev"])
        self.assertEqual(restored["rev"], 3)               # rev 递增
        self.assertEqual(restored["profile"], {"v": "第一版"})
        self.assertGreaterEqual(len(self.store.list_backups()), 3)  # 恢复前也留了备份
        # rev 不匹配 → 409
        with self.assertRaises(ConflictError):
            self.store.restore(target, 99)

    def test_restore_safety(self):
        self.store.get_state()
        with self.assertRaises(ApiError) as ctx:
            self.store.restore("../../etc/passwd", 0)
        self.assertEqual(ctx.exception.status, 400)
        with self.assertRaises(ApiError) as ctx:
            self.store.restore("state-20990101-000000-000000-save-r000001.json", 0)
        self.assertEqual(ctx.exception.status, 404)

    def test_corrupt_state_recovers_from_latest(self):
        s = self.store.get_state()
        s["profile"] = {"v": "好"}
        self.store.save_state(s)
        (Path(self.tmp.name) / "state.json").write_text("这不是JSON{{{", encoding="utf-8")
        s2 = self.store.get_state()
        self.assertEqual(s2.get("profile"), {"v": "好"})
        self.assertEqual(s2["rev"], 1)

    def test_rotation(self):
        s = self.store.get_state()
        for i in range(8):
            s["profile"] = {"i": i}
            s = self.store.save_state(s)
        dated = [it for it in self.store.list_backups() if it["name"] != "state-latest.json"]
        self.assertLessEqual(len(dated), 5)


if __name__ == "__main__":
    unittest.main()
