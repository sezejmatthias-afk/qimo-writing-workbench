"""栖墨双击入口。关闭网页后，服务可从「资料与备份」停止。"""
import argparse
import ctypes
import hashlib
import http.client
import json
import os
from pathlib import Path
import sys
import time
import webbrowser

from writerapp.httpapi import create_server
from writerapp.briefing import daily

def tell(message):
    if sys.platform == "win32" and not sys.stderr:
        ctypes.windll.user32.MessageBoxW(None, str(message), "栖墨 · 写作导演工作台", 0x40)
    else:
        print(message, file=sys.stderr)

def open_desk(port):
    page = "http://127.0.0.1:%d/" % port
    if not webbrowser.open(page):
        tell("工作台已启动。请在浏览器打开 " + page)

def existing(port, name):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=.6)
    try:
        conn.request("GET", "/api/app")
        resp = conn.getresponse()
        if resp.status != 200:
            return False
        data = json.loads(resp.read(1024))
        return data.get("app") == "qimo-local" and data.get("instance") == name
    except (OSError, ValueError, http.client.HTTPException, AttributeError):
        return False
    finally:
        conn.close()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-open", action="store_true")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--data-dir", type=Path)
    args = parser.parse_args()
    base = Path(sys.executable if getattr(sys, "frozen", False) else __file__).resolve().parent
    folder = (args.data_dir or Path(os.environ.get("WRITER_DATA_DIR") or base/"data")).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    identity = hashlib.sha256(os.path.normcase(str(folder)).encode("utf-8")).hexdigest()[:20]
    lock = (folder/".instance").open("a+b")
    if sys.platform == "win32":
        import msvcrt
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            for _ in range(15):
                try:
                    port = int((folder / ".port").read_text(encoding="ascii").strip())
                    if 0 < port < 65536 and existing(port, identity):
                        if not args.no_open:
                            open_desk(port)
                        return
                except (ValueError, OSError):
                    pass
                time.sleep(.15)
            raise RuntimeError("此作品资料已被另一个实例占用，请稍后重试。")
    for port in (args.port,0):
        try:
            server = create_server(port=port, data_dir=folder, quiet=True)
            break
        except OSError:
            if not port:
                raise
    server.identity = identity
    port = server.server_port
    (folder/".port").write_text(str(port), encoding="ascii")
    service = daily(server)
    try:
        if not args.no_open:
            open_desk(port)
        server.serve_forever(poll_interval=.15)
    except KeyboardInterrupt:
        pass
    finally:
        service.set()
        server.server_close()
        lock.close()

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        tell("无法启动，请把程序放在可写的本机文件夹里再试。\n" + str(exc))
        sys.exit(1)
