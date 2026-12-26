"""晨报编排与本机离线 HTML 的回归测试。

覆盖：空状态、目标与平台口径、待办与逾期、动态合并去重与七日窗口、
规则月检/到期、待复核设定卡、恶意内容转义、链接过滤、日期轮换。
"""
import datetime as dt
import json
import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from writerapp.morning import make_issue, render_issue

WEB_ROOT = Path(__file__).resolve().parent.parent / "web"
DAY = dt.date(2026, 12, 21)
ISSUE_KEYS = {
    "date", "stage", "target", "words", "tip", "tasks",
    "alerts", "news", "changes", "focus",
}


class MorningTest(unittest.TestCase):
    # ---------- 小工具 ----------

    def issue(self, state=None, *, news=None, changes=None, used=None, day=DAY):
        return make_issue(state or {}, day, WEB_ROOT, news=news, changes=changes, used=used)

    def post(self, title, offset, url=None, site="示例站"):
        return {
            "title": title,
            "url": url or f"https://example.com/news/{offset}",
            "date": (DAY + dt.timedelta(days=offset)).isoformat(),
            "text": "来源摘要",
            "site": site,
        }

    def rule(self, name, checked_date, until=None, **overrides):
        item = {
            "site": "起点女生网",
            "name": name,
            "quote": "官方原文示例",
            "source": "https://example.com/rules",
            "date": checked_date.isoformat(),
            "from": "",
            "until": until.isoformat() if until is not None else "",
            "checked": True,
            "pending": False,
        }
        item.update(overrides)
        return item

    # ---------- tips.js 格式与轮换 ----------

    def test_tips_file_is_strict_json_and_has_enough_unique_items(self):
        source = (WEB_ROOT / "tips.js").read_text(encoding="utf-8-sig").strip()
        self.assertTrue(source.startswith("const tips="))
        self.assertTrue(source.endswith(";"))
        tips = json.loads(source[len("const tips="):-1])
        self.assertIsInstance(tips, list)
        self.assertGreaterEqual(len(tips), 45)
        self.assertEqual(len(tips), len({title for title, _ in tips}))
        self.assertEqual(len(tips), len({text for _, text in tips}))
        for title, text in tips:
            self.assertIsInstance(title, str)
            self.assertIsInstance(text, str)
            self.assertTrue(title.strip())
            self.assertTrue(text.strip())
            self.assertNotIn("<script", text.lower())

    def test_rotation_matches_desk_js_and_uses_tips_in_file(self):
        desk = (WEB_ROOT / "desk.js").read_text(encoding="utf-8-sig")
        self.assertRegex(desk, r"Date\.parse\(day\)\s*/\s*86400000")
        source = (WEB_ROOT / "tips.js").read_text(encoding="utf-8-sig").strip()
        tips = json.loads(source[len("const tips="):-1])
        self.assertGreater(len(tips), 1)

        for day in (dt.date(1970, 1, 1), dt.date(2024, 2, 29), DAY):
            expected = tips[((day - dt.date(1970, 1, 1)).days) % len(tips)]
            self.assertEqual(self.issue(day=day)["tip"], expected)

        first = self.issue(day=DAY)["tip"]
        second = self.issue(day=DAY + dt.timedelta(days=1))["tip"]
        self.assertNotEqual(first, second)

    # ---------- 空状态与安全序列化 ----------

    def test_empty_state_is_gentle_and_json_serializable(self):
        issue = self.issue({})
        self.assertEqual(set(issue), ISSUE_KEYS)
        self.assertEqual(issue["date"], DAY.isoformat())
        self.assertEqual(issue["stage"], "构思完善")
        self.assertIsNone(issue["target"])
        self.assertIsNone(issue["words"])
        self.assertEqual(issue["tasks"], [])
        self.assertEqual(issue["news"], [])
        self.assertEqual(issue["changes"], [])
        self.assertIsInstance(issue["tip"], list)
        self.assertEqual(len(issue["tip"]), 2)
        self.assertTrue(issue["focus"])

        joined = "\n".join(issue["alerts"])
        self.assertIn("尚未设定日目标", joined)
        self.assertIn("尚未选择当前关卡", joined)
        self.assertIn("今天没有到期或逾期的待办", joined)
        self.assertIn("尚未选定目标平台", joined)
        self.assertIn("本机字数", joined)
        self.assertIn("不等于平台有效字数", joined)
        json.dumps(issue, ensure_ascii=False)

    def test_unknown_stage_falls_back_and_mentions_the_input(self):
        issue = self.issue({"profile": {"stage": "不存在的关卡"}})
        self.assertEqual(issue["stage"], "构思完善")
        self.assertTrue(any("暂无法识别" in alert and "不存在的关卡" in alert for alert in issue["alerts"]))

    # ---------- 目标、平台与本机/平台口径 ----------

    def test_target_and_words_are_local_and_never_claimed_as_platform_data(self):
        state = {
            "profile": {"stage": "改文整合", "target": "2000", "site": "起点女生网"},
            "days": {DAY.isoformat(): {"words": "1500"}},
        }
        issue = self.issue(state)
        self.assertEqual(issue["stage"], "改文整合")
        self.assertEqual(issue["target"], 2000)
        self.assertEqual(issue["words"], 1500)
        self.assertIsInstance(issue["target"], int)
        joined = "\n".join(issue["alerts"])
        self.assertIn("距目标还差 500 字", joined)
        self.assertIn("本机字数", joined)
        self.assertIn("不等于平台有效字数", joined)
        self.assertIn("暂无已核规则", joined)
        self.assertTrue(issue["focus"])

    def test_missing_days_entry_is_null_not_zero(self):
        state = {
            "profile": {"target": 2000},
            "days": {(DAY - dt.timedelta(days=1)).isoformat(): {"words": 1800}},
        }
        issue = self.issue(state)
        self.assertIsNone(issue["words"])
        self.assertIn("今天还没有记录净增字数", "\n".join(issue["alerts"]))

    # ---------- 待办与逾期 ----------

    def test_tasks_include_due_and_overdue_but_not_future_or_done(self):
        state = {
            "tasks": [
                {"title": "今日任务", "date": DAY.isoformat(), "done": False},
                {"title": "逾期待办", "date": (DAY - dt.timedelta(days=2)).isoformat(), "done": False},
                {"title": "无日期任务", "done": False},
                {"title": "未来任务", "date": (DAY + dt.timedelta(days=1)).isoformat(), "done": False},
                {"title": "已完成任务", "date": (DAY - dt.timedelta(days=1)).isoformat(), "done": True},
                {"title": "", "date": DAY.isoformat(), "done": False},
            ]
        }
        issue = self.issue(state)
        self.assertEqual(issue["tasks"], ["今日任务", "逾期待办", "无日期任务"])
        joined = "\n".join(issue["alerts"])
        self.assertIn("有 1 项逾期待办", joined)
        self.assertIn("逾期待办", joined)
        self.assertIn("先挑「逾期待办」", issue["focus"])
        dumped = json.dumps(issue, ensure_ascii=False)
        self.assertNotIn("未来任务", dumped)
        self.assertNotIn("已完成任务", dumped)

    # ---------- 动态：窗口、来源、去重、used、限量 ----------

    def test_news_window_and_link_safety_filter_future_old_and_bad_sources(self):
        candidates = [
            self.post("今天", 0),
            self.post("六天前", -6),
            self.post("七天前", -7),
            self.post("明天", 1),
            self.post("脚本协议", 0, "javascript:alert(1)"),
            self.post("凭据链接", 0, "https://user:pass@example.com/a"),
            self.post("反斜杠", 0, "https://example.com\\@evil.test/a"),
            self.post("坏端口", 0, "https://example.com:notaport/a"),
        ]
        issue = self.issue({}, news=candidates)
        self.assertEqual([item["title"] for item in issue["news"]], ["今天", "六天前"])
        for item in issue["news"]:
            self.assertEqual(set(item), {"title", "url", "date", "text", "site"})

    def test_http_source_is_allowed_and_used_is_excluded(self):
        allowed = self.post("旧闻", -1, "http://example.com/http-source")
        self.assertEqual([item["title"] for item in self.issue({}, news=[allowed])["news"]], ["旧闻"])

        blocked = self.post("已推送", 0, "https://example.com/pushed#from-today")
        issue = self.issue({}, news=[blocked], used=["https://example.com/pushed"])
        self.assertEqual(issue["news"], [])

    def test_news_merges_notices_dedupes_by_source_and_keeps_newest_two(self):
        url_a = "https://example.com/a?from=feed"
        url_b = "https://example.com/b"
        url_c = "https://example.com/c"
        news = [
            {"title": "外部A", "url": url_a, "date": DAY.isoformat(), "text": "外部摘要", "site": "外部站"},
            {"title": "外部B", "url": url_b + "#first", "date": (DAY - dt.timedelta(days=1)).isoformat(),
             "text": "B摘要", "site": "外部站"},
            {"title": "已推送C", "url": url_c, "date": DAY.isoformat(), "text": "C摘要", "site": "外部站"},
        ]
        state = {
            "notices": [
                {"title": "人工A", "url": url_a + "#notice", "date": DAY.isoformat(), "text": "人工摘要"},
                {"title": "人工D", "url": "https://example.com/d",
                 "date": (DAY - dt.timedelta(days=2)).isoformat(), "text": "人工摘要"},
            ]
        }
        used = [url_b + "#pushed", url_c]
        issue = self.issue(state, news=news, used=used)
        self.assertEqual(len(issue["news"]), 2)
        self.assertEqual([item["title"] for item in issue["news"]], ["外部A", "人工D"])
        self.assertEqual(issue["news"][1]["site"], "example.com")
        self.assertNotIn("人工A", json.dumps(issue["news"], ensure_ascii=False))
        self.assertNotIn("已推送C", json.dumps(issue["news"], ensure_ascii=False))

    # ---------- 平台规则：月检、临期、过期、缺资料 ----------

    def test_rules_due_for_monthly_check_or_expiring_soon(self):
        state = {
            "profile": {"site": "起点女生网"},
            "rules": [
                self.rule("月检条款", DAY - dt.timedelta(days=30)),
                self.rule("临期条款", DAY - dt.timedelta(days=1), until=DAY + dt.timedelta(days=7)),
                self.rule("刚核对条款", DAY - dt.timedelta(days=1), until=DAY + dt.timedelta(days=60)),
                self.rule("待核实条款", DAY, checked=False, pending=True),
                self.rule("别的站点", DAY, site="晋江文学城"),
            ],
        }
        issue = self.issue(state)
        joined = "\n".join(issue["alerts"])
        self.assertIn("平台规则需复查", joined)
        self.assertIn("月检", joined)
        self.assertIn("到期", joined)
        self.assertIn("有 2 条已核条款", joined)
        self.assertIn("月检条款", joined)
        self.assertIn("临期条款", joined)
        self.assertNotIn("刚核对条款", joined)
        self.assertNotIn("别的站点", joined)
        self.assertIn("另有 1 条规则记录待核实或未启用", joined)

    def test_expired_rules_are_named_and_no_standard_is_invented(self):
        state = {
            "profile": {"site": "起点女生网"},
            "rules": [self.rule("过期条款", DAY - dt.timedelta(days=5), until=DAY - dt.timedelta(days=1))],
        }
        issue = self.issue(state)
        joined = "\n".join(issue["alerts"])
        self.assertIn("暂无已核规则", joined)
        self.assertIn("已过期", joined)
        self.assertIn("过期条款", joined)
        self.assertNotIn("3000", joined)
        self.assertNotIn("日更", joined)

    # ---------- 设定卡与平台变化 ----------

    def test_pending_card_alerts_and_changes_are_preserved(self):
        state = {
            "cards": [
                {"status": "待复核", "name": "沈微"},
                {"status": "已确认", "name": "谢临"},
            ]
        }
        changes = ["平台甲更新了作者福利页面", "平台乙调整了活动说明"]
        issue = self.issue(state, changes=changes)
        joined = "\n".join(issue["alerts"])
        self.assertIn("1 张设定卡处于待复核状态", joined)
        self.assertIn("沈微", joined)
        self.assertNotIn("谢临", joined)
        self.assertIn("回看", issue["focus"])
        self.assertEqual(issue["changes"], changes)

    # ---------- HTML：离线、转义、链接过滤、打印、日期层次 ----------

    def test_render_issue_is_offline_printable_and_groups_today_and_recent(self):
        news = [
            {"title": "今日动态", "url": "https://example.com/today", "date": DAY.isoformat(),
             "text": "今日摘要", "site": "示例站"},
            {"title": "前三日动态", "url": "http://example.com/old",
             "date": (DAY - dt.timedelta(days=3)).isoformat(), "text": "旧摘要", "site": "示例站"},
        ]
        issue = self.issue({"profile": {"stage": "构思完善"}}, news=news)
        html = render_issue(issue)
        lower = html.lower()
        self.assertTrue(html.startswith("<!doctype html>"))
        self.assertIn('lang="zh-CN"', html)
        self.assertIn("今日与最近七日", html)
        self.assertIn('class="dispatch today"', html)
        self.assertIn("今日动态", html)
        self.assertIn("前三日动态", html)
        self.assertIn('href="https://example.com/today"', html)
        self.assertIn('href="http://example.com/old"', html)
        self.assertIn("@media print", html)
        self.assertIn("@page", html)
        self.assertNotIn("<script", lower)
        self.assertNotIn("<link", lower)
        self.assertNotIn("@import", lower)

    def test_render_empty_issue_keeps_missing_values_explicit(self):
        html = render_issue(self.issue({}))
        self.assertIn("尚未记录", html)
        self.assertIn("—", html)
        self.assertIn("最近七日暂无可核对的动态", html)
        self.assertIn("今天没有到期或逾期的待办", html)
        self.assertIn("没有收到平台变化记录", html)
        self.assertIn("不等于平台有效字数", html)
        self.assertIn("本机生成，不联网、不运行脚本", html)

    def test_all_dynamic_content_is_escaped_and_only_safe_links_are_emitted(self):
        evil = '<script>alert("x")</script>'
        evil_tag = "<img src=x onerror=alert(1)>"
        issue = {
            "date": DAY.isoformat(),
            "stage": evil,
            "target": None,
            "words": None,
            "tip": [evil, evil_tag],
            "tasks": [evil, "很长的任务" * 30],
            "alerts": [evil_tag],
            "news": [
                {"title": evil, "url": "javascript:alert(1)", "date": DAY.isoformat(),
                 "text": evil_tag, "site": evil},
                {"title": "安全链接", "url": 'https://example.com/a?q="onmouseover="alert(1)',
                 "date": DAY.isoformat(), "text": "正文", "site": "来源"},
            ],
            "changes": [evil],
            "focus": evil,
        }
        html = render_issue(issue)
        lower = html.lower()
        self.assertNotIn("<script", lower)
        self.assertNotIn("<img", lower)
        self.assertNotIn("<iframe", lower)
        self.assertNotIn("javascript:", lower)
        self.assertNotIn("<link", lower)
        self.assertNotIn("@import", lower)
        self.assertIn("&lt;script&gt;", html)
        self.assertIn("&lt;img src=x onerror=alert(1)&gt;", html)
        self.assertIn('href="https://example.com/a?q=&quot;onmouseover=&quot;alert(1)"', html)
        self.assertNotIn('onmouseover="alert', html)
        self.assertIn("overflow-wrap:anywhere", html)
        self.assertIn("white-space:pre-wrap", html)


if __name__ == "__main__":
    unittest.main()
