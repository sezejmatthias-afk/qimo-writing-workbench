"""稿件导入解析：txt / md / docx → 章节切分。只解析，不写入任何数据。

章标题识别采取保守策略：只认「第N章/卷/回/节/部/集」「卷N」「序章/楔子/番外…」等
可靠形态，且序号与标题之间必须有空白或分隔符（或标题为空），避免把正文句子
误判成标题；识别不了的行一律留在正文里，绝不丢弃。
"""
import base64
import binascii
import hashlib
import io
import re
import zipfile
import xml.etree.ElementTree as ET

from . import config
from .errors import ApiError
from .textutil import count_words

_NUM_CLASS = "0-9０-９零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾"
_SEPS = " \t　:：、．.·・-—─–~～"          # 序号与标题之间允许的分隔符
_SEP_CLASS = re.escape(_SEPS)
_HEAD_MAIN_RE = re.compile(
    rf"^第\s*([{_NUM_CLASS}]+)\s*([卷章回节部集])(?:[{_SEP_CLASS}]+(.*))?$"
)
_HEAD_JUAN_RE = re.compile(
    rf"^卷\s*([0-9０-９零〇一二三四五六七八九十]+)(?:[{_SEP_CLASS}]+(.*))?$"
)
_NUM_AFTER_RE = re.compile(r"^([0-9０-９零〇一二三四五六七八九十]+)")
_SENTENCE_END = "。！？；…!?;"
_MAX_HEADING_LEN = 40
_MAX_TITLE_LEN = 30
# 长的放前面，保证 startswith 先匹配到最长词
_SPECIAL_WORDS = ("番外篇", "番外", "序章", "序曲", "序言", "楔子", "引子",
                  "前言", "终章", "尾声", "后记")
_FW_DIGITS = str.maketrans("０１２３４５６７８９", "0123456789")

_W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _norm_num(text: str) -> str:
    """全角数字转半角，中文数字原样保留。"""
    return text.translate(_FW_DIGITS)


def _clean_title(raw) -> str:
    return (raw or "").strip(_SEPS).strip()


def _match_special(line: str):
    """识别 序章/楔子/番外 等特殊标题。"""
    for word in _SPECIAL_WORDS:
        if not line.startswith(word):
            continue
        rest = line[len(word):]
        number = word
        if word.startswith("番外"):
            m = _NUM_AFTER_RE.match(rest)
            if m:
                number = word + _norm_num(m.group(1))
                rest = rest[m.end():]
        if rest and rest[0] not in _SEPS:
            return None  # 例如「序言部分写得很好」是正文，不是标题
        title = _clean_title(rest)
        if len(title) > _MAX_TITLE_LEN:
            return None
        return number, title
    if line == "序":
        return "序", ""
    return None


def match_heading(line: str):
    """若该行是可靠章标题，返回 (number, title)；否则返回 None。"""
    s = line.strip()
    if not s or len(s) > _MAX_HEADING_LEN:
        return None
    if s.startswith("#"):  # Markdown 井号标题
        s = s.lstrip("#").strip()
        if not s:
            return None
    if s[-1] in _SENTENCE_END:
        return None  # 以句末标点结尾的是正文句子
    m = _HEAD_MAIN_RE.match(s)
    if m:
        title = _clean_title(m.group(3))
        if len(title) <= _MAX_TITLE_LEN:
            return f"第{_norm_num(m.group(1))}{m.group(2)}", title
        return None
    m = _HEAD_JUAN_RE.match(s)
    if m:
        title = _clean_title(m.group(2))
        if len(title) <= _MAX_TITLE_LEN:
            return f"卷{_norm_num(m.group(1))}", title
        return None
    return _match_special(s)


def split_chapters(text: str):
    """按标题切章；首章前的散稿原样保留为 number/title 均为空的条目。"""
    entries = []
    current = None
    for raw in text.split("\n"):
        line = raw.rstrip("\r")
        head = match_heading(line)
        if head is not None:
            current = {"number": head[0], "title": head[1], "lines": []}
            entries.append(current)
        else:
            if current is None:
                current = {"number": "", "title": "", "lines": []}
                entries.append(current)
            current["lines"].append(line)
    out = []
    for ent in entries:
        body = "\n".join(ent["lines"])
        if not ent["number"] and not ent["title"] and not body.strip():
            continue  # 文件开头的纯空白行不构成散稿
        out.append({"number": ent["number"], "title": ent["title"], "text": body})
    return out


def decode_text(data: bytes) -> str:
    """按 BOM / 启发式识别 UTF-8、GB18030、UTF-16。"""
    if not data:
        return ""
    enc = None
    if data[:3] == b"\xef\xbb\xbf":
        enc = "utf-8-sig"
    elif data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        enc = "utf-16"
    if enc:
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            raise ApiError(400, f"文本按 {enc} 解码失败，文件可能损坏")
    # 无 BOM 的 UTF-16 启发式：大量落在奇/偶数位上的 NUL
    sample = data[:4096]
    # 中文的两个字节往往均非零，优先用对齐的换行及章标题判断字节序。
    # 没有明显信号时保留通用 UTF-8 / GB18030 路径。
    if len(data) % 2 == 0 and b"\x00" in sample:
        for endian in ("utf-16-le", "utf-16-be"):
            try:
                probe = sample.decode(endian, errors="ignore")
                if "\x00" in probe or not any(match_heading(s) for s in probe.splitlines()[:25]):
                    continue
                return data.decode(endian)
            except UnicodeDecodeError:
                continue
    if b"\x00" in sample:
        even = sample[0::2].count(0)
        odd = sample[1::2].count(0)
        half = max(1, len(sample) // 2)
        cand = None
        if odd > half * 0.3 and even < odd * 0.2:
            cand = "utf-16-le"
        elif even > half * 0.3 and odd < even * 0.2:
            cand = "utf-16-be"
        if cand:
            try:
                return data.decode(cand)
            except UnicodeDecodeError:
                pass
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        pass
    try:
        return data.decode("gb18030")
    except UnicodeDecodeError:
        raise ApiError(400, "无法识别文本编码（支持 UTF-8 / GB18030 / UTF-16）")


def parse_docx(data: bytes) -> str:
    """解析 docx（zip + word/document.xml），带压缩炸弹防护。"""
    if len(data) > config.DOCX_MAX_ZIP_BYTES:
        raise ApiError(413, "docx 文件超过大小上限")
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ApiError(400, "docx 文件损坏或不是有效的 ZIP")
    with zf:
        infos = zf.infolist()
        if len(infos) > config.DOCX_MAX_FILES:
            raise ApiError(413, "docx 内文件数量异常，已拒绝解析")
        total = 0
        for info in infos:
            total += info.file_size
            if total > config.DOCX_MAX_UNCOMPRESSED:
                raise ApiError(413, "docx 解压后总大小超限，疑似压缩炸弹")
            if (info.file_size > 1 << 20 and info.compress_size > 0
                    and info.file_size / max(info.compress_size, 1) > config.DOCX_MAX_RATIO):
                raise ApiError(413, "docx 压缩比异常，疑似压缩炸弹")
        if "word/document.xml" not in zf.namelist():
            raise ApiError(400, "docx 缺少正文 word/document.xml")
        try:
            with zf.open("word/document.xml") as f:
                xml_data = f.read(config.DOCX_MAX_XML + 1)
        except RuntimeError:
            raise ApiError(400, "docx 已加密，无法解析")
    if len(xml_data) > config.DOCX_MAX_XML:
        raise ApiError(413, "docx 正文超过大小上限")
    if b"<!DOCTYPE" in xml_data[:4096] or b"<!ENTITY" in xml_data[:4096]:
        raise ApiError(400, "docx 正文包含不受支持的 DTD 定义，已拒绝解析")
    try:
        root = ET.fromstring(xml_data)
    except ET.ParseError:
        raise ApiError(400, "docx 正文 XML 解析失败")
    paragraphs = []
    for p in root.iter(_W_NS + "p"):
        parts = []
        for node in p.iter():
            if node.tag == _W_NS + "t" and node.text:
                parts.append(node.text)
            elif node.tag == _W_NS + "tab":
                parts.append("\t")
            elif node.tag == _W_NS + "br":
                parts.append("\n")
        paragraphs.append("".join(parts))
    return "\n".join(paragraphs)


def parse_import(payload) -> dict:
    """POST /api/import 的实现：只解析，返回章节列表，不写库。"""
    if not isinstance(payload, dict):
        raise ApiError(400, "请求需为 JSON 对象")
    filename = payload.get("filename")
    if not isinstance(filename, str) or not filename.strip():
        raise ApiError(400, "缺少文件名 filename")
    filename = filename.strip()
    if len(filename) > 255:
        raise ApiError(400, "文件名过长")
    has_text = isinstance(payload.get("text"), str)
    has_b64 = isinstance(payload.get("base64"), str)
    if has_text == has_b64:
        raise ApiError(400, "需且只需提供 text 或 base64 之一")
    if has_text:
        content = payload["text"]
        if len(content) > config.MAX_IMPORT_TEXT_CHARS:
            raise ApiError(413, f"文字超过上限 {config.MAX_IMPORT_TEXT_CHARS} 字")
    else:
        b64 = payload["base64"]
        if len(b64) > config.MAX_IMPORT_BYTES * 2:
            raise ApiError(413, f"文件超过大小上限 {config.MAX_IMPORT_BYTES // (1024 * 1024)}MB")
        try:
            data = base64.b64decode(b64, validate=True)
        except (binascii.Error, ValueError):
            raise ApiError(400, "base64 解码失败")
        if len(data) > config.MAX_IMPORT_BYTES:
            raise ApiError(413, f"文件超过大小上限 {config.MAX_IMPORT_BYTES // (1024 * 1024)}MB")
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        if ext in ("txt", "md"):
            content = decode_text(data)
        elif ext == "docx":
            content = parse_docx(data)
        else:
            raise ApiError(415, "仅支持 txt / md / docx 文件")
    chapters = []
    for ent in split_chapters(content):
        body = ent["text"]
        chapters.append({
            "number": ent["number"],
            "title": ent["title"],
            "text": body,
            "words": count_words(body),
            "source": filename,
            "hash": hashlib.sha256(body.encode("utf-8")).hexdigest(),
        })
    return {"chapters": chapters}
