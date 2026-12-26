"""晨报编排与本机离线 HTML。

对外只暴露两个函数：

* ``make_issue(state, date, web_root, *, news=None, changes=None, used=None)``
  从本机状态和明确传入的动态生成一期可 JSON 序列化的晨报对象。
* ``render_issue(issue)``
  把晨报对象排成完整、无脚本、无外部资源的可打印 HTML。

这里不做网络请求，不读取平台页面，也不推断平台标准。平台要求只使用
``state["rules"]`` 里已经标明出处、原句和核对日的记录；动态只使用
调用方明确传入的 ``news`` 与 ``state["notices"]``。
"""
from __future__ import annotations

import datetime as dt
import json
import math
from html import escape
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

__all__ = ["make_issue", "render_issue"]

STAGES = ("构思完善", "改文整合", "平台投稿", "签约", "首章发布", "稳定更新")
DEFAULT_STAGE = STAGES[0]
TIPS_PREFIX = "const tips="
NEWS_WINDOW_DAYS = 7
NEWS_LIMIT = 2
RULE_MONTH_DAYS = 30
RULE_EXPIRY_DAYS = 7

STAGE_HINTS = {
    "构思完善": "先写一句话说清核心冲突，再确认主角今天的行动目标；想不清的先记成问题，不必急着堆设定。",
    "改文整合": "今天只挑一段改过的正文，核对人物称谓、时间线与因果衔接，改完就停。",
    "平台投稿": "对照已核规则整理简介、样章与投稿材料；没核实的要求先留空，不按猜测填写。",
    "签约": "把授权范围、期限、稿酬、改编分成与解约条件逐条记下，有疑问先书面确认再签。",
    "首章发布": "发布前回看首章人物、节奏与已核要求，发布后记录实际时间和链接。",
    "稳定更新": "先盘清可发存稿和已登记更新，再按自己的节奏安排今天能完成的一小段。",
}

STAGE_FOCUS = {
    "构思完善": "先用一句话说清核心冲突，再确认主角今天想做的选择。",
    "改文整合": "今天只挑一段改过的正文，核对人物称谓与因果衔接。",
    "平台投稿": "先对照已核规则整理简介与样章，拿不准的要求留到核对后再补。",
    "签约": "把授权范围、期限、稿酬与解约条件逐条记下，拿不准的先问清。",
    "首章发布": "发布前回看首章的人物与节奏，发布后记下实际时间。",
    "稳定更新": "先盘点可发存稿与已登记更新，再定今天能做到的量。",
}

WEEKDAYS = ("星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日")

_STYLE = """
:root{
  --paper:#f3ead7;
  --paper-light:#fbf7ee;
  --ink:#2f2a24;
  --ink-soft:#5e5548;
  --ink-mute:#8a7d69;
  --green:#264c43;
  --green-2:#3f675d;
  --cinnabar:#a33b2b;
  --line:#d7c9af;
  --line-soft:#e8dfcd;
  --shadow:0 22px 60px rgba(66,49,26,.14);
}
*{box-sizing:border-box}
html{min-height:100%;background:var(--paper)}
body{
  margin:0;
  color:var(--ink);
  font-family:"Songti SC","STSong","SimSun","Noto Serif CJK SC","Source Han Serif SC",serif;
  font-size:16px;
  line-height:1.9;
  letter-spacing:.01em;
  background:
    radial-gradient(circle at 12% 6%,rgba(255,255,255,.75),rgba(255,255,255,0) 38%),
    radial-gradient(circle at 92% 96%,rgba(170,145,101,.16),rgba(170,145,101,0) 44%),
    repeating-linear-gradient(0deg,rgba(107,84,51,.026) 0,rgba(107,84,51,.026) 1px,transparent 1px,transparent 5px),
    var(--paper);
  -webkit-print-color-adjust:exact;
  print-color-adjust:exact;
}
.page{max-width:980px;margin:0 auto;padding:48px 28px 72px}
.sheet{
  position:relative;
  padding:clamp(28px,5vw,64px);
  background:linear-gradient(180deg,rgba(255,253,247,.97),rgba(249,243,231,.97));
  border:1px solid var(--line);
  border-radius:6px;
  box-shadow:var(--shadow);
}
.sheet::before{
  content:"";
  position:absolute;
  inset:12px;
  border:1px solid rgba(38,76,67,.14);
  border-radius:2px;
  pointer-events:none;
}
.sheet::after{
  content:"";
  position:absolute;
  left:50%;
  bottom:0;
  width:9px;
  height:9px;
  background:var(--cinnabar);
  opacity:.75;
  transform:translate(-50%,50%) rotate(45deg);
}
.masthead{
  display:flex;
  align-items:flex-end;
  justify-content:space-between;
  gap:28px;
  padding-bottom:24px;
  border-bottom:3px double var(--green);
}
.brand{display:flex;align-items:center;gap:18px;min-width:0}
.seal{
  flex:0 0 auto;
  display:grid;
  place-items:center;
  width:62px;
  height:62px;
  color:#fff4e2;
  font-size:34px;
  font-weight:700;
  line-height:1;
  background:linear-gradient(145deg,#b24736,#8f2f22);
  border-radius:7px;
  box-shadow:inset 0 0 0 2px rgba(255,240,218,.25),0 8px 18px rgba(137,46,33,.2);
  transform:rotate(-2.5deg);
}
.eyebrow{
  margin:0 0 5px;
  color:var(--green-2);
  font:600 11px/1.5 "Microsoft YaHei","PingFang SC",sans-serif;
  letter-spacing:.24em;
}
h1{
  margin:0;
  color:var(--green);
  font-size:clamp(32px,5.2vw,48px);
  font-weight:700;
  line-height:1.15;
  letter-spacing:.16em;
}
.dateline{
  flex:0 0 auto;
  margin:0;
  text-align:right;
  color:var(--ink-soft);
  font-size:13px;
  line-height:1.8;
  letter-spacing:.03em;
}
.dateline time{
  display:block;
  color:var(--cinnabar);
  font-size:15px;
  font-weight:600;
  letter-spacing:.06em;
}
.dateline .stage-line{display:block}
.overview{
  display:grid;
  grid-template-columns:repeat(3,minmax(0,1fr));
  margin:28px 0 0;
  border:1px solid var(--line);
  background:rgba(255,252,244,.55);
}
.metric{min-width:0;padding:18px 22px 16px;border-right:1px solid var(--line-soft)}
.metric:last-child{border-right:0}
.metric-label{
  margin:0;
  color:var(--green-2);
  font:600 11px/1.5 "Microsoft YaHei","PingFang SC",sans-serif;
  letter-spacing:.18em;
}
.metric-value{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 7px;margin:6px 0 0}
.metric-value strong{
  color:var(--ink);
  font-size:clamp(26px,3.6vw,36px);
  font-weight:600;
  line-height:1.15;
  letter-spacing:.02em;
  font-variant-numeric:tabular-nums;
}
.metric-value small{
  color:var(--ink-mute);
  font:12px/1.4 "Microsoft YaHei","PingFang SC",sans-serif;
}
.metric-note{
  margin:6px 0 0;
  color:var(--ink-mute);
  font:12px/1.6 "Microsoft YaHei","PingFang SC",sans-serif;
}
.meter{height:4px;margin-top:10px;overflow:hidden;border-radius:999px;background:var(--line-soft)}
.meter span{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--green),var(--cinnabar))}
.focus{
  margin:24px 0 0;
  padding:18px 24px;
  color:var(--green);
  font-size:17px;
  line-height:1.85;
  background:linear-gradient(90deg,rgba(38,76,67,.085),rgba(38,76,67,.015));
  border-left:4px solid var(--green);
  border-radius:0 3px 3px 0;
}
.focus-label{
  display:block;
  margin-bottom:5px;
  color:var(--cinnabar);
  font:600 10px/1.4 "Microsoft YaHei","PingFang SC",sans-serif;
  letter-spacing:.24em;
}
.block{margin-top:40px}
.block-title{
  display:flex;
  align-items:baseline;
  gap:12px;
  margin:0 0 16px;
  padding-bottom:10px;
  border-bottom:1px solid var(--line);
}
.block-title .num{
  flex:0 0 auto;
  color:var(--cinnabar);
  font:600 11px/1 "Microsoft YaHei","PingFang SC",sans-serif;
  letter-spacing:.18em;
}
.block-title h2{
  margin:0;
  color:var(--green);
  font-size:22px;
  font-weight:600;
  line-height:1.35;
  letter-spacing:.12em;
}
.block-title .aside{
  margin-left:auto;
  color:var(--ink-mute);
  font:12px/1.5 "Microsoft YaHei","PingFang SC",sans-serif;
  letter-spacing:.02em;
  text-align:right;
}
.tip{
  position:relative;
  padding:22px 26px 22px 34px;
  background:var(--paper-light);
  border:1px solid var(--line-soft);
  border-left:3px solid var(--cinnabar);
  border-radius:2px;
}
.tip::before{
  content:"“";
  position:absolute;
  left:9px;
  top:2px;
  color:rgba(163,59,43,.2);
  font:700 42px/1 Georgia,"Times New Roman",serif;
}
.tip h3{margin:0 0 8px;color:var(--ink);font-size:19px;line-height:1.6;letter-spacing:.06em}
.tip p{margin:0;color:var(--ink-soft)}
.list{list-style:none;margin:0;padding:0}
.task-list li{
  display:flex;
  align-items:flex-start;
  gap:12px;
  margin-top:8px;
  padding:12px 16px;
  color:var(--ink-soft);
  background:rgba(255,252,245,.5);
  border:1px solid var(--line-soft);
  border-radius:2px;
}
.task-list li::before{
  content:"";
  flex:0 0 auto;
  width:10px;
  height:10px;
  margin-top:.62em;
  background:#fffdf7;
  border:1.5px solid var(--green-2);
  border-radius:2px;
}
.alert-list li{
  position:relative;
  margin-top:8px;
  padding:11px 17px 11px 34px;
  color:var(--ink-soft);
  background:linear-gradient(90deg,rgba(163,59,43,.05),rgba(163,59,43,0));
  border-left:2px solid rgba(163,59,43,.4);
}
.alert-list li::before{
  content:"";
  position:absolute;
  left:16px;
  top:1.12em;
  width:6px;
  height:6px;
  border-radius:50%;
  background:var(--cinnabar);
  box-shadow:0 0 0 3px rgba(163,59,43,.12);
}
.change-list li{
  position:relative;
  margin-top:8px;
  padding:11px 17px 11px 34px;
  color:var(--ink-soft);
  background:linear-gradient(90deg,rgba(38,76,67,.055),rgba(38,76,67,0));
  border-left:2px solid rgba(38,76,67,.35);
}
.change-list li::before{
  content:"";
  position:absolute;
  left:16px;
  top:1.12em;
  width:6px;
  height:6px;
  border-radius:50%;
  background:var(--green-2);
}
.empty-note{
  margin:0;
  padding:15px 18px;
  color:var(--ink-mute);
  background:rgba(255,255,255,.35);
  border:1px dashed var(--line);
}
.daygroup{margin-top:20px}
.daygroup:first-child{margin-top:0}
.dayhead{
  display:flex;
  align-items:center;
  gap:12px;
  margin:0 0 12px;
  color:var(--ink-mute);
  font:600 11px/1.5 "Microsoft YaHei","PingFang SC",sans-serif;
  letter-spacing:.18em;
}
.dayhead::after{content:"";flex:1;height:1px;background:var(--line-soft)}
.daylabel{
  display:inline-block;
  padding:2px 9px;
  color:var(--green);
  background:rgba(255,252,244,.6);
  border:1px solid var(--line);
}
.daylabel.today{color:#fff8eb;background:var(--cinnabar);border-color:var(--cinnabar)}
.dispatch{
  margin-top:10px;
  padding:17px 20px 18px;
  background:var(--paper-light);
  border:1px solid var(--line-soft);
  border-left:3px solid var(--green);
  border-radius:2px;
}
.dispatch.today{
  background:linear-gradient(90deg,rgba(163,59,43,.045),rgba(255,252,245,.5) 34%);
  border-left-color:var(--cinnabar);
}
.dispatch-meta{
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:4px 12px;
  color:var(--ink-mute);
  font:12px/1.6 "Microsoft YaHei","PingFang SC",sans-serif;
  letter-spacing:.02em;
}
.dispatch-meta .site{color:var(--green-2);font-weight:600}
.dispatch h3{margin:7px 0 0;font-size:18px;line-height:1.65;font-weight:600}
.dispatch h3 a{color:var(--ink);text-decoration:none;border-bottom:1px solid var(--line)}
.dispatch h3 a:hover{color:var(--cinnabar);border-bottom-color:var(--cinnabar)}
.dispatch-text{margin:8px 0 0;color:var(--ink-soft)}
.link-note{
  margin:7px 0 0;
  color:var(--ink-mute);
  font:12px/1.6 "Microsoft YaHei","PingFang SC",sans-serif;
}
.footer{
  display:flex;
  justify-content:space-between;
  gap:28px;
  margin-top:50px;
  padding-top:20px;
  color:var(--ink-mute);
  font-size:12px;
  line-height:1.85;
  border-top:3px double var(--green);
}
.footer p{margin:0;max-width:72%}
.footer .mark{
  flex:0 0 auto;
  text-align:right;
  color:var(--cinnabar);
  font-size:13px;
  letter-spacing:.14em;
  line-height:1.8;
}
a{color:var(--green);text-underline-offset:3px}
a:hover{color:var(--cinnabar)}
p,li,h1,h2,h3,dd,dt,.dispatch-meta{overflow-wrap:anywhere;word-break:break-word}
.prose,.tip p,.task-list li,.alert-list li,.change-list li,.dispatch-text{white-space:pre-wrap}
@page{size:A4;margin:14mm 13mm}
@media print{
  html,body{background:#fff}
  body{font-size:10.5pt;line-height:1.8;letter-spacing:0}
  .page{max-width:none;padding:0}
  .sheet{padding:22px 24px;border-radius:0;box-shadow:none}
  .sheet::before,.sheet::after{display:none}
  .focus,.tip,.task-list li,.alert-list li,.change-list li,.dispatch,.daygroup{break-inside:avoid}
  .block-title{break-after:avoid}
  .block{margin-top:26px}
  .masthead{padding-bottom:16px}
  .seal{box-shadow:none}
  .metric-value strong{font-size:24pt}
  a{color:var(--ink);text-decoration:none}
}
@media (max-width:720px){
  .page{padding:18px 12px 40px}
  .sheet{padding:26px 20px 34px}
  .sheet::before{inset:7px}
  .masthead{display:block}
  .dateline{margin-top:16px;text-align:left}
  .overview{grid-template-columns:1fr}
  .metric{border-right:0;border-bottom:1px solid var(--line-soft)}
  .metric:last-child{border-bottom:0}
  .block-title{flex-wrap:wrap}
  .block-title .aside{flex-basis:100%;margin-left:0;text-align:left}
  .footer{display:block}
  .footer p{max-width:none}
  .footer .mark{margin-top:12px;text-align:left}
}
""".strip()


# ---------------------------------------------------------------------------
# 基础清洗
# ---------------------------------------------------------------------------


def _as_text(value) -> str:
    if value is None:
        return ""
    return value if isinstance(value, str) else str(value)


def _items(value) -> list:
    if isinstance(value, dict):
        return [value]
    if isinstance(value, str):
        return [value]
    if isinstance(value, (list, tuple)):
        return list(value)
    return []


def _number(value):
    """把 JSON 里常见的数字或数字字符串转成数字；无效值返回 None。"""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        return int(value) if value.is_integer() else value
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        try:
            number = float(text)
        except ValueError:
            return None
        if not math.isfinite(number):
            return None
        return int(number) if number.is_integer() else number
    return None


def _parse_date(value):
    if isinstance(value, dt.datetime):
        return value.date()
    if isinstance(value, dt.date):
        return value
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not text:
        return None
    try:
        return dt.date.fromisoformat(text)
    except ValueError:
        return None


def _escape(value) -> str:
    return escape(_as_text(value), quote=True)


def _safe_url(value) -> str:
    """只保留可核对的 http(s) 链接；拒绝脚本协议、账号密码和控制字符。"""
    if not isinstance(value, str):
        return ""
    text = value.strip()
    if not text:
        return ""
    if "\\" in text or any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in text):
        return ""
    try:
        parts = urlsplit(text)
        if parts.scheme.lower() not in ("http", "https"):
            return ""
        if not parts.hostname:
            return ""
        if parts.username is not None or parts.password is not None:
            return ""
        _ = parts.port  # 端口非法时这里会抛 ValueError
    except ValueError:
        return ""
    return text


def _url_key(url) -> str:
    """去重和排除 used 时使用的稳定来源键：小写主机、去片段、去默认端口。"""
    text = _safe_url(url)
    if not text:
        return ""
    try:
        parts = urlsplit(text)
        scheme = parts.scheme.lower()
        host = (parts.hostname or "").lower()
        port = parts.port
    except ValueError:
        return ""
    if not host:
        return ""
    if ":" in host and not host.startswith("["):
        host = "[" + host + "]"
    default_port = (scheme == "http" and port == 80) or (scheme == "https" and port == 443)
    netloc = host if port is None or default_port else f"{host}:{port}"
    path = parts.path or "/"
    return urlunsplit((scheme, netloc, path, parts.query, ""))


def _site_from_url(url) -> str:
    try:
        return (urlsplit(url).hostname or "").lower()
    except ValueError:
        return ""


def _clean_changes(value) -> list[str]:
    if isinstance(value, str):
        values = [value]
    elif isinstance(value, (list, tuple)):
        values = list(value)
    else:
        values = []
    return [item.strip() for item in values if isinstance(item, str) and item.strip()]


# ---------------------------------------------------------------------------
# tips.js 读取与轮换
# ---------------------------------------------------------------------------


def _load_tips(web_root) -> list[tuple[str, str]]:
    path = Path(web_root) / "tips.js"
    source = path.read_text(encoding="utf-8-sig").strip()
    if not source.startswith(TIPS_PREFIX) or not source.endswith(";"):
        raise ValueError("web/tips.js 需保持 const tips= 开头、分号结尾的严格 JSON 数组")
    body = source[len(TIPS_PREFIX):-1]
    try:
        data = json.loads(body)
    except json.JSONDecodeError as exc:
        raise ValueError("web/tips.js 的 tips 不是严格 JSON 数组") from exc
    if not isinstance(data, list) or not data:
        raise ValueError("web/tips.js 的 tips 需为非空数组")
    tips: list[tuple[str, str]] = []
    for index, item in enumerate(data):
        if (not isinstance(item, list) or len(item) != 2
                or not all(isinstance(part, str) for part in item)):
            raise ValueError(f"web/tips.js 第 {index + 1} 条需为 [标题, 正文] 两个字符串")
        title, text = item
        if not title.strip() or not text.strip():
            raise ValueError(f"web/tips.js 第 {index + 1} 条标题或正文为空")
        tips.append((title, text))
    return tips


def _pick_tip(tips: list[tuple[str, str]], day: dt.date) -> tuple[str, str]:
    # 与 web/desk.js 的 dailyTip 完全一致：
    # tips[Math.floor(Date.parse(day) / 86400000) % tips.length]
    index = (day - dt.date(1970, 1, 1)).days % len(tips)
    return tips[index]


# ---------------------------------------------------------------------------
# 本机内容整理
# ---------------------------------------------------------------------------


def _collect_tasks(state: dict, day: dt.date):
    actionable: list[str] = []
    overdue: list[tuple[str, dt.date]] = []
    for item in _items(state.get("tasks")):
        if not isinstance(item, dict) or item.get("done"):
            continue
        title = _as_text(item.get("title")).strip()
        if not title:
            continue
        raw_date = item.get("date")
        if raw_date is None or (isinstance(raw_date, str) and not raw_date.strip()):
            due = day
        else:
            due = _parse_date(raw_date)
            if due is None:
                # 日期不可识别时仍保留在今日清单，避免把该做的事藏掉。
                due = day
            elif due > day:
                continue
        actionable.append(title)
        if due < day:
            overdue.append((title, due))
    overdue.sort(key=lambda item: item[1])
    return actionable, overdue


def _valid_rule(rule, day: dt.date) -> bool:
    if not isinstance(rule, dict):
        return False
    if rule.get("pending") or not rule.get("checked"):
        return False
    for key in ("site", "name", "quote", "source", "date"):
        if not _as_text(rule.get(key)).strip():
            return False
    if not _safe_url(rule.get("source")):
        return False
    checked = _parse_date(rule.get("date"))
    if checked is None or checked > day:
        return False
    if _as_text(rule.get("from")).strip():
        start = _parse_date(rule.get("from"))
        if start is None or start > day:
            return False
    if _as_text(rule.get("until")).strip():
        until = _parse_date(rule.get("until"))
        if until is None or until < day:
            return False
    return True


def _expired_rule(rule, day: dt.date) -> bool:
    """已核对过、但有效期已经过去的条款；未勾选或待核实的不算。"""
    if not isinstance(rule, dict):
        return False
    if rule.get("pending") or not rule.get("checked"):
        return False
    for key in ("site", "name", "quote", "source", "date"):
        if not _as_text(rule.get(key)).strip():
            return False
    if not _safe_url(rule.get("source")):
        return False
    checked = _parse_date(rule.get("date"))
    if checked is None or checked > day:
        return False
    if _as_text(rule.get("from")).strip():
        start = _parse_date(rule.get("from"))
        if start is None or start > day:
            return False
    until = _parse_date(rule.get("until"))
    return until is not None and until < day


def _collect_rules(state: dict, profile: dict, day: dt.date):
    site = _as_text(profile.get("site")).strip()
    if not site:
        return site, [], 0, [], []
    valid: list[dict] = []
    expired: list[dict] = []
    invalid_count = 0
    for rule in _items(state.get("rules")):
        if not isinstance(rule, dict):
            continue
        if _as_text(rule.get("site")).strip() != site:
            continue
        if _valid_rule(rule, day):
            valid.append(rule)
        elif _expired_rule(rule, day):
            expired.append(rule)
        else:
            invalid_count += 1
    due: list[dict] = []
    for rule in valid:
        checked = _parse_date(rule.get("date"))
        until = _parse_date(rule.get("until")) if _as_text(rule.get("until")).strip() else None
        if ((checked is not None and checked <= day - dt.timedelta(days=RULE_MONTH_DAYS))
                or (until is not None and until <= day + dt.timedelta(days=RULE_EXPIRY_DAYS))):
            due.append(rule)
    return site, valid, invalid_count, due, expired


def _pending_cards(state: dict) -> list[dict]:
    return [
        card for card in _items(state.get("cards"))
        if isinstance(card, dict)
        and _as_text(card.get("status")).strip() == "待复核"
    ]


def _format_names(items: list[dict], limit: int = 3, fallback: str = "未命名") -> str:
    names = []
    for item in items[:limit]:
        name = _as_text(item.get("name")).strip() or fallback
        names.append("「" + name + "」")
    return "".join(names)


def _collect_news(state: dict, day: dt.date, news, used) -> list[dict]:
    used_keys = {_url_key(url) for url in _items(used)}
    used_keys.discard("")
    start = day - dt.timedelta(days=NEWS_WINDOW_DAYS - 1)
    candidates: list[dict] = []

    def add(item):
        if not isinstance(item, dict):
            return
        url = _safe_url(item.get("url"))
        if not url:
            return
        published = _parse_date(item.get("date"))
        if published is None or published > day or published < start:
            return
        key = _url_key(url)
        if not key or key in used_keys:
            return
        title = _as_text(item.get("title")).strip()
        if not title:
            return
        site = _as_text(item.get("site")).strip() or _site_from_url(url)
        candidates.append({
            "title": title,
            "url": url,
            "date": published,
            "text": _as_text(item.get("text")).strip(),
            "site": site,
            "_key": key,
        })

    # 明确传入的动态在前，人工登记的 notices 在后；同日同源时保留先出现的标题。
    for item in _items(news):
        add(item)
    for item in _items(state.get("notices")):
        add(item)

    candidates.sort(key=lambda item: item["date"], reverse=True)
    picked: list[dict] = []
    seen: set[str] = set()
    for item in candidates:
        if item["_key"] in seen:
            continue
        seen.add(item["_key"])
        picked.append({
            "title": item["title"],
            "url": item["url"],
            "date": item["date"].isoformat(),
            "text": item["text"],
            "site": item["site"],
        })
        if len(picked) >= NEWS_LIMIT:
            break
    return picked


def _plain_number(value) -> str:
    return _as_text(value)


# ---------------------------------------------------------------------------
# 公开接口：编排
# ---------------------------------------------------------------------------


def make_issue(state, date, web_root, *, news=None, changes=None, used=None):
    """生成一期晨报对象；返回值可直接 json.dumps。"""
    if isinstance(date, dt.datetime):
        day = date.date()
    elif isinstance(date, dt.date):
        day = date
    else:
        raise TypeError("date 需为 datetime.date")

    if not isinstance(state, dict):
        state = {}

    tips = _load_tips(web_root)
    tip_title, tip_text = _pick_tip(tips, day)

    profile = state.get("profile") if isinstance(state.get("profile"), dict) else {}
    stage_raw = _as_text(profile.get("stage")).strip()
    stage_known = stage_raw in STAGES
    stage = stage_raw if stage_known else DEFAULT_STAGE

    target_number = _number(profile.get("target"))
    target = target_number if target_number is not None and target_number > 0 else None

    days = state.get("days") if isinstance(state.get("days"), dict) else {}
    log = days.get(day.isoformat())
    if log is None:
        log = days.get(day)
    words = _number(log.get("words")) if isinstance(log, dict) else None

    profile_focus = _as_text(profile.get("focus")).strip()

    actionable, overdue = _collect_tasks(state, day)
    site, valid_rules, invalid_rule_count, due_rules, expired_rules = _collect_rules(state, profile, day)
    pending_cards = _pending_cards(state)

    alerts: list[str] = []

    if target is None and words is None:
        alerts.append("尚未设定日目标，今天也还没有写作记录；先写一段，再按实际净增记下即可。")
    elif target is None:
        alerts.append(f"尚未设定日目标；今天已记录 {_plain_number(words)} 字，只作本机参考。")
    elif words is None:
        alerts.append(f"自定目标 {_plain_number(target)} 字；今天还没有记录净增字数，先按实际进度记录，不必把空白当成 0。")
    else:
        remaining = target - words
        if remaining > 0:
            alerts.append(
                f"自定目标 {_plain_number(target)} 字，今天已记录 {_plain_number(words)} 字，"
                f"距目标还差 {_plain_number(remaining)} 字；只按本机记录衡量。"
            )
        else:
            alerts.append(
                f"自定目标 {_plain_number(target)} 字，今天已记录 {_plain_number(words)} 字，"
                "已达到或超过自定目标；只按本机记录衡量。"
            )

    if stage_known:
        alerts.append(f"关卡提示 · 「{stage}」：{STAGE_HINTS[stage]}")
    elif stage_raw:
        alerts.append(f"关卡「{stage_raw}」暂无法识别，今日按「{DEFAULT_STAGE}」提示；可到导演关卡重新选择。")
    else:
        alerts.append(f"尚未选择当前关卡；可先从「{DEFAULT_STAGE}」开始，理清核心冲突后再推进。")

    if overdue:
        name_text = "".join(f"「{title}」" for title, _ in overdue[:3])
        suffix = "等" if len(overdue) > 3 else ""
        alerts.append(
            f"有 {len(overdue)} 项逾期待办：{name_text}{suffix}。"
            "先挑一项能收尾的处理，或把日期改到能完成的当天。"
        )
    elif not actionable:
        alerts.append("今天没有到期或逾期的待办。")

    if not site:
        alerts.append("尚未选定目标平台；选定后再按官方页面核对要求，本机记录不代表平台标准。")
    else:
        if not valid_rules:
            extra = f"（另有 {invalid_rule_count} 条待核实或未启用）" if invalid_rule_count else ""
            alerts.append(
                "目标平台暂无已核规则，更新要求待核对。"
                f"当前平台：{site}{extra}；本机字数不代表平台有效更新。"
            )
        elif due_rules:
            name_text = _format_names(due_rules, fallback="未命名条款")
            suffix = "等" if len(due_rules) > 3 else ""
            alerts.append(
                "平台规则需复查（月检或到期）："
                f"有 {len(due_rules)} 条已核条款已满 {RULE_MONTH_DAYS} 天"
                f"或将在 {RULE_EXPIRY_DAYS} 天内到期（{name_text}{suffix}）。"
                "请查看原文与有效期，未复核前不要把旧要求当作现行标准。"
            )
        if valid_rules and invalid_rule_count:
            alerts.append(
                f"目标平台「{site}」另有 {invalid_rule_count} 条规则记录待核实或未启用；"
                "补全原文、出处和核对日后，再决定是否采用。"
            )
        if expired_rules:
            name_text = _format_names(expired_rules, fallback="未命名条款")
            suffix = "等" if len(expired_rules) > 3 else ""
            alerts.append(
                f"有 {len(expired_rules)} 条已核对过的规则已过期（{name_text}{suffix}）；"
                "请查看官方页面确认是否续用，并更新原文、核对日与有效期，未更新前不要当作现行要求。"
            )

    if pending_cards:
        name_text = _format_names(pending_cards, fallback="未命名设定卡")
        suffix = "等" if len(pending_cards) > 3 else ""
        alerts.append(
            f"有 {len(pending_cards)} 张设定卡处于待复核状态：有设定引用的原稿已更新，"
            f"请复核原句。确认后再引用（{name_text}{suffix}）。"
        )

    alerts.append(
        "本机字数按写作日历的净增记录统计，不等于平台有效字数，也不代表平台审核结论；"
        "平台更新请以实际发布记录和官方页面为准。"
    )

    if pending_cards:
        focus = f"先回看 {len(pending_cards)} 张待复核设定卡的原句，确认后再接着写。"
    elif overdue:
        focus = f"先挑「{overdue[0][0]}」这项逾期待办处理或改期，再开始今天的写作。"
    elif site and not valid_rules and not actionable and not profile_focus:
        focus = f"先核对「{site}」官方页面的现行要求，别把本机记录当作平台标准。"
    elif actionable:
        focus = actionable[0][:64] + ("…" if len(actionable[0])>64 else "")
    elif target is not None and words is None:
        focus = "先写一段能收尾的正文，再按本机口径记下今天的净增字数。"
    elif target is not None and words is not None and words < target:
        focus = (
            f"今天还差 {_plain_number(target - words)} 字到自定目标，"
            "先写一个能收尾的小场景，不必硬撑。"
        )
    elif target is not None and words is not None:
        focus = "今天的自定字数已达成，回头核对一处称谓或伏笔更值。"
    elif profile_focus:
        focus = profile_focus[:64] + ("…" if len(profile_focus)>64 else "")
    elif stage_known:
        focus = STAGE_FOCUS[stage]
    else:
        focus = "从一份散稿开始，挑一段今天想改的文字，慢慢理清笔下的江湖。"

    return {
        "date": day.isoformat(),
        "stage": stage,
        "target": target,
        "words": words,
        "tip": [tip_title, tip_text],
        "tasks": actionable,
        "alerts": alerts,
        "news": _collect_news(state, day, news, used),
        "changes": _clean_changes(changes),
        "focus": focus,
    }


# ---------------------------------------------------------------------------
# 公开接口：离线 HTML
# ---------------------------------------------------------------------------


def _metric_parts(value, missing_label: str) -> tuple[str, str]:
    if value is None or (isinstance(value, str) and not value.strip()):
        return "—", missing_label
    number = _number(value)
    if number is not None:
        return _escape(_plain_number(number)), "字"
    text = _as_text(value).strip()
    if not text:
        return "—", missing_label
    return _escape(text), "数值待核"


def _render_list(values, class_name: str, empty_text: str) -> str:
    if isinstance(values, str):
        values = [values]
    if not isinstance(values, (list, tuple)):
        values = []
    entries = []
    for value in values:
        text = _as_text(value).strip()
        if text:
            entries.append(f"<li>{_escape(text)}</li>")
    if not entries:
        return f'<p class="empty-note">{_escape(empty_text)}</p>'
    return f'<ul class="list {class_name}">' + "".join(entries) + "</ul>"


def _render_dispatch_item(item: dict, is_today: bool) -> str:
    title_raw = _as_text(item.get("title")).strip()
    title = _escape(title_raw) if title_raw else "（未题动态）"
    url = _safe_url(item.get("url"))
    if url:
        title_html = (
            f'<a href="{_escape(url)}" target="_blank" rel="noopener noreferrer">{title}</a>'
        )
        link_note = ""
    else:
        title_html = title
        link_note = (
            '<p class="link-note">来源链接未通过 http/https 安全校验，未生成可点击链接。</p>'
        )

    date_value = _parse_date(item.get("date"))
    date_raw = _as_text(item.get("date")).strip()
    if date_value is not None:
        date_html = f'<time datetime="{_escape(date_value.isoformat())}">{_escape(date_raw or date_value.isoformat())}</time>'
    elif date_raw:
        date_html = f"<time>{_escape(date_raw)}</time>"
    else:
        date_html = "<span>日期未注明</span>"

    site_html = _escape(_as_text(item.get("site")).strip() or "来源站点未注明")
    text_raw = _as_text(item.get("text")).strip()
    text_html = _escape(text_raw) if text_raw else "（未附摘要）"
    css_class = "dispatch today" if is_today else "dispatch"

    return (
        f'<article class="{css_class}">'
        f'<div class="dispatch-meta"><span class="site">{site_html}</span>{date_html}</div>'
        f"<h3>{title_html}</h3>"
        f'<p class="dispatch-text">{text_html}</p>'
        f"{link_note}"
        f"</article>"
    )


def _render_daygroup(label: str, items: list[dict], today: bool) -> str:
    label_class = "daylabel today" if today else "daylabel"
    cards = "".join(_render_dispatch_item(item, today) for item in items)
    return (
        '<div class="daygroup">'
        f'<div class="dayhead"><span class="{label_class}">{_escape(label)}</span>'
        f"<span>{len(items)} 条</span></div>"
        f"{cards}"
        "</div>"
    )


def _render_news(news, day) -> str:
    items = [item for item in _items(news) if isinstance(item, dict)]
    if not items:
        return '<div class="daygroup"><p class="empty-note">最近七日暂无可核对的动态。</p></div>'

    today_items: list[dict] = []
    recent_items: list[dict] = []
    other_items: list[dict] = []
    for item in items:
        published = _parse_date(item.get("date"))
        if day is not None and published == day:
            today_items.append(item)
        elif (day is not None and published is not None
              and day - dt.timedelta(days=NEWS_WINDOW_DAYS - 1) <= published < day):
            recent_items.append(item)
        else:
            other_items.append(item)

    parts = []
    if today_items:
        parts.append(_render_daygroup("今日", today_items, True))
    else:
        parts.append(
            '<div class="daygroup"><div class="dayhead"><span class="daylabel today">今日</span></div>'
            '<p class="empty-note">今天还没有收录新动态。</p></div>'
        )
    if recent_items:
        parts.append(_render_daygroup("最近七日", recent_items, False))
    if other_items:
        parts.append(_render_daygroup("更早或日期待核", other_items, False))
    return "".join(parts)


def _doc_title(date_raw: str) -> str:
    if date_raw:
        return f"栖墨 · {_escape(date_raw)} 晨报"
    return "栖墨 · 写作晨报"


def render_issue(issue):
    """把一期晨报排成完整 HTML；不写文件、不执行脚本、不引用外部资源。"""
    data = issue if isinstance(issue, dict) else {}

    day = _parse_date(data.get("date"))
    date_raw = _as_text(data.get("date")).strip()
    if day is not None:
        date_attr = _escape(day.isoformat())
        date_text = _escape(date_raw or day.isoformat())
        date_label_html = (
            f'<time datetime="{date_attr}">{date_text} · {WEEKDAYS[day.weekday()]}</time>'
        )
    else:
        date_label_html = (
            f'<span class="date">{_escape(date_raw)}</span>' if date_raw else "<span>日期未记</span>"
        )

    stage_raw = _as_text(data.get("stage")).strip()
    stage_html = _escape(stage_raw) if stage_raw else "关卡待选"

    target_main, target_sub = _metric_parts(data.get("target"), "未设定")
    words_main, words_sub = _metric_parts(data.get("words"), "尚未记录")
    target_number = _number(data.get("target"))
    words_number = _number(data.get("words"))
    meter_html = ""
    if target_number is not None and target_number > 0 and words_number is not None:
        try:
            ratio = words_number / target_number
        except (OverflowError, ZeroDivisionError):
            ratio = 1.0 if words_number >= target_number else 0.0
        if not math.isfinite(ratio):
            ratio = 1.0 if words_number >= target_number else 0.0
        if ratio <= 0:
            percent = 0
        elif ratio >= 1:
            percent = 100
        else:
            percent = int(round(ratio * 100))
        meter_html = (
            f'<div class="meter" role="img" aria-label="本机净增占自定目标 {percent}%">'
            f'<span style="width: {percent}%"></span></div>'
        )

    tip_title = "今日一得"
    tip_text = ""
    tip = data.get("tip")
    if isinstance(tip, (list, tuple)) and len(tip) >= 2:
        tip_title = _as_text(tip[0]).strip() or "今日一得"
        tip_text = _as_text(tip[1]).strip()
    elif isinstance(tip, str):
        tip_text = tip.strip()
    if tip_text:
        tip_html = (
            '<article class="tip prose">'
            f"<h3>{_escape(tip_title)}</h3>"
            f"<p>{_escape(tip_text)}</p>"
            "</article>"
        )
    else:
        tip_html = '<p class="empty-note">今日提示暂缺。</p>'

    focus_raw = _as_text(data.get("focus")).strip()
    focus_html = _escape(focus_raw) if focus_raw else "暂无今日建议。"

    tasks_html = _render_list(
        data.get("tasks"), "task-list", "今天没有到期或逾期的待办。"
    )
    alerts_html = _render_list(
        data.get("alerts"), "alert-list", "眼下没有额外提醒。"
    )
    news_html = _render_news(data.get("news"), day)
    changes_html = _render_list(
        data.get("changes"), "change-list", "没有收到平台变化记录。"
    )

    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="generator" content="栖墨 · 写作晨报">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>{_doc_title(date_raw)}</title>
<style>{_STYLE}</style>
</head>
<body>
<div class="page">
<main class="sheet">
<header class="masthead">
<div class="brand">
<span class="seal" aria-hidden="true">栖</span>
<div>
<p class="eyebrow">栖墨 · 写作晨报</p>
<h1>晨间手札</h1>
</div>
</div>
<p class="dateline">{date_label_html}<span class="stage-line">当前关卡 · {stage_html}</span></p>
</header>

<div class="overview" role="group" aria-label="今日概览">
<div class="metric">
<p class="metric-label">今日目标</p>
<p class="metric-value"><strong>{target_main}</strong><small>{target_sub}</small></p>
<p class="metric-note">自定日目标，不是平台标准</p>
{meter_html}
</div>
<div class="metric">
<p class="metric-label">今日已记</p>
<p class="metric-value"><strong>{words_main}</strong><small>{words_sub}</small></p>
<p class="metric-note">写作日历净增 · 不等于平台有效字数</p>
</div>
<div class="metric">
<p class="metric-label">当前关卡</p>
<p class="metric-value"><strong>{stage_html}</strong></p>
<p class="metric-note">按自己的节奏推进</p>
</div>
</div>

<p class="focus"><span class="focus-label">今日一句</span>{focus_html}</p>

<section class="block">
<div class="block-title"><span class="num">壹</span><h2>今日一得</h2><span class="aside">每天一则 · 按日期轮换</span></div>
{tip_html}
</section>

<section class="block">
<div class="block-title"><span class="num">贰</span><h2>今日待办</h2><span class="aside">只列到期、逾期与未定日期</span></div>
{tasks_html}
</section>

<section class="block">
<div class="block-title"><span class="num">叁</span><h2>提醒与核对</h2><span class="aside">只提醒，不代替平台审核</span></div>
{alerts_html}
</section>

<section class="block">
<div class="block-title"><span class="num">肆</span><h2>今日与最近七日</h2><span class="aside">只录已收录、带来源的动态</span></div>
{news_html}
</section>

<section class="block">
<div class="block-title"><span class="num">伍</span><h2>平台变化</h2><span class="aside">只录收到的变化，不补写标准</span></div>
{changes_html}
</section>

<footer class="footer">
<p>栖墨 · 本机生成，不联网、不运行脚本；只使用本机记录与已收录动态。<br>本机字数按写作日历的净增记录统计，不等于平台有效字数，也不代表平台审核结论；平台要求以官方页面与已核原文为准。</p>
<p class="mark">一日一页<br>慢慢写</p>
</footer>
</main>
</div>
</body>
</html>"""
