"""长篇连载关键路径的独立回归测试（unittest + 临时目录）。

覆盖：
1. 30 万字中文稿：导入切章与字数、检查接口上限边界、出处定位、持久化往返。
2. 分卷同名章：同号章不丢、卷标题/卷首语的归并、复合章号写法不被识别。
3. 重复句：跨章/同段、空白归一化、标点差异漏检、命中上限被词条占满。
4. 版本冲突：旧 rev 保存/恢复都返回 409，不丢已提交版本，恢复前留档。
5. 原文定位：非空段编号、CRLF、跨越段落的引用、重叠匹配、截断上限。

本文件钉住的“关键隐患”（均为当前实现的真实行为）：
- 分卷同名章：
  a) importer 只识别「第N章 / 第N卷 / 序章…」；“卷一·第3章 渡口”这类章卡占位符
     常见的复合章号会被当作卷标题（number=卷一、title=第3章 渡口），丢失章级切分。
  b) 卷标题行本身就是条目；卷标题后若紧跟卷首语，会生成“有正文的卷条目”，
     前端 confirmImport 只按“正文非空”过滤，无法把它和真章节区分。
  c) 同名章号（第一卷·第一章 / 第二卷·第一章）在 number 中无法区分；前端
     confirmImport 按 number 匹配旧稿（仅 1 条时标成“可能是修订稿”并默认跳过），
     跨卷导入时提示与目标都可能指向错误的卷。
  d) checker 的重复句原因标签优先用 number，同名章时无法指出卷次/标题。
- 重复句：
  a) MAX_HITS=300 且先收集词条命中，词条命中占满上限后同段/跨章重复句被静默丢弃。
  b) normalize_sentence 只删空白，不归一化标点/引号，与 web/review.js 的
     “去标点后比较”口径不一致，两处结论可能不同。
  c) old_index 用 setdefault，同一句出现在多个旧章时只报第一个章标签。
- 原文定位：
  a) 非重叠查找，重叠出现只报一次（如“哈哈”在“哈哈哈”中）。
  b) 引用可跨段（含换行），但段落号只归属到起始段，前端按段高亮会不完整。
  c) MAX_EVIDENCE_MATCHES=2000 截断无提示；引用严格逐字匹配（空白/全半角/换行差异
     都会失败），前端发送的 o.quote 未 trim，选区带首尾空白可能定位失败。
- 版本冲突：
  a) StateStore 的锁是实例级；HTTP 层每个服务只有一个实例所以安全，若同进程
     多实例或外部脚本并发写同一目录，rev 检查与写入之间没有共享锁。
  b) 轮换备份最多 40 份且每份是完整 state；大稿状态下会放大磁盘占用。

全部在内存或临时目录中完成，不读写真实 data/ 目录。
"""
import hashlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from writerapp import checker, config, evidence, importer
from writerapp.errors import ApiError, ConflictError
from writerapp.storage import StateStore
from writerapp.textutil import count_words

LONG_SENT = "这句话足够长可以检测重复。"          # 去空白 13 字，含句号
FILLER_UNIT = "风吹过青蒲渡口。"                  # 8 字，低于 MIN_REPEAT_SENTENCE=10
PREFACE_UNIT = "风雪落在旧城的屋檐上，灯火一盏一盏亮起来。"  # 21 字


def _exact_300k(head: str, tail: str, unit: str) -> str:
    """拼出长度恰为 MAX_CHECK_TEXT_CHARS 的文本。"""
    n = (config.MAX_CHECK_TEXT_CHARS - len(head) - len(tail)) // len(unit)
    rest = config.MAX_CHECK_TEXT_CHARS - len(head) - len(tail) - n * len(unit)
    text = head + unit * n + "风" * rest + tail
    assert len(text) == config.MAX_CHECK_TEXT_CHARS, len(text)
    return text


def _long_text_with_long_sentence():
    """长度恰为 MAX_CHECK_TEXT_CHARS 的文本，长句只出现一次且位于末尾。"""
    budget = config.MAX_CHECK_TEXT_CHARS - len(LONG_SENT)
    n = budget // len(FILLER_UNIT)
    rest = budget - n * len(FILLER_UNIT)
    pad = ("风" * (rest - 1) + "。") if rest else ""
    text = FILLER_UNIT * n + pad + LONG_SENT
    assert len(text) == config.MAX_CHECK_TEXT_CHARS, len(text)
    return text


class ImportLongformTest(unittest.TestCase):
    def test_300k_manuscript_import(self):
        """30 万字中文稿：12 章一次切分，字数、原文、hash、来源都不丢。"""
        n, per = 12, 25_000
        bodies = [(PREFACE_UNIT * (per // len(PREFACE_UNIT) + 1))[:per]
                  for _ in range(n)]
        lines = []
        for i, body in enumerate(bodies, 1):
            lines.append(f"第{i}章 长夜")
            lines.append(body)
        manuscript = "\n".join(lines)
        self.assertGreater(sum(len(b) for b in bodies), config.MAX_CHECK_TEXT_CHARS - 2000)

        result = importer.parse_import({"filename": "长夜.txt", "text": manuscript})
        chs = result["chapters"]
        self.assertEqual(len(chs), n)
        self.assertEqual([c["number"] for c in chs], [f"第{i}章" for i in range(1, n + 1)])
        self.assertEqual([c["title"] for c in chs], ["长夜"] * n)
        self.assertEqual(sum(c["words"] for c in chs), 300_000)
        self.assertEqual([c["text"] for c in chs], bodies)
        self.assertEqual(chs[0]["source"], "长夜.txt")
        self.assertEqual(chs[-1]["hash"],
                         hashlib.sha256(bodies[-1].encode("utf-8")).hexdigest())

    def test_same_number_chapters_from_two_volumes(self):
        """跨卷同名章都保留；卷标题会生成空正文章节；同号不同卷无法用 number 区分。"""
        text = "\n".join([
            "第一卷 风起",
            "第一章 初见",
            "卷一的初见正文。",
            "第二章 夜行",
            "卷一的夜行正文。",
            "第二卷 雪落",
            "第一章 初见",
            "卷二的初见正文。",
            "第二章 归途",
            "卷二的归途正文。",
        ])
        chs = importer.parse_import({"filename": "分卷.txt", "text": text})["chapters"]
        self.assertEqual([c["number"] for c in chs],
                         ["第一卷", "第一章", "第二章", "第二卷", "第一章", "第二章"])
        self.assertEqual([c["title"] for c in chs],
                         ["风起", "初见", "夜行", "雪落", "初见", "归途"])
        self.assertEqual([c["words"] for c in chs], [0, 8, 8, 0, 8, 8])
        self.assertEqual(chs[1]["text"], "卷一的初见正文。")
        self.assertEqual(chs[4]["text"], "卷二的初见正文。")
        # 关键隐患 c)：同号章号无法区分卷次，hash 不同却被当成同一 number
        self.assertEqual(chs[1]["number"], chs[4]["number"])
        self.assertNotEqual(chs[1]["hash"], chs[4]["hash"])

    def test_volume_heading_can_swallow_preface_as_body(self):
        """卷标题后紧跟卷首语时，卷首语归到卷条目，前端非空过滤无法识别它不是章。"""
        chs = importer.split_chapters("第一卷 风起\n卷首语一句。\n第一章 初见\n正文。")
        self.assertEqual([(c["number"], c["text"]) for c in chs],
                         [("第一卷", "卷首语一句。"), ("第一章", "正文。")])
        # 有正文的卷条目会通过前端 batch.filter(x => x.text?.trim())
        self.assertTrue(chs[0]["text"].strip())

    def test_volume_prefixed_chapter_heading_is_not_recognized_as_chapter(self):
        """“卷一·第N章 标题”会被解析成卷标题，而不是第 N 章（关键隐患 a）。"""
        text = "\n".join([
            "卷一·第1章 初见",
            "卷一第一章正文。",
            "卷一·第2章 夜行",
            "卷一第二章正文。",
            "卷二·第1章 初见",
            "卷二第一章正文。",
        ])
        chs = importer.parse_import({"filename": "复合章号.txt", "text": text})["chapters"]
        self.assertEqual([c["number"] for c in chs], ["卷一", "卷一", "卷二"])
        self.assertEqual([c["title"] for c in chs],
                         ["第1章 初见", "第2章 夜行", "第1章 初见"])
        self.assertEqual([c["text"] for c in chs],
                         ["卷一第一章正文。", "卷一第二章正文。", "卷二第一章正文。"])


class CheckerLongformTest(unittest.TestCase):
    def test_300k_text_boundary_and_term_offsets(self):
        """恰 30 万字可通过；超 1 字返回 413；词条偏移是 Unicode 字符偏移。"""
        text = _exact_300k("开篇旧铜钱。", "收尾旧铜钱。", FILLER_UNIT)
        self.assertEqual(len(text), config.MAX_CHECK_TEXT_CHARS)
        r = checker.run_check({
            "text": text,
            "terms": [{"word": "旧铜钱", "type": "style", "reason": "线索", "enabled": True}],
            "chapters": [],
        })
        self.assertEqual(r["words"], 300_000)
        hits = r["hits"]
        self.assertEqual(len(hits), 2)
        self.assertEqual((hits[0]["start"], hits[0]["end"]), (2, 5))
        self.assertEqual(text[hits[0]["start"]:hits[0]["end"]], "旧铜钱")
        for h in hits:
            self.assertEqual(text[h["start"]:h["end"]], "旧铜钱")
            self.assertEqual(h["reason"], "线索")

        with self.assertRaises(ApiError) as ctx:
            checker.run_check({"text": text + "。"})
        self.assertEqual(ctx.exception.status, 413)

    def test_300k_cross_chapter_repeat_at_offsets(self):
        """30 万字正文末尾的长句与旧章重复，偏移能精准切回原句。"""
        text = _long_text_with_long_sentence()
        self.assertEqual(len(text), config.MAX_CHECK_TEXT_CHARS)
        old = [{"id": "old-1", "number": "第一卷·第一章", "title": "初见",
                "text": "旧文开头。" + LONG_SENT}]
        r = checker.run_check({"text": text, "terms": [], "chapters": old,
                               "excludeId": "current"})
        hits = [h for h in r["hits"] if h["type"] == "repeat"]
        self.assertEqual(len(hits), 1)
        h = hits[0]
        self.assertEqual(text[h["start"]:h["end"]], LONG_SENT)
        self.assertEqual((h["start"], h["end"]),
                         (len(text) - len(LONG_SENT), len(text)))
        self.assertIn("第一卷·第一章", h["reason"])

    def test_whitespace_wrapped_sentence_matches_but_punctuation_difference_does_not(self):
        """换行断句能被旧文索引拼回；少一个句号则漏检（关键隐患 b）。"""
        wrapped = [{"id": "c1", "number": "第一章",
                    "text": "这句话足够长\n可以检测重复。"}]
        r = checker.run_check({"text": LONG_SENT, "terms": [], "chapters": wrapped})
        reps = [h for h in r["hits"] if h["type"] == "repeat"]
        self.assertEqual(len(reps), 1)
        self.assertIn("第一章", reps[0]["reason"])

        no_period = LONG_SENT.rstrip("。")
        r2 = checker.run_check({"text": no_period, "terms": [],
                                "chapters": [{"id": "c1", "number": "第一章",
                                              "text": LONG_SENT}]})
        self.assertEqual([h for h in r2["hits"] if h["type"] == "repeat"], [])

    def test_duplicate_labels_cannot_distinguish_volumes(self):
        """同名两卷第一章用同一长句：命中原因只写“第一章”，分不出卷次/标题（隐患 d）。"""
        old = [
            {"id": "v1c1", "number": "第一章", "title": "初见", "text": "卷一正文。" + LONG_SENT},
            {"id": "v2c1", "number": "第一章", "title": "重逢", "text": "卷二正文。" + LONG_SENT},
        ]
        r = checker.run_check({"text": LONG_SENT, "terms": [], "chapters": old,
                               "excludeId": "current"})
        reps = [h for h in r["hits"] if h["type"] == "repeat"]
        self.assertEqual(len(reps), 1)
        self.assertIn("第一章", reps[0]["reason"])
        self.assertNotIn("初见", reps[0]["reason"])
        self.assertNotIn("重逢", reps[0]["reason"])

    def test_only_first_old_chapter_is_reported(self):
        """同一长句出现在两个不同旧章时只报第一个章（setdefault 隐患 c）。"""
        old = [
            {"id": "a", "number": "第一章", "title": "甲", "text": "甲章正文。" + LONG_SENT},
            {"id": "b", "number": "第二章", "title": "乙", "text": "乙章正文。" + LONG_SENT},
        ]
        r = checker.run_check({"text": LONG_SENT, "terms": [], "chapters": old,
                               "excludeId": "current"})
        reps = [h for h in r["hits"] if h["type"] == "repeat"]
        self.assertEqual(len(reps), 1)
        self.assertIn("第一章", reps[0]["reason"])
        self.assertNotIn("第二章", reps[0]["reason"])

    def test_terms_can_starve_repeat_hits_at_cap(self):
        """300 个词条命中占满 MAX_HITS 后，重复句命中被静默丢弃（关键隐患 a）。"""
        term = {"word": "打卡", "type": "style", "reason": "口头禅", "enabled": True}
        text = "打卡。" * config.MAX_HITS + LONG_SENT + "另一句话。" + LONG_SENT
        r = checker.run_check({"text": text, "terms": [term], "chapters": []})
        self.assertEqual(len(r["hits"]), config.MAX_HITS)
        self.assertEqual({h["type"] for h in r["hits"]}, {"style"})
        self.assertEqual([h for h in r["hits"] if h["type"] == "repeat"], [])

    def test_repeat_survives_when_room_remains(self):
        """词条命中少一个时，重复句能占用最后一个名额——证明顺序决定谁被丢弃。"""
        term = {"word": "打卡", "type": "style", "reason": "口头禅", "enabled": True}
        text = "打卡。" * (config.MAX_HITS - 1) + LONG_SENT + "另一句话。" + LONG_SENT
        r = checker.run_check({"text": text, "terms": [term], "chapters": []})
        self.assertEqual(len(r["hits"]), config.MAX_HITS)
        reps = [h for h in r["hits"] if h["type"] == "repeat"]
        self.assertEqual(len(reps), 1)
        self.assertEqual(text[reps[0]["start"]:reps[0]["end"]], LONG_SENT)
        self.assertIn("同一段", reps[0]["reason"])


class EvidenceLongformTest(unittest.TestCase):
    def test_quote_near_end_of_long_manuscript(self):
        """约 30 万字、1181 个非空段：末尾段内两次出现的原句都能定位。"""
        line = PREFACE_UNIT * 12
        paragraphs = [line] * 1180 + ["终章里旧铜钱又出现了，旧铜钱照见旧人。"]
        text = "\n".join(paragraphs)
        self.assertGreater(len(text), 290_000)
        r = evidence.find_evidence({"text": text, "quote": "旧铜钱"})
        ms = r["matches"]
        self.assertEqual(len(ms), 2)
        for m, occ in zip(ms, (1, 2)):
            self.assertEqual(m["paragraph"], 1181)
            self.assertEqual(m["occurrence"], occ)
            self.assertEqual(text[m["start"]:m["end"]], "旧铜钱")
        self.assertLess(ms[0]["start"], ms[1]["start"])

    def test_paragraph_numbering_and_occurrence_with_crlf(self):
        """CRLF 文本里空行/空白行不计段号，段内 occurrence 递增，偏移按原串计。"""
        text = "第一段。\r\n\r\n第二段有目标词。\r\n \r\n第三段目标词再目标词。\r\n"
        r = evidence.find_evidence({"text": text, "quote": "目标词"})
        ms = r["matches"]
        self.assertEqual([(m["paragraph"], m["occurrence"]) for m in ms],
                         [(2, 1), (3, 1), (3, 2)])
        for m in ms:
            self.assertEqual(text[m["start"]:m["end"]], "目标词")

    def test_quote_can_span_paragraphs_but_attributes_to_start(self):
        """含换行的跨段原句仍能匹配，但段落号只给起始段（关键隐患 b）。"""
        text = "第一段末尾。\n第二段开头。"
        quote = "。\n第二段"
        r = evidence.find_evidence({"text": text, "quote": quote})
        ms = r["matches"]
        self.assertEqual(len(ms), 1)
        self.assertEqual(ms[0]["paragraph"], 1)
        self.assertEqual(text[ms[0]["start"]:ms[0]["end"]], quote)

    def test_overlapping_occurrences_are_skipped(self):
        """非重叠查找：'哈哈' 在 '哈哈哈' 中只报 1 次（关键隐患 a）。"""
        r = evidence.find_evidence({"text": "哈哈哈", "quote": "哈哈"})
        ms = r["matches"]
        self.assertEqual(len(ms), 1)
        self.assertEqual((ms[0]["start"], ms[0]["end"],
                          ms[0]["paragraph"], ms[0]["occurrence"]), (0, 2, 1, 1))

    def test_match_cap_truncates_without_flag(self):
        """超过 MAX_EVIDENCE_MATCHES 的部分被静默截断，返回体没有“还有更多”标记。"""
        text = "啊" * (config.MAX_EVIDENCE_MATCHES + 10)
        r = evidence.find_evidence({"text": text, "quote": "啊"})
        ms = r["matches"]
        self.assertEqual(len(ms), config.MAX_EVIDENCE_MATCHES)
        self.assertEqual(set(r.keys()), {"matches"})
        self.assertEqual(ms[-1]["start"], config.MAX_EVIDENCE_MATCHES - 1)
        self.assertEqual(ms[-1]["occurrence"], config.MAX_EVIDENCE_MATCHES)

    def test_quote_too_long_rejected(self):
        with self.assertRaises(ApiError) as ctx:
            evidence.find_evidence({
                "text": "正文",
                "quote": "长" * (config.MAX_EVIDENCE_QUOTE_CHARS + 1),
            })
        self.assertEqual(ctx.exception.status, 413)


class StorageLongformTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)
        self.store = StateStore(self.tmp.name, max_backups=3)

    def _disk_state(self):
        return json.loads((self.dir / "state.json").read_text(encoding="utf-8"))

    def test_stale_revision_rejected_without_lost_update(self):
        """同目录第二个实例用旧 rev 保存：409，磁盘保持第一个写入者的版本。"""
        self.store.get_state()
        second = StateStore(self.tmp.name, max_backups=3)
        a = self.store.get_state()
        b = second.get_state()
        self.assertEqual((a["rev"], b["rev"]), (0, 0))

        a["profile"] = {"window": "A"}
        saved_a = self.store.save_state(a)
        self.assertEqual(saved_a["rev"], 1)

        b["profile"] = {"window": "B"}
        with self.assertRaises(ConflictError) as ctx:
            second.save_state(b)
        self.assertEqual(ctx.exception.status, 409)
        self.assertIn("rev", str(ctx.exception))

        on_disk = self._disk_state()
        self.assertEqual(on_disk["rev"], 1)
        self.assertEqual(on_disk["profile"], {"window": "A"})

        fresh = second.get_state()
        self.assertEqual((fresh["rev"], fresh["profile"]), (1, {"window": "A"}))
        fresh["profile"] = {"window": "A+B"}
        saved_b = second.save_state(fresh)
        self.assertEqual(saved_b["rev"], 2)
        self.assertEqual(self._disk_state()["profile"], {"window": "A+B"})

    def test_restore_requires_current_revision_and_keeps_pre_restore_backup(self):
        """旧 rev 恢复返回 409；用当前 rev 恢复会先备份当前状态且 rev 继续递增。"""
        s = self.store.get_state()
        s["profile"] = {"v": "one"}
        s1 = self.store.save_state(s)      # rev 1
        s1["profile"] = {"v": "two"}
        s2 = self.store.save_state(s1)     # rev 2

        target = None
        for item in self.store.list_backups():
            data = json.loads((self.dir / "backups" / item["name"]).read_text(encoding="utf-8"))
            if data.get("profile", {}).get("v") == "one":
                target = item["name"]
                break
        self.assertIsNotNone(target)

        with self.assertRaises(ConflictError) as ctx:
            self.store.restore(target, 0)
        self.assertEqual(ctx.exception.status, 409)
        self.assertEqual(self._disk_state()["rev"], 2)
        self.assertEqual(self._disk_state()["profile"], {"v": "two"})

        restored = self.store.restore(target, s2["rev"])
        self.assertEqual(restored["rev"], 3)
        self.assertEqual(restored["profile"], {"v": "one"})
        names = {item["name"] for item in self.store.list_backups()}
        self.assertTrue(any("prerestore" in n for n in names))

    def test_300k_state_roundtrip_in_temp_dir(self):
        """含约 29 万字单章的 state 完整落盘、可被新实例读回，全程只在临时目录。"""
        body = PREFACE_UNIT * 14_000
        self.assertGreater(len(body), 290_000)
        s = self.store.get_state()
        s["chapters"] = [{"id": "long-1", "number": "第一章", "title": "长夜",
                          "text": body, "words": count_words(body)}]
        saved = self.store.save_state(s)
        self.assertEqual(saved["rev"], 1)

        on_disk = self._disk_state()
        self.assertEqual(on_disk["chapters"][0]["text"], body)
        self.assertEqual(len(on_disk["chapters"][0]["text"]), len(body))

        reopened = StateStore(self.tmp.name, max_backups=3).get_state()
        self.assertEqual(reopened["rev"], 1)
        self.assertEqual(reopened["chapters"][0]["text"], body)


if __name__ == "__main__":
    unittest.main()
