/* 人物与称谓：只从已确认设定卡与章卡标注派生，不另建人物库。 */
(() => {
'use strict';

const SKIP = new Set(['未知', '未明', '无', '全知', '旁白', '未注明', '不详', '不适用', '未填写', '—', '-']);
const FACETS = new Set(['profile', 'relations', 'events', 'places', 'chapters']);

const text = v => String(v ?? '').trim();
const goodName = n => !!n && !SKIP.has(n);

function castUI() {
  const old = ui.cast;
  const c = old && typeof old === 'object' && !Array.isArray(old) ? old : {};
  ui.cast = c;
  if (!['people', 'aliases'].includes(c.view)) c.view = 'people';
  if (typeof c.q !== 'string') c.q = '';
  if (typeof c.cut !== 'string') c.cut = '';
  if (typeof c.sel !== 'string') c.sel = '';
  if (!FACETS.has(c.facet)) c.facet = 'profile';
  return c;
}

function castChapters() {
  return (state.chapters || []).filter(c => text(c.number));
}

function parseSegments(c) {
  const raw = text(c.segments);
  if (!raw) return { provided: false, valid: true, complete: true, list: [] };
  const total = String(c.text || '').split(/\n/).filter(x => x.trim()).length;
  if (!total) return { provided: true, valid: false, complete: false, list: [] };
  const list = [];
  let prev = 0;
  for (const line of raw.split(/\n/).filter(x => x.trim())) {
    const m = line.match(/^\s*(\d+)\s*[-–—]\s*(\d+)\s*[|｜](.*)$/);
    if (!m) return { provided: true, valid: false, complete: false, list: [] };
    const a = Number(m[1]), b = Number(m[2]);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || a <= prev || b < a || b > total) {
      return { provided: true, valid: false, complete: false, list: [] };
    }
    prev = b;
    const p = m[3].split(/[|｜]/);
    list.push({
      a, b,
      pov: text(p[0]),
      cast: splitName(p[1] || ''),
      mode: text(p[2]), time: text(p[3]), place: text(p[4])
    });
  }
  let cursor = 1, complete = true;
  for (const s of list) { if (s.a !== cursor) complete = false; cursor = s.b + 1; }
  if (cursor - 1 !== total) complete = false;
  return { provided: true, valid: true, complete, list };
}

function chapterRow(c, idx) {
  const seg = parseSegments(c);
  const row = { c, idx, stale: !!c.stale, seg, byName: new Map(), usable: false };
  if (row.stale) return row;
  const add = (raw, source, isPov, place) => {
    const n = text(raw);
    if (!goodName(n)) return;
    let r = row.byName.get(n);
    if (!r) { r = { sources: new Set(), pov: false, places: new Set() }; row.byName.set(n, r); }
    r.sources.add(source);
    if (isPov) r.pov = true;
    if (place && !SKIP.has(place)) r.places.add(place);
  };
  for (const n of splitName(c.cast || '')) add(n, '章卡出场', false, '');
  for (const n of splitName(c.pov || '')) add(n, '章卡主视角', true, '');
  if (seg.valid) {
    for (const s of seg.list) {
      for (const n of s.cast) add(n, '片段出场', false, s.place);
      for (const n of splitName(s.pov || '')) add(n, '片段视角', true, s.place);
    }
  }
  row.usable = row.byName.size > 0;
  return row;
}

function tokens(q) {
  return String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
}
function hit(hay, list) {
  return list.every(t => hay.includes(t));
}
function byChapter(arr, rank) {
  return [...arr].sort((a, b) => (rank.get(a.chapter) ?? 1e9) - (rank.get(b.chapter) ?? 1e9));
}

function castBuild() {
  const c = castUI();
  const chapters = castChapters();
  if (!chapters.length) return { c, chapters, empty: true };
  let ci = chapters.findIndex(x => x.id === c.cut);
  if (ci < 0) ci = chapters.length - 1;
  c.cut = chapters[ci].id;
  const read = chapters.slice(0, ci + 1);
  const rank = new Map(chapters.map((x, i) => [x.id, i]));
  const rows = read.map(x => chapterRow(x, rank.get(x.id)));
  const cards = activeCards().filter(k => k.chapter && rank.has(k.chapter) && rank.get(k.chapter) <= ci);

  const entries = new Map();
  const ensure = raw => {
    const n = text(raw);
    if (!goodName(n)) return null;
    let e = entries.get(n);
    if (!e) {
      e = { name: n, personCards: [], aliases: [], appearances: [], speakerUses: [], order: 1e9, search: '' };
      entries.set(n, e);
    }
    return e;
  };
  const touch = (raw, idx) => {
    const e = ensure(raw);
    if (e && idx != null) e.order = Math.min(e.order, idx);
    return e;
  };

  for (const k of cards) {
    const ri = rank.get(k.chapter);
    if (k.type === '人物') {
      const e = touch(k.name, ri);
      if (e) {
        e.personCards.push(k);
        const kind = text(k.aliasKind), speakerRaw = text(k.speaker), occasion = text(k.occasion);
        const speakers = splitName(speakerRaw).filter(goodName);
        for (const alias of splitName(k.alias || '')) {
          if (!goodName(alias)) continue;
          e.aliases.push({ alias, kind, speakerRaw, speakers, occasion, card: k, idx: ri, ownerName: e.name });
        }
      }
    }
    for (const field of ['people', 'left', 'right']) {
      for (const n of splitName(k[field] || '')) touch(n, ri);
    }
  }

  for (const row of rows) {
    for (const [name, info] of row.byName) {
      const e = touch(name, row.idx);
      if (!e) continue;
      e.appearances.push({
        row, sources: [...info.sources], pov: info.pov, places: [...info.places]
      });
    }
  }

  for (const k of cards) {
    if (k.type !== '人物' || !text(k.speaker)) continue;
    for (const alias of splitName(k.alias || '')) {
      if (!goodName(alias)) continue;
      for (const speaker of splitName(k.speaker || '')) {
        const target = entries.get(speaker);
        if (target) target.speakerUses.push({
          ownerName: text(k.name), alias, kind: text(k.aliasKind), card: k
        });
      }
    }
  }

  const sorted = [...entries.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh'));
  for (const e of sorted) {
    e.personCards = byChapter(e.personCards, rank);
    e.appearances.sort((a, b) => a.row.idx - b.row.idx);
    e.aliases.sort((a, b) => a.idx - b.idx || a.alias.localeCompare(b.alias, 'zh'));
    e.speakerUses.sort((a, b) => (rank.get(a.card.chapter) ?? 1e9) - (rank.get(b.card.chapter) ?? 1e9) || a.ownerName.localeCompare(b.ownerName, 'zh'));
    e.search = [e.name, ...e.aliases.flatMap(a => [a.alias, a.kind, a.speakerRaw, a.occasion])]
      .filter(Boolean).join(' ').toLowerCase();
  }

  const aliasMap = new Map();
  for (const e of sorted) {
    for (const a of e.aliases) {
      let g = aliasMap.get(a.alias);
      if (!g) { g = { alias: a.alias, uses: [], owners: new Set() }; aliasMap.set(a.alias, g); }
      g.uses.push({ ...a, owner: e });
      g.owners.add(e.name);
    }
  }
  const aliases = [...aliasMap.values()].map(g => {
    g.ownersArr = [...g.owners].sort((a, b) => a.localeCompare(b, 'zh'));
    g.ambiguous = g.ownersArr.length > 1;
    const clash = entries.get(g.alias);
    g.nameClash = clash && !g.owners.has(g.alias) ? clash : null;
    g.uses.sort((a, b) => a.idx - b.idx || a.owner.name.localeCompare(b.owner.name, 'zh'));
    g.search = [g.alias, ...g.ownersArr, ...g.uses.flatMap(u => [u.kind, u.speakerRaw, u.occasion])]
      .filter(Boolean).join(' ').toLowerCase();
    return g;
  }).sort((a, b) => a.alias.localeCompare(b.alias, 'zh'));

  const q = tokens(c.q);
  const visibleEntries = sorted.filter(e => hit(e.search, q));
  const visibleAliases = aliases.filter(g => hit(g.search, q));
  if (!entries.has(c.sel)) c.sel = sorted.find(e => e.personCards.length)?.name || sorted[0]?.name || '';

  return {
    c, chapters, empty: false, read, cutIndex: ci, cutChapter: chapters[ci], rank, rows, cards,
    entries, sorted, aliases, aliasMap, visibleEntries, visibleAliases, q,
    selected: entries.get(c.sel) || null
  };
}

function stats(e, d) {
  const s = { in: 0, out: 0, stale: 0, empty: 0, unknown: 0, total: d.rows.length };
  for (const row of d.rows) {
    if (row.stale) s.stale++;
    else if (!row.usable) s.empty++;
    else if (row.byName.has(e.name)) s.in++;
    else s.out++;
  }
  s.unknown = s.stale + s.empty;
  return s;
}
function personCards(e, d) { return byChapter(e.personCards, d.rank); }
function relationsOf(e, d) {
  return byChapter(d.cards.filter(k => (text(k.rel) || text(k.change)) &&
    (splitName(k.left || '').includes(e.name) || splitName(k.right || '').includes(e.name))), d.rank);
}
function eventsOf(e, d) {
  return byChapter(d.cards.filter(k => ['事件', '故事线'].includes(k.type) && splitName(k.people || '').includes(e.name)), d.rank);
}
function placeGroups(e, d) {
  const map = new Map();
  const add = (place, item) => {
    const p = text(place);
    if (!p) return;
    let g = map.get(p);
    if (!g) { g = { place: p, items: [], seen: new Set(), order: 1e9 }; map.set(p, g); }
    if (g.seen.has(item.key)) return;
    g.seen.add(item.key);
    g.items.push(item);
    g.order = Math.min(g.order, item.idx ?? 1e9);
  };
  for (const ap of e.appearances) {
    for (const p of ap.places) add(p, {
      kind: '片段', chapter: ap.row.c, card: null, idx: ap.row.idx, key: 'seg|' + ap.row.c.id + '|' + p
    });
  }
  for (const k of eventsOf(e, d)) {
    const p = text(k.location);
    if (!p) continue;
    add(p, {
      kind: '设定卡', chapter: chapter(k.chapter), card: k, cardName: k.name,
      idx: d.rank.get(k.chapter) ?? 1e9, key: 'card|' + k.id
    });
  }
  return [...map.values()].sort((a, b) => a.order - b.order || a.place.localeCompare(b.place, 'zh'))
    .map(g => ({ ...g, items: g.items.sort((a, b) => (a.idx ?? 1e9) - (b.idx ?? 1e9)) }));
}
function aliasKind(v) { return text(v) || '类别未注明'; }

function chLabel(id) {
  const c = chapter(id);
  return c ? chName(c) : '未知章节';
}
function sourceMeta(k) {
  return chLabel(k.chapter) + ' · 第 ' + (k.version ?? '?') + ' 稿 · 第 ' + (k.paragraph ?? '?') + ' 段';
}
function tagText(v, tone) { return tag(v, tone || ''); }
function quoteHtml(k) {
  return `<blockquote class="cast-quote">${esc(k.quote || '')}</blockquote>`;
}
function sourceHtml(k) {
  return `<div class="spread cast-source"><small>${esc(sourceMeta(k))}</small>${btn('viewSource', '回看出处', 'BookOpen', 'tiny', k.id)}</div>`;
}
function nameLink(name, d, plain) {
  const n = text(name);
  if (!n) return muted('未填写');
  if (d.entries.has(n)) {
    if (plain) return `<b>${esc(n)}</b>`;
    return `<button type="button" class="cast-link" ${attrs('castPerson', n)}>${esc(n)}</button>`;
  }
  return esc(n);
}
function namesHtml(raw, d, skipName) {
  const names = splitName(raw || '').filter(n => goodName(n) && n !== skipName);
  if (!names.length) return muted('未填写');
  return names.map(n => nameLink(n, d)).join('、');
}
function endpointHtml(raw, d, current) {
  const names = splitName(raw || '').filter(goodName);
  if (!names.length) return muted('未填写');
  return names.map(n => nameLink(n, d, n === current)).join('、');
}
function speakerNames(a) {
  return Array.isArray(a.speakers) ? a.speakers : splitName(a.speakerRaw || '').filter(goodName);
}
function speakerHtml(a, d) {
  const names = speakerNames(a);
  if (names.length) return names.map(n => nameLink(n, d)).join('、');
  return a.speakerRaw ? esc(a.speakerRaw) : muted('未注明');
}
function metaHtml(items) {
  const parts = items.filter(([, v]) => text(v)).map(([l, v]) =>
    `<span class="cast-meta-item"><b>${esc(l)}</b>${esc(v)}</span>`);
  return parts.length ? `<div class="cast-meta-line">${parts.join('')}</div>` : '';
}

function countLabel(d) {
  if (d.c.view === 'aliases') {
    const unit = '组';
    return d.q.length ? `匹配 ${d.visibleAliases.length} ${unit} / 共 ${d.aliases.length} ${unit}`
      : `共 ${d.visibleAliases.length} ${unit}`;
  }
  return d.q.length ? `匹配 ${d.visibleEntries.length} 位 / 共 ${d.sorted.length} 位`
    : `共 ${d.visibleEntries.length} 位`;
}

function indexItem(e, d) {
  const s = stats(e, d);
  const selected = d.selected && d.selected.name === e.name;
  const aliases = [...new Set(e.aliases.map(a => a.alias))];
  const aliasText = aliases.slice(0, 3).join('、') + (aliases.length > 3 ? ' 等' : '');
  const meta = (e.personCards.length ? '人物卡 ' + e.personCards.length + ' 张' : '尚未建卡')
    + ' · 出场标注 ' + s.in + ' 章';
  return `<button type="button" class="cast-person${selected ? ' selected' : ''}" ${attrs('castSelect', e.name)} aria-pressed="${selected}">
    <span class="cast-person-main">
      <span class="cast-person-name">${esc(e.name)}</span>
      <span class="cast-person-sub">${esc(meta)}</span>
      ${aliasText ? `<span class="cast-person-alias">称谓：${esc(aliasText)}</span>` : ''}
    </span>
    <span class="cast-person-mark">${e.personCards.length ? '卡' : '注'}</span>
  </button>`;
}

function listHtml(d) {
  if (!d.visibleEntries.length) {
    const msg = d.q.length ? '当前检索没有匹配的人物。' : '当前阅读进度内还没有可显示的人物。';
    return `<p class="cast-none">${esc(msg)}</p>${d.q.length ? btn('castClear', '清除检索', 'X', 'soft tiny') : ''}`;
  }
  const carded = d.visibleEntries.filter(e => e.personCards.length);
  const unbuilt = d.visibleEntries.filter(e => !e.personCards.length);
  let out = '';
  if (carded.length) out += `<div class="cast-group"><div class="cast-group-head"><span>已建人物卡</span><small>${carded.length} 位</small></div>${carded.map(e => indexItem(e, d)).join('')}</div>`;
  if (unbuilt.length) out += `<div class="cast-group"><div class="cast-group-head"><span>仅有标注 / 尚未建卡</span><small>${unbuilt.length} 位</small></div>${unbuilt.map(e => indexItem(e, d)).join('')}</div>`;
  return out;
}

function aliasUseHtml(a, d, showOwner) {
  const ownerName = a.ownerName || a.owner?.name || '';
  return `<div class="cast-use">
    <div class="spread cast-wrap">
      <div class="flex">${showOwner ? nameLink(ownerName, d) : ''}${tagText(aliasKind(a.kind))}<span class="small">${esc(a.occasion || '场合未注明')}</span></div>
      <small>${esc(chLabel(a.card.chapter))}</small>
    </div>
    <div class="cast-use-meta"><span>称呼者：${speakerHtml(a, d)}</span><span>场合：${esc(a.occasion || '未注明')}</span></div>
    ${quoteHtml(a.card)}
    ${sourceHtml(a.card)}
  </div>`;
}

function aliasHtml(d) {
  if (!d.aliases.length) {
    return `<p class="cast-none">当前阅读进度内还没有称谓记录。称谓只从已确认人物卡的称谓、称呼者与场合记录派生。</p>`;
  }
  if (!d.visibleAliases.length) {
    return `<p class="cast-none">当前检索没有匹配的称谓。</p>${btn('castClear', '清除检索', 'X', 'soft tiny')}`;
  }
  return `<div class="cast-alias-list">${d.visibleAliases.map(g => {
    const warning = g.ambiguous
      ? `<div class="cast-alias-warn">${ic('CircleAlert', 15)}<span>此称谓在已确认人物卡中分别指向 ${g.ownersArr.length} 位人物：${esc(g.ownersArr.join('、'))}。本页只标记歧义，不合并人物，也不替作者指定归属。</span></div>`
      : '';
    const clash = g.nameClash
      ? `<div class="cast-alias-warn">${ic('Info', 15)}<span>另有人物姓名正是「${esc(g.alias)}」，本页不自动视为同一人。</span></div>`
      : '';
    return `<article class="cast-alias">
      <div class="cast-alias-head">
        <div class="grow"><h3>${esc(g.alias)}</h3><p class="small">${g.ownersArr.length} 位人物使用这一称谓；各人物仍按原名保留。</p></div>
        <div class="flex">${g.ambiguous ? tag('多人共用', 'rose') : tag('称谓')}</div>
      </div>
      ${warning}${clash}
      <div class="cast-alias-uses">${g.uses.map(u => aliasUseHtml(u, d, true)).join('')}</div>
    </article>`;
  }).join('')}</div>`;
}

function personCardHtml(k) {
  return `<article class="cast-record">
    <div class="cast-record-head"><div class="flex"><b>${esc(k.name || '')}</b>${tag('人物')}${k.voice ? tag(k.voice) : ''}</div><small>${esc(chLabel(k.chapter))}</small></div>
    <p class="cast-fact">${esc(text(k.fact) || '这张人物卡未填写事实摘要。')}</p>
    ${quoteHtml(k)}${sourceHtml(k)}
  </article>`;
}
function fieldCardHtml(k, field) {
  const value = text(k[field]);
  if (!value) return '';
  return `<div class="cast-mini"><p>${esc(value)}</p>${quoteHtml(k)}${sourceHtml(k)}</div>`;
}

function profileFacet(e, d) {
  const cards = personCards(e, d);
  const manners = cards.filter(k => text(k.manner));
  const ages = cards.filter(k => text(k.age));
  const out = [];
  if (!cards.length) out.push(notice('尚无已确认人物卡；以下只展示当前阅读进度内可追溯到出处的卡内标注与章节出场，不补写人物设定。', 'jade'));
  else if (cards.length > 1) out.push(notice('同一姓名有 ' + cards.length + ' 张已确认人物卡；本页按姓名并列展示，不自动判断是否同一人。', ''));
  out.push(`<h3 class="cast-sub">人物卡事实 <small>${cards.length} 张</small></h3>`);
  out.push(cards.length ? cards.map(personCardHtml).join('') : `<p class="cast-none">没有已确认人物卡事实。</p>`);
  out.push(`<h3 class="cast-sub">称谓用法 <small>${e.aliases.length} 条</small></h3>`);
  out.push(e.aliases.length ? e.aliases.map(a => aliasUseHtml(a, d, false)).join('') : `<p class="cast-none">人物卡没有记录称谓。</p>`);
  out.push(`<div class="cast-two">
    <div class="cast-subblock"><h3 class="cast-sub">说话习惯 <small>${manners.length} 条</small></h3>${manners.length ? manners.map(k => fieldCardHtml(k, 'manner')).join('') : `<p class="cast-none">没有记录说话习惯。</p>`}</div>
    <div class="cast-subblock"><h3 class="cast-sub">年龄依据 <small>${ages.length} 条</small></h3>${ages.length ? ages.map(k => fieldCardHtml(k, 'age')).join('') : `<p class="cast-none">没有记录年龄依据。</p>`}</div>
  </div>`);
  if (e.speakerUses.length) {
    out.push(`<h3 class="cast-sub">作为称呼者的记录 <small>${e.speakerUses.length} 条</small></h3>`);
    out.push(e.speakerUses.map(u => `<div class="cast-mini">
      <p>在 ${nameLink(u.ownerName, d)} 的称谓「${esc(u.alias)}」中被记为称呼者。</p>
      ${quoteHtml(u.card)}${sourceHtml(u.card)}
    </div>`).join(''));
  }
  return out.join('');
}

function relationsFacet(e, d) {
  const list = relationsOf(e, d);
  const head = `<p class="small cast-note">只列当前进度内已确认、引用仍有效，且把此人写入关系起点或终点的卡。按章次排列；卡片没有填写“建立/解除”时只显示“变化未注明”。</p>`;
  if (!list.length) return head + `<p class="cast-none">当前进度内没有以卡片记录的关系。</p>`;
  return head + list.map(k => {
    const change = text(k.change);
    const tone = change === '解除' ? 'amber' : change === '建立' ? 'jade' : '';
    return `<article class="cast-record">
      <div class="cast-record-head">
        <div class="flex"><b>${esc(k.name || '未命名记录')}</b>${tag(k.type || '设定')}${change ? tag(change, tone) : tag('变化未注明')}</div>
        <small>${esc(chLabel(k.chapter))}</small>
      </div>
      <div class="cast-rel"><span class="cast-rel-side">${endpointHtml(k.left, d, e.name)}</span><span class="cast-rel-arrow" aria-hidden="true">→</span><span class="cast-rel-side">${endpointHtml(k.right, d, e.name)}</span><span class="cast-rel-label">${esc(text(k.rel) || '关系未注明')}</span></div>
      ${text(k.fact) ? `<p class="cast-fact">${esc(k.fact)}</p>` : ''}
      ${quoteHtml(k)}${sourceHtml(k)}
    </article>`;
  }).join('');
}

function eventsFacet(e, d) {
  const list = eventsOf(e, d);
  const head = `<p class="small cast-note">只列事件卡或故事线卡中“实际参与者”包含此人的已确认卡。关系起点、终点与称呼者标注另在关系或档案分面，不计入出场章数；地点与故事线只按卡片填写的内容展示。</p>`;
  if (!list.length) return head + `<p class="cast-none">当前进度内没有事件或故事线卡把此人列为参与者。</p>`;
  return head + list.map(k => {
    const others = splitName(k.people || '').filter(n => goodName(n) && n !== e.name);
    const meta = metaHtml([['故事时间', k.time], ['叙述方式', k.mode], ['地点', k.location], ['故事线', k.thread], ['伏笔', k.hint], ['关系阶段', k.cp]]);
    return `<article class="cast-record">
      <div class="cast-record-head">
        <div class="flex"><b>${esc(k.name || '未命名事件')}</b>${tag(k.type || '事件')}${k.step ? tag(k.step) : ''}</div>
        <small>${esc(chLabel(k.chapter))}</small>
      </div>
      ${text(k.fact) ? `<p class="cast-fact">${esc(k.fact)}</p>` : ''}
      ${meta}
      ${others.length ? `<div class="cast-inline"><span class="cast-label">卡内其他参与者</span><span>${namesHtml(k.people, d, e.name)}</span></div>` : ''}
      ${quoteHtml(k)}${sourceHtml(k)}
    </article>`;
  }).join('');
}

function placesFacet(e, d) {
  const groups = placeGroups(e, d);
  const head = `<p class="small cast-note">地点来自片段标注中的地点记录和事件/故事线卡的地点记录。未填写的地点不补写；地点名不合并别名，同一地点的不同来源逐条保留。</p>`;
  if (!groups.length) return head + `<p class="cast-none">当前进度内没有可定位的地点足迹。</p>`;
  return head + groups.map(g => `<div class="cast-place-group">
    <h3>${esc(g.place)} <small>${g.items.length} 条来源</small></h3>
    <div class="cast-place-items">${g.items.map(item => {
      const chapterPart = linkBtn('read', chName(item.chapter), item.chapter.id);
      if (item.kind === '片段') {
        return `<div class="cast-place-item">${tag('章节片段')}${chapterPart}</div>`;
      }
      return `<div class="cast-place-item">${tag('设定卡')}${chapterPart}<span>${esc(item.cardName || '未命名事件')}</span>${linkBtn('viewSource', '回看出处', item.card.id)}</div>`;
    }).join('')}</div>
  </div>`).join('');
}

function tickLabel(c, index) {
  const raw = text(c.number);
  if ([...raw].length <= 5) return raw;
  const m = raw.match(/(\d+)(?!.*\d)/);
  return m ? m[1] : String(index + 1);
}
function stripHtml(e, d) {
  return `<div class="cast-strip">${d.rows.map(row => {
    let state = row.stale ? 'stale' : !row.usable ? 'void' : row.byName.has(e.name) ? 'in' : 'out';
    const info = row.byName.get(e.name);
    const pov = state === 'in' && info.pov;
    const word = state === 'stale' ? '原稿已更新，出场待复核'
      : state === 'void' ? '未填出场资料'
        : state === 'in' ? '有出场标注' : '有出场资料但未见此人标注';
    const aria = chLabel(row.c.id) + '，' + word + (pov ? '，视角标注' : '');
    return `<button type="button" class="cast-tick ${state}${pov ? ' pov' : ''}" ${attrs('read', row.c.id)} title="${esc(aria)}" aria-label="${esc(aria)}">${esc(tickLabel(row.c, row.idx))}</button>`;
  }).join('')}</div>`;
}

function chaptersFacet(e, d) {
  const s = stats(e, d);
  const first = e.appearances[0], last = e.appearances[e.appearances.length - 1];
  const badSeg = d.rows.filter(row => !row.stale && row.seg.provided && !row.seg.valid).length;
  const out = [];
  out.push(notice('出场只依据作者填写的章卡“实际出场人物”、主视角与片段人物，不自动从正文识别人名。未见标注不等于确定未出场；原稿更新后尚未复核的章节单列。', 'jade'));
  out.push(`<div class="cast-metrics">
    <div class="cast-metric"><b>${s.in}</b><span>章标注出场</span></div>
    <div class="cast-metric"><b>${s.out}</b><span>章未见标注</span></div>
    <div class="cast-metric"><b>${s.stale}</b><span>章原稿待复核</span></div>
    <div class="cast-metric"><b>${s.empty}</b><span>章未填出场资料</span></div>
  </div>`);
  out.push(`<h3 class="cast-sub">读到的章节 <small>${d.rows.length} 章${first ? '，首次 ' + esc(first.row.c.title || '') : ''}${last && last !== first ? '，最近 ' + esc(last.row.c.title || '') : ''}</small></h3>`);
  out.push(stripHtml(e, d));
  out.push(`<div class="cast-legend">
    <span><i class="cast-dot in"></i>有出场标注</span>
    <span><i class="cast-dot out"></i>有资料但未见标注</span>
    <span><i class="cast-dot pov"></i>章卡或片段视角</span>
    <span><i class="cast-dot stale"></i>原稿待复核</span>
    <span><i class="cast-dot void"></i>未填出场资料</span>
  </div>`);
  out.push(`<p class="small">首次完整标注出场：${first ? linkBtn('read', chName(first.row.c), first.row.c.id) : muted('当前范围未见')}；最近一次：${last ? linkBtn('read', chName(last.row.c), last.row.c.id) : muted('当前范围未见')}。</p>`);
  if (badSeg) out.push(`<p class="small cast-note">有 ${badSeg} 章的片段标注格式或范围需要复核，已跳过这些片段，只保留仍有效的章卡标注。</p>`);
  if (s.in) {
    out.push(`<details class="cast-more"${s.in <= 8 ? ' open' : ''}><summary>逐章出场来源 <small>${s.in} 章</small></summary>${e.appearances.map(ap => `<div class="cast-appearance-row">
      <div class="grow"><div class="flex">${linkBtn('read', chName(ap.row.c), ap.row.c.id)}${ap.sources.map(x => tag(x)).join('')}</div>${ap.places.length ? `<small>片段地点：${esc(ap.places.join('、'))}</small>` : ''}</div>
    </div>`).join('')}</details>`);
  } else {
    out.push(`<p class="cast-none">当前阅读进度内，章节出场标注中未见此人。未见标注不等于确定未出场；可继续向右调整阅读进度，或补齐章卡后再核对。</p>`);
  }
  return out.join('');
}

function detailHtml(d) {
  const e = d.selected;
  if (!e) return panel('', empty('UsersRound', '尚未选择人物', '从左栏选择一位人物查看其档案与出处。', ''));
  const s = stats(e, d);
  const cards = personCards(e, d), rels = relationsOf(e, d), evs = eventsOf(e, d), places = placeGroups(e, d);
  const first = e.appearances[0], last = e.appearances[e.appearances.length - 1];
  const aliasNames = [...new Set(e.aliases.map(a => a.alias))];
  const clashOwners = d.aliases.filter(g => g.alias === e.name)
    .flatMap(g => g.ownersArr).filter(n => n !== e.name).sort((a, b) => a.localeCompare(b, 'zh'));
  const bits = [cards.length ? '已确认人物卡 ' + cards.length + ' 张' : '尚无已确认人物卡'];
  bits.push(first ? '首次出场标注：' + chName(first.row.c) : '当前范围未见章节出场标注');
  if (last && last !== first) bits.push('最近：' + chName(last.row.c));
  const aliasTags = aliasNames.slice(0, 6).map(a => tag(a)).join('') + (aliasNames.length > 6 ? `<small>等 ${aliasNames.length} 个</small>` : '');

  const head = `<section class="card cast-summary">
    <div class="cast-summary-top">
      <div class="grow">
        <div class="cast-name-row"><h2>${esc(e.name)}</h2>${cards.length ? tag(cards.length + ' 张人物卡') : tag('尚无人物卡', 'amber')}</div>
        <p class="small cast-summary-line">${esc(bits.join(' · '))}</p>
        ${aliasNames.length ? `<div class="cast-header-aliases"><span class="cast-label">称谓</span>${aliasTags}</div>` : ''}
      </div>
    </div>
    ${cards.length > 1 ? notice('此姓名有 ' + cards.length + ' 张已确认人物卡，本页并列展示，不自动判断是否同一人。', '') : ''}
    ${clashOwners.length ? notice('此姓名也作为 ' + clashOwners.join('、') + ' 的称谓出现在已确认人物卡中；本页不自动合并，人物归属请回原卡核对。', 'amber') : ''}
    <div class="cast-metrics">
      <div class="cast-metric"><b>${cards.length}</b><span>已确认人物卡</span></div>
      <div class="cast-metric"><b>${s.in}</b><span>章出场标注</span></div>
      <div class="cast-metric"><b>${rels.length}</b><span>条关系记录</span></div>
      <div class="cast-metric"><b>${evs.length}</b><span>条事件 / 故事线</span></div>
    </div>
    <p class="small cast-summary-note">出场统计只依据章卡与片段人物标注；关系、事件、地点与称呼者的卡内标注分开查看，不混算。未见标注不等于确定未出场。</p>
  </section>`;

  const tabsHtml = tabs([
    ['profile', '档案' + (cards.length ? ' · ' + cards.length : '')],
    ['relations', '关系 · ' + rels.length],
    ['events', '事件 · ' + evs.length],
    ['places', '地点 · ' + places.length],
    ['chapters', '出场 · ' + s.in]
  ], d.c.facet, 'castFacet');
  const body = d.c.facet === 'relations' ? relationsFacet(e, d)
    : d.c.facet === 'events' ? eventsFacet(e, d)
      : d.c.facet === 'places' ? placesFacet(e, d)
        : d.c.facet === 'chapters' ? chaptersFacet(e, d)
          : profileFacet(e, d);
  return head + `<section class="card cast-facet">${tabsHtml}<div class="cast-facet-body">${body}</div></section>`;
}

function toolbar(d) {
  return `<section class="card cast-toolbar">
    <div class="cast-toolbar-row">
      <label class="cast-control"><span>读到哪一章</span>${sel('read', d.chapters.map(x => [x.id, chName(x)]), d.cutChapter.id, 'id="castCut"')}</label>
      <label class="cast-control cast-search"><span>${d.c.view === 'aliases' ? '检索称谓对照' : '检索人物'}</span>${inp('q', d.c.q, '姓名、字、号、绰号、称呼者', 'id="castQ" type="search" autocomplete="off"')}</label>
      ${tabs([['people', '人物档案'], ['aliases', '称谓对照']], d.c.view, 'castView')}
    </div>
    <p class="cast-toolbar-note">已编号章节共 ${num(d.chapters.length)} 篇，当前读到「${esc(chName(d.cutChapter))}」。此进度之后的称谓、关系、事件与地点不会显示；章节出场只取章卡“实际出场人物”、主视角与片段人物。草稿、待复核和原文已找不到的卡片不显示。导出会沿用当前进度、检索与视图。</p>
  </section>`;
}

pages.cast = () => {
  const chapters = castChapters();
  if (!chapters.length) {
    return pageHead('人物与称谓', '按姓名归档已确认人物卡；称谓、关系、事件、地点与章节出场各有出处。选择阅读进度，只看那一刻已经揭示的信息。', btn('go', '稿件库', 'BookOpen', 'primary', 'library')) +
      panel('', empty('UsersRound', '还没有带章次的稿件', '这里的人物与章节出场都靠带章次的稿件定位。先导入稿件并填写章次，再建立有原句出处的设定卡。', btn('go', '去稿件库', 'BookOpen', '', 'library')));
  }
  const d = castBuild();
  const head = pageHead('人物与称谓', '按姓名归档已确认人物卡；称谓、关系、事件、地点与章节出场各有出处。选择阅读进度，只看那一刻已经揭示的信息。', d.sorted.length ? btn('castExport', '导出当前范围', 'Download') : '');
  const tb = toolbar(d);
  if (!d.sorted.length) {
    return head + tb + panel('', empty('UsersRound', '当前进度里还没有可显示的人物', '草稿、待复核、原文已找不到的引用和尚未揭示的内容都不会出现在这里。可以向右调整阅读进度，或去稿件库补章卡、建设定卡。', btn('go', '去稿件库', 'BookOpen', '', 'library') + btn('newCard', '新建设定卡', 'Plus', 'soft')));
  }
  if (d.c.view === 'aliases') {
    return head + tb + `<section class="card cast-alias-view">
      <div class="sectionhead"><h2>称谓对照</h2><div class="flex"><span id="castCount" class="small">${esc(countLabel(d))}</span></div></div>
      <p class="small cast-viewnote">同一个称谓被多人使用时只标记歧义，不合并人物，也不替作者指定归属。点击人物名会回到人物档案、清空当前检索并收起筛选。</p>
      <div id="castAliasBody">${aliasHtml(d)}</div>
    </section>`;
  }
  return head + tb + `<div class="cast-layout">
    <aside class="card cast-index" aria-label="人物索引">
      <div class="cast-list-head"><h3>人物索引</h3><span id="castCount" class="small">${esc(countLabel(d))}</span></div>
      <div id="castList">${listHtml(d)}</div>
    </aside>
    <div class="cast-detail" id="castDetail">${detailHtml(d)}</div>
  </div>`;
};

hooks.cast = () => {
  const c = castUI();
  const cut = $('#castCut');
  if (cut) cut.onchange = () => { c.cut = cut.value; render(); };
  const q = $('#castQ');
  if (q) q.oninput = () => {
    c.q = q.value;
    const d = castBuild();
    const count = $('#castCount');
    if (count) count.textContent = countLabel(d);
    if (c.view === 'aliases') {
      const box = $('#castAliasBody');
      if (box) box.innerHTML = aliasHtml(d);
    } else {
      const box = $('#castList');
      if (box) box.innerHTML = listHtml(d);
    }
  };
};

/* ---------- Markdown 导出 ---------- */

function mdQuote(v) {
  const t = String(v ?? '').replace(/\r\n?/g, '\n');
  if (!t.trim()) return '> （原句为空）';
  return t.split('\n').map(x => '> ' + x).join('\n');
}
function mdIndent(s, n = 2) {
  const pad = ' '.repeat(n);
  return String(s).split('\n').map(x => pad + x).join('\n');
}
function mdSource(k) {
  return sourceMeta(k);
}
function mdEntry(e, d, aliasMap) {
  const L = [];
  const cards = personCards(e, d), rels = relationsOf(e, d), evs = eventsOf(e, d), places = placeGroups(e, d);
  const s = stats(e, d);
  L.push('### ' + e.name);
  if (cards.length > 1) L.push('同名人物卡有 ' + cards.length + ' 张，未自动判定是否同一人。');
  if (!cards.length) L.push('尚无已确认人物卡；以下只列当前范围内的标注与出处。');
  L.push('');
  L.push('**人物卡事实**');
  if (!cards.length) L.push('（无）');
  for (const k of cards) {
    L.push('#### 人物卡 · ' + mdSource(k));
    L.push(text(k.fact) || '未填写事实摘要。');
    L.push('');
    L.push(mdQuote(k.quote));
    L.push('');
  }
  L.push('**称谓**');
  if (!e.aliases.length) L.push('（无）');
  for (const a of e.aliases) {
    L.push('- ' + a.alias + '（' + aliasKind(a.kind) + '）｜称呼者：' + (a.speakerRaw || '未注明') + '｜场合：' + (a.occasion || '未注明') + '｜来源：' + mdSource(a.card));
    const g = aliasMap.get(a.alias);
    const others = (g?.ownersArr || []).filter(n => n !== e.name);
    if (others.length) L.push('  此称谓在已确认人物卡中还指向：' + others.join('、') + '；不自动合并。');
    L.push(mdIndent(mdQuote(a.card.quote)));
    L.push('');
  }
  const manners = cards.filter(k => text(k.manner));
  if (manners.length) {
    L.push('**说话习惯**');
    for (const k of manners) {
      L.push('- ' + text(k.manner) + '（' + mdSource(k) + '）');
      L.push(mdIndent(mdQuote(k.quote)));
    }
    L.push('');
  }
  const ages = cards.filter(k => text(k.age));
  if (ages.length) {
    L.push('**年龄依据**');
    for (const k of ages) {
      L.push('- ' + text(k.age) + '（' + mdSource(k) + '）');
      L.push(mdIndent(mdQuote(k.quote)));
    }
    L.push('');
  }
  if (e.speakerUses.length) {
    L.push('**作为称呼者的记录**');
    for (const u of e.speakerUses) {
      L.push('- 在 ' + u.ownerName + ' 的称谓「' + u.alias + '」中记为称呼者（' + mdSource(u.card) + '）');
    }
    L.push('');
  }
  L.push('**关系建立与解除**');
  if (!rels.length) L.push('（无）');
  for (const k of rels) {
    L.push('- ' + mdSource(k) + '｜' + (text(k.left) || '未填写') + ' → ' + (text(k.right) || '未填写') + '｜' + (text(k.rel) || '关系未注明') + '｜' + (text(k.change) || '变化未注明') + '｜卡名：' + (k.name || '未命名'));
    L.push(mdIndent(mdQuote(k.quote)));
  }
  L.push('');
  L.push('**事件与故事线**');
  if (!evs.length) L.push('（无）');
  for (const k of evs) {
    const meta = [['故事时间', k.time], ['叙述方式', k.mode], ['地点', k.location], ['故事线', k.thread], ['伏笔', k.hint], ['步骤', k.step], ['关系阶段', k.cp]]
      .filter(([, v]) => text(v)).map(([l, v]) => l + '：' + v).join('｜');
    L.push('- ' + mdSource(k) + '｜' + (k.name || '未命名') + '（' + (k.type || '事件') + '）' + (meta ? '｜' + meta : ''));
    if (text(k.people)) L.push('  参与者：' + k.people);
    if (text(k.fact)) L.push('  ' + k.fact);
    L.push(mdIndent(mdQuote(k.quote)));
  }
  L.push('');
  L.push('**地点足迹**');
  if (!places.length) L.push('（无）');
  for (const g of places) {
    const src = g.items.map(it => it.kind === '片段' ? '章节片段·' + chName(it.chapter) : '设定卡·' + chName(it.chapter) + '·' + (it.cardName || '未命名事件')).join('；');
    L.push('- ' + g.place + '：' + src);
  }
  L.push('');
  L.push('**章节出场**');
  L.push('- 读到 ' + chName(d.cutChapter) + '，已读 ' + s.total + ' 章：标注出场 ' + s.in + ' 章；有资料但未见标注 ' + s.out + ' 章；原稿待复核 ' + s.stale + ' 章；未填出场资料 ' + s.empty + ' 章。未见标注不等于确定未出场。');
  for (const ap of e.appearances) {
    L.push('- ' + chName(ap.row.c) + '：' + ap.sources.join('、') + (ap.places.length ? '；片段地点：' + ap.places.join('、') : ''));
  }
  L.push('');
  return L.join('\n');
}

function castExport() {
  const d = castBuild();
  if (d.empty) throw Error('还没有带章次的稿件');
  let list;
  if (d.c.view === 'aliases') {
    const names = new Set();
    for (const g of d.visibleAliases) for (const u of g.uses) names.add(u.ownerName || u.owner?.name);
    list = d.sorted.filter(e => names.has(e.name));
  } else {
    list = d.visibleEntries;
  }
  if (!list.length) throw Error('当前视图没有可导出的人物');
  const withCards = list.filter(e => e.personCards.length);
  const without = list.filter(e => !e.personCards.length);
  const L = [];
  L.push('# 人物与称谓 · 人物小传');
  L.push('');
  L.push('- 生成日期：' + today());
  L.push('- 作品：' + (state.profile?.title || '未命名'));
  L.push('- 阅读范围：读到 ' + chName(d.cutChapter) + '（已编号章节第 ' + (d.cutIndex + 1) + ' 篇，共 ' + d.chapters.length + ' 篇）');
  L.push('- 当前视图：' + (d.c.view === 'aliases' ? '称谓对照' : '人物档案'));
  L.push('- 当前检索：' + (d.c.q ? '「' + d.c.q + '」' : '无'));
  L.push('- 导出人数：' + list.length + ' 位');
  L.push('');
  L.push('> 只采用已确认且原句在当前正文中仍能逐字匹配的设定卡；草稿、待复核与失效引用不计入。人物按姓名归档，称谓与同名不自动合并。章节出场只依据章卡“实际出场人物”、主视角与片段人物，卡内提及不另计为出场；未见标注不等于确定未出场。');
  L.push('');
  if (d.c.view === 'aliases') {
    L.push('## 当前称谓对照');
    for (const g of d.visibleAliases) {
      const owners = g.uses.map(u => (u.ownerName || u.owner?.name) + '（' + aliasKind(u.kind) + '，称呼者：' + (u.speakerRaw || '未注明') + '，场合：' + (u.occasion || '未注明') + '）').join('；');
      L.push('- ' + g.alias + '：' + owners + (g.ambiguous ? '。多人共用，不自动合并。' : ''));
    }
    L.push('');
  }
  if (withCards.length) {
    L.push('## 已建人物卡');
    L.push('');
    for (const e of withCards) { L.push(mdEntry(e, d, d.aliasMap)); L.push(''); }
  }
  if (without.length) {
    L.push('## 仅有标注、尚未建卡');
    L.push('');
    for (const e of without) { L.push(mdEntry(e, d, d.aliasMap)); L.push(''); }
  }
  download('人物与称谓_' + today() + '.md', L.join('\n'), 'text/markdown;charset=utf-8');
  notify('已导出当前范围内 ' + list.length + ' 位人物的小传');
}

Object.assign(actions, {
  castView(v) { const c = castUI(); if (v === 'people' || v === 'aliases') { c.view = v; render(); } },
  castFacet(v) { const c = castUI(); if (FACETS.has(v)) { c.facet = v; render(); } },
  castSelect(v) { const c = castUI(); const n = text(v); if (n) { c.view = 'people'; c.sel = n; render(); } },
  castPerson(v) {
    const c = castUI();
    const n = text(v);
    const d = castBuild();
    if (!d.entries.has(n)) { notify('当前阅读进度中没有这位人物'); return; }
    c.q = ''; c.view = 'people'; c.sel = n; c.facet = 'profile';
    render();
    const box = document.getElementById('castDetail');
    if (box) box.scrollIntoView({ block: 'start' });
  },
  castClear() { const c = castUI(); c.q = ''; render(); },
  castExport
});
})();
