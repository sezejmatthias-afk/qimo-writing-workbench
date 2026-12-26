"""原句出处定位：严格原文匹配，返回段落号（按非空段从 1 数）、段内第几次、字符偏移。"""
import bisect

from . import config
from .errors import ApiError
from .textutil import iter_paragraphs


def find_evidence(payload) -> dict:
    if not isinstance(payload, dict):
        raise ApiError(400, "请求需为 JSON 对象")
    text = payload.get("text")
    quote = payload.get("quote")
    if not isinstance(text, str):
        raise ApiError(400, "缺少全文 text")
    if not isinstance(quote, str) or not quote.strip():
        raise ApiError(400, "引用原句 quote 不能为空")
    if len(text) > config.MAX_EVIDENCE_TEXT_CHARS:
        raise ApiError(413, f"全文超过上限 {config.MAX_EVIDENCE_TEXT_CHARS} 字")
    if len(quote) > config.MAX_EVIDENCE_QUOTE_CHARS:
        raise ApiError(413, "引用原句过长")

    paras = list(iter_paragraphs(text))
    starts = [p[1] for p in paras]
    matches = []
    occurrence = {}
    pos = 0
    qlen = len(quote)
    while len(matches) < config.MAX_EVIDENCE_MATCHES:
        i = text.find(quote, pos)
        if i < 0:
            break
        k = bisect.bisect_right(starts, i) - 1
        pidx = paras[k][0] if k >= 0 else 0
        occurrence[pidx] = occurrence.get(pidx, 0) + 1
        matches.append({
            "paragraph": pidx,
            "occurrence": occurrence[pidx],
            "start": i,
            "end": i + qlen,
        })
        pos = i + qlen  # 不重叠匹配
    return {"matches": matches}
