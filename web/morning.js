/* 晨报与周报。只读取本机 morning 接口；示例模式仍是 assistant.js 留下的旧页面。 */
(function () {
  'use strict';

  const legacyBrief = pages.brief;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const SUBTITLE = '按时生成的晨报会留档，今天这份是随书稿更新的实时预览。';

  let viewData = null;
  let loading = false;
  let loadError = '';
  let loadSeq = 0;
  let generating = false;

  /* ---------- 小工具：只收固定字段，所有输出在拼接前再转义 ---------- */
  function asText(value) {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
  }

  function trimmed(value) {
    return asText(value).trim();
  }

  function asNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (!text) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }

  function isDate(value) {
    if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
    const y = Number(value.slice(0, 4));
    const m = Number(value.slice(5, 7));
    const d = Number(value.slice(8, 10));
    const date = new Date(y, m - 1, d, 12);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
  }

  function isClock(value) {
    return typeof value === 'string' && CLOCK_RE.test(value);
  }

  function safeHttpUrl(value) {
    const raw = trimmed(value);
    if (!/^https?:\/\//i.test(raw)) return '';
    try {
      const url = new URL(raw);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
    } catch {
      return '';
    }
  }

  function fileHref(date) {
    return isDate(date) ? '/api/morning/file?date=' + encodeURIComponent(date) : '';
  }

  function browserAlertsOn() {
    try {
      return window.localStorage.getItem('qimoAlerts') === 'yes';
    } catch {
      return false;
    }
  }

  function disableBrowserAlerts() {
    try {
      window.localStorage.setItem('qimoAlerts', 'no');
    } catch { /* 无本地存储时不影响晨报本身 */ }
  }

  function friendlyError(error) {
    const message = error && error.message ? String(error.message) : '';
    if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
      return '本机服务未连接，请重新启动栖墨后再试。';
    }
    return message || '晨报读取失败，请稍后重试。';
  }

  function dateLong(day) {
    if (!isDate(day)) return '日期未提供';
    try {
      return new Date(day + 'T12:00:00').toLocaleDateString('zh-CN', {
        year: 'numeric', month: 'long', day: 'numeric', weekday: 'long'
      });
    } catch {
      return day;
    }
  }

  function weekdayShort(day) {
    try {
      return new Date(day + 'T12:00:00').toLocaleDateString('zh-CN', { weekday: 'short' });
    } catch {
      return '';
    }
  }

  function heading(icon, label) {
    return ic(icon, 18) + '<span>' + esc(label) + '</span>';
  }

  function emptyBlock(icon, title, text, actions) {
    return '<div class="morn-empty">' +
      '<span class="morn-empty-icon">' + ic(icon, 20) + '</span>' +
      '<div class="grow"><b>' + esc(title) + '</b><p>' + esc(text) + '</p>' +
      (actions ? '<div class="morn-empty-actions">' + actions + '</div>' : '') +
      '</div></div>';
  }

  /* ---------- 接口数据：空值保持空，不把“未记录”补成 0 ---------- */
  function textList(value) {
    if (!Array.isArray(value)) return [];
    return value.map(trimmed).filter(Boolean);
  }

  function normalizeNews(value) {
    if (!Array.isArray(value)) return [];
    return value.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const title = trimmed(item.title);
      const text = trimmed(item.text);
      if (!title && !text) return null;
      return {
        title: title,
        url: trimmed(item.url),
        date: trimmed(item.date),
        text: text,
        site: trimmed(item.site)
      };
    }).filter(Boolean);
  }

  function normalizeIssue(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const tip = Array.isArray(raw.tip) ? [trimmed(raw.tip[0]), trimmed(raw.tip[1])] : ['', ''];
    return {
      date: isDate(raw.date) ? raw.date : '',
      stage: trimmed(raw.stage),
      target: asNumber(raw.target),
      words: asNumber(raw.words),
      tip: tip,
      tasks: textList(raw.tasks),
      alerts: textList(raw.alerts),
      news: normalizeNews(raw.news),
      changes: textList(raw.changes),
      focus: trimmed(raw.focus)
    };
  }

  function normalizeArchive(value) {
    if (!Array.isArray(value)) return [];
    return value.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !isDate(item.date)) return null;
      return { date: item.date, title: trimmed(item.title), time: trimmed(item.time) };
    }).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
  }

  function normalizeMorning(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw Error('本机服务返回的晨报格式不正确，请重新读取。');
    }
    const archive = normalizeArchive(raw.archive);
    return {
      issue: normalizeIssue(raw.issue),
      generated: raw.generated === true || archive.some(item => item.date === today()),
      archive: archive,
      ready: raw.ready === true,
      clock: isClock(raw.clock) ? raw.clock : '07:30',
      autoStart: raw.autoStart === true,
      canStart: raw.canStart === true,
      native: raw.native === true,
      delivered: raw.delivered === true,
      error: trimmed(raw.error)
    };
  }

  /* ---------- 读取与绘制 ---------- */
  function paint() {
    if (preview || route !== 'brief') return;
    const root = document.getElementById('morn-root');
    if (!root) return;
    root.innerHTML = morningHtml();
  }

  async function loadMorning() {
    if (preview) return;
    const token = ++loadSeq;
    loading = true;
    loadError = '';
    paint();
    try {
      const raw = await api('morning');
      if (token !== loadSeq || preview) return;
      viewData = normalizeMorning(raw);
      loadError = '';
      loading = false;
      keepOneReminderChannel();
    } catch (error) {
      if (token !== loadSeq || preview) return;
      loading = false;
      loadError = friendlyError(error);
    }
    paint();
  }

  function keepOneReminderChannel() {
    if (!viewData || !viewData.native || !browserAlertsOn()) return;
    disableBrowserAlerts();
    notify('Windows 系统通知已开启，浏览器提醒已自动停用，避免两处重复。');
  }

  function headerActions() {
    const generatedToday = !!(viewData && viewData.generated);
    const label = generating ? '正在整理今天的晨报…' : (generatedToday ? '重新生成今日晨报' : '生成今日晨报');
    return btn('mornSettings', '提醒与设置', 'Settings', 'ghost tiny') +
      btn('mornGenerate', label, 'RefreshCw', generatedToday ? 'tiny' : 'tiny primary', '', generating ? 'disabled' : '');
  }

  function bannerHtml() {
    const out = [];
    if (loadError && viewData) {
      out.push('<div class="morn-banner is-error" role="alert">' + ic('CircleAlert', 16) +
        '<div class="grow">' + esc(loadError) + ' 下面暂时是上次读取到的内容。</div>' +
        btn('mornRetry', '重新读取', 'RefreshCw', 'tiny') + '</div>');
    }
    if (viewData && viewData.error) {
      out.push('<div class="morn-banner is-error" role="alert">' + ic('CircleAlert', 16) +
        '<div class="grow">' + esc(viewData.error) + '</div></div>');
    }
    if (viewData && !viewData.ready) {
      out.push('<div class="morn-banner is-hint">' + ic('Clock', 16) +
        '<div class="grow">定时服务当前还没有就绪，仍可手动生成今天的晨报。</div></div>');
    }
    if (loading && viewData) {
      out.push('<div class="morn-banner is-refresh" role="status">' + ic('RefreshCw', 16) +
        '<div class="grow">正在刷新今天的晨报…</div></div>');
    }
    return out.join('');
  }

  function loadingStateHtml() {
    return '<section class="card morn-state" aria-live="polite"><div class="morn-state-inner">' +
      '<span class="morn-spinner" aria-hidden="true">' + ic('RefreshCw', 26) + '</span>' +
      '<h2>正在读取晨报</h2><p>正在从这台电脑读取今天的晨报，请稍候。</p></div></section>';
  }

  function errorStateHtml() {
    return '<section class="card morn-state" role="alert"><div class="morn-state-inner">' +
      '<span class="morn-state-icon">' + ic('CircleAlert', 26) + '</span>' +
      '<h2>晨报没有读取成功</h2><p>' + esc(loadError) + '</p>' +
      '<p class="small">请确认已经通过栖墨启动本机服务，而不是直接打开网页文件。</p>' +
      '<div class="morn-state-actions">' + btn('mornRetry', '重新读取', 'RefreshCw', 'primary') +
      btn('mornGo', '回到今日工作台', 'House', '', 'home') + '</div></div></section>';
  }

  function morningHtml() {
    if (!viewData) {
      if (loadError) {
        return pageHead('晨报与周报', SUBTITLE) + errorStateHtml();
      }
      return pageHead('晨报与周报', SUBTITLE) + loadingStateHtml();
    }
    const issue = viewData.issue;
    return pageHead('晨报与周报', SUBTITLE, headerActions()) + bannerHtml() +
      (issue ? heroHtml(issue) : heroEmptyHtml()) + layoutHtml(issue);
  }

  /* ---------- 首屏：先看今天，再看其他 ---------- */
  function heroHtml(issue) {
    const day = isDate(issue.date) ? issue.date : today();
    const hasTarget = issue.target !== null;
    const hasWords = issue.words !== null;
    let nextStep = issue.tasks.find(t=>!t.startsWith((issue.focus||'').replace(/…$/,'')))||'';
    if(!nextStep&&hasTarget&&hasWords&&issue.target>issue.words)nextStep='今天还差 '+num(issue.target-issue.words)+' 字，写完后记下实际进度。';
    if (!nextStep && issue.changes.length) nextStep = '先核对平台待核变化，再决定今天怎样安排。';
    if (!nextStep) nextStep = '在今日工作台勾选完成的事项，或为明天留下一条待办。';

    return '<section class="morn-hero" aria-labelledby="morn-focus-title"><div class="morn-hero-inner">' +
      '<div class="morn-hero-copy">' +
      '<div class="morn-kicker">' + ic('Sunrise', 16) +
      '<span>今日晨报 · ' + esc(dateLong(day)) + '</span>' +
      (issue.stage ? tag(issue.stage, 'rose') : '') +
      '<span class="morn-live-tag">实时预览</span></div>' +
      '<div class="morn-focus-label">今天的重点</div>' +
      '<h2 id="morn-focus-title">' + esc(issue.focus || '今天还没有写下明确的重点') + '</h2>' +
      '<div class="morn-next"><span class="morn-next-label">下一步</span>' +
      '<p class="morn-next-text">' + esc(nextStep) + '</p></div>' +
      '<div class="morn-actions">' + btn('mornGo', '去今日工作台', 'House', 'primary', 'home') +
      btn('mornProgress', '记录进度', 'PenLine', '', today()) + '</div>' +
      '</div>' +
      '<div class="morn-hero-side" aria-label="今日摘要">' +
      '<div class="morn-stat"><span>今日计划</span><b>' + (hasTarget ? num(issue.target) + ' 字' : '未设定') + '</b></div>' +
      '<div class="morn-stat"><span>今日已记</span><b>' + (hasWords ? num(issue.words) + ' 字' : '未记录') + '</b></div>' +
      '<div class="morn-stat"><span>本期待办</span><b>' + issue.tasks.length + ' 项</b></div>' +
      '</div></div></section>';
  }

  function heroEmptyHtml() {
    return '<section class="morn-hero is-empty" aria-labelledby="morn-focus-title"><div class="morn-hero-inner">' +
      '<div class="morn-hero-copy">' +
      '<div class="morn-kicker">' + ic('Sunrise', 16) +
      '<span>今日晨报 · ' + esc(dateLong(today())) + '</span><span class="morn-live-tag">等待生成</span></div>' +
      '<div class="morn-focus-label">今天的重点</div>' +
      '<h2 id="morn-focus-title">今天还没有生成晨报</h2>' +
      '<p class="morn-next-text">点一下生成，栖墨会按这台电脑上的书稿、写作记录和已核资料，整理今天最值得先看的事。资料不足的地方会留空，不补写平台标准。</p>' +
      '<div class="morn-actions">' + btn('mornGenerate', generating ? '正在整理今天的晨报…' : '生成今日晨报', 'RefreshCw', 'primary', '', generating ? 'disabled' : '') +
      btn('mornGo', '去今日工作台', 'House', '', 'home') + '</div>' +
      '</div></div></section>';
  }

  function layoutHtml(issue) {
    const primary = issue
      ? [goalCard(issue), tasksCard(issue), alertsCard(issue), changesCard(issue)].join('')
      : noIssueCard();
    const side = [tipCard(issue), weekCard(), newsCard(issue), ledgerCard(), archiveCard()].join('');
    return '<div class="morn-layout"><div class="morn-primary stack">' + primary +
      '</div><aside class="morn-side stack" aria-label="晨报辅助信息">' + side + '</aside></div>';
  }

  function noIssueCard() {
    return '<section class="card morn-card">' +
      emptyBlock('Newspaper', '今天还没有可展示的晨报条目', '生成晨报后，这里会显示今天的写作目标、待办、风险提醒和平台待核变化。没有资料的部分会保持空缺。') +
      '</section>';
  }

  /* ---------- 今日内容 ---------- */
  function goalCard(issue) {
    const hasTarget = issue.target !== null;
    const hasWords = issue.words !== null;
    let body = '<div class="morn-goal-grid">' +
      '<div class="morn-goal-cell"><span>今日计划</span><b>' + (hasTarget ? num(issue.target) + ' 字' : '未设定') + '</b></div>' +
      '<div class="morn-goal-cell"><span>今日已记</span><b>' + (hasWords ? num(issue.words) + ' 字' : '未记录') + '</b></div>' +
      '</div>';

    if (hasTarget && hasWords) {
      const pct = issue.target > 0
        ? Math.min(100, Math.max(0, Math.round(issue.words / issue.target * 100)))
        : 0;
      const over = issue.target > 0 && issue.words >= issue.target;
      let note = '';
      if (issue.target > 0) note = over ? '今天的计划字数已经达到。' : '距离今天的计划还差 ' + num(issue.target - issue.words) + ' 字。';
      else note = '还没有设定大于 0 的日目标。';
      body += '<div class="morn-progress-row"><div class="morn-progress" role="img" aria-label="' +
        esc('今日写作目标进度 ' + pct + '%') + '"><i style="width:' + pct + '%"></i></div><b>' + pct + '%</b></div>' +
        '<p class="morn-progress-note">' + esc(note) + '</p>';
    } else if (hasWords && !hasTarget) {
      body += '<p class="morn-progress-note">今天已经记录了字数，但还没有设定日目标。</p>';
    } else if (!hasWords && hasTarget) {
      body += '<p class="morn-progress-note">今天还没有记录净增字数。这里会写明“未记录”，不会把它当成 0 字。</p>';
    } else {
      body += '<p class="morn-progress-note">今天还没有记录净增字数，也还没有设定日目标。</p>';
    }

    const foot = '<div class="morn-card-foot"><div class="flex">' +
      btn('mornProgress', '记录今日进度', 'PenLine', 'tiny', today()) +
      (hasTarget ? '' : btn('mornGo', '设定日目标', 'ChevronRight', 'tiny', 'profile')) +
      btn('mornGo', '查看关卡', 'Flag', 'tiny', 'goals') +
      '</div></div>';

    return panel(heading('Target', '今日写作目标'), body + foot, '', 'morn-card');
  }

  function taskListHtml(tasks) {
    return '<ol class="morn-tasks">' + tasks.map((task, index) =>
      '<li><span class="morn-task-no">' + (index + 1) + '</span><span class="morn-task-text">' + esc(task) + '</span></li>'
    ).join('') + '</ol>';
  }

  function tasksCard(issue) {
    const body = issue.tasks.length
      ? '<p class="morn-card-note">按晨报列出的顺序，一件一件来。</p>' + taskListHtml(issue.tasks)
      : emptyBlock('ListChecks', '本期没有待办条目', '可以打开今日工作台，补上今天最想完成的事。');
    const foot = '<div class="morn-card-foot"><div class="flex">' +
      btn('mornGo', '打开今日工作台', 'House', 'tiny', 'home') + '</div></div>';
    return panel(heading('ListChecks', '今日待办'), body + foot, tag(issue.tasks.length + ' 项', issue.tasks.length ? 'rose' : ''), 'morn-card');
  }

  function noteListHtml(items, iconClass) {
    return '<div class="morn-note-list">' + items.map(item =>
      '<div class="morn-note-row"><span class="morn-note-mark">' + ic(iconClass || 'CircleAlert', 16) +
      '</span><p>' + esc(item) + '</p></div>'
    ).join('') + '</div>';
  }

  function alertsCard(issue) {
    const body = issue.alerts.length
      ? '<p class="morn-card-note">逐条列出，每一条都值得停一下确认。这里只是本机提醒，不是平台审核结论。</p>' + noteListHtml(issue.alerts, 'CircleAlert')
      : emptyBlock('ShieldCheck', '本期没有风险提醒条目', '这不等于平台审核通过；发布前仍请核对官方要求。');
    const foot = '<div class="morn-card-foot"><div class="flex">' +
      btn('mornGo', '去合规自查', 'ShieldCheck', 'tiny', 'check') + '</div></div>';
    return panel(heading('CircleAlert', '风险提醒'), body + foot, tag(issue.alerts.length + ' 条', issue.alerts.length ? 'rose' : ''), 'morn-card');
  }

  function changesCard(issue) {
    const body = issue.changes.length
      ? '<p class="morn-card-note">平台规则与待核变化只照录已有资料，不补写平台标准。</p>' + noteListHtml(issue.changes, 'Landmark')
      : emptyBlock('Landmark', '本期未提供平台待核变化', '资料不足时，这里会保持空缺。平台规则请以官方页面和你的核对为准。');
    const foot = '<div class="morn-card-foot"><div class="flex">' +
      btn('mornGo', '去平台与收益复核', 'Landmark', 'tiny', 'platform') +
      linkBtn('mornGo', '打开三站对照', 'compare') + '</div></div>';
    return panel(heading('Landmark', '平台待核变化'), body + foot, tag(issue.changes.length + ' 条', ''), 'morn-card');
  }

  /* ---------- 辅助栏内容 ---------- */
  function tipCard(issue) {
    const hasTip = !!(issue && (issue.tip[0] || issue.tip[1]));
    const body = hasTip
      ? '<div class="morn-tip"><h3 class="morn-tip-title">' + esc(issue.tip[0] || '今日常识') + '</h3>' +
        '<p class="morn-tip-text">' + esc(issue.tip[1]) + '</p></div>'
      : emptyBlock('Lightbulb', '本期还没有今日常识', '生成今天的晨报后，这里会显示一则与写作有关的小提示。');
    return panel(heading('Lightbulb', '今日常识'), body, tag('每日一则', 'jade'), 'morn-card morn-tipcard');
  }

  function weekCard() {
    const todayKey = today();
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = isoDay(-index);
      const record = logFor(date) || {};
      return {
        date: date,
        words: asNumber(record.words),
        note: trimmed(record.note),
        label: index === 0 ? '今天' : index === 1 ? '昨天' : (weekdayShort(date) || '那天')
      };
    });
    const recorded = days.filter(day => day.words !== null);
    const total = recorded.reduce((sum, day) => sum + day.words, 0);
    const max = recorded.reduce((highest, day) => Math.max(highest, Math.max(0, day.words)), 0);

    const rows = days.map(day => {
      const known = day.words !== null;
      const pct = known && max > 0 ? Math.max(0, Math.min(100, Math.round(Math.max(0, day.words) / max * 100))) : 0;
      const value = known ? num(day.words) + ' 字' : '未记录';
      const aria = day.label + ' ' + day.date + '，' + value + '。点击记录或修改这天的进度。';
      return '<button type="button" class="morn-week-row' + (known ? '' : ' is-missing') + (day.date === todayKey ? ' is-today' : '') + '"' +
        ' data-a="mornProgress" data-v="' + esc(day.date) + '"' +
        ' title="' + esc(day.note ? '手记：' + day.note : '点击记录或修改这天的进度') + '"' +
        ' aria-label="' + esc(aria) + '">' +
        '<span class="morn-week-label">' + esc(day.label) + '<small>' + esc(day.date.slice(5)) + '</small></span>' +
        '<span class="morn-week-track">' + (known && pct > 0 ? '<i style="width:' + pct + '%"></i>' : '') + '</span>' +
        '<b class="morn-week-value">' + esc(value) + '</b></button>';
    }).join('');

    const summary = recorded.length
      ? '已记录 ' + recorded.length + ' 天 · 合计 ' + num(total) + ' 字'
      : '过去七天还没有进度记录';
    const body = '<p class="morn-card-note">这里读取写作日历里的原始记录。没有记录的日期会明确标注，不会按 0 字计算。</p>' +
      '<div class="morn-week-list">' + rows + '</div>' +
      '<div class="morn-week-sum"><span>' + esc(summary) + '</span>' +
      (recorded.length ? '<span>未记录 ' + (7 - recorded.length) + ' 天</span>' : '') + '</div>' +
      '<div class="morn-card-foot"><div class="flex">' +
      btn('mornProgress', '记今天的进度', 'PenLine', 'tiny', today()) +
      linkBtn('mornGo', '写作日历', 'progress') + '</div></div>';
    return panel(heading('CalendarDays', '最近七日'), body, linkBtn('mornWeekly', '准备周复盘'), 'morn-card');
  }

  function newsItemHtml(item) {
    const url = safeHttpUrl(item.url);
    const title = item.title || '未命名动态';
    const titleHtml = url
      ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(title) + ic('ExternalLink', 14) + '</a>'
      : '<span>' + esc(title) + '</span>';
    return '<article class="morn-news">' +
      '<div class="morn-news-meta">' + (item.site ? tag(item.site, 'amber') : '') +
      '<small>' + esc(item.date || '日期未提供') + '</small></div>' +
      '<h3 class="morn-news-title">' + titleHtml + '</h3>' +
      (item.text ? '<p class="morn-news-text">' + esc(item.text) + '</p>' : '') +
      (url ? '' : '<small class="morn-warn">' + ic('CircleAlert', 13) + '来源链接缺失或不是 http(s)，只能阅读摘要。</small>') +
      '</article>';
  }

  function newsCard(issue) {
    const items = issue ? issue.news.slice(0, 2) : [];
    const body = '<p class="morn-card-note">最多两条与写作有关的动态；缺来源或日期会明确标出，不会补写。</p>' +
      (items.length
        ? items.map(newsItemHtml).join('')
        : emptyBlock('Newspaper', issue ? '近七天没有新的可信来源动态' : '生成晨报后查看一周动态',
          issue ? '真正看到平台公告或行业变化时，再手动收录，并保留来源与核对日期。' : '现在可以先记录你看到的来源，生成后再放在一起核对。')) +
      '<div class="morn-card-foot"><div class="flex">' +
      btn('mornNotice', '记录一条动态', 'Plus', 'tiny') +
      btn('mornWatch', '打开官方订阅页', 'ExternalLink', 'tiny') + '</div></div>';
    return panel(heading('Newspaper', '一周动态'), body, tag('1–2 条', 'jade'), 'morn-card');
  }

  function notices() {
    return Array.isArray(state.notices) ? state.notices : [];
  }

  function ledgerItemHtml(item, index) {
    const url = safeHttpUrl(item.url);
    const title = trimmed(item.title) || '未命名动态';
    const date = trimmed(item.date);
    const text = trimmed(item.text);
    const titleHtml = url
      ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(title) + ic('ExternalLink', 13) + '</a>'
      : '<span>' + esc(title) + '</span>';
    return '<div class="morn-ledger-item">' +
      '<div class="morn-ledger-head"><div class="morn-ledger-title">' + titleHtml + '</div>' +
      iconbtn('mornRemoveNotice', '从手动来源台账移除', 'Trash2', String(index), 'morn-delete') + '</div>' +
      '<div class="morn-ledger-meta">' + esc(date || '核对日期未记录') + (url ? '' : ' · 来源链接待补') + '</div>' +
      (text ? '<p class="morn-ledger-text">' + esc(text) + '</p>' : '') +
      '</div>';
  }

  function ledgerCard() {
    const list = notices();
    const body = '<p class="morn-card-note">只保存你手动记录的来源，不会自动抓取网页。</p>' +
      (list.length
        ? '<div class="morn-ledger-list">' + list.slice(0, 3).map((item, index) => ledgerItemHtml(item, index)).join('') + '</div>'
        : emptyBlock('NotebookPen', '还没有手动收录的动态', '遇到平台公告或行业变化时，把标题、来源链接、核对日和摘要记在这里。')) +
      '<div class="morn-card-foot"><div class="flex">' +
      btn('mornNotice', '记录一条动态', 'Plus', 'tiny') +
      (list.length > 3 ? linkBtn('mornLedger', '全部 ' + list.length + ' 条') : '') +
      '</div></div>';
    return panel(heading('NotebookPen', '手动动态来源台账'), body, tag(list.length + ' 条', ''), 'morn-card');
  }

  function fileLinkHtml(date) {
    const href = fileHref(date);
    if (!href) return '';
    return '<a class="morn-file-link" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" title="在新窗口打开这一期的离线原件">' +
      ic('ExternalLink', 14) + '打开</a>' +
      '<a class="morn-file-link" href="' + esc(href) + '" download="' + esc('栖墨晨报-' + date + '.html') + '" title="保存这一期的离线原件">' +
      ic('Download', 14) + '下载</a>';
  }

  function fileButtons(date) {
    const href = fileHref(date);
    if (!href) return '';
    return '<a class="btn tiny morn-file-button" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' +
      ic('ExternalLink', 15) + '打开原件</a>' +
      '<a class="btn tiny morn-file-button" href="' + esc(href) + '" download="' + esc('栖墨晨报-' + date + '.html') + '">' +
      ic('Download', 15) + '下载原件</a>';
  }

  function archiveRowHtml(item) {
    return '<div class="morn-archive-row">' +
      '<button type="button" class="morn-archive-main" data-a="mornArchive" data-v="' + esc(item.date) + '">' +
      '<span class="morn-archive-date">' + esc(item.date) + ' · ' + esc(weekdayShort(item.date)) + '</span>' +
      '<b class="morn-archive-title">' + esc(item.title || '晨报归档') + '</b>' +
      '<small>' + esc(item.time ? item.time + ' 生成' : '生成时间未记录') + '</small></button>' +
      '<div class="morn-archive-tools">' + fileLinkHtml(item.date) + '</div></div>';
  }

  function archiveCard() {
    const list = viewData ? viewData.archive : [];
    const body = list.length
      ? '<p class="morn-card-note">打开和下载都指向本机已生成的离线 HTML 原件，最新一期在最前。</p>' +
        '<div class="morn-archive-list">' + list.slice(0, 3).map(archiveRowHtml).join('') + '</div>'
      : emptyBlock('History', '还没有往期晨报', '每天 ' + (viewData ? viewData.clock : '07:30') + ' 后，本机服务运行时会保存当天一份。');
    return panel(heading('History', '往期回看'), body, list.length > 3 ? linkBtn('mornArchives', '全部往期') : '', 'morn-card');
  }

  /* ---------- 一键提示与转交原有 actions ---------- */
  function openSettings() {
    if (preview) throw Error('示例模式不会读取或修改本机提醒设置。');
    if (!viewData) {
      notify('设置还没有读取成功，请先重新读取晨报。');
      return;
    }
    const clock = viewData.clock;
    const canStart = viewData.canStart;
    const autoOn = canStart && viewData.autoStart;
    const nativeOn = viewData.native;
    const browserOn = browserAlertsOn();
    const status = [
      ['定时生成', clock, viewData.ready ? '定时服务已就绪。' : '定时服务当前未就绪，仍可手动生成。'],
      ['今日系统通知', nativeOn ? (viewData.delivered ? '已发送' : '尚未发送') : '未开启',
        nativeOn ? '由本机服务在后台发送。' : '需要时可以在下面开启。']
    ];
    const body = '<p class="morn-modal-lead">这些设置保存在这台电脑本机。登录后自动启动和 Windows 系统通知默认关闭。</p>' +
      '<div class="morn-set-grid">' + status.map(row => '<div class="morn-set-status"><span>' + esc(row[0]) +
        '</span><b>' + esc(row[1]) + '</b><small>' + esc(row[2]) + '</small></div>').join('') + '</div>' +
      '<div class="morn-setting">' +
      field('每天生成时间', '<input type="time" name="clock" value="' + esc(clock) + '" step="60" required>') +
      '<p class="morn-help">每天到这个时间后，只要本机服务在运行，就会生成并归档当天晨报。</p></div>' +
      '<div class="morn-setting">' +
      '<label class="choice"><input type="checkbox" name="autoStart" value="1" ' + (autoOn ? 'checked ' : '') + (canStart ? '' : 'disabled ') + '>登录 Windows 后自动启动本机服务</label>' +
      '<p class="morn-help">' + (canStart
        ? '开启后，登录电脑即可自动运行，按时生成晨报。关闭不会删除书稿、进度或往期晨报。'
        : '这台电脑目前不能设置登录后自动启动，此项暂时保持关闭。关闭自动启动不会删除任何资料。') + '</p></div>' +
      '<div class="morn-setting">' +
      '<label class="choice"><input type="checkbox" name="native" value="1" ' + (nativeOn ? 'checked ' : '') + '>开启 Windows 系统通知</label>' +
      '<p class="morn-help">只要本机服务在运行，就会发送系统通知，不需要一直开着这个页面。开启后，浏览器提醒会自动停用，避免重复提醒。</p></div>' +
      '<div class="morn-setting"><div class="morn-channel-title">浏览器提醒（备选）</div>' +
      '<div data-morn-fallback ' + (nativeOn ? 'hidden' : '') + '><p class="morn-help">需要保持工作台页面打开。仅在关闭 Windows 系统通知时使用。</p>' +
      btn('mornAlerts', browserOn ? '停止浏览器提醒' : '开启浏览器提醒', 'Bell', 'tiny') + '</div>' +
      '<p class="morn-help" data-morn-fallback-off ' + (nativeOn ? '' : 'hidden') + '>Windows 系统通知已经开启，浏览器提醒会自动停用。若要改用浏览器提醒，请先关闭上面的 Windows 系统通知。</p></div>';

    const form = modal('晨报设置', body, async data => {
      const nextClock = trimmed(data.clock);
      if (!isClock(nextClock)) throw Error('请用 24 小时制填写提醒时间，例如 07:30。');
      const payload = {
        clock: nextClock,
        autoStart: canStart && data.autoStart === '1',
        native: data.native === '1'
      };
      const result = await api('morning/config', payload);
      if (!result || result.ok !== true) throw Error('设置没有保存成功，请稍后再试。');
      const browserWasOn = browserAlertsOn();
      if (payload.native) disableBrowserAlerts();
      viewData.clock = payload.clock;
      viewData.autoStart = payload.autoStart;
      viewData.native = payload.native;
      if (route === 'brief') closePop();
      notify(payload.native && browserWasOn
        ? '设置已保存，浏览器提醒已停用，避免和 Windows 系统通知重复。'
        : '设置已保存');
      if (route === 'brief') await loadMorning();
    }, '保存设置', '', btn('mornWatch', '打开官方订阅页', 'ExternalLink', 'tiny'));

    const nativeBox = form.querySelector('input[name="native"]');
    const fallback = form.querySelector('[data-morn-fallback]');
    const fallbackOff = form.querySelector('[data-morn-fallback-off]');
    const syncFallback = () => {
      const on = !!(nativeBox && nativeBox.checked);
      if (fallback) fallback.hidden = on;
      if (fallbackOff) fallbackOff.hidden = !on;
    };
    if (nativeBox) nativeBox.addEventListener('change', syncFallback);
    syncFallback();
  }

  async function toggleBrowserAlerts() {
    if (preview) throw Error('示例模式不会请求浏览器通知权限。');
    const draftNative = document.querySelector('#pop .dialog input[name="native"]');
    if (draftNative && draftNative.checked) {
      notify('请先保存设置，关闭“Windows 系统通知”，再改用浏览器提醒。');
      return;
    }
    if (viewData && viewData.native) {
      notify(draftNative
        ? '请先点“保存设置”，关闭 Windows 系统通知后再开启浏览器提醒。'
        : 'Windows 系统通知已经开启。请先关闭它，再改用浏览器提醒，避免两处重复提醒。');
      return;
    }
    if (typeof actions.alerts !== 'function') {
      notify('浏览器提醒入口暂时不可用。');
      return;
    }
    await actions.alerts();
    notify(browserAlertsOn() ? '浏览器提醒已开启，需要保持工作台页面打开。' : '浏览器提醒已关闭。');
    if (route === 'brief' && document.querySelector('#pop .dialog')) openSettings();
  }

  async function runGenerate() {
    if (generating) return;
    generating = true;
    if (route === 'brief') paint();
    try {
      const result = await api('morning/generate', {});
      if (!result || result.ok !== true) throw Error('晨报没有生成成功，请稍后再试。');
      notify(viewData && viewData.generated ? '今天的晨报已重新生成' : '今天的晨报已生成');
      if (route === 'brief') {
        if (document.querySelector('#pop .dialog')) closePop();
        await loadMorning();
      }
    } finally {
      generating = false;
      if (route === 'brief') paint();
    }
  }

  function archiveDetailHtml(issue, date) {
    const meta = '<div class="morn-detail-meta">' + (issue.stage ? tag(issue.stage, 'rose') : '') +
      tag('按时归档', 'jade') + '<small>' + esc(date) + '</small></div>';
    const tip = issue.tip[0] || issue.tip[1]
      ? '<section class="morn-detail-block"><h3>今日常识</h3><h4>' + esc(issue.tip[0] || '今日常识') + '</h4>' +
        '<p class="morn-detail-text">' + esc(issue.tip[1]) + '</p></section>'
      : '<section class="morn-detail-block"><h3>今日常识</h3><p class="small">这一期没有常识摘录。</p></section>';
    const lists = (title, items, emptyText) =>
      '<section class="morn-detail-block"><h3>' + esc(title) + '</h3>' +
      (items.length
        ? '<ul class="morn-detail-list">' + items.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>'
        : '<p class="small">' + esc(emptyText) + '</p>') + '</section>';
    const news = issue.news.length
      ? '<section class="morn-detail-block"><h3>一周动态</h3>' + issue.news.slice(0, 2).map(newsItemHtml).join('') + '</section>'
      : '<section class="morn-detail-block"><h3>一周动态</h3><p class="small">这一期没有附来源的动态。</p></section>';

    return '<div class="morn-archive-detail">' + meta +
      '<p class="small">这是按时生成的归档内容，不会随当前书稿变化。</p>' +
      (issue.focus ? '<blockquote class="morn-quote">' + esc(issue.focus) + '</blockquote>' : '') +
      '<div class="morn-detail-stats">' +
      '<div class="morn-detail-stat"><span>当日计划</span><b>' + (issue.target !== null ? num(issue.target) + ' 字' : '未设定') + '</b></div>' +
      '<div class="morn-detail-stat"><span>当日已记</span><b>' + (issue.words !== null ? num(issue.words) + ' 字' : '未记录') + '</b></div></div>' +
      tip +
      lists('今日待办', issue.tasks, '这一期没有待办记录。') +
      lists('风险提醒', issue.alerts, '这一期没有风险提醒条目。') +
      lists('平台待核变化', issue.changes, '这一期没有提供平台待核变化。') +
      news + '</div>';
  }

  function showMissingArchive(date) {
    modal('往期晨报 · ' + date, emptyBlock('History', '这一天没有可回看的晨报', '可能是尚未生成，也可能是这个日期没有归档。'), null, '关闭', 'wide');
  }

  async function openArchive(date) {
    if (preview) throw Error('示例模式不会读取正式往期晨报。');
    if (!isDate(date)) {
      notify('这一期的日期不完整，无法回看。');
      return;
    }
    if (document.querySelector('#pop .dialog')) closePop();
    try {
      const result = await api('morning/day?date=' + encodeURIComponent(date));
      if (preview || route !== 'brief') return;
      const issue = normalizeIssue(result && result.issue);
      if (!issue) {
        showMissingArchive(date);
        return;
      }
      modal('往期晨报 · ' + date, archiveDetailHtml(issue, date), null, '关闭', 'wide', fileButtons(date));
    } catch (error) {
      if (preview || route !== 'brief') return;
      if (/未找到这一期晨报/.test(error && error.message ? String(error.message) : '')) showMissingArchive(date);
      else showError(error);
    }
  }

  function openArchives() {
    const list = viewData ? viewData.archive : [];
    const body = list.length
      ? '<p class="morn-modal-lead">按时间从新到旧排列。打开和下载都使用本机已生成的离线原件。</p>' +
        '<div class="morn-archive-list">' + list.map(archiveRowHtml).join('') + '</div>'
      : emptyBlock('History', '还没有往期晨报', '每天生成后，晨报会保存在这里。');
    modal('全部往期晨报', body, null, '关闭', 'wide');
  }

  function openLedger() {
    const list = notices();
    const body = '<p class="morn-modal-lead">这里只保存你手动记录的动态来源，不会自动抓取网页。</p>' +
      (list.length
        ? '<div class="morn-ledger-list">' + list.map((item, index) => ledgerItemHtml(item, index)).join('') + '</div>'
        : emptyBlock('NotebookPen', '还没有手动收录的动态', '回到晨报页，点“记录一条动态”开始。'));
    modal('手动动态来源台账', body, null, '关闭', 'wide');
  }

  function removeLedgerItem(value) {
    if (preview) throw Error('示例模式不会修改正式台账。');
    const index = Number(value);
    const list = notices();
    if (!Number.isInteger(index) || index < 0 || index >= list.length) {
      notify('这条记录已经不在台账里了，请重新查看。');
      return;
    }
    const item = list[index];
    const expected = { url: trimmed(item.url), title: trimmed(item.title), date: trimmed(item.date), text: trimmed(item.text) };
    modal('从手动台账移除？',
      '<p class="mb">将从手动动态来源台账移除：</p>' +
      '<p class="morn-confirm-title">' + esc(trimmed(item.title) || '未命名动态') + '</p>' +
      '<p class="small mt">只删除这一条手动来源记录，已经生成的往期晨报不会改变。</p>',
      async () => {
        await save(next => {
          if (!Array.isArray(next.notices)) next.notices = [];
          const at = next.notices.findIndex(notice =>
            trimmed(notice.url) === expected.url &&
            trimmed(notice.title) === expected.title &&
            trimmed(notice.date) === expected.date &&
            trimmed(notice.text) === expected.text);
          if (at < 0) throw Error('这条来源记录已经变化，请重新打开台账。');
          next.notices.splice(at, 1);
        }, '已从手动来源台账移除');
      }, '移除');
  }

  /* ---------- 注册页面与按钮 ---------- */
  pages.brief = function () {
    if (preview && typeof legacyBrief === 'function') return legacyBrief();
    return '<div id="morn-root" class="morn-page">' + morningHtml() + '</div>';
  };

  hooks.brief = async function () {
    if (preview) return;
    if (!document.getElementById('morn-root')) return;
    await loadMorning();
  };

  Object.assign(actions, {
    mornRetry() { return loadMorning(); },
    async mornGenerate() {
      if (preview) throw Error('示例模式不会生成正式晨报。');
      if (generating) return;
      if (!viewData || !viewData.generated) {
        await runGenerate();
        return;
      }
      modal('重新生成今日晨报？',
        '<p class="mb">重新生成会按当前书稿、进度和已核资料，更新今天的实时预览，并同步更新今天的归档原件。</p>' +
        '<p class="small">今天之前的往期晨报不会改变。生成只在本机进行，请稍候。</p>',
        async () => { await runGenerate(); }, '重新生成');
    },
    mornSettings() { openSettings(); },
    mornGo(value) { return actions.go(value); },
    mornProgress(value) {
      if (typeof actions.progress !== 'function') {
        notify('进度记录入口暂时不可用。');
        return;
      }
      return actions.progress(value && isDate(value) ? value : today());
    },
    mornNotice() {
      if (typeof actions.notice !== 'function') {
        notify('记录动态的入口暂时不可用。');
        return;
      }
      return actions.notice();
    },
    mornWeekly() {
      if (typeof actions.weekly !== 'function') {
        notify('周复盘入口暂时不可用。');
        return;
      }
      return actions.weekly();
    },
    mornWatch() {
      if (typeof actions.watch === 'function') return actions.watch();
      if (typeof pages.watch === 'function') return actions.go('watch');
      notify('官方订阅页的入口还没有接通，请稍后再试。');
    },
    mornAlerts() { return toggleBrowserAlerts(); },
    mornArchive(value) { return openArchive(value); },
    mornArchives() { openArchives(); },
    mornLedger() { openLedger(); },
    mornRemoveNotice(value) { removeLedgerItem(value); }
  });
})();
