#!/usr/bin/env python3
"""写作导演工作台 · 本机后端服务入口。

用法：
    python server.py [--port 8765] [--data-dir 路径]

- 仅监听 127.0.0.1，本机单人使用；启动时不自动打开浏览器。
- 数据目录优先取 --data-dir，其次环境变量 WRITER_DATA_DIR，默认项目内 data/。
- 静态页面来自 web/ 目录（/ 指向 index.html）；API 见 writerapp/httpapi.py。
"""
import argparse
import sys

from writerapp.httpapi import create_server


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="写作导演工作台本机服务（仅 127.0.0.1）")
    parser.add_argument("--port", type=int, default=8765, help="监听端口（默认 8765）")
    parser.add_argument("--data-dir", default=None,
                        help="数据目录（默认读取 WRITER_DATA_DIR，否则为项目内 data/）")
    args = parser.parse_args(argv)
    if not (1 <= args.port <= 65535):
        parser.error("端口需在 1-65535 之间")
    server = create_server(port=args.port, data_dir=args.data_dir)
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"写作导演工作台已启动：{url}")
    print(f"数据目录：{server.store.data_dir}")
    print("仅监听 127.0.0.1，本机单人使用；按 Ctrl+C 停止。")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n正在停止……")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
