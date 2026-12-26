"""导入解析的回归测试：章标题识别、编码、docx、压缩炸弹、内容不丢。"""
import base64
import hashlib
import io
import os
import sys
import unittest
import zipfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from writerapp import importer
from writerapp.errors import ApiError


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def make_docx(paragraphs) -> bytes:
    def esc(t):
        return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    body = "".join(
        f'<w:p><w:r><w:t xml:space="preserve">{esc(p)}</w:t></w:r></w:p>'
        for p in paragraphs)
    xml = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
           '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
           f"<w:body>{body}</w:body></w:document>")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml",
                    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        zf.writestr("word/document.xml", xml)
    return buf.getvalue()


class HeadingTest(unittest.TestCase):
    def test_basic_headings(self):
        cases = [
            ("第十三章 风雪", ("第十三章", "风雪")),
            ("第十三章：风雪", ("第十三章", "风雪")),
            ("第十三章　风雪", ("第十三章", "风雪")),
            ("第13章 风雪", ("第13章", "风雪")),
            ("第十二章", ("第十二章", "")),
            ("第一卷 风起", ("第一卷", "风起")),
            ("卷一 风起", ("卷一", "风起")),
            ("第三回　雪夜", ("第三回", "雪夜")),
            ("第五节-集训", ("第五节", "集训")),
            ("序章", ("序章", "")),
            ("楔子", ("楔子", "")),
            ("尾声 十年后", ("尾声", "十年后")),
            ("番外二 少年时", ("番外二", "少年时")),
            ("番外篇 前尘", ("番外篇", "前尘")),
            ("## 第五章 暗流", ("第五章", "暗流")),
        ]
        for line, want in cases:
            self.assertEqual(importer.match_heading(line), want, line)

    def test_reject_narrative(self):
        bad = [
            "第三章的内容很精彩。",
            "第五章节目预告",
            "序言部分写得很好",
            "番外的事情以后再说。",
            "",
            "这只是一个普通句子",
            "第十三章 " + "很长" * 30,  # 超长行不可能是标题
        ]
        for line in bad:
            self.assertIsNone(importer.match_heading(line), line)


class SplitTest(unittest.TestCase):
    def test_split_with_draft(self):
        text = "散稿第一段。\n\n第十三章 风雪\n风雪正文。\n第十四章 归途\n归途正文。\n"
        chs = importer.split_chapters(text)
        self.assertEqual(len(chs), 3)
        self.assertEqual(chs[0]["number"], "")
        self.assertEqual(chs[0]["title"], "")
        self.assertIn("散稿第一段。", chs[0]["text"])
        self.assertEqual(chs[1]["number"], "第十三章")
        self.assertEqual(chs[1]["title"], "风雪")
        self.assertNotIn("第十三章", chs[1]["text"])
        self.assertIn("风雪正文。", chs[1]["text"])
        self.assertEqual(chs[2]["number"], "第十四章")
        self.assertEqual(chs[2]["title"], "归途")

    def test_no_heading_kept_whole(self):
        text = "没有标题的正文。\n第二行。"
        chs = importer.split_chapters(text)
        self.assertEqual(len(chs), 1)
        self.assertEqual(chs[0]["number"], "")
        self.assertEqual(chs[0]["text"], text)

    def test_no_line_lost(self):
        text = "第一章 起\n第一行\n看不懂的一行 ~~~\n第三行\n第二章 承\n结尾\n"
        chs = importer.split_chapters(text)
        rebuilt = "\n".join(c["text"] for c in chs)
        for frag in ("第一行", "看不懂的一行 ~~~", "第三行", "结尾"):
            self.assertIn(frag, rebuilt)

    def test_empty_input(self):
        self.assertEqual(importer.split_chapters(""), [])
        self.assertEqual(importer.split_chapters("\n\n  \n"), [])


class ParseImportTest(unittest.TestCase):
    def test_text_mode(self):
        r = importer.parse_import({"filename": "片段", "text": "第十三章 风雪\n正文内容。"})
        c = r["chapters"][0]
        self.assertEqual(c["number"], "第十三章")
        self.assertEqual(c["title"], "风雪")
        self.assertEqual(c["source"], "片段")
        self.assertEqual(c["text"], "正文内容。")
        self.assertEqual(c["words"], 5)  # 正文内容。 = 5 个非空白字符（含标点）
        self.assertEqual(c["hash"], hashlib.sha256("正文内容。".encode("utf-8")).hexdigest())

    def test_base64_gb18030(self):
        raw = "第十三章 风雪\n正文内容。".encode("gb18030")
        r = importer.parse_import({"filename": "卷一.txt", "base64": _b64(raw)})
        self.assertEqual(r["chapters"][0]["number"], "第十三章")
        self.assertEqual(r["chapters"][0]["text"], "正文内容。")

    def test_base64_utf8_bom(self):
        raw = "序章\n开场。".encode("utf-8-sig")
        r = importer.parse_import({"filename": "卷一.md", "base64": _b64(raw)})
        self.assertEqual(r["chapters"][0]["number"], "序章")

    def test_base64_utf16_bom(self):
        raw = "第十三章 风雪\n正文。".encode("utf-16")
        r = importer.parse_import({"filename": "卷一.txt", "base64": _b64(raw)})
        self.assertEqual(r["chapters"][0]["number"], "第十三章")
        self.assertEqual(r["chapters"][0]["text"], "正文。")

    def test_base64_utf16le_no_bom(self):
        raw = "第十三章 风雪\n正文。".encode("utf-16-le")
        r = importer.parse_import({"filename": "卷一.txt", "base64": _b64(raw)})
        self.assertEqual(r["chapters"][0]["number"], "第十三章")

    def test_docx(self):
        data = make_docx(["第十三章 风雪", "风雪正文。", "第十四章 归途", "归途正文。"])
        r = importer.parse_import({"filename": "卷一.docx", "base64": _b64(data)})
        self.assertEqual([c["number"] for c in r["chapters"]], ["第十三章", "第十四章"])
        self.assertEqual(r["chapters"][0]["text"], "风雪正文。")

    def test_docx_bomb_rejected(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
            zf.writestr("word/document.xml", b"A" * (2 * 1024 * 1024))
        with self.assertRaises(ApiError) as ctx:
            importer.parse_import({"filename": "炸弹.docx", "base64": _b64(buf.getvalue())})
        self.assertEqual(ctx.exception.status, 413)

    def test_bad_ext(self):
        with self.assertRaises(ApiError) as ctx:
            importer.parse_import({"filename": "a.pdf", "base64": _b64(b"x")})
        self.assertEqual(ctx.exception.status, 415)

    def test_text_and_base64_exclusive(self):
        with self.assertRaises(ApiError):
            importer.parse_import({"filename": "a.txt", "text": "x", "base64": _b64(b"x")})
        with self.assertRaises(ApiError):
            importer.parse_import({"filename": "a.txt"})

    def test_bad_base64(self):
        with self.assertRaises(ApiError) as ctx:
            importer.parse_import({"filename": "a.txt", "base64": "这不是base64!!!"})
        self.assertEqual(ctx.exception.status, 400)


if __name__ == "__main__":
    unittest.main()
