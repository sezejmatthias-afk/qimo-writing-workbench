"""创作检查的回归测试：词条偏移、启停、同段重复、跨章重复、排除自身、限量。"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from writerapp import checker, config
from writerapp.errors import ApiError

LONG_SENT = "这句话足够长可以检测重复。"  # 去空白 12 字，达到长句门槛


class TermTest(unittest.TestCase):
    def test_offsets_are_unicode(self):
        text = "今天打卡了吗。明天再打卡。"
        r = checker.run_check({
            "text": text,
            "terms": [{"word": "打卡", "type": "style", "reason": "口语化", "enabled": True}],
            "chapters": [],
            "excludeId": "",
        })
        hits = [h for h in r["hits"] if h["type"] == "style"]
        self.assertEqual(len(hits), 2)
        self.assertEqual((hits[0]["start"], hits[0]["end"]), (2, 4))
        self.assertEqual(text[hits[0]["start"]:hits[0]["end"]], "打卡")
        self.assertEqual(hits[0]["reason"], "口语化")
        self.assertTrue(hits[0]["context"])
        self.assertEqual(r["words"], len(text))  # 无空白 → 全计入

    def test_disabled_skipped_and_risk_type(self):
        r = checker.run_check({
            "text": "打卡打卡",
            "terms": [
                {"word": "打卡", "type": "style", "enabled": False},
                {"word": "打卡", "type": "risk", "reason": "敏感"},
            ],
        })
        types = {h["type"] for h in r["hits"]}
        self.assertEqual(types, {"risk"})
        self.assertEqual(len(r["hits"]), 2)

    def test_empty_word_skipped(self):
        r = checker.run_check({"text": "正文", "terms": [{"word": "  "}, {"word": ""}]})
        self.assertEqual(r["hits"], [])


class RepeatTest(unittest.TestCase):
    def test_same_paragraph(self):
        text = LONG_SENT + "中间夹一句别的内容。" + LONG_SENT
        r = checker.run_check({"text": text, "terms": [], "chapters": []})
        reps = [h for h in r["hits"] if h["type"] == "repeat"]
        self.assertEqual(len(reps), 1)
        self.assertEqual(text[reps[0]["start"]:reps[0]["end"]], LONG_SENT)
        self.assertIn("同一段", reps[0]["reason"])

    def test_cross_chapter_and_exclude_self(self):
        old = [{"id": "c1", "number": "第一章", "text": "序文。" + LONG_SENT}]
        r = checker.run_check({
            "text": LONG_SENT, "terms": [], "chapters": old, "excludeId": "current"})
        reps = [h for h in r["hits"] if h["type"] == "repeat"]
        self.assertEqual(len(reps), 1)
        self.assertIn("第一章", reps[0]["reason"])
        # excludeId 指向旧文自身 → 不报
        r2 = checker.run_check({
            "text": LONG_SENT, "terms": [], "chapters": old, "excludeId": "c1"})
        self.assertEqual([h for h in r2["hits"] if h["type"] == "repeat"], [])

    def test_short_sentence_ignored(self):
        text = "短句。别的内容。短句。"
        r = checker.run_check({"text": text})
        self.assertEqual(r["hits"], [])

    def test_whitespace_normalized(self):
        # 旧文里的句子带不同空白，仍应判定为重复
        old = [{"id": "c1", "number": "第二章", "text": "这句话足够长\n可以检测重复。"}]
        r = checker.run_check({"text": LONG_SENT, "terms": [], "chapters": old})
        reps = [h for h in r["hits"] if h["type"] == "repeat"]
        self.assertEqual(len(reps), 1)
        self.assertIn("第二章", reps[0]["reason"])


class LimitTest(unittest.TestCase):
    def test_hits_capped(self):
        terms = [{"word": f"词{i:03d}"} for i in range(config.MAX_HITS + 100)]
        text = " ".join(f"词{i:03d}" for i in range(config.MAX_HITS + 100))
        r = checker.run_check({"text": text, "terms": terms})
        self.assertEqual(len(r["hits"]), config.MAX_HITS)
        # 按位置升序返回
        starts = [h["start"] for h in r["hits"]]
        self.assertEqual(starts, sorted(starts))

    def test_oversize_text(self):
        with self.assertRaises(ApiError) as ctx:
            checker.run_check({"text": "长" * (config.MAX_CHECK_TEXT_CHARS + 1)})
        self.assertEqual(ctx.exception.status, 413)

    def test_words_count(self):
        r = checker.run_check({"text": "你 好，世 界！"})
        self.assertEqual(r["words"], 6)  # 你好，世界！


if __name__ == "__main__":
    unittest.main()
