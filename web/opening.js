/* 开篇与节奏：前三个编号章节的核对、按稿次保存的修订清单，以及节奏图。
   只从原稿、章卡、已确认卡片和作者清单派生；不生成正文。 */
(() => {
'use strict';

const OP_SKIP = new Set(['未知', '未明', '无', '全知', '旁白', '未注明', '不详', '不适用', '未填写', '—', '-']);

const opT = v => String(v ?? '').trim();
const opGood = n => !!n && !OP_SKIP.has(n);

function opUI() {
  const old = ui.opening;
  const o = old && typeof old === 'object' && !Array.isArray(old) ? old : {};
  ui.opening = o;
  if (typeof o.from !== 'string') o.from = '';
  if (typeof o.to !== 'string') o.to = '';
  if (typeof o.thread !== 'string') o.thread = '';
  return o;
}
function opNumbered() {
  return (state.chapters || []).filter(c => opT(c.number));
}
function opParagraphs(c) {
  return String(c.text || '').split(/\n/).map(x => x.trim()).filter(Boolean);
}
function opTickLabel(c, index) {
  const raw = opT(c.number);
  if ([...raw].length <= 5) return raw;
  const m = raw.match(/(\d+)(?!.*\d)/);
  return m ? m[1] : String(index + 1);
}
function opPayload(o) { return JSON.stringify(o); }
function opDecode(v) {
  let o;
  try { o = JSON.parse(v || '{}'); } catch (e) { throw Error('操作信息已失效，请刷新页面后重试。'); }
  if (!o || typeof o !== 'object') throw Error('操作信息已失效，请刷新页面后重试。');
  return o;
}

/* ---------- 片段与章卡信息 ---------- */

function opSegments(c) {
  const raw = opT(c.segments);
  if (!raw) return { provided: false, valid: true, complete: true, list: [], total: 0 };
  const paras = opParagraphs(c);
  const total = paras.length;
  if (!total) return { provided: true, valid: false, complete: false, list: [], total };
  const list = [];
  let prev = 0;
  for (const line of raw.split(/\n/).filter(x => x.trim())) {
    const m = line.match(/^\s*(\d+)\s*[-–—]\s*(\d+)\s*[|｜](.*)$/);
    if (!m) return { provided: true, valid: false, complete: false, list: [], total };
    const a = Number(m[1]), b = Number(m[2]);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || a <= prev || b < a || b > total) {
      return { provided: true, valid: false, complete: false, list: [], total };
    }
    prev = b;
    const p = m[3].split(/[|｜]/);
    list.push({
      a, b,
      pov: opT(p[0]),
      cast: splitName(p[1] || ''),
      mode: opT(p[2]), time: opT(p[3]), place: opT(p[4])
    });
  }
  let cursor = 1, complete = true;
  for (const s of list) { if (s.a !== cursor) complete = false; cursor = s.b + 1; }
  if (cursor - 1 !== total) complete = false;
  return { provided: true, valid: true, complete, list, total };
}

function opInfo(c) {
  const stale = !!c.stale;
  const seg = opSegments(c);
  const text = String(c.text || '');
  const names = new Set();
  if (!stale) {
    const add = n => { n = opT(n); if (opGood(n)) names.add(n); };
    for (const n of splitName(c.cast || '')) add(n);
    for (const n of splitName(c.pov || '')) add(n);
    if (seg.valid) {
      for (const s of seg.list) {
        for (const n of s.cast) add(n);
        for (const n of splitName(s.pov || '')) add(n);
      }
    }
  }
  let sceneCount = null, sceneIncomplete = false, internal = null, segPovs = [];
  const nonempty = !!text.trim();
  if (!stale && nonempty) {
    if (!seg.provided) sceneCount = 1;
    else if (seg.valid) { sceneCount = seg.list.length; sceneIncomplete = !seg.complete; }
    if (seg.valid && seg.provided) {
      segPovs = seg.list.map(s => s.pov);
      if (segPovs.length && segPovs.every(Boolean)) {
        internal = 0;
        for (let i = 1; i < segPovs.length; i++) if (segPovs[i] !== segPovs[i - 1]) internal++;
      }
    }
  }
  return {
    c, stale, seg, text, names, hasNames: names.size > 0, clean: !stale && !(seg.provided && !seg.valid),
    pov: stale ? '' : opT(c.pov), sceneCount, sceneIncomplete, internal, segPovs, nonempty
  };
}

function opHook(c, info) {
  if (info.stale) return { kind: 'stale', label: '待复核', tone: 'amber', note: '原稿已更新，旧章卡待复核，未用旧钩子判断当前正文。' };
  const hook = opT(c.hook);
  const all = info.text;
  if (!hook) return { kind: 'missing', label: '未填写', tone: 'amber', note: '章卡没有填写章尾钩子原句。' };
  if (!info.nonempty) return { kind: 'notext', label: '正文为空', tone: 'amber', note: '当前正文为空，无法核对钩子。', hook };
  if (!all.includes(hook)) return { kind: 'mismatch', label: '与正文不符', tone: 'rose', note: '章卡填写的钩子原句在当前正文中找不到。', hook };
  const ends = all.trim().endsWith(hook);
  const last = opParagraphs(c).slice(-1)[0] || '';
  if (ends) return { kind: 'end', label: '位于章尾', tone: 'jade', note: '钩子原句与当前正文结尾一致。', hook };
  if (last.includes(hook)) return { kind: 'near', label: '在末段但不在章尾', tone: 'amber', note: '钩子原句在最后一段内，但没有贴着当前正文结尾。', hook };
  return { kind: 'notend', label: '不在结尾', tone: 'amber', note: '钩子原句能在正文中找到，但不在最后一段。', hook };
}

function opPeopleGroups(info, priorInfos) {
  const first = [], prev = [], uncertain = [];
  if (info.stale) return { first, prev, uncertain };
  const names = [...info.names].sort((a, b) => a.localeCompare(b, 'zh'));
  for (const name of names) {
    if (priorInfos.some(p => p.names.has(name))) { prev.push(name); continue; }
    if (!priorInfos.length) { first.push(name); continue; }
    if (priorInfos.every(p => p.clean && p.hasNames)) first.push(name);
    else uncertain.push(name);
  }
  return { first, prev, uncertain };
}

function opPrompts(c, index, all, info, prev, prevInfo, hook, groups) {
  const qs = [];
  if (info.stale) {
    qs.push('本章原稿已更新，章卡、钩子、主视角与人物标注待复核；这些资料暂不用于连续性判断。');
    return qs;
  }
  if (!info.nonempty) qs.push('本章正文为空，开头、结尾、出场人物与承接都无从核对。');
  if (index === 0) {
    if (info.nonempty) qs.push('这是开篇第一篇；请核对开头是否交代清楚时间、地点与人物处境，以及章尾是否留下继续读下去的理由。');
  } else if (prev) {
    if (info.nonempty && prevInfo && prevInfo.nonempty) qs.push('对照上一章结尾原句与本章开头原句，核对时间、地点、人物动作与信息的承接。');
    else qs.push('上一章或本章缺少正文，无法对照章尾与开头的承接。');
    if (prevInfo?.stale) qs.push('上一章原稿已更新，章卡与钩子待复核；复核前不要据旧标注判断承接。');
    else if (prevInfo) {
      const ph = opHook(prev, prevInfo);
      if (ph.kind === 'missing') qs.push('上一章未填写章尾钩子原句；请先补齐上一章章卡，再核对本章开头如何接续。');
      else if (ph.kind === 'mismatch' || ph.kind === 'near' || ph.kind === 'notend') qs.push('上一章的章尾钩子需要复核（' + ph.label + '）；复核后再看本章的承接。');
    }
  }
  if (hook.kind === 'missing') qs.push('本章章卡未填写章尾钩子原句；请从正文结尾选一句补入。');
  else if (hook.kind === 'mismatch') qs.push('章卡所填钩子原句与当前正文不一致；请回原章重新选取或复核章卡。');
  else if (hook.kind === 'near' || hook.kind === 'notend') qs.push('章卡钩子原句能在正文中找到，但没有贴在本章末尾；请确认它是否确是章尾钩子。');
  else if (hook.kind === 'notext') qs.push('正文为空，章尾钩子无法核对。');

  if (!info.pov) qs.push('本章未填写主视角。');
  else if (prev && prevInfo && !prevInfo.stale) {
    if (!prevInfo.pov) qs.push('上一章未填写主视角，无法比较本章是否换视角。');
    else if (prevInfo.pov !== info.pov) qs.push('主视角按章卡从上一章的「' + prevInfo.pov + '」变为本章的「' + info.pov + '」；请核对切换处是否有足够提示。');
  }

  if (!info.hasNames) qs.push('章卡与有效片段中没有可用的出场人物标注；请补齐实际出场、主视角或片段人物。');
  else {
    if (groups.first.length) qs.push('按章卡与有效片段标注，以下人物本章首次明确出场：' + groups.first.join('、') + '；请核对他们的身份、称呼与前文铺垫。');
    if (groups.prev.length) qs.push('此前已标注出现的人物：' + groups.prev.join('、') + '；请核对本章的称呼、关系与状态承接。');
    if (groups.uncertain.length) qs.push('此前章节缺少可用出场标注，以下人物是否首次出场待核：' + groups.uncertain.join('、') + '；请先补齐此前章卡。');
  }
  if (info.seg.provided && !info.seg.valid) qs.push('本章片段标注的格式、顺序或范围有待复核；场景与视角资料不参与节奏计算。');
  else if (info.seg.provided && info.seg.valid && !info.seg.complete) qs.push('本章片段标注没有连续覆盖全部段落；场景数只按已标注片段显示，请补齐未覆盖的段落。');
  return qs;
}

function opFirstSlot(index, all, infos) {
  const c = all[index];
  if (!c) return { slot: index + 1, missing: true };
  const info = infos.get(c.id);
  const priorInfos = all.slice(0, index).map(x => infos.get(x.id));
  const prev = index > 0 ? all[index - 1] : null;
  const prevInfo = prev ? infos.get(prev.id) : null;
  const groups = opPeopleGroups(info, priorInfos);
  const hook = opHook(c, info);
  const questions = opPrompts(c, index, all, info, prev, prevInfo, hook, groups);
  return { slot: index + 1, missing: false, c, info, prev, prevInfo, groups, hook, questions };
}

/* ---------- 筛选范围与故事线 ---------- */

function opRange(all, o) {
  if (!all.length) return { fi: -1, ti: -1, chapters: [], from: null, to: null };
  let fi = all.findIndex(c => c.id === o.from);
  let ti = all.findIndex(c => c.id === o.to);
  if (fi < 0) fi = 0;
  if (ti < 0) ti = all.length - 1;
  if (fi > ti) { const t = fi; fi = ti; ti = t; }
  o.from = all[fi].id;
  o.to = all[ti].id;
  return { fi, ti, chapters: all.slice(fi, ti + 1), from: all[fi], to: all[ti] };
}

function opStorylines(all, activeEvents, rank) {
  const seen = new Set(), list = [];
  const add = raw => {
    for (const t of splitName(raw || '')) {
      if (opT(t) && !seen.has(t)) { seen.add(t); list.push(t); }
    }
  };
  for (const c of all) if (!c.stale) add(c.thread);
  for (const k of [...activeEvents].sort((a, b) => (rank.get(a.chapter) ?? 1e9) - (rank.get(b.chapter) ?? 1e9))) {
    add(k.thread);
  }
  return list;
}

function opRows(base, infos) {
  const wordRows = base.map((c, i) => ({
    c, label: opTickLabel(c, i), full: chName(c), value: len(c.text)
  }));
  const sceneRows = base.map((c, i) => {
    const info = infos.get(c.id);
    let note = '';
    if (info.stale) note = '原稿待复核';
    else if (!info.nonempty) note = '正文为空';
    else if (info.seg.provided && !info.seg.valid) note = '片段标注待复核';
    else if (!info.seg.provided) note = '未切段，按整章一场';
    else note = info.sceneIncomplete ? '片段未连续覆盖全章' : '按已标注片段';
    return { c, label: opTickLabel(c, i), full: chName(c), value: info.sceneCount, note };
  });
  const densityRows = base.map((c, i) => {
    const info = infos.get(c.id);
    const words = len(c.text);
    let value = null, note = '';
    if (info.stale) note = '原稿待复核';
    else if (!words) note = '正文为空';
    else if (!info.hasNames) note = '未填可用人物标注';
    else { value = info.names.size / (words / 1000); note = info.names.size + ' 人 / ' + num(words) + ' 字'; }
    return { c, label: opTickLabel(c, i), full: chName(c), value, note };
  });
  return { wordRows, sceneRows, densityRows };
}

function opPovChanges(included, infos) {
  const out = [];
  for (let i = 1; i < included.length; i++) {
    const a = infos.get(included[i - 1].id), b = infos.get(included[i].id);
    let state, tone;
    if (a.stale || b.stale) { state = '待复核'; tone = 'amber'; }
    else if (!a.pov && !b.pov) { state = '均未填写'; tone = 'amber'; }
    else if (!a.pov || !b.pov) { state = '有缺项'; tone = 'amber'; }
    else if (a.pov === b.pov) { state = '未变化'; tone = ''; }
    else { state = '变化'; tone = 'rose'; }
    out.push({
      prev: included[i - 1], cur: included[i],
      prevLabel: a.stale ? '待复核' : (a.pov || '未填写'),
      curLabel: b.stale ? '待复核' : (b.pov || '未填写'),
      state, tone
    });
  }
  return out;
}

function opThreadRows(range, selected, activeEvents, rank) {
  const ids = new Set(range.chapters.map(c => c.id));
  const cards = activeEvents.filter(k => ids.has(k.chapter) && (!selected || splitName(k.thread || '').includes(selected)));
  const by = new Map();
  for (const k of cards) {
    for (const t of splitName(k.thread || '')) {
      if (!by.has(t)) by.set(t, []);
      by.get(t).push(k);
    }
  }
  const rows = [];
  for (const [thread, list] of by) {
    list.sort((a, b) => (rank.get(a.chapter) ?? 1e9) - (rank.get(b.chapter) ?? 1e9));
    const first = list[0], last = list[list.length - 1];
    let advance = null;
    for (let i = list.length - 1; i >= 0; i--) if (list[i].step === '推进' || list[i].step === '回收') { advance = list[i]; break; }
    const ref = advance || first;
    const refIndex = rank.get(ref.chapter) ?? 1e9;
    const gap = range.chapters.filter(c => (rank.get(c.id) ?? 1e9) > refIndex).length;
    rows.push({ thread, cards: list, first, last, advance, gap });
  }
  rows.sort((a, b) => {
    if (!a.advance && b.advance) return -1;
    if (a.advance && !b.advance) return 1;
    return b.gap - a.gap || a.thread.localeCompare(b.thread, 'zh');
  });
  return rows;
}

/* ---------- 图表 ---------- */

function opNice(v) {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const r = v / p;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * p;
}

function opSvgBars(rows, opts = {}) {
  if (!rows.length) return `<p class="opening-chart-empty">${esc(opts.empty || '当前范围内没有章节。')}</p>`;
  const values = rows.map(r => r.value).filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!values.length) return `<p class="opening-chart-empty">${esc(opts.empty || '当前范围内没有可绘制的数值。')}</p>`;
  const n = rows.length;
  const W = Math.max(720, 96 + n * 28), H = 282, L = 56, R = 16, T = 24, B = 56;
  const iw = W - L - R, ih = H - T - B;
  const hi = opNice(Math.max(...values, 0));
  const step = iw / n;
  const barW = Math.min(28, Math.max(5, step * 0.62));
  const getX = i => L + step * i + (step - barW) / 2;
  const baseY = T + ih;
  const fmt = opts.format || (v => num(Math.round(v)));
  const tickVals = [0, hi / 2, hi];
  const title = opts.title || '章节数据';
  const labelStep = n <= 10 ? 1 : Math.ceil(n / 9);

  let svg = `<svg class="opening-svg" viewBox="0 0 ${W} ${H}" style="width:${W}px" role="img" aria-label="${esc(title)}">`;
  for (const v of tickVals) {
    const y = baseY - (v / hi) * ih;
    svg += `<line class="opening-svg-grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"></line>`;
    svg += `<text class="opening-svg-y" x="${L - 9}" y="${y + 4}" text-anchor="end">${esc(fmt(v))}</text>`;
  }
  rows.forEach((r, i) => {
    const x = getX(i);
    const val = r.value;
    const numeric = typeof val === 'number' && Number.isFinite(val);
    if (!numeric) {
      svg += `<rect class="opening-svg-missing" x="${x}" y="${baseY - 7}" width="${barW}" height="7" rx="2"><title>${esc(r.full + '：' + (r.note || '未填'))}</title></rect>`;
      return;
    }
    const h = Math.max(val > 0 ? 2 : 0, (val / hi) * ih);
    const y = baseY - h;
    svg += `<rect class="opening-svg-bar" x="${x}" y="${y}" width="${barW}" height="${h}" rx="${Math.min(5, barW / 2)}"><title>${esc(r.full + '：' + fmt(val) + (r.note ? '（' + r.note + '）' : ''))}</title></rect>`;
    if (n <= 10 && val !== null) svg += `<text class="opening-svg-val" x="${x + barW / 2}" y="${Math.max(T, y - 5)}" text-anchor="middle">${esc(fmt(val))}</text>`;
  });
  rows.forEach((r, i) => {
    if (!(i % labelStep === 0 || i === n - 1)) return;
    const x = L + step * i + step / 2;
    svg += `<text class="opening-svg-x" x="${x}" y="${H - 20}" text-anchor="middle">${esc(r.label)}</text>`;
  });
  svg += `<text class="opening-svg-axis-title" x="${L}" y="${H - 4}">${esc(opts.axis || '阅读顺序')}</text>`;
  svg += '</svg>';
  return `<div class="opening-chart-scroll" role="region" aria-label="${esc(title)}">${svg}</div>`;
}

/* ---------- 清单读取与修改 ---------- */

function opRecords(s, id) {
  const book = s.openingNotes;
  const list = book && book.chapters ? book.chapters[id] : null;
  return Array.isArray(list) ? list : [];
}
function opCurrentRec(s, id, version) {
  return opRecords(s, id).find(r => Number(r?.version) === Number(version)) || null;
}
function opOldRecs(s, id, version) {
  return opRecords(s, id).filter(r => Number(r?.version) !== Number(version))
    .sort((a, b) => Number(b?.version) - Number(a?.version));
}
function opEnsureRec(s, c) {
  if (!s.openingNotes || typeof s.openingNotes !== 'object') s.openingNotes = {};
  if (!s.openingNotes.chapters || typeof s.openingNotes.chapters !== 'object') s.openingNotes.chapters = {};
  if (!Array.isArray(s.openingNotes.chapters[c.id])) s.openingNotes.chapters[c.id] = [];
  const arr = s.openingNotes.chapters[c.id];
  let rec = arr.find(r => Number(r?.version) === Number(c.version));
  if (!rec) {
    rec = { version: c.version, items: [], note: '', done: false, updated: today() };
    arr.push(rec);
  }
  if (!Array.isArray(rec.items)) rec.items = [];
  return rec;
}
function opSaveVersion(p, msg, change) {
  return save(s => {
    const c = (s.chapters || []).find(x => x.id === p.chapterId);
    if (!c) throw Error('未找到这一章。');
    if (Number(c.version) !== Number(p.version)) throw Error('这一章已经更换稿次，请回到页面重新核对后再修改。');
    const rec = opEnsureRec(s, c);
    change(s, c, rec);
  }, msg);
}
function opByPayload(p) {
  const c = (state.chapters || []).find(x => x.id === p.chapterId);
  if (!c) throw Error('未找到这一章。');
  if (Number(c.version) !== Number(p.version)) throw Error('这一章已经更换稿次，请回到页面重新核对后再修改。');
  return c;
}
function opFindItem(rec, idv) {
  const it = rec.items.find(x => x.id === idv);
  if (!it) throw Error('这项修订事项已经不存在，请回到页面重新核对。');
  return it;
}

function opChapterById(idv) {
  const c = chapter(idv);
  return c ? chName(c) : '未知章节';
}

/* ---------- 页面片段 ---------- */

function opCheck(done) {
  return `<span class="opening-check${done ? ' on' : ''}" aria-hidden="true">${done ? ic('Check', 13) : ''}</span>`;
}
function opOldRecordHtml(r) {
  const items = Array.isArray(r.items) ? r.items : [];
  return `<div class="opening-old-record">
    <div class="spread opening-old-head"><b>第 ${esc(String(r.version ?? '?'))} 稿</b>${tag(r.done ? '当时已标记完成' : '当时未标记完成', r.done ? 'jade' : '')}</div>
    ${items.length ? items.map(it => `<div class="opening-old-item${it.done ? ' done' : ''}">${opCheck(!!it.done)}<span>${esc(it.text || '')}</span></div>`).join('') : '<p class="small">当时没有清单事项。</p>'}
    ${opT(r.note) ? `<blockquote class="opening-note">${esc(r.note)}</blockquote>` : ''}
  </div>`;
}
function opChecklistHtml(c, info) {
  const recs = opRecords(state, c.id);
  const rec = opCurrentRec(state, c.id, c.version);
  const old = opOldRecs(state, c.id, c.version);
  const cur = rec || { version: c.version, items: [], note: '', done: false };
  const items = Array.isArray(cur.items) ? cur.items : [];
  const base = opPayload({ chapterId: c.id, version: c.version });
  const doneCount = items.filter(i => i.done).length;
  const itemHtml = items.length ? items.map((it, index) => {
    const p = opPayload({ chapterId: c.id, version: c.version, itemId: it.id });
    const done = !!it.done;
    return `<div class="opening-item${done ? ' done' : ''}">
      <button type="button" class="opening-item-toggle" ${attrs('openingItemDone', p)} aria-pressed="${done}" aria-label="${esc((done ? '标记为未完成：' : '标记为已完成：') + (it.text || ''))}">
        ${opCheck(done)}<span class="opening-item-text">${esc(it.text || '')}</span>
      </button>
      <div class="opening-item-ops">
        ${btn('openingEdit', '修改', 'PencilLine', 'tiny ghost', p)}
        ${btn('openingItemDelete', '删除', 'Trash2', 'tiny ghost', p)}
      </div>
    </div>`;
  }).join('') : `<p class="opening-empty">${old.length ? '当前稿次还没有修订清单；旧稿次记录保留在下方，不会被套用到当前稿次。' : '当前稿次还没有修订事项。'}</p>`;

  return `<section class="opening-checklist">
    <div class="spread opening-checklist-head">
      <div class="grow"><h3>作者修订清单 <small>第 ${esc(String(c.version))} 稿</small></h3><p class="small">清单、备注与完成标记都绑定到章节和稿次。改稿后旧记录只在下方留档，旧稿次的完成标记不计入当前稿次。</p></div>
      <div class="flex">${tag(cur.done ? '当前稿次已完成' : '当前稿次未完成', cur.done ? 'jade' : 'amber')}</div>
    </div>
    ${info.stale ? notice('原稿已更新，本章卡资料待复核；旧稿次的清单和完成标记仍保留在下方，当前稿次从自己的记录开始。') : ''}
    <div class="flex opening-checklist-meta">${tag('已勾 ' + doneCount + ' / ' + items.length)}${old.length ? tag('旧稿次 ' + old.length + ' 份', 'blue') : ''}</div>
    <div class="opening-items">${itemHtml}</div>
    <div class="flex opening-checklist-actions">
      ${btn('openingAdd', '添加事项', 'Plus', 'tiny soft', base)}
      ${btn('openingDone', cur.done ? '取消完成' : '标记本章核对完成', cur.done ? '' : 'Check', cur.done ? 'tiny ghost' : 'tiny primary', base)}
    </div>
    <div class="spread opening-note-head"><h4>本章备注</h4>${btn('openingNote', opT(cur.note) ? '修改备注' : '添加备注', 'PencilLine', 'tiny ghost', base)}</div>
    ${opT(cur.note) ? `<blockquote class="opening-note">${esc(cur.note)}</blockquote>` : '<p class="small opening-empty">还没有备注。</p>'}
    ${old.length ? `<details class="opening-history"><summary>旧稿次记录 <small>${old.length} 份 · 完成标记只留档</small></summary>${old.map(opOldRecordHtml).join('')}</details>` : ''}
  </section>`;
}

function opPeopleGroupHtml(label, names, tone) {
  if (!names.length) return '';
  return `<div class="opening-people-group"><span class="opening-group-label">${esc(label)}</span><div class="flex">${names.map(n => tag(n, tone)).join('')}</div></div>`;
}
function opPeopleHtml(s) {
  const info = s.info;
  if (info.stale) return '<p class="opening-empty">原稿待复核，出场人物与首次出现暂不判断。</p>';
  if (!info.hasNames) return '<p class="opening-empty">章卡与有效片段中没有可用的出场人物标注。</p>';
  return opPeopleGroupHtml('本章首次明确出场', s.groups.first, 'jade')
    + opPeopleGroupHtml('此前标注已出现', s.groups.prev, 'blue')
    + opPeopleGroupHtml('此前资料不全，是否首次待核', s.groups.uncertain, 'amber');
}

function opChapterCard(s, d) {
  const c = s.c, info = s.info;
  const paras = opParagraphs(c);
  const source = opT(c.source);
  const words = len(c.text);
  const mainPov = info.stale ? '待复核' : (info.pov || '未填写');
  const first = paras[0] || '', last = paras[paras.length - 1] || '';
  let lines = '';
  if (!paras.length) lines = '<p class="opening-empty">正文为空，没有开头或结尾原句可核对。</p>';
  else lines = `<div class="opening-lines">
    <div class="opening-line"><div class="opening-line-label">开头原句</div><blockquote class="opening-quote">${esc(first)}</blockquote></div>
    <div class="opening-line"><div class="opening-line-label">结尾原句</div><blockquote class="opening-quote">${esc(last)}</blockquote></div>
  </div>`;

  const metrics = `<div class="opening-metrics">
    <div class="opening-metric"><span>正文字数</span><b>${esc(num(words))}</b><small>不计空白字符</small></div>
    <div class="opening-metric"><span>主视角</span><b>${esc(mainPov)}</b><small>按章卡填写</small></div>
    <div class="opening-metric"><span>片段标注</span><b>${esc(info.stale ? '待复核' : info.seg.provided && !info.seg.valid ? '待复核' : info.seg.provided ? num(info.seg.list.length) + ' 段' : '未切段')}</b><small>${esc(info.stale ? '原稿已更新' : !c.text.trim() ? '正文为空' : info.seg.provided && info.seg.valid && !info.seg.complete ? '未连续覆盖全章' : '仅用于节奏观察')}</small></div>
  </div>`;

  const hookHtml = `<div class="opening-hook">
    <div class="flex"><span class="opening-fact-label">章尾钩子</span>${tag(s.hook.label, s.hook.tone)}</div>
    <p class="small">${esc(s.hook.note)}</p>
    ${s.hook.hook ? `<blockquote class="opening-hookquote">${esc(s.hook.hook)}</blockquote>` : ''}
  </div>`;

  const qs = s.questions.length ? `<ul class="opening-questions">${s.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : '<p class="small">当前资料不足以生成更有针对性的核对问题。</p>';

  return `<article class="card opening-chapter${info.stale ? ' is-stale' : ''}">
    <div class="opening-chapter-head">
      <div class="grow">
        <div class="opening-slot-line"><span class="opening-slot">开篇第 ${s.slot} 篇</span><h3>${esc(chName(c))}</h3>${info.stale ? tag('原稿待复核', 'amber') : ''}${tag('第 ' + c.version + ' 稿')}</div>
        <p class="small opening-chapter-sub">正文 ${esc(num(words))} 字（不计空白）${source ? ' · 来源：' + esc(source) : ''} · 主视角 ${esc(mainPov)}</p>
      </div>
      <div class="flex opening-chapter-actions">${btn('read', '读原稿', 'BookOpen', 'tiny', c.id)}${btn('meta', '补章卡', 'PencilLine', 'tiny', c.id)}</div>
    </div>
    <div class="opening-chapter-grid">
      <div class="opening-review">
        ${info.stale ? notice('原稿已更新：以下只显示当前正文与字数；章卡、钩子、主视角与人物标注待复核。') : ''}
        ${lines}
        ${metrics}
        ${hookHtml}
        <section class="opening-subblock">
          <h4>出场人物 <small>按章卡实际出场、主视角与有效片段去重；不从正文自动识别人名</small></h4>
          ${opPeopleHtml(s)}
        </section>
        <section class="opening-subblock">
          <h4>连续性问题 <small>依据当前可核对资料生成，只作检查方向</small></h4>
          ${qs}
        </section>
      </div>
      <aside class="opening-side">${opChecklistHtml(c, info)}</aside>
    </div>
  </article>`;
}

function opMissingCard(slot) {
  return `<article class="card opening-chapter opening-missing">
    <div class="opening-slot-line"><span class="opening-slot">开篇第 ${slot} 篇</span>${tag('缺失', 'amber')}</div>
    <h3>这个开篇位置还没有编号章节</h3>
    <p class="small">稿件库里还不足三篇编号章节。这里不补写内容，也不自动用散稿占位；导入或归章后再核对。</p>
    <div class="flex opening-missing-actions">${btn('go', '去稿件库', 'BookOpen', 'tiny primary', 'library')}</div>
  </article>`;
}

function opFirstSection(d) {
  const present = d.firstSlots.filter(s => !s.missing).length;
  const missing = 3 - present;
  const more = d.all.length > 3 ? '第四篇以后只进入下方节奏图，不进入逐章核对。' : '';
  return `<section class="opening-block">
    <div class="opening-block-head">
      <div class="grow"><h2>开篇三章逐章核对</h2><p class="small">按阅读顺序取前面三个编号章节。少章时明确留空，不补写；${more}所有引文都取当前正文原句。</p></div>
      <div class="flex">${tag('已有 ' + present + ' / 3 篇')}${missing ? tag('缺 ' + missing + ' 篇', 'amber') : ''}${tag('编号章节共 ' + d.all.length + ' 篇')}</div>
    </div>
    <div class="opening-chapters">${d.firstSlots.map(s => s.missing ? opMissingCard(s.slot) : opChapterCard(s, d)).join('')}</div>
  </section>`;
}

/* ---------- 节奏面板 ---------- */

function opFilters(d) {
  const opts = d.all.map(c => [c.id, chName(c)]);
  const threadSelect = d.storylines.length
    ? sel('opThread', [['', '全部故事线'], ...d.storylines.map(t => [t, t])], d.u.thread, 'id="opThread"')
    : sel('opThread', [['', '全部故事线']], '', 'id="opThread" disabled');
  return `<div class="opening-filterrow">
    <label class="opening-filter"><span>从</span>${sel('opFrom', opts, d.range.from.id, 'id="opFrom"')}</label>
    <label class="opening-filter"><span>到</span>${sel('opTo', opts, d.range.to.id, 'id="opTo"')}</label>
    <label class="opening-filter opening-storyfilter"><span>故事线</span>${threadSelect}</label>
    <div class="flex opening-range-btns">${btn('openingRangeAll', '全部章节', 'ListChecks', 'tiny soft')}${btn('openingRange3', '开篇三章', 'BookOpen', 'tiny soft')}</div>
  </div>`;
}
function opChapterBrief(list, limit = 4) {
  const names = list.map(c => chName(c));
  return names.slice(0, limit).join('、') + (names.length > limit ? ' 等 ' + names.length + ' 篇' : '');
}
function opObservations(d) {
  const notes = [];
  const infos = d.included.map(c => d.infos.get(c.id));
  if (!d.included.length) {
    notes.push(d.u.thread ? '当前章节范围和故事线筛选下没有入选章节；请放宽范围或换一条故事线。' : '当前筛选范围内没有章节。');
    return notes;
  }
  const stale = infos.filter(i => i.stale).map(i => i.c);
  if (stale.length) notes.push('原稿已更新、章卡待复核：' + opChapterBrief(stale) + '。场景、主视角与人物密度没有使用这些章节的旧标注。');
  const noSeg = infos.filter(i => !i.stale && i.nonempty && !i.seg.provided).map(i => i.c);
  if (noSeg.length) notes.push('未切分片段：' + opChapterBrief(noSeg) + '。场景数按整章一场，章内主视角切换无法观察。');
  const badSeg = infos.filter(i => !i.stale && i.seg.provided && !i.seg.valid).map(i => i.c);
  if (badSeg.length) notes.push('片段标注需复核：' + opChapterBrief(badSeg) + '。这些章节的场景与视角资料未纳入节奏统计。');
  const partial = infos.filter(i => !i.stale && i.seg.provided && i.seg.valid && !i.seg.complete).map(i => i.c);
  if (partial.length) notes.push('片段未连续覆盖全章：' + opChapterBrief(partial) + '。场景数只按已标注片段显示。');
  const noNames = infos.filter(i => !i.stale && i.nonempty && !i.hasNames).map(i => i.c);
  if (noNames.length) notes.push('未填可用出场人物标注：' + opChapterBrief(noNames) + '。人物密度无法计算。');
  const noPov = infos.filter(i => !i.stale && !i.pov).map(i => i.c);
  if (noPov.length) notes.push('未填主视角：' + opChapterBrief(noPov) + '。相邻章的视角变化无法比较。');

  const changes = d.povChanges.filter(x => x.state === '变化');
  if (changes.length) {
    const shown = changes.slice(0, 4).map(x => chName(x.prev) + ' → ' + chName(x.cur) + '（' + x.prevLabel + ' → ' + x.curLabel + '）').join('；');
    notes.push('主视角发生变化的相邻入选章节：' + shown + (changes.length > 4 ? ' 等 ' + changes.length + ' 处' : '') + '。');
  }
  const switched = infos.filter(i => i.internal > 0).map(i => i.c);
  if (switched.length) notes.push('章内记录到视角切换的章节：' + opChapterBrief(switched) + '。可在“场景与主视角”的逐章明细中查看。');

  if (d.wordRows.length > 1) {
    let best = null;
    for (let i = 1; i < d.wordRows.length; i++) {
      const delta = d.wordRows[i].value - d.wordRows[i - 1].value;
      if (!best || Math.abs(delta) > Math.abs(best.delta)) best = { i, delta };
    }
    if (best && best.delta !== 0) {
      const a = d.wordRows[best.i - 1], b = d.wordRows[best.i];
      notes.push('相邻入选章节字数相差最大的一处：' + chName(a.c) + ' → ' + chName(b.c) + '（' + (best.delta > 0 ? '+' : '−') + num(Math.abs(best.delta)) + ' 字）。这里只按数值呈现，供你对照自己的节奏预期。');
    }
  }
  if (d.threadRows.length) {
    const noAdv = d.threadRows.filter(r => !r.advance);
    if (noAdv.length) notes.push('当前范围内未见推进或回收记录的故事线：' + noAdv.map(r => r.thread).slice(0, 5).join('、') + (noAdv.length > 5 ? ' 等 ' + noAdv.length + ' 条' : '') + '。');
    else if (d.threadRows[0].gap > 0) notes.push('当前范围内距上次推进或回收最久的故事线是「' + d.threadRows[0].thread + '」（' + d.threadRows[0].gap + ' 章未记录推进）；这里不设长线阈值。');
  }
  return notes;
}

function opChapterSeries(rows) {
  return rows.length ? rows.map(r => `<div class="opening-data-row">
    <div class="grow">${linkBtn('read', r.full, r.c.id)}</div>
    <div class="flex opening-data-tags">${tag(num(r.value) + ' 字')}${r.note ? tag(r.note, r.note && r.value == null ? 'amber' : '') : ''}</div>
  </div>`).join('') : '';
}
function opDeltaTag(delta) {
  if (delta === null) return tag('起点');
  if (delta === 0) return tag('与上一入选章持平');
  return tag((delta > 0 ? '较上一入选章 +' : '较上一入选章 −') + num(Math.abs(delta)) + ' 字', '');
}
function opWordPanel(d) {
  const rows = d.wordRows;
  const body = rows.map((r, i) => {
    const delta = i ? r.value - rows[i - 1].value : null;
    return `<div class="opening-data-row"><div class="grow">${linkBtn('read', r.full, r.c.id)}</div><div class="flex opening-data-tags">${tag(num(r.value) + ' 字')}${opDeltaTag(delta)}</div></div>`;
  }).join('');
  return `<section class="card opening-figure">
    <div class="opening-figure-head"><div><h3>章节字数与相邻变化</h3><p class="small">${d.u.thread ? '选了故事线后，只比较入选章节的阅读先后，不拿未入选章节补步。' : '按阅读顺序比较相邻章节。'}字数按正文非空白字符计数。</p></div><div class="flex">${tag(rows.length + ' 章')}${tag('范围 ' + chName(d.range.from) + ' 至 ' + chName(d.range.to))}</div></div>
    ${opSvgBars(rows, { title: '章节字数', axis: '阅读顺序', format: v => num(Math.round(v)), empty: '当前范围内没有章节字数。' })}
    <details class="opening-more"${rows.length <= 14 ? ' open' : ''}><summary>逐章字数与相邻变化 <small>${rows.length} 章</small></summary><div class="opening-data-list">${body}</div></details>
  </section>`;
}
function opSceneText(info) {
  if (info.stale) return '待复核';
  if (!info.nonempty) return '正文为空';
  if (!info.seg.provided) return '1 场（未切段）';
  if (!info.seg.valid) return '片段待复核';
  return info.seg.list.length + ' 场' + (info.sceneIncomplete ? '（片段未覆盖全章）' : '');
}
function opInnerText(info) {
  if (info.stale) return '章内视角待复核';
  if (!info.seg.provided) return '未切段，章内切换未标注';
  if (!info.seg.valid) return '片段待复核';
  if (info.internal == null) return '片段视角未填齐';
  return '章内切换 ' + info.internal + ' 次';
}
function opPovTrack(d) {
  const parts = [];
  d.included.forEach((c, i) => {
    const info = d.infos.get(c.id);
    if (i > 0) {
      const pc = d.povChanges[i - 1];
      const textVal = pc.state === '变化' ? '换视角' : pc.state === '未变化' ? '未变' : pc.state === '待复核' ? '待核' : pc.state === '有缺项' ? '有缺' : '未填';
      const cls = pc.state === '变化' ? 'change' : pc.state === '未变化' ? 'same' : 'unknown';
      parts.push(`<div class="opening-pov-link ${cls}">${esc(textVal)}</div>`);
    }
    const pov = info.stale ? '待复核' : (info.pov || '未填写');
    parts.push(`<div class="opening-pov-node${info.stale ? ' stale' : ''}">
      <div class="opening-pov-chapter">${linkBtn('read', chName(c), c.id)}</div>
      <div class="opening-pov-label"><span>主视角</span><b>${esc(pov)}</b></div>
      <small>${esc(opInnerText(info))}</small>
    </div>`);
  });
  return parts.join('');
}
function opScenePanel(d) {
  const rows = d.sceneRows;
  const detail = d.included.map((c, i) => {
    const info = d.infos.get(c.id);
    const change = i ? d.povChanges[i - 1] : null;
    const seq = info.seg.valid ? info.segPovs.slice(0, 12).map(x => x || '未填').join(' → ') + (info.segPovs.length > 12 ? ' 等 ' + info.segPovs.length + ' 段' : '') : '';
    return `<div class="opening-detail">
      <div class="grow">
        <div class="flex opening-detail-head">${linkBtn('read', chName(c), c.id)}${change ? tag('视角：' + change.state, change.tone) : ''}</div>
        <div class="flex opening-data-tags">${tag('场景：' + opSceneText(info))}${tag('主视角：' + (info.stale ? '待复核' : (info.pov || '未填写')))}${tag(opInnerText(info), info.stale || !info.seg.valid ? 'amber' : '')}</div>
        ${seq ? `<p class="small opening-detail-seq">片段视角顺序：${esc(seq)}</p>` : ''}
      </div>
    </div>`;
  }).join('');
  return `<section class="card opening-figure">
    <div class="opening-figure-head"><div><h3>场景与主视角</h3><p class="small">场景数取有效片段数；未切段时按整章一场。主视角变化只比较章卡填写，章内切换只在片段视角填齐时才计数。</p></div><div class="flex">${tag(rows.length + ' 章')}</div></div>
    ${opSvgBars(rows, { title: '每章场景数', axis: '阅读顺序', format: v => num(Math.round(v)), empty: '当前范围内没有可用的场景数据。' })}
    <div class="opening-pov-block">
      <div class="spread"><h4>章级主视角序列 <small>相邻入选章节</small></h4>${tag('横向滚动查看')}</div>
      <div class="opening-pov-scroll">${opPovTrack(d)}</div>
    </div>
    <details class="opening-more"${rows.length <= 14 ? ' open' : ''}><summary>逐章场景、视角与切换 <small>${rows.length} 章</small></summary><div class="opening-data-list">${detail}</div></details>
  </section>`;
}
function opDensityPanel(d) {
  const rows = d.densityRows;
  const list = rows.map(r => `<div class="opening-data-row">
    <div class="grow">${linkBtn('read', r.full, r.c.id)}</div>
    <div class="flex opening-data-tags">${typeof r.value === 'number' ? tag(r.value.toFixed(2) + ' 人/千字') : tag(r.note || '无法计算', 'amber')}${typeof r.value === 'number' && r.note ? tag(r.note) : ''}</div>
  </div>`).join('');
  return `<section class="card opening-figure">
    <div class="opening-figure-head"><div><h3>人物密度</h3><p class="small">每千字标注人物数：章卡实际出场、主视角与有效片段人物去重后的数量 ÷ 正文字数。未填可用人物标注或正文为空时留空，不当作 0。</p></div><div class="flex">${tag(rows.length + ' 章')}</div></div>
    ${opSvgBars(rows, { title: '人物密度（每千字标注人物数）', axis: '阅读顺序', format: v => v.toFixed(2), empty: '当前范围内没有可计算的人物密度。' })}
    <details class="opening-more"${rows.length <= 14 ? ' open' : ''}><summary>逐章人物密度依据 <small>${rows.length} 章</small></summary><div class="opening-data-list">${list}</div></details>
  </section>`;
}
function opThreadPanel(d) {
  const rows = d.threadRows;
  let body = '';
  if (!rows.length) {
    body = `<p class="opening-empty">${d.u.thread ? '所选故事线在当前范围内没有已确认的事件或故事线卡，无法判断推进。' : '当前范围内没有带故事线名称的已确认事件或故事线卡。'}<br>只写在章卡故事线里的线不会单独算作推进。</p>`;
  } else {
    const max = Math.max(...rows.map(r => r.gap), 1);
    body = rows.map(r => {
      const pct = Math.max(0, Math.min(100, r.gap / max * 100));
      const ref = r.advance || r.first;
      const label = r.advance
        ? '上次推进或回收：' + linkBtn('viewSource', r.advance.name || '未命名', r.advance.id) + '（' + esc(chName(chapter(r.advance.chapter))) + '，' + esc(opT(r.advance.step) || '未标步骤') + '）'
        : '范围内没有推进或回收记录；首次出现：' + linkBtn('viewSource', r.first.name || '未命名', r.first.id) + '（' + esc(chName(chapter(r.first.chapter))) + '）';
      return `<div class="opening-thread-row">
        <div class="opening-thread-title"><b>${esc(r.thread)}</b><small>${r.cards.length} 张事件/故事线卡</small></div>
        <div class="opening-thread-meter" role="img" aria-label="${esc(r.thread + '：范围内 ' + r.gap + ' 章未记录推进或回收')}"><span style="width:${pct.toFixed(1)}%"></span></div>
        <div class="opening-thread-gap"><b>${num(r.gap)}</b><small>章未记录推进</small></div>
        <div class="opening-thread-detail">${label}</div>
      </div>`;
    }).join('');
  }
  return `<section class="card opening-figure">
    <div class="opening-figure-head"><div><h3>故事线推进间隔</h3><p class="small">按筛选范围内的全部章节计算距上次“推进/回收”的章数；不设长短线阈值，只按当前数据排序。只统计已确认、原句仍有效的 事件/故事线 卡。</p></div><div class="flex">${tag(rows.length + ' 条有卡故事线')}${tag('范围 ' + chName(d.range.from) + ' 至 ' + chName(d.range.to))}</div></div>
    <div class="opening-thread-list">${body}</div>
  </section>`;
}
function opRhythmSection(d) {
  const notes = opObservations(d);
  const summary = `<div class="opening-filterline"><div class="flex">${tag('入选 ' + d.included.length + ' 章')}${tag('范围 ' + chName(d.range.from) + ' 至 ' + chName(d.range.to))}${d.u.thread ? tag('故事线：' + d.u.thread, 'jade') : tag('全部故事线')}</div></div>`;
  const obs = `<div class="opening-observations">
    <h3>当前范围观察 <small>只列数据可核对的事实与待补项</small></h3>
    ${notes.length ? `<ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p class="small">当前范围内没有可自动指出的资料缺口。</p>'}
  </div>`;
  const charts = d.included.length ? opWordPanel(d) + opScenePanel(d) + opDensityPanel(d) + opThreadPanel(d) : '';
  return `<section class="opening-block opening-rhythm">
    <div class="opening-block-head">
      <div class="grow"><h2>阅读节奏</h2><p class="small">按章节范围和故事线查看。范围与故事线筛选只影响这一节；开篇三章始终按阅读顺序取前三篇编号章节。图表只比较入选章节的阅读先后，不用未入选章节补步。</p></div>
      <div class="flex">${tag('节奏图表')}</div>
    </div>
    <section class="card opening-filtercard">
      ${opFilters(d)}
      <p class="small opening-filter-note">故事线筛选会纳入章卡故事线命中，或在已确认事件/故事线卡中命中该故事线的章节。未切段的章节，场景数按整章一场；没有可用人物标注的章节，人物密度留空。</p>
    </section>
    ${obs}
    ${d.included.length ? charts : `<section class="card opening-figure">${empty('ChartNoAxesCombined', '当前筛选下没有可绘制的节奏图', d.u.thread ? '先换一条故事线，或放宽章节范围。' : '先选择有效的章节范围。', '')}</section>`}
    ${d.included.length ? summary : ''}
  </section>`;
}

/* ---------- 清单操作 ---------- */

function opAddItem(p) {
  const c = opByPayload(p);
  modal('添加修订事项 · ' + chName(c),
    field('修订事项', area('text', '', '只写这一章要核对、修改或确认的具体事项', 2)) +
    notice('事项绑定到当前第 ' + c.version + ' 稿；旧稿次清单不会被改写。'),
    async o => {
      const t = opT(o.text);
      if (!t) throw Error('请写下要添加的修订事项。');
      await opSaveVersion(p, '已加入当前稿次的清单', (s, cc, rec) => {
        rec.items.push({ id: id(), text: t, done: false });
        rec.updated = today();
      });
    }, '加入清单', 'wide');
}
function opEditItem(p) {
  const c = opByPayload(p);
  const rec = opCurrentRec(state, c.id, c.version);
  if (!rec) throw Error('当前稿次还没有修订清单。');
  const it = opFindItem(rec, p.itemId);
  modal('修改修订事项 · ' + chName(c),
    field('修订事项', area('text', it.text || '', '只写这一章要核对、修改或确认的具体事项', 2)) +
    notice('只改这一项的文字；勾选状态保留，旧稿次记录不变。'),
    async o => {
      const t = opT(o.text);
      if (!t) throw Error('修订事项不能为空。');
      await opSaveVersion(p, '修订事项已更新', (s, cc, r) => {
        const item = opFindItem(r, p.itemId);
        item.text = t;
        r.updated = today();
      });
    }, '保存事项', 'wide');
}
function opEditNote(p) {
  const c = opByPayload(p);
  const rec = opCurrentRec(state, c.id, c.version);
  modal('本章备注 · ' + chName(c),
    field('备注', area('note', rec?.note || '', '写下这一稿的核对结论、疑问或下一步，不写进正文', 6)) +
    notice('备注绑定到当前第 ' + c.version + ' 稿，旧稿次备注会单独留档。'),
    async o => {
      const n = String(o.note ?? '').replace(/\r\n?/g, '\n').trim();
      await opSaveVersion(p, '本章备注已保存', (s, cc, r) => {
        r.note = n;
        r.updated = today();
      });
    }, '保存备注', 'wide');
}

/* ---------- 页面数据 ---------- */

function opBuild() {
  const all = opNumbered();
  const rank = new Map(all.map((c, i) => [c.id, i]));
  const infos = new Map(all.map(c => [c.id, opInfo(c)]));
  const u = opUI();
  const events = activeCards().filter(k => k.type === '事件' || k.type === '故事线');
  const storylines = opStorylines(all, events, rank);
  if (u.thread && !storylines.includes(u.thread)) u.thread = '';
  const range = opRange(all, u);
  let included = range.chapters.slice();
  if (u.thread) {
    const hit = new Set(events.filter(k => splitName(k.thread || '').includes(u.thread)).map(k => k.chapter));
    included = included.filter(c => hit.has(c.id) || (!c.stale && splitName(c.thread || '').includes(u.thread)));
  }
  const rows = opRows(included, infos);
  const firstSlots = [0, 1, 2].map(i => opFirstSlot(i, all, infos));
  const povChanges = opPovChanges(included, infos);
  return {
    u, all, rank, infos, firstSlots, storylines, events, range, included, povChanges,
    threadRows: opThreadRows(range, u.thread, events, rank),
    ...rows
  };
}

/* ---------- 页面 ---------- */

pages.opening = () => {
  const all = opNumbered();
  if (!all.length) {
    return pageHead('开篇与节奏', '只用带章次的稿件核对前三个编号章节；先要有稿件，才谈开篇与节奏。', btn('go', '稿件库', 'BookOpen', 'primary', 'library')) +
      panel('', empty('BookOpen', '还没有带章次的稿件', '这里的前三章核对与节奏图都按章节阅读顺序定位。先导入稿件并填写章次，再回来核对。', btn('go', '去稿件库', 'BookOpen', '', 'library')));
  }
  const d = opBuild();
  const head = pageHead('开篇与节奏', '用前面三个编号章节核对开头、结尾、章尾钩子、主视角与人物承接；节奏图按章节范围和故事线查看。资料缺口会直接标明，不补写原稿，也不生成正文。',
    btn('openingExport', '导出观察与待办', 'Download') + btn('openingDirector', '交给导演任务夹', 'MessagesSquare', 'primary'));
  return head + opFirstSection(d) + opRhythmSection(d);
};

hooks.opening = () => {
  const o = opUI();
  const all = opNumbered();
  const from = $('#opFrom'), to = $('#opTo'), thread = $('#opThread');
  const ids = all.map(c => c.id);
  const at = v => ids.indexOf(v);
  if (from) from.onchange = () => {
    const i = at(from.value), j = at(o.to);
    if (i < 0) return;
    if (j >= 0 && i > j) { o.from = from.value; o.to = from.value; }
    else o.from = from.value;
    render();
  };
  if (to) to.onchange = () => {
    const i = at(o.from), j = at(to.value);
    if (j < 0) return;
    if (i >= 0 && i > j) { o.from = to.value; o.to = to.value; }
    else o.to = to.value;
    render();
  };
  if (thread) thread.onchange = () => { o.thread = thread.value; render(); };
};

Object.assign(actions, {
  openingRangeAll() { const o = opUI(); o.from = ''; o.to = ''; render(); },
  openingRange3() {
    const all = opNumbered(), o = opUI();
    if (!all.length) return;
    o.from = all[0].id;
    o.to = (all[2] || all[all.length - 1]).id;
    render();
  },
  openingAdd(v) { opAddItem(opDecode(v)); },
  openingEdit(v) { opEditItem(opDecode(v)); },
  openingNote(v) { opEditNote(opDecode(v)); },
  openingItemDone(v) {
    const p = opDecode(v);
    return opSaveVersion(p, '本章清单已更新', (s, c, rec) => {
      const it = opFindItem(rec, p.itemId);
      it.done = !it.done;
      rec.updated = today();
    });
  },
  openingItemDelete(v) {
    const p = opDecode(v);
    return opSaveVersion(p, '已从当前稿次移除此项', (s, c, rec) => {
      const i = rec.items.findIndex(x => x.id === p.itemId);
      if (i < 0) throw Error('这项修订事项已经不存在，请回到页面重新核对。');
      rec.items.splice(i, 1);
      rec.updated = today();
    });
  },
  openingDone(v) {
    const p = opDecode(v);
    return opSaveVersion(p, '本章完成状态已更新', (s, c, rec) => {
      rec.done = !rec.done;
      rec.updated = today();
    });
  },
  openingDirector() { ui.purpose = '开篇三章'; ui.extract = ''; go('agent'); },
  openingExport() { opExportOpening(); }
});

/* ---------- 导出 ---------- */

function opMdLine(v) {
  return String(v ?? '').split(/\r\n?|\n/).map(x => x.trim()).filter(Boolean).join(' ');
}
function opMdQuote(v) {
  return String(v ?? '').split(/\r\n?|\n/).map(x => '> ' + x).join('\n');
}
function opMdDelta(delta) {
  if (delta === null) return '起点';
  if (delta === 0) return '与上一入选章持平';
  return (delta > 0 ? '较上一入选章 +' : '较上一入选章 −') + num(Math.abs(delta)) + ' 字';
}
function opMdChecklist(c) {
  const out = [];
  const rec = opCurrentRec(state, c.id, c.version);
  const old = opOldRecs(state, c.id, c.version);
  out.push('**作者修订清单（第 ' + String(c.version) + ' 稿）**', '');
  if (rec) {
    const items = Array.isArray(rec.items) ? rec.items : [];
    out.push('- 当前稿次完成：' + (rec.done ? '是' : '否') + '（手动标记，不等同于事项全部勾选）');
    out.push('- 当前稿次已勾：' + items.filter(i => i.done).length + ' / ' + items.length + (rec.updated ? '；更新时间：' + opMdLine(rec.updated) : ''));
    if (items.length) items.forEach(it => out.push('- [' + (it.done ? 'x' : ' ') + '] ' + opMdLine(it.text)));
    else out.push('- 当前稿次还没有修订事项。');
    if (opT(rec.note)) out.push('', '作者备注：', '', opMdQuote(rec.note));
    else out.push('- 作者备注：还没填写。');
  } else {
    out.push('- 当前稿次还没有清单记录；旧稿次记录不套用到当前稿次。');
  }
  out.push('');
  if (old.length) {
    old.forEach(r => {
      const items = Array.isArray(r.items) ? r.items : [];
      out.push('**旧稿次 第 ' + String(r.version ?? '?') + ' 稿（留档，不计入当前稿次）**', '');
      out.push('- 当时完成：' + (r.done ? '是' : '否'));
      if (items.length) items.forEach(it => out.push('- [' + (it.done ? 'x' : ' ') + '] ' + opMdLine(it.text)));
      else out.push('- 当时没有清单事项。');
      if (opT(r.note)) out.push('', '当时备注：', '', opMdQuote(r.note));
      out.push('');
    });
  }
  return out;
}

function opExportOpening() {
  const d = opBuild();
  const out = [];
  const present = d.firstSlots.filter(s => !s.missing).length;
  const missing = 3 - present;
  out.push('# 开篇与节奏：观察与待办', '');
  out.push('- 导出时间：' + today());
  out.push('- 编号章节：' + d.all.length + ' 篇');
  out.push('- 开篇三章：按阅读顺序取前三个编号章节；当前已有 ' + present + ' 篇，缺 ' + missing + ' 篇。');
  out.push('- 节奏范围：' + chName(d.range.from) + ' 至 ' + chName(d.range.to) + '；故事线：' + (d.u.thread || '全部故事线') + '；入选 ' + d.included.length + ' 章。');
  out.push('- 口径：引文均取当前正文原句；资料缺口按“待复核 / 未填写 / 待补”显示，不以 0 或通过与否代替；不生成正文，不使用平台阈值，不打分。');
  out.push('');

  out.push('## 一、开篇三章逐章核对', '');
  d.firstSlots.forEach(slot => {
    if (slot.missing) {
      out.push('### 开篇第 ' + slot.slot + ' 篇｜缺失', '');
      out.push('稿件库里没有这个阅读顺序位置的编号章节；没有补写，也没有用散稿占位。', '');
      return;
    }
    const c = slot.c, info = slot.info, paras = opParagraphs(c);
    const words = len(c.text);
    const mainPov = info.stale ? '待复核' : (info.pov || '未填写');
    out.push('### 开篇第 ' + slot.slot + ' 篇｜' + chName(c), '');
    out.push('- 章节：' + chName(c));
    out.push('- 稿次：第 ' + String(c.version) + ' 稿' + (info.stale ? '（原稿已更新，章卡待复核）' : ''));
    out.push('- 正文字数：' + num(words) + ' 字（不计空白字符）');
    out.push('- 主视角：' + mainPov);
    if (opT(c.source)) out.push('- 来源：' + opMdLine(c.source));
    if (info.stale) out.push('- 片段与人物：待复核');
    else out.push('- 片段：' + (info.seg.provided ? (info.seg.valid ? info.seg.list.length + ' 段' + (info.seg.complete ? '' : '（未连续覆盖全章）') : '待复核') : '未切段'));
    out.push('');

    if (info.stale) out.push('> 原稿已更新。章卡、钩子、主视角与人物标注待复核；以下引文只取当前正文。', '');
    if (!paras.length) {
      out.push('**正文为空**，没有开头或结尾原句可核对。', '');
      out.push('**章尾钩子**', '', '- 核对：' + slot.hook.label + '。' + slot.hook.note, '');
    } else {
      out.push('**开头原句**', '', opMdQuote(paras[0]), '');
      out.push('**结尾原句**', '', opMdQuote(paras[paras.length - 1]), '');
      out.push('**章尾钩子**', '', '- 核对：' + slot.hook.label + '。' + slot.hook.note);
      if (slot.hook.hook) out.push('', opMdQuote(slot.hook.hook));
      out.push('');
    }

    out.push('**出场人物**（按章卡实际出场、主视角与有效片段去重；不从正文自动识别人名）', '');
    if (info.stale) out.push('原稿待复核，暂不判断。');
    else if (!info.hasNames) out.push('章卡与有效片段中没有可用的出场人物标注。');
    else {
      if (slot.groups.first.length) out.push('- 本章首次明确出场：' + slot.groups.first.join('、'));
      if (slot.groups.prev.length) out.push('- 此前标注已出现：' + slot.groups.prev.join('、'));
      if (slot.groups.uncertain.length) out.push('- 此前资料不全，是否首次待核：' + slot.groups.uncertain.join('、'));
    }
    out.push('');

    out.push('**连续性问题**（依据当前可核对资料生成，只作检查方向）', '');
    if (slot.questions.length) slot.questions.forEach((q, i) => out.push((i + 1) + '. ' + q));
    else out.push('当前资料不足以生成更有针对性的核对问题。');
    out.push('');
    out.push(...opMdChecklist(c));
    out.push('---', '');
  });

  out.push('## 二、阅读节奏（当前筛选范围）', '');
  out.push('- 范围：' + chName(d.range.from) + ' 至 ' + chName(d.range.to));
  out.push('- 故事线：' + (d.u.thread || '全部故事线'));
  out.push('- 入选章节：' + d.included.length + ' 章');
  out.push('- 使用口径：范围与故事线只影响这一节；开篇三章始终按阅读顺序取前三篇编号章节。未切段按整章一场，未填可用人物标注时人物密度留空；不设长线阈值，不打分。');
  out.push('');

  out.push('### 当前范围观察', '');
  const notes = opObservations(d);
  if (notes.length) notes.forEach(n => out.push('- ' + n));
  else out.push('- 当前范围内没有可自动指出的资料缺口。');
  out.push('');

  out.push('### 章节字数与相邻变化', '');
  if (!d.wordRows.length) out.push('当前筛选范围内没有章节。');
  else d.wordRows.forEach((r, i) => {
    const delta = i ? r.value - d.wordRows[i - 1].value : null;
    out.push('- ' + chName(r.c) + '：' + num(r.value) + ' 字（' + opMdDelta(delta) + '）');
  });
  out.push('');

  out.push('### 场景与主视角', '');
  if (!d.included.length) out.push('当前筛选范围内没有章节。');
  else d.included.forEach((c, i) => {
    const info = d.infos.get(c.id);
    const change = i ? d.povChanges[i - 1] : null;
    out.push('- ' + chName(c) + '：场景 ' + opSceneText(info) + '；主视角 ' + (info.stale ? '待复核' : (info.pov || '未填写')) + '；' + opInnerText(info) + (change ? '；相对上一入选章：' + change.state : ''));
    if (info.seg.valid && info.segPovs.length) {
      const seq = info.segPovs.slice(0, 24).map(x => x || '未填').join(' → ') + (info.segPovs.length > 24 ? ' 等 ' + info.segPovs.length + ' 段' : '');
      out.push('  - 片段视角顺序：' + seq);
    }
  });
  out.push('');

  out.push('### 人物密度', '');
  if (!d.densityRows.length) out.push('当前筛选范围内没有章节。');
  else d.densityRows.forEach(r => {
    if (typeof r.value === 'number') out.push('- ' + chName(r.c) + '：' + r.value.toFixed(2) + ' 人/千字（' + r.note + '）');
    else out.push('- ' + chName(r.c) + '：无法计算（' + (r.note || '资料不足') + '）');
  });
  out.push('');

  out.push('### 故事线推进间隔', '');
  if (!d.threadRows.length) out.push('- ' + (d.u.thread ? '所选故事线在当前范围内没有已确认的事件或故事线卡，无法判断推进。' : '当前范围内没有带故事线名称的已确认事件或故事线卡；只写在章卡故事线里的线不算推进。'));
  else d.threadRows.forEach(r => {
    const ref = r.advance || r.first;
    const fact = r.advance
      ? '上次推进或回收：' + (r.advance.name || '未命名') + '（' + chName(chapter(r.advance.chapter)) + '，' + (opT(r.advance.step) || '未标步骤') + '）'
      : '范围内没有推进或回收记录；首次出现：' + (r.first.name || '未命名') + '（' + chName(chapter(r.first.chapter)) + '）';
    out.push('- 「' + r.thread + '」：范围内 ' + num(r.gap) + ' 章未记录推进；' + r.cards.length + ' 张事件/故事线卡；' + fact + '。');
  });
  out.push('');

  out.push('## 三、未完成事项', '');
  const tasks = [];
  d.firstSlots.forEach(slot => {
    if (slot.missing) { tasks.push('开篇第 ' + slot.slot + ' 篇缺失：稿件库还不足三个编号章节。'); return; }
    const c = slot.c, rec = opCurrentRec(state, c.id, c.version);
    if (!rec) tasks.push('开篇第 ' + slot.slot + ' 篇（' + chName(c) + '，第 ' + c.version + ' 稿）还没有当前稿次的修订清单。');
    else {
      if (!rec.done) tasks.push('开篇第 ' + slot.slot + ' 篇（' + chName(c) + '，第 ' + c.version + ' 稿）尚未标记核对完成。');
      (Array.isArray(rec.items) ? rec.items : []).forEach(it => { if (!it.done) tasks.push('开篇第 ' + slot.slot + ' 篇（' + chName(c) + '）未勾事项：' + opMdLine(it.text)); });
    }
  });

  const scope = new Map();
  d.firstSlots.forEach(s => { if (!s.missing) scope.set(s.c.id, s.c); });
  d.included.forEach(c => scope.set(c.id, c));
  d.all.filter(c => scope.has(c.id)).forEach(c => {
    const info = d.infos.get(c.id);
    if (info.stale) { tasks.push(chName(c) + '：原稿已更新，章卡资料待复核。'); return; }
    if (!info.nonempty) { tasks.push(chName(c) + '：正文为空。'); return; }
    if (!info.pov) tasks.push(chName(c) + '：主视角未填写。');
    if (!info.hasNames) tasks.push(chName(c) + '：没有可用的出场人物标注；人物密度无法计算。');
    if (info.seg.provided && !info.seg.valid) tasks.push(chName(c) + '：片段标注格式、顺序或范围待复核。');
    else if (info.seg.provided && !info.seg.complete) tasks.push(chName(c) + '：片段未连续覆盖全章，场景数只按已标注片段显示。');
    else if (!info.seg.provided) tasks.push(chName(c) + '：未切分片段；场景数按整章一场，章内视角切换未标注。');
  });
  if (tasks.length) tasks.forEach(t => out.push('- ' + t));
  else out.push('- 当前开篇三章与当前节奏筛选范围内，没有页面自动汇总的未完成事项。');
  out.push('');
  out.push('旧稿次清单、备注与完成标记只留档，不计入当前稿次的完成，也不列入上面的当前待办。');
  out.push('');

  download('开篇与节奏_观察与待办_' + today() + '.md', out.join('\n') + '\n', 'text/markdown');
}

})();
