"""导出打包：把若干文本文件打成 UTF-8 文件名的 ZIP，禁止目录穿越。"""
import io
import re
import zipfile

from . import config
from .errors import ApiError

_BAD_NAME = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
_RESERVED = {"con", "prn", "aux", "nul"}
_RESERVED |= {f"com{i}" for i in range(1, 10)}
_RESERVED |= {f"lpt{i}" for i in range(1, 10)}


def sanitize_name(name) -> str:
    """校验单个导出文件名：只能是“扁平”文件名，不得含路径或特殊字符。"""
    if not isinstance(name, str):
        raise ApiError(400, "文件名需为字符串")
    n = name.strip()
    if not n:
        raise ApiError(400, "文件名不能为空")
    if len(n) > 120:
        raise ApiError(400, "文件名过长")
    if ".." in n:
        raise ApiError(400, "文件名不能包含 ..，禁止目录穿越")
    if _BAD_NAME.search(n):
        raise ApiError(400, f"文件名含非法字符（路径分隔符等）：{n}")
    if n.split(".")[0].lower() in _RESERVED:
        raise ApiError(400, f"文件名为系统保留名：{n}")
    return n


def build_zip(files) -> bytes:
    """files: [{"name": ..., "text": ...}] → ZIP 字节；条目名带 UTF-8 标志。"""
    buf = io.BytesIO()
    seen = set()
    total = 0
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for f in files:
            if not isinstance(f, dict):
                raise ApiError(400, "files 元素需为对象")
            name = sanitize_name(f.get("name"))
            text = f.get("text")
            if not isinstance(text, str):
                raise ApiError(400, f"文件 {name} 的内容需为字符串")
            key = name.lower()
            if key in seen:
                raise ApiError(400, f"文件名重复：{name}")
            seen.add(key)
            data = text.encode("utf-8")
            total += len(data)
            if total > config.MAX_EXPORT_BYTES:
                raise ApiError(413, "导出内容总大小超限")
            zf.writestr(name, data)
    return buf.getvalue()
