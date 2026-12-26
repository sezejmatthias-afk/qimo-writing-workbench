"""HTTP 层：仅监听 127.0.0.1 的 JSON API + web/ 静态页面。

安全策略：
- 仅绑定 127.0.0.1；Host 头存在时必须是本机回环地址。
- 写接口（POST）只收 application/json；带 Origin 时必须是与 Host 一致的同源
  本机地址；无 Origin/元数据的同机脚本照常可用。Sec-Fetch-Site 跨站一律拒收。
- 不下发任何 CORS 头，浏览器跨站脚本读不到响应；表单类简单请求因 Content-Type
  不是 JSON 也会被拒，避免跨站读写。
- 静态文件限制在 web/ 内：拒绝 ..、反斜杠、NUL，按 realpath 防符号链接越界。
"""
import json
import os
import re
import sys
import traceback
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote as urlquote
from urllib.parse import unquote, urlsplit, parse_qs

from . import checker, config, evidence, exporter, importer, jobs, briefing
from .errors import ApiError
from .storage import StateStore

_JSON_CT = "application/json; charset=utf-8"
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}

_STATIC_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".webmanifest": "application/manifest+json",
}


class WorkbenchServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64
    allow_reuse_address = False

    def __init__(self, port: int, store: StateStore, web_root, quiet: bool = False):
        super().__init__(("127.0.0.1", port), _Handler)
        self.store = store
        self.web_root = str(web_root)
        self.quiet = quiet
        briefing.attach(self)

    def server_close(self):
        if hasattr(self,'sources'): self.sources.close()
        if hasattr(self,'morning'): self.morning.wake.set()
        super().server_close()


class _Handler(BaseHTTPRequestHandler):
    server_version = "WriterWorkbench/0.4"
    timeout = 40
    protocol_version = "HTTP/1.1"

    # ---------- 基础工具 ----------
    def log_message(self, fmt, *args):
        if getattr(self.server, "quiet", False):
            return
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def _send_json(self, status: int, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", _JSON_CT)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def _fail(self, status: int, message: str):
        self._send_json(status, {"error": message})

    # ---------- 安全校验 ----------
    def _host_ok(self) -> bool:
        host = self.headers.get("Host")
        if not host:
            return True  # HTTP/1.0 本机脚本没有 Host
        host = host.strip().lower()
        return host in {v for h in ("127.0.0.1", "localhost", "[::1]")
                        for v in (h, f"{h}:{self.server.server_port}")}

    def _origin_ok(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True  # 无 metadata 的同机脚本
        try:
            u = urlsplit(origin)
        except Exception:
            return False
        return (u.scheme in ("http", "https")
                and u.netloc == (self.headers.get("Host") or "")
                and self._host_ok())

    def _sec_fetch_ok(self) -> bool:
        sfs = self.headers.get("Sec-Fetch-Site")
        if not sfs:
            return True
        return sfs.lower() in ("same-origin", "same-site", "none")

    def _read_json(self, limit: int):
        ct = self.headers.get("Content-Type", "")
        if ct.split(";", 1)[0].strip().lower() != "application/json":
            raise ApiError(415, "仅接受 application/json 请求体")
        te = self.headers.get("Transfer-Encoding")
        if te and te.strip().lower() != "identity":
            raise ApiError(400, "不支持分块传输的请求体")
        length = self.headers.get("Content-Length")
        if length is None:
            raise ApiError(411, "缺少 Content-Length")
        try:
            n = int(length)
        except ValueError:
            raise ApiError(400, "Content-Length 不合法")
        if n <= 0:
            raise ApiError(400, "请求体不能为空")
        if n > limit:
            raise ApiError(413, "请求体超过大小上限")
        raw = self.rfile.read(n)
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ApiError(400, "请求体不是合法的 UTF-8 JSON")

    # ---------- 路由 ----------
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        try:
            if not self._host_ok() or not self._sec_fetch_ok():
                self._fail(403, "仅允许本机同源访问")
                return
            path = urlsplit(self.path).path
            if path == "/api/app":
                self._send_json(200, {"app": "qimo-local", "version": "0.4.0",
                                      "instance": getattr(self.server, "identity", "")})
            elif path == "/api/state":
                self._send_json(200, self.server.store.get_state())
            elif path == "/api/jobs":
                self._send_json(200, jobs.list_jobs(self.server.store))
            elif path == "/api/sources":
                self._send_json(200,self.server.sources.view())
            elif path == "/api/morning":
                self._send_json(200,self.server.morning.view())
            elif path == "/api/morning/status":
                self._send_json(200,self.server.morning.status())
            elif path in ("/api/morning/day", "/api/morning/file", "/api/sources/picture"):
                args=parse_qs(urlsplit(self.path).query)
                key=args.get('date',[''])[0]
                if path.endswith('/day'):
                    self._send_json(200,self.server.morning.day(key))
                elif path.endswith('/picture'):
                    self._local_file(self.server.sources.picture(args.get('id',[''])[0],args.get('snapshot',[''])[0]),'image/jpeg')
                else:
                    self._local_file(self.server.morning.file(key),'text/html; charset=utf-8')
            elif path == "/api/backups":
                self._send_json(200, {"items": self.server.store.list_backups()})
            elif path.startswith("/api/"):
                self._fail(404, "接口不存在")
            else:
                self._serve_static(path)
        except ApiError as e:
            self._fail(e.status, e.message)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            traceback.print_exc()
            self._fail(500, "服务器内部错误，请查看日志")

    def do_POST(self):
        try:
            if not self._host_ok():
                self._fail(403, "仅允许本机地址访问")
                return
            if not self._origin_ok() or not self._sec_fetch_ok():
                self._fail(403, "拒绝跨站请求")
                return
            path = urlsplit(self.path).path
            if path == "/api/quit":
                self._read_json(64)
                self._send_json(200, {"stopped": True})
                self.close_connection = True
                threading.Thread(target=self.server.shutdown, daemon=True).start()
            elif path == "/api/state":
                self._handle_state_post()
            elif path == "/api/restore":
                self._handle_restore()
            elif path == "/api/jobs":
                self._send_json(200, jobs.create_job(self.server.store, self._read_json(2*1024*1024)))
            elif path == "/api/jobs/read":
                self._send_json(200, jobs.read_result(self.server.store, self._read_json(2048)))
            elif path.startswith('/api/sources/'):
                self._send_json(200,self.server.sources.command(path[len('/api/sources/'):],self._read_json(512*1024)))
            elif path == '/api/morning/config':
                self._send_json(200,self.server.morning.configure(self._read_json(2048)))
            elif path == '/api/morning/generate':
                self._read_json(1024)
                import datetime
                self.server.morning.generate(datetime.datetime.now(),replace=True)
                self._send_json(200,{'ok':True})
            elif path == "/api/import":
                obj = self._read_json(config.MAX_BODY_BYTES)
                self._send_json(200, importer.parse_import(obj))
            elif path == "/api/check":
                obj = self._read_json(config.MAX_BODY_BYTES)
                self._send_json(200, checker.run_check(obj))
            elif path == "/api/evidence":
                obj = self._read_json(config.MAX_BODY_BYTES)
                self._send_json(200, evidence.find_evidence(obj))
            elif path == "/api/export":
                self._handle_export()
            else:
                self._fail(404, "接口不存在")
        except ApiError as e:
            self._fail(e.status, e.message)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            traceback.print_exc()
            self._fail(500, "服务器内部错误，请查看日志")

    def do_PUT(self):
        self._fail(405, "仅支持 GET / POST")

    def do_DELETE(self):
        self._fail(405, "仅支持 GET / POST")

    def do_PATCH(self):
        self._fail(405, "仅支持 GET / POST")

    def do_OPTIONS(self):
        self._fail(405, "仅支持 GET / POST")

    # ---------- API 处理 ----------
    def _handle_state_post(self):
        obj = self._read_json(config.MAX_STATE_BYTES)
        self._send_json(200, self.server.store.save_state(obj))

    def _handle_restore(self):
        obj = self._read_json(config.MAX_BODY_BYTES)
        if not isinstance(obj, dict):
            raise ApiError(400, "请求需为 JSON 对象")
        name = obj.get("name")
        rev = obj.get("rev")
        if not isinstance(name, str) or not name:
            raise ApiError(400, "缺少备份文件名 name")
        self._send_json(200, self.server.store.restore(name, rev))

    def _handle_export(self):
        obj = self._read_json(config.MAX_BODY_BYTES)
        if not isinstance(obj, dict):
            raise ApiError(400, "请求需为 JSON 对象")
        title = obj.get("title")
        if not isinstance(title, str) or not title.strip():
            title = "作品导出"
        title = title.strip()[:80]
        files = obj.get("files")
        if not isinstance(files, list) or not files:
            raise ApiError(400, "files 需为非空数组")
        if len(files) > config.MAX_EXPORT_FILES:
            raise ApiError(413, f"导出文件数量超过上限 {config.MAX_EXPORT_FILES}")
        data = exporter.build_zip(files)
        fname = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", title).strip("._ ") or "作品导出"
        cd = "attachment; filename=\"export.zip\"; filename*=UTF-8''%s.zip" % urlquote(fname)
        self.send_response(200)
        self.send_header("Content-Type", "application/zip")
        self.send_header("Content-Disposition", cd)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    # ---------- 静态页面 ----------
    def _local_file(self,data,mime):
        self.send_response(200)
        self.send_header("Content-Type",mime)
        self.send_header("Content-Length",str(len(data)))
        self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers()
        if self.command!='HEAD':self.wfile.write(data)

    def _serve_static(self, path: str):
        try:
            decoded = unquote(path, encoding="utf-8", errors="strict")
        except Exception:
            self._fail(400, "路径编码不合法")
            return
        if "\x00" in decoded or "\\" in decoded:
            self._fail(400, "路径不合法")
            return
        segments = [s for s in decoded.split("/") if s not in ("", ".")]
        if any(s == ".." for s in segments):
            self._fail(403, "禁止路径越界")
            return
        if not segments:
            segments = ["index.html"]
        root_real = os.path.normcase(os.path.realpath(self.server.web_root))
        candidate = os.path.realpath(os.path.join(self.server.web_root, *segments))
        cand_n = os.path.normcase(candidate)
        if cand_n != root_real and not cand_n.startswith(root_real + os.sep):
            self._fail(403, "禁止访问站点目录之外的文件")
            return
        if os.path.isdir(candidate):
            candidate = os.path.realpath(os.path.join(candidate, "index.html"))
            cand_n = os.path.normcase(candidate)
            if not cand_n.startswith(root_real + os.sep):
                self._fail(403, "禁止访问站点目录之外的文件")
                return
        if not os.path.isfile(candidate):
            self._fail(404, "页面不存在")
            return
        ext = os.path.splitext(candidate)[1].lower()
        ctype = _STATIC_TYPES.get(ext, "application/octet-stream")
        try:
            with open(candidate, "rb") as f:
                data = f.read()
        except OSError:
            self._fail(404, "页面不存在")
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'self'; connect-src 'self'; form-action 'none'; object-src 'none'; base-uri 'none'")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass


def create_server(port: int = 8765, data_dir=None, web_root=None, quiet: bool = False) -> WorkbenchServer:
    """创建（尚未启动的）服务实例；数据目录缺省读 WRITER_DATA_DIR，再缺省为项目 data/。"""
    if data_dir is None:
        data_dir = os.environ.get(config.ENV_DATA_DIR) or config.DEFAULT_DATA_DIR
    if web_root is None:
        web_root = config.DEFAULT_WEB_ROOT
    store = StateStore(data_dir)
    return WorkbenchServer(int(port), store, web_root, quiet=quiet)
