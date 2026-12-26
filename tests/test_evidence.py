"""出处定位的回归测试：非空段编号、段内次数、字符偏移。"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from writerapp import evidence
from writerapp.errors import ApiError


class EvidenceTest(unittest.TestCase):
    def test_basic(self):
        text = "第一段没有。\n\n第二段有目标词出现。\n\n\n第三段目标词再目标词。"
        r = evidence.find_evidence({"text": text, "quote": "目标词"})
        ms = r["matches"]
        self.assertEqual(len(ms), 3)
        self.assertEqual((ms[0]["paragraph"], ms[0]["occurrence"]), (2, 1))
        self.assertEqual((ms[1]["paragraph"], ms[1]["occurrence"]), (3, 1))
        self.assertEqual((ms[2]["paragraph"], ms[2]["occurrence"]), (3, 2))
        for m in ms:
            self.assertEqual(text[m["start"]:m["end"]], "目标词")

    def test_no_match(self):
        r = evidence.find_evidence({"text": "完全没有。", "quote": "目标词"})
        self.assertEqual(r, {"matches": []})

    def test_empty_quote_rejected(self):
        for bad in ("", "   ", None):
            with self.assertRaises(ApiError):
                evidence.find_evidence({"text": "abc", "quote": bad})

    def test_first_paragraph(self):
        text = "目标词就在开头。"
        r = evidence.find_evidence({"text": text, "quote": "目标词"})
        self.assertEqual(r["matches"][0]["paragraph"], 1)
        self.assertEqual(r["matches"][0]["start"], 0)


if __name__ == "__main__":
    unittest.main()
