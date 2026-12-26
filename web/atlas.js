/* 每章一行，阅读顺序来自稿件库。只汇总已有证据和作者核对过的章卡。 */
(()=>{
'use strict';
const distinct=a=>[...new Set(a.flatMap(splitName).filter(Boolean))];
function byChapter(){
 const confirmed=new Map(),pending=new Map(),proposals=new Set(state.chapterDrafts.filter(d=>chapter(d.chapter)?.version===d.version).map(d=>d.chapter));
 const active=activeCards(),activeIds=new Set(active.map(c=>c.id));
 for(const k of active){if(!confirmed.has(k.chapter))confirmed.set(k.chapter,[]);confirmed.get(k.chapter).push(k)}
 for(const k of state.cards)if(!activeIds.has(k.id))pending.set(k.chapter,(pending.get(k.chapter)||0)+1);
 const hintPhase=new Map();
 for(const c of state.chapters){
  for(const k of (confirmed.get(c.id)||[]).slice().sort((a,b)=>(a.paragraph||0)-(b.paragraph||0))){
   if(k.hint&&k.step)hintPhase.set(k.hint,k.step);
  }
 }
 return state.chapters.map((c,i)=>{
  const m=c.stale?{}:c,cs=confirmed.get(c.id)||[];
  const segs=(m.segments||'').split('\n').filter(l=>l.trim()).map(l=>l.split(/[|｜]/).map(z=>z.trim()));
  const pov=distinct([m.pov,...segs.map(s=>s[1])]);
  const people=distinct([m.cast,...segs.map(s=>s[2]),...cs.map(k=>k.people)]);
  const threads=distinct([m.thread,...cs.map(k=>k.thread||((!k.hint&&k.type==='故事线')?k.name:''))]);
  const places=distinct([...segs.map(s=>s[5]),...cs.map(k=>k.location||((k.type==='地点')?k.name:''))]);
  const time=distinct([...segs.map(s=>s[4]),...cs.map(k=>k.time)]);
  const hints=cs.filter(k=>k.hint).sort((a,b)=>(a.paragraph||0)-(b.paragraph||0));
  const open=hints.some(k=>hintPhase.get(k.hint)!=='回收');
  const awaiting=(pending.get(c.id)||0),hasProposal=proposals.has(c.id);
  const flags=[];
  if(!c.number)flags.push('待归章');
  if(c.stale)flags.push('已换稿');
  if(!m.summary?.trim())flags.push('缺摘要');
  if(hasProposal)flags.push('章卡待核');
  if(awaiting)flags.push('设定待核');
  const search=[chName(c),m.summary,c.source,...pov,...people,...places,...threads,...time,...cs.flatMap(k=>[k.name,k.alias,k.hint,k.rel,k.left,k.right])].join(' ').toLowerCase();
  return {c,i,m,cs,time,people,pov,threads,places,hints,open,flags,awaiting,hasProposal,search};
 });
}
const nameOf=r=>chName(r.c);
const filterRows=rows=>{
 const q=ui.atlasSearch?.trim().toLowerCase(),f=ui.atlasFilter||'全部';
 return rows.filter(r=>(!q||r.search.includes(q))&&(!ui.atlasThread||r.threads.includes(ui.atlasThread))&&
 (f==='全部'||f==='待核对'&&(r.awaiting||r.hasProposal||r.c.stale)||f==='未回收'&&r.open||r.flags.includes(f)));
};
const names=(items,limit=3)=>items.length?`<span title="${esc(items.join('、'))}">${esc(items.slice(0,limit).join('、'))}${items.length>limit?' 等'+items.length+'人':''}</span>`:'<span class="at-none">—</span>';
function line(r){
 const {c,i,m,cs,pov,people,threads,places,time,hints,flags}=r;
 return `<tr>
 <td class="at-title"><button type="button" ${attrs('atDetail',c.id)}><span class="at-number">${String(i+1).padStart(2,'0')}</span><b>${esc(nameOf(r))}</b></button><small>${num(c.words)} 字 · 第 ${c.version} 稿</small></td>
 <td><div class="at-summary">${m.summary?esc(m.summary):`<button type="button" ${attrs('meta',c.id)} class="at-add">${ic('Plus',13)}${c.number?'补章卡':'归章'}</button>`}</div>${threads.length?`<div class="at-pills">${threads.map(t=>`<button title="筛选这条线" type="button" ${attrs('atThread',t)}>${esc(t)}</button>`).join('')}</div>`:''}</td>
 <td><div class="at-pov">${pov.length?ic('Eye',13)+' '+esc(pov.join('、')):'<span class="at-none">视角未标</span>'}</div><div>${names(people)}</div></td>
 <td><div>${time.length?esc(time.join('、')):'<span class="at-none">—</span>'}</div>${places.length?`<small class="at-where">${ic('MapPin',13)} ${esc(places.join('、'))}</small>`:''}</td>
 <td>${hints.map(k=>`<button class="at-hint" type="button" ${attrs('viewSource',k.id)}>${tag(k.step||'待核',k.step==='回收'?'jade':k.step==='埋下'?'amber':'rose')}<span>${esc(k.hint)}</span></button>`).join('')||'<span class="at-none">—</span>'}</td>
 <td class="at-end"><button type="button" ${attrs('atDetail',c.id)}>${flags.length?`<span class="at-state">${esc(flags[0])}${flags.length>1?' +'+(flags.length-1):''}</span>`:tag(cs.length+' 条设定','jade')}${ic('ChevronRight',14)}</button></td>
 </tr>`
}
function draw(){
 const rows=ui.atlasRows,arr=filterRows(rows),n=arr.length;
 const page=Math.max(0,Math.min(ui.atlasPage||0,Math.ceil(n/40)-1));
 ui.atlasPage=page;
 $('#atCount').textContent='当前 '+n+' / '+rows.length+' 份 · '+num(arr.reduce((sum,r)=>sum+r.c.words,0))+' 字'+(ui.atlasThread?' · '+ui.atlasThread:'');
 $('#atResult').innerHTML=n?`<div class="at-table"><table><colgroup><col style="width:18%"><col style="width:25%"><col style="width:15%"><col style="width:16%"><col style="width:15%"><col style="width:11%"></colgroup><thead><tr>${['章节','摘要与故事线','视角与出场','时间与地点','伏笔进度','核对情况'].map(n=>'<th>'+n+'</th>').join('')}</tr></thead>
 <tbody>${arr.slice(page*40,page*40+40).map(line).join('')}</tbody></table></div>
 ${n>40?`<div class="spread mt">${btn('atPage','上一页','ChevronLeft','tiny',page-1,page===0?'disabled':'')}<span class="small">第 ${page+1} / ${Math.ceil(n/40)} 页</span>${btn('atPage','下一页','ChevronRight','tiny',page+1,page>=Math.ceil(n/40)-1?'disabled':'')}</div>`:''}`:empty('Search','没有符合条件的稿件','可以只筛选一条故事线，或尝试人物的其他称谓。',btn('atReset','清空筛选','RefreshCw','tiny'));
}
function detail(v){
 const r=ui.atlasRows.find(x=>x.c.id===v),{c,m,cs,people,pov,threads,places,time,hasProposal}=r;
 const pending=state.cards.filter(k=>k.chapter===v&&!cs.some(a=>a.id===k.id));
 const cell=(label,items)=>`<div><small>${label}</small><p>${esc(items.join('、')||'尚未标注')}</p></div>`;
 const cards=(items)=>items.map(k=>row(`<b>${esc(k.name)}</b>　${tag(k.type)}<p>${esc((k.fact||k.quote||'待补出处').slice(0,145))}</p><small>第 ${k.version} 稿　·　${k.paragraph?'第 '+k.paragraph+' 段':'位置待核'}</small>`,cs.includes(k)?linkBtn('viewSource','原句',k.id):btn('card','核对','PencilLine','tiny',k.id))).join('');
 modal(nameOf(r),`${c.stale?notice('这份稿件换过版本，原章卡资料暂不计入总览。'):''}
 ${hasProposal?row(muted('有章卡建议等待确认'),btn('jwDraft','查看建议','FileCheck','tiny soft',state.chapterDrafts.find(x=>x.chapter===v&&x.version===c.version).id)):''}
 <p class="at-body">${esc(m.summary||'尚未填写摘要')}</p>
 <div class="at-meta">${cell('视角',pov)+cell('出场',people)+cell('故事时间',time)+cell('地点',places)+cell('故事线',threads)+cell('钩子原句',m.hook?[m.hook]:[])}</div>
 ${pending.length?'<h3 class="mt">设定待核 · '+pending.length+'</h3>'+cards(pending):''}
 <h3 class="mt">有出处的设定 · ${cs.length}</h3>
 ${cards(cs)||muted('还没有确认过的设定。可以从原文选句建卡，或交给会话提取。')}`,null,'','wide',btn('read','打开原稿','BookOpen','soft tiny',v)+btn('meta','章卡','PencilLine','tiny',v)+btn('extract','梳理本章','MessagesSquare','tiny',v)+(c.history?.length?btn('compareVersions','对比两稿','History','tiny',v):''))
}
pages.atlas=()=>{
 const rows=ui.atlasRows=byChapter();
 const head=pageHead('全书总览','按稿件顺序汇合章卡和有出处的设定。点章名看详情，点伏笔回原句。',btn('go','稿件库','BookOpen','','library')+btn('atExport','导出总览','Download','soft'));
 if(!rows.length)return head+panel('',empty('BookHeart','全书的脉络，从一份散稿开始','导入后先看到阅读顺序和未归章的稿件。章卡与设定核对后，人物、时间、地点和伏笔会自动汇总。',btn('import','导入稿件','FileUp','primary')+btn('demo','体验示例','BookOpen')));
 const threads=distinct(rows.flatMap(r=>r.threads));
 if(!threads.includes(ui.atlasThread))ui.atlasThread='';
 const n=rows.filter(r=>r.m.summary?.trim()).length;
 return head+`<div class="at-over"><div><div class="flex">${ic('BookOpen',19)}<h2>${esc(state.profile.title||'我的第一部作品')}</h2></div>
 <div class="at-stats"><span><b>${rows.length}</b> 份稿件</span><span><b>${num(rows.reduce((a,r)=>a+r.c.words,0))}</b> 字</span><span><b>${threads.length}</b> 条故事线</span><span><b>${n}</b> 份有摘要</span></div>
 <div class="at-strip" aria-label="按顺序显示每份稿件的整理状态">${rows.map(r=>`<button type="button" ${attrs('atDetail',r.c.id)} class="${!r.c.number?'empty-slot':r.c.stale||r.hasProposal||r.awaiting?'waiting':r.m.summary?.trim()?'ready':''}" title="${esc(nameOf(r))} · ${esc(r.flags.join(' / ')||'已整理')}" aria-label="${esc(nameOf(r))}"></button>`).join('')}</div>
 <div class="at-legend"><span>有摘要</span><span>待核对</span><span>缺摘要</span><span>未归章</span></div></div></div>`+
 panel('',`<div class="at-filter"><div class="at-search">${ic('Search',16)}${inp('match',ui.atlasSearch||'','人物、地点、伏笔或摘要','id="atQ" type="search" aria-label="搜索总览"')}</div>
 ${sel('thread',[['','全部故事线'],...threads],ui.atlasThread,'id="atLine" aria-label="选择故事线"')+btn('atReset','重置','RefreshCw','ghost tiny')}</div>
 <div class="at-facets">${tabs(['全部','待归章','缺摘要','待核对','未回收'],ui.atlasFilter||'全部','atFilter')}${btn('atCollect','梳理筛选结果','MessagesSquare','tiny soft')}</div>
 <div class="at-note"><small id="atCount"></small><small>时间与地点按提及汇总，回忆也包含在内。</small></div><div id="atResult"></div>`,'','at-wrap');
};
hooks.atlas=()=>{
 if(!$('#atResult'))return;
 $('#atQ').oninput=e=>{ui.atlasSearch=e.target.value;ui.atlasPage=0;draw()};
 $('#atLine').onchange=e=>{ui.atlasThread=e.target.value;ui.atlasPage=0;draw()};draw();
};
Object.assign(actions,{
 atDetail:detail,atPage:v=>{ui.atlasPage=+v;draw();$('.at-wrap').scrollIntoView({block:'start'})},
 atThread:v=>{ui.atlasThread=v;ui.atlasPage=0;render()},atFilter:v=>{ui.atlasFilter=v;ui.atlasPage=0;render()},
 atReset:()=>{ui.atlasSearch=ui.atlasThread='';ui.atlasFilter='全部';ui.atlasPage=0;render()},
 atCollect:()=>{const ids=filterRows(ui.atlasRows).map(r=>r.c.id);if(!ids.length)throw Error('请先选择有稿件的范围');ui.selectForTask=ids;ui.purpose='提取设定卡';ui.extract='';go('agent')},
 atExport:()=>{
 const rows=filterRows(ui.atlasRows);if(!rows.length)throw Error('没有可导出的稿件');
 const text=rows.map(r=>`## ${nameOf(r)}　·　第 ${r.c.version} 稿\n\n${r.m.summary||'摘要未核对'}\n\n- 主视角　${r.pov.join('、')||'未标'}\n- 参与人物　${r.people.join('、')||'未标'}\n- 地点　${r.places.join('、')||'未标'}\n- 故事时间　${r.time.join('、')||'未标'}\n- 故事线　${r.threads.join('、')||'未标'}\n- 待办　${r.flags.join('、')||'无'}\n\n${r.cs.map(k=>'**'+k.name+'** '+[k.hint,k.step,k.rel,k.fact].filter(Boolean).join(' · ')+'（第 '+k.paragraph+' 段）\n\n> '+k.quote).join('\n\n')}`).join('\n\n');
 download('全书总览-'+today()+'.md','# '+(state.profile.title||'未定书名')+' · 筛选范围内的 '+rows.length+' 份稿件\n\n'+text)
 }
});
})();
