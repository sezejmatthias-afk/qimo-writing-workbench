"""创作检查：词条字面命中 + 长句重复检索（同段内 / 与已导入旧文）。

只使用请求里带来的词条与章节，不读服务端任何数据；偏移为 Unicode 字符偏移；
返回条数有硬上限，避免卡死前端。
"""
from . import config
from .errors import ApiError
from .textutil import (count_words, iter_paragraphs, iter_sentences,
                       make_context, normalize_sentence)

_VALID_TERM_TYPES = ("style", "risk")


def _short(text: str, limit: int = 60) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[:limit] + "…"


def run_check(payload) -> dict:
    if not isinstance(payload, dict):
        raise ApiError(400, "请求需为 JSON 对象")
    text = payload.get("text")
    if not isinstance(text, str):
        raise ApiError(400, "缺少待检查的原文 text")
    if len(text) > config.MAX_CHECK_TEXT_CHARS:
        raise ApiError(413, f"原文超过检查上限 {config.MAX_CHECK_TEXT_CHARS} 字")
    terms = payload.get("terms")
    chapters = payload.get("chapters")
    if terms is None:
        terms = []
    if chapters is None:
        chapters = []
    if not isinstance(terms, list):
        raise ApiError(400, "terms 需为数组")
    if not isinstance(chapters, list):
        raise ApiError(400, "chapters 需为数组")
    if len(terms) > config.MAX_CHECK_TERMS:
        raise ApiError(413, f"词条数量超过上限 {config.MAX_CHECK_TERMS}")
    if len(chapters) > config.MAX_CHECK_CHAPTERS:
        raise ApiError(413, f"参与比对的章节数量超过上限 {config.MAX_CHECK_CHAPTERS}")
    exclude_id = payload.get("excludeId")
    if not isinstance(exclude_id, str):
        exclude_id = ""

    # 建立旧文长句索引（排除当前章节，避免把自己当重复）
    old_index = {}
    total_old = 0
    for ch in chapters:
        if not isinstance(ch, dict):
            continue
        cid = ch.get("id")
        if exclude_id and isinstance(cid, str) and cid == exclude_id:
            continue
        ctext = ch.get("text")
        if not isinstance(ctext, str) or not ctext.strip():
            continue
        total_old += len(ctext)
        if total_old > config.MAX_CHECK_CHAPTER_CHARS:
            raise ApiError(413, f"参与比对的旧文总字数超过上限 {config.MAX_CHECK_CHAPTER_CHARS}")
        label = ch.get("number") or ch.get("title") or cid or "未命名章节"
        if not isinstance(label, str):
            label = str(label)
        label = label[:40]
        for _s, _e, seg in iter_sentences(ctext):
            norm = normalize_sentence(seg)
            if len(norm) >= config.MIN_REPEAT_SENTENCE:
                old_index.setdefault(norm, label)
        # 文档换行可能截断一句，另外索引去掉单个软换行的完整句，保留原始段落编号。
        if "\n" in ctext:
            for para in ctext.replace("\r\n", "\n").split("\n\n"):
                if "\n" not in para:
                    continue
                for _, _, seg in iter_sentences(para.replace("\n", "")):
                    norm = normalize_sentence(seg)
                    if len(norm) >= config.MIN_REPEAT_SENTENCE:
                        old_index.setdefault(norm, label)

    hits = []

    # 1) 词条字面命中
    for term in terms:
        if not isinstance(term, dict):
            continue
        if term.get("enabled", True) is False:
            continue
        word = term.get("word")
        if not isinstance(word, str) or not word.strip():
            continue
        if len(word) > config.MAX_CHECK_TERM_WORD:
            continue
        ttype = term.get("type")
        if ttype not in _VALID_TERM_TYPES:
            ttype = "style"
        reason = term.get("reason")
        reason = reason.strip() if isinstance(reason, str) else ""
        if not reason:
            reason = "风格用词，建议替换" if ttype == "style" else "内容风险，请复核"
        pos = 0
        wlen = len(word)
        while len(hits) < config.MAX_HITS:
            i = text.find(word, pos)
            if i < 0:
                break
            hits.append({
                "type": ttype,
                "word": word,
                "start": i,
                "end": i + wlen,
                "context": make_context(text, i, i + wlen),
                "reason": reason,
            })
            pos = i + wlen

    # 2) 同一段内的重复长句（第 2 次及以后出现才报告）
    for _pidx, pstart, _pend, ptext in iter_paragraphs(text):
        seen = {}
        for s, e, seg in iter_sentences(ptext, base=pstart):
            norm = normalize_sentence(seg)
            if len(norm) < config.MIN_REPEAT_SENTENCE:
                continue
            count = seen.get(norm, 0) + 1
            seen[norm] = count
            if count >= 2:
                if len(hits) >= config.MAX_HITS:
                    break
                hits.append({
                    "type": "repeat",
                    "word": _short(seg),
                    "start": s,
                    "end": e,
                    "context": make_context(text, s, e),
                    "reason": f"同一段内重复出现（第 {count} 次），建议删减或改写",
                })

    # 3) 与已导入旧文重复的长句
    if old_index:
        for s, e, seg in iter_sentences(text):
            if len(hits) >= config.MAX_HITS:
                break
            norm = normalize_sentence(seg)
            if len(norm) < config.MIN_REPEAT_SENTENCE:
                continue
            label = old_index.get(norm)
            if label is not None:
                hits.append({
                    "type": "repeat",
                    "word": _short(seg),
                    "start": s,
                    "end": e,
                    "context": make_context(text, s, e),
                    "reason": f"与已导入章节「{label}」内容重复",
                })

    hits.sort(key=lambda h: (h["start"], h["end"]))
    return {"words": count_words(text), "hits": hits[:config.MAX_HITS]}
