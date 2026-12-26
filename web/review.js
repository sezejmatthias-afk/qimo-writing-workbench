/* 栖墨 · 全书检查：群像统计与全书疑点。所有计算在本机浏览器内完成，不联网、不上传原文。 */
(() => {
'use strict';

const RV_SKIP = new Set(['', '未知', '未明', '无', '暂无', '全知', '全知视角', '不确定', '待定', '不详']);
const RV_EXCLUDED_MODES = new Set(['回忆', '插叙', '梦境', '转述']);
const RV_EXCLUDED_VOICES = new Set(['传闻', '他人转述']);
const RV_FIRM_VOICES = new Set(['', '叙述明示', '人物自述']);
const RV_STRIP = /[\s\u3000，,、．.。！!？?；;：:…—–\-·“”‘’"'（）()【】\[\]《》〈〉「」『』\/\\|｜*＊~～]/g;
const RV_SENT_MIN = 12;

let rvMemo = { state: null, rev: undefined, scan: null };

function rvOrder(v) {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function rvNormalize(t) {
  return String(t || '').replace(RV_STRIP, '');
}

function rvParas(c) {
  return String(c.text || '').split(/\r?\n/).filter(x => x.trim());
}

function rvSegs(c, paras) {
  const total = paras.length;
  const out = [];
  for (const line of String(c.segments || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = line.match(/^\s*(\d+)\s*[-–—]\s*(\d+)\s*[|｜]/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > total) continue;
    const parts = line.split(/[|｜]/).map(s => s.trim());
    out.push({
      a, b,
      pov: parts[1] || '',
      cast: splitName(parts[2] || ''),
      mode: parts[3] || '',
      time: parts[4] || '',
      place: parts[5] || '',
      whole: false,
    });
  }
  if (!out.length) {
    out.push({
      a: total ? 1 : 0, b: total,
      pov: String(c.pov || '').trim(),
      cast: splitName(c.cast || ''),
      mode: '', time: '', place: '', whole: true,
    });
  }
  return out;
}

function rvScan(s) {
  const chapters = Array.isArray(s.chapters) ? s.chapters.map(c=>c.stale?{...c,cast:'',pov:'',segments:'',summary:'',thread:'',hook:''}:c) : [];
  const cards = Array.isArray(s.cards) ? s.cards : [];
  const active = activeCards(s);
  const activeIds = new Set(active.map(k => k.id));
  const chapterIndex = new Map(chapters.map((c, i) => [c.id, i]));
  const chapterById = new Map(chapters.map(c => [c.id, c]));
  const activeByChapter = new Map();
  for (const k of active) {
    if (!activeByChapter.has(k.chapter)) activeByChapter.set(k.chapter, []);
    activeByChapter.get(k.chapter).push(k);
  }

  const personCards = active.filter(k => k.type === '人物');
  const personNames = new Set();
  const aliasCards = new Map();
  for (const k of personCards) {
    const n = String(k.name || '').trim();
    if (!n) continue;
    personNames.add(n);
    for (const alias of splitName(k.alias || '')) {
      if (!aliasCards.has(alias)) aliasCards.set(alias, []);
      aliasCards.get(alias).push(k);
    }
  }

  const people = new Map();
  const pov = new Map();
  const annotated = new Set();
  const repeated = new Map();
  const unannotated = [];
  let totalWords = 0;

  for (let idx = 0; idx < chapters.length; idx++) {
    const c = chapters[idx];
    const paras = rvParas(c);
    const segs = rvSegs(c, paras);
    const owners = new Array(paras.length).fill(null);
    for (const seg of segs) {
      for (let i = seg.a - 1; i <= seg.b - 1; i++) {
        if (i >= 0 && i < paras.length && owners[i] === null) owners[i] = seg;
      }
    }
    const chapterWords = new Map();
    for (let i = 0; i < paras.length; i++) {
      const plen = len(paras[i]);
      totalWords += plen;
      const seg = owners[i];
      const key = seg ? (String(seg.pov || '').trim() || '未知') : '未知';
      pov.set(key, (pov.get(key) || 0) + plen);
      if (!seg) continue;
      const names = new Set(seg.cast);
      const sp = String(seg.pov || '').trim();
      if (sp && !RV_SKIP.has(sp)) names.add(sp);
      for (const n of names) {
        if (!n || RV_SKIP.has(n)) continue;
        let w = chapterWords.get(n);
        if (!w) {
          w = { scene: 0, pov: 0 };
          chapterWords.set(n, w);
        }
        w.scene += plen;
        if (sp === n) w.pov += plen;
      }
    }

    for (const raw of String(c.text || '').split(/[。！？!?；;\n]+/)) {
      const t = raw.trim();
      if (!t) continue;
      const norm = rvNormalize(t);
      if ([...norm].length < RV_SENT_MIN) continue;
      let item = repeated.get(norm);
      if (!item) {
        item = { sample: t.length > 200 ? t.slice(0, 200) + '…' : t, count: 0, chapters: new Map() };
        repeated.set(norm, item);
      }
      item.count++;
      item.chapters.set(c.id, (item.chapters.get(c.id) || 0) + 1);
    }

    const inChapter = new Map();
    const add = (name, src) => {
      const n = String(name || '').trim();
      if (!n || RV_SKIP.has(n)) return;
      let e = inChapter.get(n);
      if (!e) {
        e = { sources: new Set() };
        inChapter.set(n, e);
      }
      e.sources.add(src);
    };
    for (const n of splitName(c.cast || '')) {
      add(n, '出场标注');
      if (n && !RV_SKIP.has(n)) annotated.add(n);
    }
    const cpov = String(c.pov || '').trim();
    if (cpov && !RV_SKIP.has(cpov)) {
      add(cpov, '主视角标注');
      annotated.add(cpov);
    }
    for (const seg of segs) {
      if (seg.whole) continue;
      for (const n of seg.cast) {
        add(n, '片段标注');
        if (n && !RV_SKIP.has(n)) annotated.add(n);
      }
      const sp = String(seg.pov || '').trim();
      if (sp && !RV_SKIP.has(sp)) {
        add(sp, '片段视角');
        annotated.add(sp);
      }
    }
    for (const k of activeByChapter.get(c.id) || []) {
      if (k.type === '人物') {
        add(k.name, '设定卡');
      } else if (k.type === '事件' || k.type === '故事线') {
        for (const n of splitName(k.people || '')) add(n, '设定卡');
      }
    }
    for (const [name, e] of inChapter) {
      let p = people.get(name);
      if (!p) {
        p = { name, chapters: [], count: 0, sceneWords: 0, povWords: 0 };
        people.set(name, p);
      }
      p.chapters.push({ idx, id: c.id, label: chName(c), sources: [...e.sources] });
      p.count = p.chapters.length;
      const w = chapterWords.get(name);
      if (w) {
        p.sceneWords += w.scene;
        p.povWords += w.pov;
      }
    }

    if (!String(c.cast || '').trim() && !String(c.pov || '').trim() && !String(c.segments || '').trim() && !(activeByChapter.get(c.id) || []).length) {
      unannotated.push({ id: c.id, label: chName(c), idx });
    }
  }

  const peopleArr = [...people.values()].sort((a, b) => b.sceneWords - a.sceneWords || b.count - a.count || a.name.localeCompare(b.name, 'zh'));
  for (const p of peopleArr) {
    const last = p.chapters[p.chapters.length - 1];
    p.lastIdx = last.idx;
    p.lastId = last.id;
    p.lastLabel = last.label;
  }

  const povTotal = [...pov.values()].reduce((a, b) => a + b, 0);
  const povRows = [...pov.entries()]
    .map(([name, words]) => ({ name, words, share: povTotal ? words / povTotal * 100 : 0 }))
    .sort((a, b) => b.words - a.words || a.name.localeCompare(b.name, 'zh'));

  const repeats = [...repeated.values()]
    .filter(v => v.chapters.size >= 2)
    .map(v => ({
      text: v.sample,
      count: v.count,
      chapters: [...v.chapters.entries()]
        .map(([id, n]) => {
          const c = chapterById.get(id);
          return { id, label: c ? chName(c) : '未知章节', n: n };
        })
        .sort((a, b) => (chapterIndex.get(a.id) ?? 1e9) - (chapterIndex.get(b.id) ?? 1e9)),
    }))
    .sort((a, b) => b.chapters.length - a.chapters.length || b.count - a.count || b.text.length - a.text.length);

  const aliases = [];
  for (const k of personCards) {
    const list = splitName(k.alias || '');
    if (!list.length) continue;
    const c = chapterById.get(k.chapter);
    for (const alias of list) {
      aliases.push({
        name: String(k.name || ''),
        alias,
        aliasKind: String(k.aliasKind || ''),
        speaker: String(k.speaker || ''),
        occasion: String(k.occasion || ''),
        chapterId: k.chapter,
        chapterLabel: c ? chName(c) : '未关联章节',
      });
    }
  }
  aliases.sort((a, b) => a.name.localeCompare(b.name, 'zh') || a.alias.localeCompare(b.alias, 'zh'));

  const aliasIssues = [];
  const issueSeen = new Set();
  const addIssue = (t) => {
    if (!issueSeen.has(t)) {
      issueSeen.add(t);
      aliasIssues.push(t);
    }
  };
  const nameCards = new Map();
  for (const k of personCards) {
    const n = String(k.name || '').trim();
    if (!n) continue;
    if (!nameCards.has(n)) nameCards.set(n, []);
    nameCards.get(n).push(k);
  }
  for (const [n, list] of nameCards) {
    if (list.length > 1) addIssue('人物卡“' + n + '”有 ' + list.length + ' 张同名卡，请确认是否为同一人。');
  }
  const otherTypes = new Map();
  for (const k of active) {
    if (k.type === '人物') continue;
    const n = String(k.name || '').trim();
    if (!n) continue;
    if (!otherTypes.has(n)) otherTypes.set(n, new Set());
    otherTypes.get(n).add(k.type);
  }
  for (const n of nameCards.keys()) {
    if (otherTypes.has(n)) addIssue('“' + n + '”同时用作人物与' + [...otherTypes.get(n)].join('、') + '名称，注意同名歧义。');
  }
  for (const [alias, list] of aliasCards) {
    const names = [...new Set(list.map(k => String(k.name || '').trim()).filter(Boolean))];
    if (names.length > 1) addIssue('称谓“' + alias + '”同时指向 ' + names.join('、') + '，请区分使用者。');
    if (nameCards.has(alias) && names.some(n => n !== alias)) addIssue('称谓“' + alias + '”与人物“' + alias + '”同名，注意同名歧义。');
    for (const k of list) {
      const c = chapterById.get(k.chapter);
      if (c && !String(c.text || '').includes(alias)) addIssue('称谓“' + alias + '”未见于当前正文（' + String(k.name || '') + ' 的设定卡）。');
    }
  }

  const unlinkedCast = [...annotated].filter(n => !personNames.has(n)).sort((a, b) => a.localeCompare(b, 'zh'));
  const cardNoCast = [...personNames].filter(n => !annotated.has(n)).sort((a, b) => a.localeCompare(b, 'zh'));

  const deaths = active.filter(k => k.life === '死亡').map(k => {
    const c = chapterById.get(k.chapter);
    const voice = String(k.voice || '').trim();
    return {
      id: k.id,
      name: String(k.name || ''),
      people: splitName(k.people || ''),
      order: rvOrder(k.order),
      orderText: String(k.order ?? '').trim(),
      mode: String(k.mode || '').trim(),
      voice,
      firm: RV_FIRM_VOICES.has(voice),
      chapterId: k.chapter,
      chapterLabel: c ? chName(c) : '未关联章节',
    };
  }).sort((a, b) => (a.order == null ? Infinity : a.order) - (b.order == null ? Infinity : b.order) || a.name.localeCompare(b.name, 'zh'));

  const timelineIssues = [];
  const deathConflicts = [];
  const byPersonDeaths = new Map();
  for (const d of deaths) {
    if (!d.firm || d.order == null || !d.people.length) continue;
    for (const person of d.people) {
      if (!byPersonDeaths.has(person)) byPersonDeaths.set(person, []);
      byPersonDeaths.get(person).push(d);
    }
  }
  const timelineSeen = new Set();
  for (const [person, list] of byPersonDeaths) {
    if (list.length > 1) {
      const orders = [...new Set(list.map(d => d.order))];
      if (orders.length > 1) deathConflicts.push('“' + person + '”有 ' + list.length + ' 条已确认死亡记录，世界时间排序为 ' + orders.join('、') + '，请核对哪条成立。');
    }
    for (const d of list) {
      for (const k of active) {
        if (k.id === d.id) continue;
        if (k.type !== '事件' && k.type !== '故事线') continue;
        const o = rvOrder(k.order);
        if (o == null || o <= d.order) continue;
        if (!splitName(k.people || '').includes(person)) continue;
        if (RV_EXCLUDED_MODES.has(String(k.mode || '').trim())) continue;
        if (RV_EXCLUDED_VOICES.has(String(k.voice || '').trim())) continue;
        const key = person + '|' + d.id + '|' + k.id;
        if (timelineSeen.has(key)) continue;
        timelineSeen.add(key);
        const c = chapterById.get(k.chapter);
        timelineIssues.push({
          person,
          deathId: d.id,
          deathName: d.name,
          deathOrder: d.order,
          deathChapterId: d.chapterId,
          deathChapterLabel: d.chapterLabel,
          laterId: k.id,
          laterName: String(k.name || ''),
          laterOrder: o,
          laterMode: String(k.mode || '').trim(),
          laterVoice: String(k.voice || '').trim(),
          chapterId: k.chapter,
          chapterLabel: c ? chName(c) : '未关联章节',
        });
      }
    }
  }
  timelineIssues.sort((a, b) => a.person.localeCompare(b.person, 'zh') || a.laterOrder - b.laterOrder);

  const hintGroups = new Map();
  for (const k of cards) {
    const h = String(k.hint || '').trim();
    if (!h) continue;
    if (!hintGroups.has(h)) hintGroups.set(h, []);
    hintGroups.get(h).push(k);
  }
  const foreshadows = [];
  let draftHints = 0;
  let recoveredCount = 0;
  for (const [hint, list] of hintGroups) {
    const confirmed = list.filter(k => activeIds.has(k.id));
    if (!confirmed.length) {
      draftHints++;
      continue;
    }
    const recovered = confirmed.some(k => String(k.step || '').trim() === '回收');
    if (recovered) recoveredCount++;
    const steps = confirmed.slice().sort((a, b) => (chapterIndex.get(a.chapter) ?? 1e9) - (chapterIndex.get(b.chapter) ?? 1e9)).map(k => {
      const c = chapterById.get(k.chapter);
      return {
        id: k.id,
        name: String(k.name || ''),
        step: String(k.step || '').trim(),
        status: String(k.status || ''),
        chapterId: k.chapter,
        chapterLabel: c ? chName(c) : '未关联章节',
      };
    });
    foreshadows.push({
      hint,
      thread: String((list.find(k => k.thread) || {}).thread || ''),
      pending: !recovered,
      recovered,
      steps,
      draftRecovery: list.some(k => k.status !== '已确认' && String(k.step || '').trim() === '回收'),
      firstIdx: Math.min(...steps.map(x => chapterIndex.get(x.chapterId) ?? 1e9)),
    });
  }
  foreshadows.sort((a, b) => (a.pending ? 0 : 1) - (b.pending ? 0 : 1) || a.firstIdx - b.firstIdx || a.hint.localeCompare(b.hint, 'zh'));
  const pendingForeshadows = foreshadows.filter(f => f.pending);

  const unfiled = chapters.filter(c => !c.number).map(c => ({
    id: c.id, label: chName(c), words: c.words ?? len(c.text), source: String(c.source || ''),
  }));

  const pendingReview = cards.filter(k => k.status === '待复核' || k.status === '草稿').map(k => {
    const c = chapterById.get(k.chapter);
    return {
      id: k.id,
      name: String(k.name || ''),
      type: String(k.type || ''),
      status: String(k.status || ''),
      chapterId: k.chapter,
      chapterLabel: c ? chName(c) : '未关联章节',
      cardVersion: k.version,
      chapterVersion: c ? c.version : null,
    };
  });

  
  const brokenRefs = cards.filter(k => k.status === '已确认' && !activeIds.has(k.id)).map(k => {
    const c = chapterById.get(k.chapter);
    let reason;
    if (!c) reason = '关联稿件不存在';
    else if (!c.number) reason = '所属稿件尚未归章';
    else if (k.version !== c.version) reason = '引用停留在第 ' + (k.version ?? '?') + ' 稿，当前已到第 ' + (c.version ?? '?') + ' 稿';
    else if (!String(c.text || '').includes(k.quote)) reason = '原句未能在当前正文中逐字找到';
    else reason = '未满足引用条件';
    return {
      id: k.id,
      name: String(k.name || ''),
      type: String(k.type || ''),
      reason,
      chapterId: k.chapter,
      chapterLabel: c ? chName(c) : '未关联章节',
    };
  });

  const issueCount = repeats.length + aliasIssues.length + timelineIssues.length + deathConflicts.length +
    pendingForeshadows.length + pendingReview.length + brokenRefs.length + unfiled.length + unannotated.length;

  return {
    chapters: chapters.length,
    totalWords,
    people: peopleArr,
    peopleCount: peopleArr.length,
    povRows,
    povTotal,
    repeats,
    aliases,
    aliasIssues,
    unlinkedCast,
    cardNoCast,
    deaths,
    timelineIssues,
    deathConflicts,
    foreshadows,
    pendingForeshadows,
    draftHints,
    recoveredCount,
    unfiled,
    pendingReview,
    brokenRefs,
    unannotated,
    issueCount,
  };
}

function rvGet() {
  if (rvMemo.state === state && rvMemo.rev === state.rev) return rvMemo.scan;
  const scan = rvScan(state);
  rvMemo = { state, rev: state.rev, scan };
  return scan;
}

function rvBar(pct, cls) {
  const w = Math.max(0, Math.min(100, Number(pct) || 0));
  return `<div class="rv-bar ${cls || ''}"><i style="width:${w.toFixed(1)}%"></i></div>`;
}

function rvStat(label, value, sub) {
  return `<div class="rv-stat"><small>${esc(label)}</small><b>${esc(value)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
}

function rvPersonRow(p, rank, maxScene) {
  const pct = maxScene > 0 ? p.sceneWords / maxScene * 100 : 0;
  const recent = p.lastId ? linkBtn('read', p.lastLabel, p.lastId) : muted('未知');
  return `<div class="rv-person">
    <div class="rv-who"><span class="rv-rank">${String(rank).padStart(2, '0')}</span><button type="button" class="rv-name" ${attrs('rvPerson', p.name)} title="查看出场章节与来源">${esc(p.name)}</button>
      <small>出场 ${p.count} 章 · 最近 ${recent}</small></div>
    <div class="rv-bars">${rvBar(pct)}<small>戏份约 ${num(p.sceneWords)} 字 · 主视角 ${num(p.povWords)} 字</small></div>
  </div>`;
}

function rvPovRow(r) {
  const cls = r.name === '未知' ? 'rv-unknown' : '';
  return `<div class="rv-pov ${cls}"><div class="rv-povhead"><b>${esc(r.name)}</b><span>${r.share.toFixed(1)}%</span></div>${rvBar(r.share)}<small>${num(r.words)} 字</small></div>`;
}

function rvRepeatRow(r) {
  return `<div class="rv-repeat">
    <p class="rv-quote">${esc(r.text)}</p>
    <div class="rv-links"><small>共 ${num(r.count)} 次 · 跨 ${r.chapters.length} 章</small>${r.chapters.map(ch => linkBtn('read', ch.label + ' ×' + ch.n, ch.id)).join('')}</div>
  </div>`;
}

function rvAliasRow(a) {
  return `<div class="row rv-row"><div class="grow"><b>${esc(a.name)}</b> ${tag(a.alias, 'rose')}${a.aliasKind ? ` <small>${esc(a.aliasKind)}</small>` : ''}
    <p>${a.speaker ? '说话人：' + esc(a.speaker) : '说话人未注明'}${a.occasion ? '　场合：' + esc(a.occasion) : ''}</p></div>${linkBtn('read', a.chapterLabel, a.chapterId)}</div>`;
}

function rvForeshadowRow(f) {
  const steps = f.steps.map(s => `<span class="rv-step">${tag(s.step || '未标阶段', s.step === '回收' ? 'jade' : s.step === '埋下' ? 'rose' : 'amber')}<b>${esc(s.name || '未命名')}</b>${linkBtn('read', s.chapterLabel, s.chapterId)}${s.status !== '已确认' ? tag(s.status || '未确认', 'amber') : ''}</span>`).join('');
  return `<div class="rv-fs"><div class="rv-fshead"><b>${esc(f.hint)}</b>${f.thread ? tag(f.thread, 'blue') : ''}${tag('待回收', 'amber')}</div><div class="rv-steps">${steps}</div>${f.draftRecovery ? '<small>另有回收卡尚未确认，未计入。</small>' : ''}</div>`;
}

function rvMdLine(t) {
  return String(t ?? '').replace(/\r?\n/g, ' ');
}

function rvMarkdown(s) {
  const r = rvScan(s);
  const out = [];
  out.push('# 《' + rvMdLine(s.profile?.title || '未命名作品') + '》全书检查');
  out.push('');
  out.push('> 生成于 ' + today() + '。依据章节标注（出场人物、主视角、片段）与已确认设定卡计算；缺失标注标为“未知”，疑点仅供复核，不作定论。');
  out.push('');
  out.push('## 概览');
  out.push('');
  out.push('- 稿件：' + r.chapters + ' 份（待归章 ' + r.unfiled.length + ' 份）');
  out.push('- 正文：约 ' + r.totalWords + ' 字（非空段落去空白）');
  out.push('- 群像：' + r.peopleCount + ' 人；视角分类：' + r.povRows.length + ' 类');
  out.push('- 待看项：' + r.issueCount + ' 项');
  out.push('  - 跨章重复长句：' + r.repeats.length + ' 组');
  out.push('  - 称谓与同名疑点：' + r.aliasIssues.length + ' 条');
  out.push('  - 死亡后出场/死亡冲突：' + (r.timelineIssues.length + r.deathConflicts.length) + ' 条');
  out.push('  - 待回收伏笔：' + r.pendingForeshadows.length + ' 条');
  out.push('  - 待复核引用：' + r.pendingReview.filter(k => k.status === '待复核').length + ' 条；草稿引用：' + r.pendingReview.filter(k => k.status === '草稿').length + ' 条；失效引用：' + r.brokenRefs.length + ' 条');
  out.push('  - 未归章：' + r.unfiled.length + ' 份；未标注稿件：' + r.unannotated.length + ' 份');
  out.push('');
  out.push('## 群像出场与戏份');
  out.push('');
  out.push('按章去重；戏份为同场片段字数（同场人物各计一次，可重叠）；主视角为担任片段视角的字数。');
  out.push('');
  if (!r.people.length) out.push('（没有可统计的人物标注或已确认人物卡）');
  for (const p of r.people) {
    out.push('- ' + rvMdLine(p.name) + '：出场 ' + p.count + ' 章；戏份约 ' + p.sceneWords + ' 字；主视角 ' + p.povWords + ' 字；最近出场 ' + rvMdLine(p.lastLabel));
    out.push('  - 出场章节：' + p.chapters.map(ch => rvMdLine(ch.label) + '（' + ch.sources.join('、') + '）').join('；'));
  }
  out.push('');
  out.push('## 视角占比');
  out.push('');
  out.push('片段未覆盖的段落计入“未知”，未知也参与占比。');
  out.push('');
  if (!r.povRows.length) out.push('（暂无正文）');
  for (const row of r.povRows) out.push('- ' + rvMdLine(row.name) + '：' + row.share.toFixed(1) + '%（' + row.words + ' 字）');
  out.push('');
  out.push('## 跨章重复长句（去标点后不少于 ' + RV_SENT_MIN + ' 字）');
  out.push('');
  if (!r.repeats.length) out.push('（未发现）');
  r.repeats.slice(0, 100).forEach(item => {
    out.push('- “' + rvMdLine(item.text) + '” — 共 ' + item.count + ' 次，跨 ' + item.chapters.length + ' 章：' + item.chapters.map(ch => rvMdLine(ch.label) + ' ×' + ch.n).join('；'));
  });
  if (r.repeats.length > 100) out.push('- （其余 ' + (r.repeats.length - 100) + ' 组从略）');
  out.push('');
  out.push('## 称谓线索与同名歧义');
  out.push('');
  if (r.aliases.length) {
    out.push('### 已确认称谓');
    out.push('');
    for (const a of r.aliases) out.push('- ' + rvMdLine(a.name) + ' ← “' + rvMdLine(a.alias) + '”' + (a.aliasKind ? '（' + rvMdLine(a.aliasKind) + '）' : '') + (a.speaker ? '；说话人：' + rvMdLine(a.speaker) : '；说话人未注明') + (a.occasion ? '；场合：' + rvMdLine(a.occasion) : '') + '；' + rvMdLine(a.chapterLabel));
  } else out.push('（还没有带称谓的已确认人物卡）');
  out.push('');
  if (r.aliasIssues.length) {
    out.push('### 疑点');
    out.push('');
    for (const t of r.aliasIssues) out.push('- ' + rvMdLine(t));
  } else {
    out.push('### 疑点');
    out.push('');
    out.push('（未发现称谓冲突或同名歧义）');
  }
  if (r.unlinkedCast.length) {
    out.push('');
    out.push('- 有出场标注但尚无已确认人物卡：' + rvMdLine(r.unlinkedCast.join('、')));
  }
  if (r.cardNoCast.length) {
    out.push('');
    out.push('- 有已确认人物卡但未见章节标注出场：' + rvMdLine(r.cardNoCast.join('、')));
  }
  out.push('');
  out.push('## 世界时间与死亡疑点');
  out.push('');
  out.push('仅比较有世界时间排序值、出处为叙述明示或人物自述的已确认卡。回忆、插叙、梦境及转述不参与比较。死亡事件的参与者只填写逝者。');
  out.push('');
  if (!r.deaths.length) out.push('（暂无已确认的死亡记录）');
  for (const d of r.deaths) out.push('- 死亡记录：' + rvMdLine(d.name || '未命名') + '；人物：' + rvMdLine(d.people.join('、') || '未知') + '；时间排序值　' + rvMdLine(d.orderText || '未知') + '；来源：' + rvMdLine(d.voice || '未注明') + '；叙述：' + rvMdLine(d.mode || '未注明') + '；' + rvMdLine(d.chapterLabel));
  if (r.deathConflicts.length) {
    out.push('');
    out.push('### 死亡记录冲突');
    for (const t of r.deathConflicts) out.push('- ' + rvMdLine(t));
  }
  if (r.timelineIssues.length) {
    out.push('');
    out.push('### 死亡后出场疑点');
    for (const t of r.timelineIssues) out.push('- ' + rvMdLine(t.person) + '：死亡记录“' + rvMdLine(t.deathName || '未命名') + '”的时间排序值 ' + t.deathOrder + ' 之后，出场卡“' + rvMdLine(t.laterName || '未命名') + '”的时间排序值 ' + t.laterOrder + (t.laterMode || t.laterVoice ? '（叙述 ' + rvMdLine(t.laterMode || '未注明') + '，来源 ' + rvMdLine(t.laterVoice || '未注明') + '）' : '（标注未明）') + '；死亡章 ' + rvMdLine(t.deathChapterLabel) + '；出场章 ' + rvMdLine(t.chapterLabel));
  } else {
    out.push('');
    out.push('（未发现可按世界时间核对的死亡后出场疑点）');
  }
  const skippedDeaths = r.deaths.filter(d => !d.firm || d.order == null || !d.people.length).length;
  if (skippedDeaths) {
    out.push('');
    out.push('- 另有 ' + skippedDeaths + ' 条死亡记录因来源待核、缺少世界时间排序值或未指明人物，未纳入排序比较。');
  }
  out.push('');
  out.push('## 待回收伏笔');
  out.push('');
  out.push('按伏笔编号分组。只统计出处仍然有效的已确认卡。');
  out.push('');
  if (!r.pendingForeshadows.length) out.push('（目前没有待回收的伏笔）');
  for (const f of r.pendingForeshadows) {
    out.push('- ' + rvMdLine(f.hint) + (f.thread ? '（' + rvMdLine(f.thread) + '）' : ''));
    for (const st of f.steps) out.push('  - ' + (st.step || '未标阶段') + '：' + rvMdLine(st.name || '未命名') + '（' + rvMdLine(st.chapterLabel) + (st.status !== '已确认' ? '，' + rvMdLine(st.status || '未确认') : '') + '）');
    if (f.draftRecovery) out.push('  - 另有回收卡尚未确认，未计入。');
  }
  out.push('');
  out.push('- 已回收：' + r.recoveredCount + ' 条；尚无有效出处的伏笔编号：' + r.draftHints + ' 个。');
  out.push('');
  out.push('## 归章与引用复核');
  out.push('');
  out.push('### 未归章');
  if (!r.unfiled.length) out.push('（所有稿件都已归章）');
  for (const u of r.unfiled) out.push('- ' + rvMdLine(u.label) + '（' + rvMdLine(u.source || '来源未知') + '，约 ' + u.words + ' 字）');
  out.push('');
  out.push('### 待复核与草稿引用');
  if (!r.pendingReview.length) out.push('（没有待复核或草稿状态的设定卡）');
  for (const k of r.pendingReview) out.push('- ' + rvMdLine(k.type) + ' · ' + rvMdLine(k.name || '未命名') + '（' + rvMdLine(k.status || '未确认') + '）；' + rvMdLine(k.chapterLabel) + (k.cardVersion != null && k.chapterVersion != null ? '；引用第 ' + k.cardVersion + ' 稿 / 当前第 ' + k.chapterVersion + ' 稿' : ''));
  out.push('');
  out.push('### 失效引用');
  if (!r.brokenRefs.length) out.push('（已确认设定卡的引用都与当前正文一致）');
  for (const k of r.brokenRefs) out.push('- ' + rvMdLine(k.type) + ' · ' + rvMdLine(k.name || '未命名') + '：' + rvMdLine(k.reason) + '（' + rvMdLine(k.chapterLabel) + '）');
  out.push('');
  out.push('### 未标注的稿件');
  if (!r.unannotated.length) out.push('（没有缺少人物与视角标注的稿件）');
  for (const u of r.unannotated) out.push('- ' + rvMdLine(u.label) + '（未填写出场人物、主视角或片段）');
  out.push('');
  out.push('---');
  out.push('');
  out.push('本报告由栖墨在本机浏览器内生成，未联网、未上传原文。');
  return out.join('\n');
}

pages.review = () => {
  const r = rvGet();
  const head = pageHead('全书检查', '按章节标注与已确认设定卡，汇总群像出场、戏份、视角与全书疑点。缺失标注显示为未知，疑点仅供复核，不作定论。',
    btn('go', '稿件库', 'BookOpen', '', 'library') + btn('rvExport', '导出 Markdown', 'Download', 'primary'));
  if (!state.chapters.length) {
    return head + panel('', empty('BookOpen', '还没有稿件', '导入正文，并为章节标注出场人物、主视角和片段后，这里会生成群像与全书检查。', btn('import', '导入稿件', 'FileUp', 'primary')));
  }
  const stats = `<div class="rv-stats">
    ${rvStat('稿件', num(r.chapters), '待归章 ' + r.unfiled.length + ' 份')}
    ${rvStat('正文', num(r.totalWords), '非空段落去空白')}
    ${rvStat('群像', num(r.peopleCount), '按章去重出场')}
    ${rvStat('待看项', num(r.issueCount), '重复、伏笔、引用与归章')}
  </div>`;

  const topPeople = r.people.slice(0, 24);
  const morePeople = r.people.slice(24);
  const maxScene = r.people.reduce((m, p) => Math.max(m, p.sceneWords), 0);
  const peopleBody = notice('按章节标注与已确认设定去重统计出场。同场片段的字数计入在场的每个人，未标注的段落留空。', 'jade') +
    (topPeople.length
      ? topPeople.map((p, i) => rvPersonRow(p, i + 1, maxScene)).join('') +
        (morePeople.length ? `<details class="rv-more"><summary>其余 ${morePeople.length} 位人物</summary>${morePeople.map((p, i) => rvPersonRow(p, i + 25, maxScene)).join('')}</details>` : '')
      : `<div class="rv-empty">${muted('还没有可用于统计的人物标注或已确认设定卡。')}</div>`);

  const povBody = `<p class="small mb">按段落字数统计；片段未覆盖的段落计入“未知”，未知也计入占比。</p>` +
    (r.povRows.length ? r.povRows.map(rvPovRow).join('') : muted('暂无正文可计算视角占比。'));

  const repBody = r.repeats.length
    ? `<p class="small mb">去标点后不少于 ${RV_SENT_MIN} 字、且出现在两章及以上的句子。共 ${r.repeats.length} 组。</p>` +
      r.repeats.slice(0, 30).map(rvRepeatRow).join('') +
      (r.repeats.length > 30 ? `<p class="small">仅显示前 30 组，导出 Markdown 可查看全部。</p>` : '')
    : muted('未发现跨章重复的长句（去标点后不少于 12 字）。');

  const aliasBody = (r.aliases.length
      ? `<h3 class="rv-sub">已确认称谓 <small>${r.aliases.length} 条</small></h3>` + r.aliases.slice(0, 40).map(rvAliasRow).join('') +
        (r.aliases.length > 40 ? `<p class="small">仅显示前 40 条，导出 Markdown 可查看全部。</p>` : '')
      : muted('还没有带称谓的已确认人物卡。')) +
    (r.aliasIssues.length
      ? `<h3 class="rv-sub">同名与称谓疑点 <small>${r.aliasIssues.length} 条</small></h3>` + r.aliasIssues.map(t => `<p class="rv-issue">${ic('CircleAlert', 15)}<span>${esc(t)}</span></p>`).join('')
      : '') +
    (r.unlinkedCast.length || r.cardNoCast.length
      ? `<h3 class="rv-sub">标注与设定卡对照</h3>` +
        (r.unlinkedCast.length ? `<p class="rv-hint">有出场标注但尚无已确认人物卡：${esc(r.unlinkedCast.slice(0, 12).join('、'))}${r.unlinkedCast.length > 12 ? ' 等 ' + r.unlinkedCast.length + ' 人' : ''}</p>` : '') +
        (r.cardNoCast.length ? `<p class="rv-hint">有已确认人物卡但未见章节标注出场：${esc(r.cardNoCast.slice(0, 12).join('、'))}${r.cardNoCast.length > 12 ? ' 等 ' + r.cardNoCast.length + ' 人' : ''}</p>` : '')
      : '');

  const fsBody = (r.pendingForeshadows.length
      ? r.pendingForeshadows.slice(0, 30).map(rvForeshadowRow).join('') +
        (r.pendingForeshadows.length > 30 ? `<p class="small">仅显示前 30 条，导出 Markdown 可查看全部。</p>` : '')
      : muted('目前没有待回收的伏笔。')) +
    `<p class="small mt">只统计出处仍有效的已确认设定。已回收 ${r.recoveredCount} 条；尚无有效出处的伏笔编号 ${r.draftHints} 个，未计入待回收。</p>`;

  const skippedDeaths = r.deaths.filter(d => !d.firm || d.order == null || !d.people.length).length;
  const deathRows = r.deaths.slice(0, 40).map(d => `<div class="row rv-row"><div class="grow"><b>${esc(d.name || '未命名死亡事件')}</b>
      <small>人物：${esc(d.people.join('、') || '未知')} · 时间排序值　${esc(d.orderText || '未知')} · 来源：${esc(d.voice || '未注明')} · 叙述：${esc(d.mode || '未注明')}</small></div>${linkBtn('read', d.chapterLabel, d.chapterId)}</div>`).join('');
  const timeBody = notice('仅比较有世界时间排序值、出处为叙述明示或人物自述的已确认卡。回忆、插叙、梦境及转述不参与比较。死亡事件的参与者只填写逝者。') +
    (r.deaths.length
      ? `<h3 class="rv-sub">已确认死亡记录 <small>${r.deaths.length} 条</small></h3>` + deathRows +
        (r.deaths.length > 40 ? `<p class="small">仅显示前 40 条。</p>` : '') +
        (skippedDeaths ? `<p class="small">其中 ${skippedDeaths} 条因来源待核、缺少世界时间排序值或未指明人物，未纳入排序比较。</p>` : '')
      : muted('暂无已确认的死亡记录。')) +
    (r.deathConflicts.length
      ? `<h3 class="rv-sub">死亡记录冲突 <small>${r.deathConflicts.length} 条</small></h3>` + r.deathConflicts.map(t => `<p class="rv-issue">${ic('CircleAlert', 15)}<span>${esc(t)}</span></p>`).join('')
      : '') +
    (r.timelineIssues.length
      ? `<h3 class="rv-sub">死亡后出场疑点 <small>${r.timelineIssues.length} 条</small></h3>` + r.timelineIssues.slice(0, 40).map(t => `<div class="rv-issue"><div><p><b>${esc(t.person)}</b>：死亡记录「${esc(t.deathName || '未命名')}」order ${esc(String(t.deathOrder))} 之后，出场卡「${esc(t.laterName || '未命名')}」order ${esc(String(t.laterOrder))}${t.laterMode || t.laterVoice ? '（' + esc([t.laterMode && '叙述 ' + t.laterMode, t.laterVoice && '来源 ' + t.laterVoice].filter(Boolean).join('，')) + '）' : '（标注未明）'}</p><div class="rv-links">${linkBtn('read', '死亡章 ' + t.deathChapterLabel, t.deathChapterId)}${linkBtn('read', '出场章 ' + t.chapterLabel, t.chapterId)}</div></div></div>`).join('') +
        (r.timelineIssues.length > 40 ? `<p class="small">仅显示前 40 条。</p>` : '')
      : (r.deaths.length ? `<p class="small mt">暂未发现与世界时间冲突的死亡后出场。</p>` : ''));

  const unfiledBody = r.unfiled.length
    ? r.unfiled.slice(0, 40).map(u => `<div class="row rv-row"><div class="grow"><b>${esc(u.label)}</b> ${tag('待归章', 'amber')}<small>${u.source ? esc(u.source) + ' · ' : ''}${num(u.words)} 字</small></div>${linkBtn('read', '查看原文', u.id)}</div>`).join('') +
      (r.unfiled.length > 40 ? `<p class="small">仅显示前 40 份。</p>` : '')
    : muted('所有稿件都已归章。');
  const pendingBody = r.pendingReview.length
    ? r.pendingReview.slice(0, 40).map(k => `<div class="row rv-row"><div class="grow"><b>${esc(k.name || '未命名')}</b> ${tag(k.type || '设定')} ${tag(k.status || '未确认', k.status === '草稿' ? '' : 'amber')}<small>${k.chapterVersion != null && k.cardVersion != null ? '引用第 ' + esc(String(k.cardVersion)) + ' 稿，当前第 ' + esc(String(k.chapterVersion)) + ' 稿 · ' : ''}${esc(k.chapterLabel)}</small></div>${linkBtn('read', '回原章', k.chapterId)}</div>`).join('') +
      (r.pendingReview.length > 40 ? `<p class="small">仅显示前 40 条。</p>` : '')
    : muted('没有待复核或草稿状态的设定卡。');
  const brokenBody = r.brokenRefs.length
    ? r.brokenRefs.slice(0, 40).map(k => `<div class="row rv-row"><div class="grow"><b>${esc(k.name || '未命名')}</b> ${tag(k.type || '设定')} ${tag('失效引用', 'rose')}<small>${esc(k.reason)} · ${esc(k.chapterLabel)}</small></div>${linkBtn('read', '回原章', k.chapterId)}</div>`).join('') +
      (r.brokenRefs.length > 40 ? `<p class="small">仅显示前 40 条。</p>` : '')
    : muted('已确认设定卡的引用都与当前正文一致。');
  const unannotBody = r.unannotated.length
    ? r.unannotated.slice(0, 40).map(u => `<div class="row rv-row"><div class="grow"><b>${esc(u.label)}</b> ${tag('未标注', 'amber')}<small>未填写出场人物、主视角或片段，且没有已确认设定卡。</small></div>${linkBtn('read', '查看原文', u.id)}</div>`).join('') +
      (r.unannotated.length > 40 ? `<p class="small">仅显示前 40 份。</p>` : '')
    : muted('没有缺少人物与视角标注的稿件。');
  const reviewBody = `<h3 class="rv-sub">未归章 <small>${r.unfiled.length}</small></h3>${unfiledBody}
    <h3 class="rv-sub">待复核与草稿引用 <small>${r.pendingReview.length}</small></h3>${pendingBody}
    <h3 class="rv-sub">失效引用 <small>${r.brokenRefs.length}</small></h3>${brokenBody}
    <h3 class="rv-sub">未标注的稿件 <small>${r.unannotated.length}</small></h3>${unannotBody}`;

  return head + stats +
    `<div class="cols rv-section">
      <div class="stack">${panel('群像出场与戏份', peopleBody, `<span class="tag">${r.peopleCount} 人</span>`)}</div>
      <div class="stack">${panel('视角占比', povBody, `<span class="tag jade">${r.povRows.length} 类</span>`)}${panel('待回收伏笔', fsBody, `<span class="tag amber">${r.pendingForeshadows.length} 条</span>`)}</div>
    </div>
    <div class="two rv-section">${panel('跨章重复长句', repBody, `<span class="tag">${r.repeats.length} 组</span>`)}${panel('称谓线索与同名歧义', aliasBody, `<span class="tag">${r.aliases.length} 条称谓</span>`)}</div>
    <div class="rv-section">${panel('世界时间与死亡疑点', timeBody, `<span class="tag">${r.timelineIssues.length + r.deathConflicts.length} 条疑点</span>`)}</div>
    <div class="rv-section">${panel('归章与引用复核', reviewBody, `<span class="tag">${r.unfiled.length + r.pendingReview.length + r.brokenRefs.length + r.unannotated.length} 项</span>`)}</div>`;
};

Object.assign(actions, {
  rvExport: () => {
    const md = rvMarkdown(state);
    download('全书检查_' + today() + '.md', md, 'text/markdown;charset=utf-8');
    notify('已导出全书检查 Markdown');
  },
  rvPerson: name => {
    const r = rvGet();
    const p = r.people.find(x => x.name === name);
    if (!p) throw Error('没有找到这位人物的出场记录');
    const rows = p.chapters.map(ch => `<div class="row rv-row"><div class="grow"><b>${esc(ch.label)}</b><small>来源：${esc(ch.sources.join(' · '))}</small></div>${linkBtn('read', '回原章', ch.id)}</div>`).join('');
    modal('群像 · ' + name,
      `<div class="spread mb"><div class="flex">${tag('出场 ' + p.count + ' 章')}${tag('最近 ' + p.lastLabel)}</div><div class="flex">${tag('戏份约 ' + num(p.sceneWords) + ' 字', 'jade')}${tag('主视角 ' + num(p.povWords) + ' 字', 'blue')}</div></div>` +
      (rows || muted('没有出场章节记录')),
      null, '', 'wide');
  },
});

})();
