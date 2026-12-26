/* 创作中枢 · pages.story 关系与时间线 / pages.threads 故事线与地图
   IIFE 隔离，动作前缀 st（时间线）与 th（故事线地图），只注册本模块的 pages/hooks/actions。 */

/* ==================== 模块一 · 关系与时间线 ==================== */
(() => {
'use strict';
/* ---------- 数据推导 ---------- */
const chIdxOf = id => state.chapters.findIndex(c => c.id === id);
const readChs = () => state.chapters.filter(c => c.number); // 数组顺序即阅读顺序
const readPos = k => (chIdxOf(k.chapter) < 0 ? 9998 : chIdxOf(k.chapter)) * 10000 + (k.paragraph || 0);
const ordOf = k => { const n = parseFloat(String(k.order ?? '').trim()); return Number.isFinite(n) ? n : null; };
const segsOf = c => String(c?.stale?'':c?.segments || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const p = l.split(/[|｜]/).map(s => s.trim());
  const m = p[0].match(/^(\d+)\s*[-–]\s*(\d+)$/);
  return m ? { from: +m[1], to: +m[2], pov: p[1] || '', people: p[2] || '', mode: p[3] || '', time: p[4] || '', location: p[5] || '' } : null;
}).filter(Boolean);
const infoOf = k => { // 卡片字段优先；缺省时由所在章内片段 segments 补齐人物、时间、地点与叙事方式
  const c = chapter(k.chapter);
  const seg = c && k.paragraph ? segsOf(c).find(s => k.paragraph >= s.from && k.paragraph <= s.to) : null;
  const own = splitName(k.people);
  return { people: own.length ? own : seg ? splitName(seg.people) : [], time: k.time || seg?.time || '', location: k.location || seg?.location || '', mode: k.mode || seg?.mode || '' };
};
const relCardsOf = rev => rev.filter(k => k.left && k.right && k.rel).sort((a, b) => readPos(a) - readPos(b));
function edgesOf(rev) { // 依阅读顺序处理 left/right/rel/change：建立入边，解除收掉最近的现存边
  const list = [];
  for (const k of relCardsOf(rev)) {
    if (k.change === '解除') {
      const e = [...list].reverse().find(x => !x.until && x.left === k.left && x.right === k.right)
        || [...list].reverse().find(x => !x.until && ((x.left === k.left && x.right === k.right) || (x.left === k.right && x.right === k.left)));
      if (e) e.until = k; else list.push({ left: k.left, right: k.right, rel: k.rel, since: k, until: k, lone: true });
    } else if (!list.some(x => !x.until && x.left === k.left && x.right === k.right && x.rel === k.rel)) {
      list.push({ left: k.left, right: k.right, rel: k.rel, since: k, until: null });
    }
  }
  return list;
}
/* ---------- 关系网络 SVG ---------- */
function netSvg(persons, live, dead, focus, cntOf) {
  if (!persons.length) return `<div class="st-nonet">${ic('Waypoints', 26)}<p>截至本章，还没有人物关系被揭示。</p></div>`;
  const W = 760, H = 462, cx = W / 2, cy = H / 2, rx = Math.min(302, W / 2 - 96), ry = H / 2 - 102;
  const P = new Map(persons.map((n, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / persons.length;
    return [n, { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }];
  }));
  const adj = new Set();
  if (focus) live.forEach(e => { if (e.left === focus) adj.add(e.right); if (e.right === focus) adj.add(e.left); });
  const cnt = {};
  const draw = (e, gone) => {
    const a = P.get(e.left), b = P.get(e.right);
    if (!a || !b) return '';
    const key = [e.left, e.right].sort().join('~');
    const k = (cnt[key] = (cnt[key] || 0) + 1);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    const bend = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.min(64, d * 0.2);
    const qx = mx - dy / d * bend, qy = my + dx / d * bend;
    const lx = 0.25 * a.x + 0.5 * qx + 0.25 * b.x, ly = 0.25 * a.y + 0.5 * qy + 0.25 * b.y;
    const dim = focus && e.left !== focus && e.right !== focus;
    const w = [...e.rel].length * 17.5 + 20;
    return `<g class="st-edge ${gone ? 'dead' : ''} ${dim ? 'dim' : ''}">
      <path d="M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}"/>
      <g class="st-elbl" transform="translate(${lx.toFixed(1)},${ly.toFixed(1)})"><rect x="${(-w / 2).toFixed(1)}" y="-15" width="${w.toFixed(0)}" height="30" rx="15"/><text text-anchor="middle" dy="6">${esc(e.rel)}</text></g>
    </g>`;
  };
  const edgeHtml = dead.map(e => draw(e, true)).join('') + live.map(e => draw(e, false)).join('');
  const nodes = persons.map(n => {
    const p = P.get(n), on = focus === n, dim = focus && !on && !adj.has(n), c = cntOf(n);
    return `<g class="st-node ${on ? 'on' : ''} ${dim ? 'dim' : ''}" data-a="stFocus" data-v="${esc(n)}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">
      <circle r="26"/>${c ? `<text class="st-badge" dy="4.5" text-anchor="middle">${c}</text>` : `<circle class="st-seed" r="3.5"/>`}
      <text class="st-nm" dy="51" text-anchor="middle">${esc(n)}</text>
    </g>`;
  }).join('');
  return `<svg class="st-net" viewBox="0 0 ${W} ${H}" role="img" aria-label="人物关系网络">${edgeHtml}${nodes}</svg>`;
}
/* ---------- 双轴时间线 ---------- */
function readAxis(evs, chs) { // 叙事顺序：横轴为章节阅读顺序，每条故事线一条泳道
  if (!evs.length) return muted('当前筛选下没有事件节点');
  const lanes = new Map();
  for (const k of [...evs].sort((a, b) => readPos(a) - readPos(b))) {
    const t = k.thread || '未分线';
    if (!lanes.has(t)) lanes.set(t, []);
    lanes.get(t).push(k);
  }
  const spot = (k, arr) => {
    const ci = chs.findIndex(c => c.id === k.chapter);
    const same = arr.filter(x => x.chapter === k.chapter);
    const j = same.indexOf(k);
    return { x: ((ci < 0 ? chs.length - 0.5 : ci + 0.5) / chs.length * 100), y: 44 + (j - (same.length - 1) / 2) * 24 };
  };
  const laneHtml = [...lanes].map(([t, arr]) => {
    const pts = arr.map(k => { const s = spot(k, arr); return `${s.x.toFixed(2)},${s.y}`; }).join(' ');
    const links = arr.length > 1 ? `<svg class="st-lanelink" viewBox="0 0 100 88" preserveAspectRatio="none"><polyline points="${pts}" vector-effect="non-scaling-stroke"/></svg>` : '';
    const dots = arr.map(k => {
      const s = spot(k, arr), info = infoOf(k);
      return `<button class="st-dot ${k.type === '故事线' ? 'line' : ''}" style="left:${s.x.toFixed(2)}%;top:${s.y}px" ${attrs('viewSource', k.id)} aria-label="${esc(k.name)}"><s><b>${esc(k.name)}</b><i>${esc(chName(chapter(k.chapter)))}${info.time ? ' · ' + esc(info.time) : ''}${k.step ? ' · ' + esc(k.step) : ''}</i></s></button>`;
    }).join('');
    return `<div class="st-lane"><div class="st-lanelab">${ic(t === '未分线' ? 'Circle' : 'GitBranch', 15)}${esc(t)}<small>${arr.length}</small></div><div class="st-lanebody">${links}${dots}</div></div>`;
  }).join('');
  return laneHtml + `<div class="st-scale">${chs.map((c, i) => `<s style="left:${((i + 0.5) / chs.length * 100).toFixed(2)}%">${esc(c.number)}</s>`).join('')}</div>`;
}
function worldAxis(evs) { // 世界时间：按排序值先后排列，未定位的不上轴、保留时间原话
  if (!evs.length) return muted('当前筛选下没有事件节点');
  const located = [], lost = [];
  for (const k of evs) (ordOf(k) == null ? lost : located).push(k);
  located.sort((a, b) => ordOf(a) - ordOf(b) || readPos(a) - readPos(b));
  const node = k => {
    const info = infoOf(k);
    return `<button class="st-wnode" ${attrs('viewSource', k.id)}><span class="st-ord">${ordOf(k)}</span><b>${esc(k.name)}</b>
      <small>${ic('Clock', 12)}${esc(info.time || '时间未明')}</small>
      <span class="st-wmeta">${k.thread ? tag(k.thread, 'jade') : tag('未分线')}${info.mode && info.mode !== '当下' ? tag(info.mode, 'amber') : ''}${k.step ? tag(k.step, k.step === '回收' ? 'jade' : k.step === '推进' ? 'rose' : 'amber') : ''}</span>
      <small>${esc(chName(chapter(k.chapter)))}</small></button>`;
  };
  return (located.length ? `<div class="st-world">${located.map((k, i) => node(k) + (i < located.length - 1 ? `<span class="st-warrow">${ic('ChevronRight', 16)}</span>` : '')).join('')}</div>` : '')
    + (lost.length ? `<div class="st-unloc"><h4>${ic('CircleHelp', 15)}未定位 · 时间原话保留</h4>${lost.map(k => {
      const info = infoOf(k);
      return `<button class="st-unrow" ${attrs('viewSource', k.id)}><b>${esc(k.name)}</b><span>${esc(info.time || '时间未明')}</span>${k.thread ? tag(k.thread) : ''}<small>${esc(chName(chapter(k.chapter)))}</small></button>`;
    }).join('')}</div>` : '');
}
/* ---------- 页面 ---------- */
pages.story = () => {
  const st = ui.story ??= {};
  const head = pageHead('关系与时间线', '按章节滑动回放，只呈现当时已经揭示的设定；双轴对照叙事顺序与故事里的时间。',
    btn('go', '设定集', 'UsersRound', '', 'cards') + btn('newCard', '建设定卡', 'Plus', 'soft'));
  if (!state.chapters.length) return head + panel('', empty('Waypoints', '先导入一份稿件', '支持 TXT、MD、DOCX。有了原文，人物关系与时间线才有出处可依。', btn('import', '导入稿件', 'FileUp', 'primary')));
  const chs = readChs();
  if (!chs.length) return head + panel('', empty('BookOpen', '稿件还没有章次', '待归章的散稿暂时不能确认设定。请先在稿件库为稿件归章，再回到这里。', btn('go', '去稿件库归章', 'BookOpen', 'primary', 'library')));
  st.at = Math.max(0, Math.min(st.at ?? chs.length - 1, chs.length - 1));
  const limit = chIdxOf(chs[st.at].id);
  const rev = activeCards().filter(k => chIdxOf(k.chapter) <= limit); // 只用截至该章已揭示的确认卡
  const edges = edgesOf(rev), live = edges.filter(e => !e.until), dead = edges.filter(e => e.until);
  const rels = relCardsOf(rev);
  const persons = [...new Set([...rev.filter(k => k.type === '人物').map(k => k.name), ...edges.flatMap(e => [e.left, e.right])])];
  if (st.focus && !persons.includes(st.focus)) st.focus = '';
  const evs = rev.filter(k => ['事件', '故事线'].includes(k.type));
  const threads = [...new Set(evs.map(k => k.thread).filter(Boolean))];
  st.threads = (st.threads || []).filter(t => threads.includes(t));
  st.axis ||= 'read';
  const shown = evs.filter(k => !st.threads.length || st.threads.includes(k.thread || ''));
  const cntOf = n => live.filter(e => e.left === n || e.right === n).length;
  const focused = st.focus;
  const evRows = rels.filter(k => !focused || k.left === focused || k.right === focused || k.name === focused || infoOf(k).people.includes(focused));

  const replay = panel('章节回放 ' + tag((st.at + 1) + ' / ' + chs.length, 'rose'),
    `<div class="st-replay">${iconbtn('stStep', '上一章', 'ArrowLeft', 'prev', 'st-nav')}
    <input class="st-range" id="stRange" type="range" min="1" max="${chs.length}" value="${st.at + 1}" step="1" aria-label="章节回放进度">
    ${iconbtn('stStep', '下一章', 'ArrowRight', 'next', 'st-nav')}
    <div class="st-now"><b id="stRangeLab">${esc(chName(chs[st.at]))}</b><small>只计入截至本章已确认、且出处仍对得上原文的设定</small></div>
    ${st.at < chs.length - 1 ? btn('stStep', '回到最新', 'History', 'tiny', 'last') : ''}</div>
    <div class="st-chips">${chs.map((c, i) => `<button class="st-chipdot ${i === st.at ? 'on' : i < st.at ? 'past' : ''}" ${attrs('stGoto', i)} title="${esc(chName(c))}">${esc(c.number)}</button>`).join('')}</div>`);

  const focusChips = persons.length ? `<div class="st-chiprow"><span class="st-crlab">${ic('Focus', 15)}聚焦人物</span>${persons.map(n => `<button class="st-fchip ${focused === n ? 'on' : ''}" ${attrs('stFocus', n)}>${esc(n)}<small>${cntOf(n)}</small></button>`).join('')}</div>` : '';

  const net = panel('人物关系网络 ' + tag(live.length + ' 段现存', 'jade') + (dead.length ? tag(dead.length + ' 段已解除', 'lilac') : ''),
    focusChips + netSvg(persons, live, dead, focused, cntOf) +
    `<div class="st-legend"><span class="st-ll"></span>现存关系<span class="st-ll dead"></span>已解除<span class="st-ld"></span>人物 · 数字为现存关系数<small>点击人名聚焦，再点一次取消</small></div>`);

  const evid = panel('关系证据 ' + tag(evRows.length + ' 条') + (focused ? tag('聚焦 · ' + focused, 'rose') : ''),
    evRows.length ? `<div class="st-evlist">${evRows.map(k => `<button class="st-ev" ${attrs('viewSource', k.id)}>
      <span class="st-evtop"><b>${esc(k.left)}</b>${ic('ArrowRight', 14)}<b>${esc(k.right)}</b>${tag(k.rel, 'rose')}${k.change === '解除' ? tag('解除', 'lilac') : tag('建立', 'jade')}</span>
      <p>${esc(k.quote)}</p><small>${esc(chName(chapter(k.chapter)))} · 第 ${k.paragraph || '?'} 段 · ${esc(k.voice || '叙述明示')}</small></button>`).join('')}</div>`
    : empty('Link2', focused ? '「' + focused + '」暂无关系证据' : '截至本章还没有关系被揭示', '在设定卡中填写关系起点、终点与关系变化，即可在此回到原句。', btn('newCard', '建一张关系卡', 'Plus', 'soft')));

  const threadChips = threads.length > 1 ? `<div class="st-chiprow"><span class="st-crlab">${ic('ListFilter', 15)}按线筛选</span>${threads.map(t => `<button class="st-fchip ${st.threads.includes(t) ? 'on' : ''}" ${attrs('stThread', t)}>${esc(t)}</button>`).join('')}${st.threads.length ? btn('stThreadClear', '全部', 'X', 'tiny') : ''}</div>` : '';

  const timeline = panel('双轴时间线 ' + tag(shown.length + ' 个节点'),
    `<div class="tabs st-axetabs">${[['read', '叙事顺序 · 按章节'], ['world', '世界时间 · 按排序值']].map(([k, t]) => btn('stAxis', t, '', st.axis === k ? 'selected' : '', k)).join('')}</div>
    ${threadChips}${st.axis === 'read' ? readAxis(shown, chs) : worldAxis(shown)}`);

  return head + replay + `<div class="st-grid">${net}${evid}</div>` + timeline;
};
/* ---------- 钩子与动作 ---------- */
hooks.story = () => {
  const r = $('#stRange');
  if (!r) return;
  const lab = $('#stRangeLab'), chs = readChs();
  r.oninput = () => { const c = chs[+r.value - 1]; if (lab && c) lab.textContent = chName(c); };
  r.onchange = () => { (ui.story ??= {}).at = +r.value - 1; render(); };
};
Object.assign(actions, {
  stGoto: v => { (ui.story ??= {}).at = +v; render(); },
  stStep: v => {
    const st = ui.story ??= {}, n = readChs().length;
    st.at = v === 'first' ? 0 : v === 'prev' ? Math.max(0, (st.at ?? n - 1) - 1) : v === 'next' ? Math.min(n - 1, (st.at ?? n - 1) + 1) : n - 1;
    render();
  },
  stFocus: v => { const st = ui.story ??= {}; st.focus = st.focus === v ? '' : v; render(); },
  stAxis: v => { (ui.story ??= {}).axis = v; render(); },
  stThread: v => {
    const st = ui.story ??= {};
    st.threads ??= [];
    const i = st.threads.indexOf(v);
    i < 0 ? st.threads.push(v) : st.threads.splice(i, 1);
    render();
  },
  stThreadClear: () => { (ui.story ??= {}).threads = []; render(); },
});
})();

/* ==================== 模块二 · 故事线与地图 ==================== */
(() => {
'use strict';
/* ---------- 数据推导 ---------- */
const readPos = k => { const i = state.chapters.findIndex(c => c.id === k.chapter); return (i < 0 ? 9998 : i) * 10000 + (k.paragraph || 0); };
const ordOf = k => { const n = parseFloat(String(k.order ?? '').trim()); return Number.isFinite(n) ? n : null; };
const segsOf = c => String(c?.stale?'':c?.segments || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const p = l.split(/[|｜]/).map(s => s.trim());
  const m = p[0].match(/^(\d+)\s*[-–]\s*(\d+)$/);
  return m ? { from: +m[1], to: +m[2], pov: p[1] || '', people: p[2] || '', mode: p[3] || '', time: p[4] || '', location: p[5] || '' } : null;
}).filter(Boolean);
const infoOf = k => { // 卡片字段优先；缺省时由所在章内片段 segments 补齐
  const c = chapter(k.chapter);
  const seg = c && k.paragraph ? segsOf(c).find(s => k.paragraph >= s.from && k.paragraph <= s.to) : null;
  const own = splitName(k.people);
  return { people: own.length ? own : seg ? splitName(seg.people) : [], time: k.time || seg?.time || '', location: k.location || seg?.location || '', mode: k.mode || seg?.mode || '' };
};
const evCards = () => activeCards().filter(k => ['事件', '故事线'].includes(k.type));
const STEPS = ['埋下', '推进', '回收'];
const CPSTAGES = ['相识', '试探', '误会', '并肩', '心意'];

/* ---------- 故事线与伏笔 ---------- */
function hintBlock(h, evs) {
  const items = evs.filter(k => k.hint === h).sort((a, b) => readPos(a) - readPos(b));
  const get = s => items.find(k => k.step === s);
  const done = STEPS.map(s => !!get(s));
  const status = get('回收') ? ['已回收', 'jade'] : get('推进') ? ['推进中', 'amber'] : ['待推进', 'rose'];
  return `<div class="th-hint"><div class="spread"><div class="flex"><b>${esc(h)}</b>${tag(status[0], status[1])}</div>${tag(items[0].thread || '未分线')}</div>
  <div class="th-steps">${STEPS.map((s, i) => {
    const k = get(s);
    return `${i ? `<i class="th-sline ${done[i - 1] && done[i] ? 'on' : ''}"></i>` : ''}<button class="th-step s${i + 1} ${k ? 'on' : ''}" ${k ? attrs('viewSource', k.id) : 'disabled'}><i></i><b>${s}</b><small>${k ? esc(chName(chapter(k.chapter))) : '——'}</small></button>`;
  }).join('')}</div>
  ${items.filter(k => !STEPS.includes(k.step)).map(k => `<button class="th-mention" ${attrs('viewSource', k.id)}>${ic('Quote', 13)}<span class="grow">提及 · ${esc(k.name)}</span><small>${esc(chName(chapter(k.chapter)))}</small></button>`).join('')}</div>`;
}
function linesTab() {
  const evs = evCards();
  if (!evs.length) return panel('', empty('Waypoints', '还没有已确认的事件或故事线卡', '在原文中选句建卡，写上故事线、伏笔与排序值，这里会自动织出线来。', btn('newCard', '建一张卡', 'Plus', 'primary')));
  const threads = [...new Set(evs.map(k => k.thread || '未分线'))];
  const flow = threads.map(t => {
    const items = evs.filter(k => (k.thread || '未分线') === t).sort((a, b) => readPos(a) - readPos(b));
    return panel(`${ic('GitBranch', 18)} ${esc(t)} ${tag(items.length + ' 个节点')}`, `<div class="th-flow">${items.map(k => {
      const info = infoOf(k), o = ordOf(k), si = STEPS.indexOf(k.step);
      return `<div class="th-fnode"><span class="th-fdot ${si >= 0 ? 's' + (si + 1) : ''}"></span><div class="th-fcard">
        <div class="spread"><b>${esc(k.name)}</b><span class="flex">${k.step ? tag(k.step, ['amber', 'rose', 'jade'][si]) : ''}${o == null ? tag('未定序', 'lilac') : tag('序 ' + o)}</span></div>
        <p>${esc(k.quote)}</p>
        <small>${esc(chName(chapter(k.chapter)))} · ${esc(info.time || '时间未明')}${info.mode && info.mode !== '当下' ? ' · ' + esc(info.mode) : ''}</small>
        <div class="mt">${linkBtn('viewSource', '回原句', k.id, 'Quote')}</div></div></div>`;
    }).join('')}</div>`);
  });
  const hints = [...new Set(evs.map(k => k.hint).filter(Boolean))];
  const hintPanel = panel('伏笔清单 ' + tag(hints.length + ' 条'),
    hints.length ? hints.map(h => hintBlock(h, evs)).join('') : muted('在卡片上填写伏笔编号或名称后，这里会列出每条伏笔的推进状态。'));
  return `<div class="th-cols">${flow.length ? `<div class="stack">${flow.join('')}</div>` : ''}<div class="stack">${hintPanel}</div></div>`;
}

/* ---------- CP 阶段轨迹 ---------- */
function cpTab() {
  const pairs = new Map();
  for (const k of evCards().filter(k => k.cp)) {
    const pr = k.left && k.right ? [k.left, k.right] : splitName(k.people);
    if (!pr || pr.length !== 2) continue;
    const names = [...pr].sort();
    const key = names.join('×');
    if (!pairs.has(key)) pairs.set(key, { names, items: [] });
    pairs.get(key).items.push(k);
  }
  if (!pairs.size) return panel('', empty('Sparkles', '还没有 CP 阶段记录', '在事件卡上选择阶段（相识、试探、误会、并肩、心意）并写清参与的两个人，轨迹自会浮现。', btn('newCard', '建一张卡', 'Plus', 'primary')));
  return `<div class="th-cpgrid">${[...pairs.values()].map(p => {
    p.items.sort((a, b) => readPos(a) - readPos(b));
    const reached = [...new Set(p.items.map(k => k.cp))];
    const cur = p.items[p.items.length - 1].cp;
    const prog = Math.max(0, Math.min(100, CPSTAGES.indexOf(cur) / (CPSTAGES.length - 1) * 100)) || 0;
    return `<div class="th-cp"><div class="spread"><div class="flex">${chip('Users', 'rose')}<b>${esc(p.names.join(' × '))}</b></div>${tag('当前 · ' + cur, 'rose')}</div>
    <div class="th-track"><i style="width:${prog}%"></i>${CPSTAGES.map((s, i) => `<span class="th-stage ${reached.includes(s) ? 'hit' : ''} ${s === cur ? 'cur' : ''} ${s === '误会' && reached.includes(s) ? 'rift' : ''}" style="left:${(i / (CPSTAGES.length - 1) * 100).toFixed(1)}%"><i></i><b>${s}</b></span>`).join('')}</div>
    <div class="th-cpev">${p.items.map(k => `<button class="th-mention" ${attrs('viewSource', k.id)}>${tag(k.cp, k.cp === '误会' ? 'amber' : 'jade')}<span class="grow">${esc(k.name)}</span><small>${esc(chName(chapter(k.chapter)))}</small></button>`).join('')}</div></div>`;
  }).join('')}</div>`;
}

/* ---------- 地图与人物轨迹 ---------- */
function mapTab() {
  const th = ui.threads ??= {};
  const evs = evCards();
  const places = state.places || [];
  const locNames = [...new Set([...activeCards().filter(k => k.type === '地点').map(k => k.name), ...places.map(p => p.name)])];
  if (!state.mapImage) {
    return panel('地图底图', empty('Map', '先上传一张底图', '支持 PNG、JPG、WebP、GIF，在本机压至约 1 MB 后保存。之后选已确认的地点，在图上点击打点。', `<label class="upload th-up">${ic('FolderInput', 30)}<b>选择底图</b><small>仅在本机处理，不上传</small><input class="thMapFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>`));
  }
  const persons = [...new Set(evs.flatMap(k => infoOf(k).people))];
  if (th.person && !persons.includes(th.person)) th.person = '';
  if (!th.person && persons.length) th.person = persons[0];
  const threads = [...new Set(evs.map(k => k.thread).filter(Boolean))];
  if (th.thread && !threads.includes(th.thread)) th.thread = '';
  const placed = new Map(places.map(p => [p.name, p]));
  if (th.at && !placed.has(th.at)) th.at = '';
  // 轨迹：有排序值、地点已打点的才连线；其余列入未定位
  const mine = evs.filter(k => !th.person || infoOf(k).people.includes(th.person)).filter(k => !th.thread || (k.thread || '') === th.thread);
  const legs = [], lost = [];
  for (const k of mine) {
    const info = infoOf(k), o = ordOf(k);
    if (o == null) { lost.push([k, '未填世界时间排序值']); continue; }
    if (!info.location) { lost.push([k, '未标地点']); continue; }
    const pl = placed.get(info.location);
    if (!pl) { lost.push([k, '地点「' + info.location + '」尚未打点']); continue; }
    legs.push({ k, pl, o, info });
  }
  legs.sort((a, b) => a.o - b.o || readPos(a.k) - readPos(b.k));
  const onPath = new Set(legs.map(l => l.pl.name));
  const pct = v => Math.max(0, Math.min(100, Number(v) || 0)); // 坐标值钳制在 0–100
  const line = legs.length > 1 ? `<polyline class="th-traj" points="${legs.map(l => pct(l.pl.x) + ',' + pct(l.pl.y)).join(' ')}" vector-effect="non-scaling-stroke"/>` : '';
  const stops = legs.map((l, i) => `<span class="th-stopno" style="left:${pct(l.pl.x)}%;top:${pct(l.pl.y)}%" title="${esc(l.k.name)} · 序 ${l.o}">${i + 1}</span>`).join('');
  const pins = places.map(p => `<button class="th-pin ${onPath.has(p.name) ? 'on' : ''} ${th.at === p.name ? 'sel' : ''}" style="left:${pct(p.x)}%;top:${pct(p.y)}%" ${attrs('thPin', p.name)}><i></i><s>${esc(p.name)}</s></button>`).join('');
  const mapHtml = `<div class="th-map ${th.placing ? 'armed' : ''}" data-a="thMap">
    <img src="${esc(state.mapImage)}" alt="故事地图底图">
    <svg class="th-veil" viewBox="0 0 100 100" preserveAspectRatio="none">${line}</svg>${stops}${pins}</div>`;
  const armBar = th.placing ? `<div class="th-arm">${ic('Focus', 16)}<span class="grow">正在放置「<b>${esc(th.placing)}</b>」，点击底图任意位置落下。</span>${btn('thDisarm', '取消', 'X', 'tiny')}</div>` : '';
  const placeRows = locNames.length ? locNames.map(n => {
    const p = placed.get(n);
    return `<div class="row"><div class="grow"><div class="flex">${tag(p ? '已打点' : '未打点', p ? 'jade' : 'amber')}<b>${esc(n)}</b></div></div>
      <div class="flex">${btn('thArm', p ? '移动' : '打点', p ? 'MapPinned' : 'MapPin', 'tiny', n)}${p ? iconbtn('thDelPlace', '移除点位', 'Trash2', n) : ''}</div></div>`;
  }).join('') : notice('还没有已确认的地点卡。先在设定集确认地点，再回来打点。');
  const placePanel = panel('地点打点 ' + tag(places.length + ' / ' + locNames.length), placeRows,
    `<label class="btn tiny ghost th-reup" title="更换底图">${ic('RefreshCw', 14)}换底图<input class="thMapFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>${iconbtn('thMapClear', '清除底图与点位', 'Trash2')}`);

  const personChips = persons.length ? `<div class="st-chiprow"><span class="st-crlab">${ic('Users', 15)}人物</span>${persons.map(n => `<button class="st-fchip ${th.person === n ? 'on' : ''}" ${attrs('thPerson', n)}>${esc(n)}</button>`).join('')}</div>` : '';
  const threadChips = threads.length ? `<div class="st-chiprow"><span class="st-crlab">${ic('GitBranch', 15)}故事线</span>${threads.map(t => `<button class="st-fchip ${th.thread === t ? 'on' : ''}" ${attrs('thThread', t)}>${esc(t)}</button>`).join('')}${th.thread ? btn('thThreadClear', '全部线', 'X', 'tiny') : ''}</div>` : '';
  const legRows = legs.length ? legs.map((l, i) => `<div class="th-leg"><span class="th-legno">${i + 1}</span><div class="grow"><b>${esc(l.info.location)}</b> · ${esc(l.k.name)}<br><small>序 ${l.o} · ${esc(l.info.time || '时间未明')} · ${esc(chName(chapter(l.k.chapter)))}</small></div>${iconbtn('viewSource', '回原句', 'Quote', l.k.id)}</div>`).join('')
    : muted(th.person ? '「' + th.person + '」暂时没有可以连线的足迹' : '暂无人物足迹');
  const lostRows = lost.length ? `<div class="st-unloc"><h4>${ic('CircleHelp', 15)}未定位 · 不连线</h4>${lost.map(([k, why]) => `<button class="st-unrow" ${attrs('viewSource', k.id)}><b>${esc(k.name)}</b><span>${esc(infoOf(k).time || '时间未明')}</span><small>${esc(why)}</small></button>`).join('')}</div>` : '';
  const atPanel = th.at ? (() => {
    const here = evs.filter(k => infoOf(k).location === th.at).sort((a, b) => (ordOf(a) ?? 1e9) - (ordOf(b) ?? 1e9) || readPos(a) - readPos(b));
    return panel('此地 · ' + esc(th.at) + ' ' + tag(here.length + ' 条'), here.length ? here.map(k => `<button class="th-mention" ${attrs('viewSource', k.id)}>${tag(k.type === '故事线' ? '线' : '事', k.type === '故事线' ? 'jade' : '')}<span class="grow">${esc(k.name)}</span><small>${ordOf(k) == null ? '未定序' : '序 ' + ordOf(k)} · ${esc(chName(chapter(k.chapter)))}</small></button>`).join('') : muted('此处暂无事件'));
  })() : '';
  const trajPanel = panel('人物轨迹' + (th.person ? ' · ' + esc(th.person) : ''),
    personChips + threadChips + `<div class="th-legs">${legRows}</div>` + lostRows);
  return `<div class="th-mapgrid"><div class="stack">${armBar}${panel('地图 ' + tag(legs.length > 1 ? legs.length + ' 站足迹' : '未连线'), mapHtml)}${atPanel}</div><div class="stack">${placePanel}${trajPanel}</div></div>`;
}

/* ---------- 页面 ---------- */
pages.threads = () => {
  const th = ui.threads ??= {};
  th.tab ||= 'lines';
  const head = pageHead('故事线与地图', '追踪每条线的埋下、推进与回收；把已确认的地点打上底图，看人物走过的路线。',
    btn('go', '设定集', 'UsersRound', '', 'cards') + btn('newCard', '建设定卡', 'Plus', 'soft'));
  const bar = tabs([['lines', '故事线与伏笔'], ['cp', 'CP 阶段轨迹'], ['map', '地图与人物轨迹']], th.tab, 'thTab');
  if (!state.chapters.length) return head + bar + panel('', empty('Map', '先导入一份稿件', '故事线、伏笔与地点都出自原文。导入后即可开始建卡。', btn('import', '导入稿件', 'FileUp', 'primary')));
  return head + bar + (th.tab === 'cp' ? cpTab() : th.tab === 'map' ? mapTab() : linesTab());
};

/* ---------- 底图压缩：校验格式，压至约 1 MB 的 data URL ---------- */
async function shrink(file) {
  if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type || '') && !/\.(png|jpe?g|webp|gif)$/i.test(file.name || '')) throw Error('请选择 PNG、JPG、WebP 或 GIF 图片');
  if (file.size > 12 * 1024 * 1024) throw Error('底图请控制在 12 MB 以内');
  const url = await fileData(file);
  const img = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(Error('图片无法解码，请换一张')) ; im.src = url; });
  let w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) throw Error('图片尺寸无法识别');
  const scale = Math.min(1, 1600 / Math.max(w, h));
  w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d');
  cx.fillStyle = '#f9f7f3'; cx.fillRect(0, 0, w, h); cx.drawImage(img, 0, 0, w, h);
  let q = 0.88, out = cv.toDataURL('image/jpeg', q);
  while (out.length > 1400000 && q > 0.4) { q -= 0.12; out = cv.toDataURL('image/jpeg', q); }
  while (out.length > 1400000 && Math.max(cv.width, cv.height) > 720) {
    const s = 0.8, w2 = Math.max(1, Math.round(cv.width * s)), h2 = Math.max(1, Math.round(cv.height * s));
    const c2 = document.createElement('canvas'); c2.width = w2; c2.height = h2;
    const x2 = c2.getContext('2d'); x2.fillStyle = '#f9f7f3'; x2.fillRect(0, 0, w2, h2); x2.drawImage(cv, 0, 0, w2, h2);
    cv.width = w2; cv.height = h2;
    const x3 = cv.getContext('2d'); x3.fillStyle = '#f9f7f3'; x3.fillRect(0, 0, w2, h2); x3.drawImage(c2, 0, 0);
    out = cv.toDataURL('image/jpeg', 0.7);
  }
  if (out.length > 1500000) throw Error('这张图细节过多，压缩后仍超过约 1 MB，请换一张更简洁的底图');
  return out;
}
hooks.threads = () => {
  $$('.thMapFile').forEach(f => f.onchange = async () => {
    const file = f.files && f.files[0];
    if (!file) return;
    try {
      const url = await shrink(file);
      (ui.threads ??= {}).placing = '';
      await save(s => { s.mapImage = url; }, '底图已保存，可以开始打点');
    } catch (err) { showError(err); }
    f.value = '';
  });
};
Object.assign(actions, {
  thTab: v => { (ui.threads ??= {}).tab = v; render(); },
  thArm: v => { const th = ui.threads ??= {}; th.placing = th.placing === v ? '' : v; render(); },
  thDisarm: () => { (ui.threads ??= {}).placing = ''; render(); },
  thDelPlace: v => save(s => { s.places = (s.places || []).filter(p => p.name !== v); }, '已移除「' + v + '」的点位'),
  thMap: (v, b, e) => {
    const th = ui.threads ??= {};
    if (!th.placing) return;
    const r = b.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = +Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100)).toFixed(1);
    const y = +Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100)).toFixed(1);
    const name = th.placing; th.placing = '';
    return save(s => {
      s.places ??= [];
      const ex = s.places.find(p => p.name === name);
      if (ex) { ex.x = x; ex.y = y; } else s.places.push({ id: id(), name, x, y });
    }, '「' + name + '」已打点');
  },
  thMapClear: () => modal('清除地图底图', notice('将移除底图与全部已打点位，地点卡片本身保留。'), () => save(s => { s.mapImage = ''; s.places = []; }, '底图与点位已清除'), '确认清除'),
  thPin: v => { const th = ui.threads ??= {}; th.at = th.at === v ? '' : v; render(); },
  thPerson: v => { (ui.threads ??= {}).person = v; render(); },
  thThread: v => { const th = ui.threads ??= {}; th.thread = th.thread === v ? '' : v; render(); },
  thThreadClear: () => { (ui.threads ??= {}).thread = ''; render(); },
});
})();
