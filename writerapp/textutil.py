"""文本工具：字数统计、句子/段落切分、上下文抽取。

约定：所有偏移量都是 Python str 的索引，即 Unicode 字符偏移。
"""
import re

_SENT_END_CHARS = "。！？!?"
# 句子 = 一段不含句末符/换行的文本 + 紧随其后的句末符
_SENT_RE = re.compile(r"[^。！？!?\r\n]+[。！？!?]*")


def count_words(text: str) -> int:
    """去空白后的字符数（含标点）。"""
    return sum(1 for ch in text if not ch.isspace())


def normalize_sentence(text: str) -> str:
    """去掉所有空白，用于重复句比较。"""
    return "".join(text.split())


def iter_sentences(text: str, base: int = 0):
    """逐句产出 (start, end, 句子原文)；偏移基于 base 修正。

    跳过纯空白片段，剥离句子首尾空白（偏移同步收紧）。
    """
    for m in _SENT_RE.finditer(text):
        seg = m.group(0)
        if not seg.strip():
            continue
        left = len(seg) - len(seg.lstrip())
        right = len(seg.rstrip())
        s = base + m.start() + left
        e = base + m.start() + right
        yield s, e, seg[left:right]


def iter_paragraphs(text: str):
    """逐行产出 (段号, start, end, 行文本)；段号从 1 开始、只数非空段。"""
    start = 0
    index = 0
    for line in text.split("\n"):
        end = start + len(line)
        if line.strip():
            index += 1
            yield index, start, end, line
        start = end + 1


def _prev_boundary(text: str, i: int) -> int:
    while i >= 0:
        if text[i] in _SENT_END_CHARS or text[i] in "\r\n":
            return i
        i -= 1
    return -1


def make_context(text: str, start: int, end: int, max_len: int = 160) -> str:
    """取命中位置所在的句子，并各带上下一句；过长时以命中为中心截断。"""
    n = len(text)
    b1 = _prev_boundary(text, start - 1)          # 上一句的句末
    b0 = _prev_boundary(text, b1 - 1) if b1 > 0 else -1
    ctx_start = b0 + 1

    def _forward(i: int) -> int:
        while i < n and text[i] not in _SENT_END_CHARS and text[i] not in "\r\n":
            i += 1
        if i < n and text[i] in _SENT_END_CHARS:
            i += 1
        return i

    ctx_end = _forward(_forward(end))             # 本句 + 下一句
    ctx = text[ctx_start:ctx_end].strip()
    if len(ctx) <= max_len:
        return ctx
    half = max_len // 2
    s = max(ctx_start, start - half)
    e = min(ctx_end, end + half)
    prefix = "…" if s > ctx_start else ""
    suffix = "…" if e < ctx_end else ""
    return prefix + text[s:e].strip() + suffix
