/* 连载复盘 · 阅读与收藏 / 周复盘 / AI 使用登记 / 变现路线 */
(()=>{
'use strict';
const recCatColor=c=>({'更新要求':'rose','收益福利':'amber','签约条款':'lilac','版权与AI':'blue','活动任务':'jade'}[c]||'');
const recWD='日一二三四五六';
const recYuan=n=>{const v=Number(n);return Number.isFinite(v)?(Number.isInteger(v)?v.toLocaleString('zh-CN'):v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}))+' 元':'—'};
const recAddDay=(day,n)=>{const d=new Date(day+'T12:00:00');d.setDate(d.getDate()+n);return today(d)};
const recVal=v=>{if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(v);return Number.isFinite(n)?n:null};
const recInt=(v,label)=>{v=String(v??'').trim();if(v==='')return null;const n=Number(v);if(!Number.isFinite(n)||!Number.isInteger(n)||n<0)throw Error(label+'需为不小于 0 的整数');return n};
const recAmt=p=>{const v=recVal(p&&p.amount);return v!=null&&v>=0?v:null};
const recWordKnown=p=>p&&p.words!==null&&p.words!==undefined&&String(p.words).trim()!==''&&Number.isFinite(Number(p.words));
const recStatKnown=r=>r&&(recVal(r.readers)!=null||recVal(r.favorites)!=null);
const recMdCell=v=>{const s=String(v??'').replace(/\r?\n/g,' ').replace(/\|/g,'\\|').trim();return s||'—'};
const recMdLine=v=>String(v??'').replace(/\r?\n/g,' ').trim();
const recSitesWithData=()=>[...new Set((state.readerStats||[]).map(r=>r.site))].filter(s=>sites.includes(s));
const recSite=()=>{const cur=ui.recSite;if(cur&&sites.includes(cur))return cur;const p=state.profile&&state.profile.site;if(p&&sites.includes(p))return p;const d=recSitesWithData();return d[0]||sites[0]};
const recBases=site=>[...new Set((state.readerStats||[]).filter(r=>r.site===site&&r.basis).map(r=>r.basis))];
const recByDate=(a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(b.created||'').localeCompare(String(a.created||''));
const recSelAny=(name,list,v='')=>{const arr=list.map(p=>Array.isArray(p)?p:[p,p]);if(v!==''&&v!=null&&!arr.some(([a])=>String(a)===String(v)))arr.push([v,String(v)]);return `<select name="${name}">${opts(arr,v)}</select>`};
const recPaySum=list=>{const known=list.filter(p=>recAmt(p)!=null);return {known,total:known.reduce((a,p)=>a+recAmt(p),0),missing:list.length-known.length}};

/* ---------------- 阅读与收藏 ---------------- */
function recChart(site,basis){
  const chapters=state.chapters.filter(c=>c.number);
  const ids=new Set(chapters.map(c=>c.id));
  const latest=new Map();
  for(const r of (state.readerStats||[])){
    if(r.site!==site||!r.chapterId||!ids.has(r.chapterId))continue;
    if(basis&&basis!=='全部'&&r.basis!==basis)continue;
    const pv=latest.get(r.chapterId);
    const key=String(r.date||'')+'|'+String(r.created||'');
    if(!pv||key>=String(pv.date||'')+'|'+String(pv.created||''))latest.set(r.chapterId,r);
  }
  const readersOf=r=>r?recVal(r.readers):null;
  const max=Math.max(0,...chapters.map(c=>{const v=readersOf(latest.get(c.id));return v!=null?v:0}));
  let prev=null;
  const rows=chapters.map(c=>{
    const rec=latest.get(c.id)||null;
    const readers=readersOf(rec);
    let drop=null,reason='';
    if(!rec)reason='未登记该口径';
    else if(readers==null)reason='未登记阅读人数';
    else if(!prev)reason='首章不比较';
    else if(prev.noData||prev.readers==null)reason='上一章缺值';
    else if(prev.readers===0)reason='上一章为 0';
    else if(!prev.basis||!rec.basis)reason='口径缺失';
    else if((prev.basis||'')!==(rec.basis||''))reason='口径不同';
    else drop=(prev.readers-readers)/prev.readers*100;
    prev=rec?{noData:false,readers,basis:rec.basis||''}:{noData:true,readers:null,basis:''};
    return {c,rec,readers,drop,reason};
  });
  return {rows,max};
}
const recDropCell=x=>{
  if(x.drop==null)return `<div class="rec-drop na">不计算 · ${esc(x.reason)}</div>`;
  if(Math.abs(x.drop)<0.05)return `<div class="rec-drop">较上一章 持平</div>`;
  return x.drop>0?`<div class="rec-drop down">较上一章 掉读 ${x.drop.toFixed(1)}%</div>`:`<div class="rec-drop up">较上一章 上升 ${Math.abs(x.drop).toFixed(1)}%</div>`;
};

function recDataForm(rec){
  const p=rec||{site:recSite(),chapterId:'',date:today(),basis:ui.recBasis&&ui.recBasis!=='全部'?ui.recBasis:'',readers:'',favorites:'',note:''};
  const site=p.site&&sites.includes(p.site)?p.site:recSite();
  const chOpts=[['','— 选择章节 —'],...state.chapters.map(c=>[c.id,(c.number?'':'（待归章）')+chName(c)])];
  if(rec&&rec.chapterId&&!state.chapters.some(c=>c.id===rec.chapterId))chOpts.push([rec.chapterId,'（原章节已不在稿件库）'+String(rec.chapterId).slice(0,8)]);
  const bases=recBases(site);
  const basisList=bases.length?`<datalist id="recBasisList">${bases.map(b=>`<option value="${esc(b)}">`).join('')}</datalist>`:'';
  modal(rec?'修改阅读数据':'录入阅读数据',
    grid(field('平台',recSelAny('site',sites,site)),field('统计日期',inp('date',p.date||today(),'','type="date" required max="'+today()+'"')))+
    field('章节',recSelAny('chapterId',chOpts,p.chapterId||''))+
    field('统计口径 / 统计窗口',inp('basis',p.basis,'例如 发布后 7 天 / 累计；同一口径请保持字面一致','list="recBasisList" maxlength="40"')+basisList+'<small class="muted">只有口径相同的相邻章节才比较掉读；口径不同时显示“不计算”。</small>')+
    grid(field('阅读人数',inp('readers',p.readers??'','后台未显示可留空','type="number" min="0" step="1"')),field('收藏数',inp('favorites',p.favorites??'','后台未显示可留空','type="number" min="0" step="1"')))+
    field('备注 · 可空',inp('note',p.note,'如 取数日期、异常说明'))+
    notice('阅读人数与收藏数至少填一项；未显示留空，不会被当成 0。同一平台、同一章、同一日期、同一口径只保留一条。'),
    o=>save(s=>{
      s.readerStats??=[];
      if(!sites.includes(o.site))throw Error('请选择平台');
      if(!o.date)throw Error('请填写统计日期');
      if(o.date>today())throw Error('统计日期不能晚于今天');
      o.basis=String(o.basis||'').trim();if(!o.basis)throw Error('请填写统计口径，例如“发布后 7 天”');
      o.readers=recInt(o.readers,'阅读人数');o.favorites=recInt(o.favorites,'收藏数');
      if(o.readers==null&&o.favorites==null)throw Error('阅读人数与收藏数至少填一项');
      if(!o.chapterId)throw Error('请选择章节');
      const c=s.chapters.find(x=>x.id===o.chapterId);
      if(!c&&o.chapterId!==(p.chapterId||''))throw Error('请选择稿件库中已有的章节');
      if(s.readerStats.some(x=>x.id!==p.id&&x.site===o.site&&x.chapterId===o.chapterId&&x.date===o.date&&String(x.basis||'').trim()===o.basis))throw Error('同一章、同一日期、同一口径已有记录，请修改原记录');
      o.note=String(o.note||'').trim();
      const item={...p,...o,id:p.id||id(),created:p.created||new Date().toISOString()};
      const i=s.readerStats.findIndex(x=>x.id===item.id);
      if(i<0)s.readerStats.unshift(item);else s.readerStats[i]=item;
      ui.rec='data';ui.recSite=item.site;ui.recBasis=ui.recBasis&&ui.recBasis!=='全部'?item.basis:'全部';
    },'阅读数据已保存'),
    '保存','wide',
    rec?btn('recDataDel','删除','Trash2','danger tiny',rec.id):'');
}

function recDataPanel(){
  const site=recSite();
  const bases=recBases(site);
  const basis=ui.recBasis==='全部'||bases.includes(ui.recBasis)?ui.recBasis:'全部';
  const all=(state.readerStats||[]).filter(r=>r.site===site);
  const toolbar=`<div class="rec-toolbar">
    <label class="field"><span>平台</span><select id="recSite">${opts(sites,site)}</select></label>
    <label class="field"><span>统计口径</span><select id="recBasis">${opts([['全部','全部口径'],...bases.map(b=>[b,b])],basis)}</select></label>
    <div class="grow"></div>
    ${btn('recDataNew','录入阅读数据','Plus','primary')}
  </div>`;
  if(!all.length)return toolbar+panel('阅读与收藏',empty('ChartNoAxesCombined','还没有阅读数据','按平台逐章登记后台显示的阅读人数与收藏数，并给每次统计标明口径，例如“发布后 7 天”。缺值的章节不会被比较，也不会被当成 0。',btn('recDataNew','录入阅读数据','Plus','primary')));
  const matched=all.filter(r=>basis==='全部'||r.basis===basis);
  const list=[...matched].sort(recByDate);
  let chartBody;
  const chapters=state.chapters.filter(c=>c.number);
  if(!chapters.length){
    chartBody=`<p class="rec-chartnote">稿件库中暂无带章次的稿件，无法按阅读顺序比较；先到稿件库补齐章次，再回来看掉读。</p>`;
  }else{
    const {rows,max}=recChart(site,basis);
    const bars=rows.map(x=>{
      const rec=x.rec;
      const fav=rec?recVal(rec.favorites):null;
      const pct=x.readers!=null&&max>0?Math.max(0,Math.min(100,x.readers/max*100)):0;
      const meta=rec?`口径 ${esc(rec.basis||'未填')} · 记录日 ${esc(rec.date||'未填')}`+(fav!=null?` · 收藏 ${num(fav)}`:''):'未登记';
      return `<div class="rec-bar">
        <div class="rec-barlabel"><b>${esc(chName(x.c))}</b><small>${meta}</small></div>
        <div class="rec-track" title="${x.readers!=null?esc(num(x.readers)+' 人'):'未登记'}"><div class="rec-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <div class="rec-barval">${x.readers!=null?num(x.readers)+' 人':muted('—')}</div>
        ${recDropCell(x)}
      </div>`;
    }).join('');
    chartBody=(!matched.length?`<p class="rec-chartnote">当前口径下还没有记录，下面每一章都显示为未登记；可切换“全部口径”查看已有登记。</p>`:'')+
      `<div class="rec-chart">${bars}</div>`+
      `<div class="rec-legend">${tag('同口径才比较')}${tag('缺值不计算','amber')}${tag('上一章为 0 不计算','amber')}${tag('不推断原因')}</div>`+
      `<p class="rec-chartnote">按稿件库章次顺序逐章比较；每章取所选口径下最新一条记录。掉读 =（上一章阅读 − 本章阅读）÷ 上一章阅读。缺失、上一章为 0 或口径不同时不计算。</p>`;
  }
  const chartPanel=panel('阅读人数 · '+esc(site)+' '+tag(basis==='全部'?'全部口径':'口径 '+basis,'jade'),chartBody);
  const listRows=list.map(r=>{
    const rd=recVal(r.readers),fv=recVal(r.favorites);
    const c=chapter(r.chapterId);
    const title=c?`<button type="button" class="chapterTitle" ${attrs('read',c.id)}>${esc(chName(c))}</button>`:muted('章节已不在稿件库');
    return row(`<div class="flex"><b>${esc(r.date||'日期未填')}</b>${tag(r.basis||'未填口径','jade')}${title}</div>
      <small>阅读 ${rd!=null?num(rd)+' 人':'未填'} · 收藏 ${fv!=null?num(fv):'未填'}${r.note?' · '+esc(r.note):''}</small>`,
      `<div class="flex">${iconbtn('recDataEdit','修改','PencilLine',r.id)}${iconbtn('recDataDel','删除','Trash2',r.id)}</div>`);
  }).join('');
  const listPanel=panel('已登记数据 '+tag(list.length+' 条'),listRows||empty('BookOpen','当前口径下没有记录','切换到“全部口径”可以查看该平台的全部登记。',btn('recDataNew','录入阅读数据','Plus')));
  return toolbar+chartPanel+listPanel;
}

/* ---------------- 周复盘 ---------------- */
function recWeekData(){
  let end=String(ui.recWeekEnd||today());
  if(!/^\d{4}-\d{2}-\d{2}$/.test(end)||end>today())end=today();
  const start=recAddDay(end,-6);
  const days=Array.from({length:7},(_,i)=>recAddDay(start,i));
  const siteF=ui.recWeekSite==='全部'||sites.includes(ui.recWeekSite)?ui.recWeekSite:'全部';
  const inWin=d=>d>=start&&d<=end;
  const onSite=x=>siteF==='全部'||x.site===siteF;
  const writeDays=days.map(d=>({date:d,words:recVal(state.days&&state.days[d]?state.days[d].words:null)}));
  const writing=writeDays.reduce((a,x)=>a+(x.words!=null?x.words:0),0);
  const writeMissing=writeDays.filter(x=>x.words==null).map(x=>x.date);
  const updates=(state.published||[]).filter(p=>onSite(p)&&p.date&&inWin(p.date));
  const updated=[...new Map(updates.filter(p=>!p.missed).map(p=>[String(p.chapterId||p.id)+'|'+String(p.date),p])).values()];
  const missed=updates.filter(p=>p.missed);
  const updateWords=updated.reduce((a,p)=>a+(recWordKnown(p)?Number(p.words):0),0);
  const noWordUpdates=updated.filter(p=>!recWordKnown(p)).length;
  const readerHas=d=>(state.readerStats||[]).some(r=>r.date===d&&onSite(r)&&recStatKnown(r));
  const readerMissing=days.filter(d=>!readerHas(d));
  const pays=(state.payments||[]).filter(p=>onSite(p)&&p.date&&inWin(p.date));
  return {end,start,days,siteF,writeDays,writing,writeMissing,updated,missed,updateWords,noWordUpdates,readerMissing,pays,pay:recPaySum(pays)};
}

function recWeekMd(d){
  const L=['# 连载复盘 · '+d.start+' 至 '+d.end,'','生成日期：'+today(),'平台范围：'+(d.siteF==='全部'?'全部平台':d.siteF),'','## 概览',''];
  const recDays=7-d.writeMissing.length;
  L.push('- 写作字数：'+(recDays?num(d.writing)+' 字（已记录 '+recDays+' / 7 天）':'无记录（7 天均未记录）'));
  L.push('- 实际更新：'+(!(d.updated.length||d.missed.length)?'无更新登记':d.updated.length+' 次，有效字数合计 '+num(d.updateWords)+' 字'+(d.noWordUpdates?'（另有 '+d.noWordUpdates+' 条缺有效字数，未计入）':'')+(d.missed.length?'；另登记未更新 '+d.missed.length+' 条':'')));
  L.push('- 有效阅读数据缺失：'+d.readerMissing.length+' 天');
  const payLine=!d.pays.length?'无记录':(d.pay.known.length?'合计 '+recYuan(d.pay.total):'有记录，金额均未填')+(d.pay.missing?'；另有 '+d.pay.missing+' 笔金额未填，未计入':'');
  L.push('- 本周稿费：'+payLine,'');
  L.push('## 每日写作','','| 日期 | 净增字数 |','|---|---|');
  for(const x of d.writeDays)L.push('| '+x.date+' | '+(x.words!=null?num(x.words):'未记录')+' |');
  L.push('','## 实际更新','');
  const ups=[...d.updated.map(p=>({p,missed:false})),...d.missed.map(p=>({p,missed:true}))].sort((a,b)=>String(b.p.date||'').localeCompare(String(a.p.date||'')));
  if(!ups.length)L.push('窗口内没有更新记录。');
  else{
    L.push('| 日期 | 平台 | 章节 | 有效字数 | 阶段 | 备注 |','|---|---|---|---|---|---|');
    for(const x of ups){const c=chapter(x.p.chapterId);L.push('| '+[x.p.date,x.p.site,x.missed?'未更新':(c?chName(c):'章节已不在稿件库'),x.missed?'—':(recWordKnown(x.p)?num(x.p.words):'未填'),x.p.stage||'',x.p.note||''].map(recMdCell).join(' | ')+' |');}
  }
  if(d.pays.length){
    L.push('','## 本周稿费明细','','| 日期 | 平台 | 类型 | 金额 | 备注 |','|---|---|---|---|---|');
    for(const p of d.pays)L.push('| '+[p.date,p.site,p.kind||'其他',recAmt(p)!=null?recYuan(recAmt(p)):'金额未填',p.note||''].map(recMdCell).join(' | ')+' |');
  }
  L.push('','## 缺失与未计入','','- 写作未记录：'+(d.writeMissing.join('、')||'无'),'- 阅读/收藏无有效记录：'+(d.readerMissing.join('、')||'无'),'- 更新记录缺有效字数：'+d.noWordUpdates+' 条');
  L.push('','## 说明','','缺失日期不按 0 处理；口径不同的阅读数据不比较；缺失稿费金额不计入合计。');
  return L.join('\n');
}

function recWeekPanel(){
  const d=recWeekData();
  const bar=`<div class="rec-weekbar">
    <label class="field"><span>结束日期</span><input id="recWeekEnd" type="date" value="${esc(d.end)}" max="${today()}"></label>
    <label class="field"><span>平台</span><select id="recWeekSite">${opts([['全部','全部平台'],...sites],d.siteF)}</select></label>
    <div class="grow"></div>
    ${btn('recWeekExport','导出 Markdown','Download')}
  </div>`;
  const dayRows=d.writeDays.map(x=>`<div class="rec-dayrow"><b>${esc(x.date)} <small>周${recWD[new Date(x.date+'T12:00:00').getDay()]}</small></b><span>${x.words!=null?num(x.words)+' 字':tag('未记录','amber')}</span></div>`).join('');
  const recDays=7-d.writeMissing.length;
  const payKpi=d.pays.length?(d.pay.known.length?recYuan(d.pay.total):'金额未填'):'—';
  const updKpi=(d.updated.length||d.missed.length)?d.updated.length:'—';
  const upSmall=!(d.updated.length||d.missed.length)?'窗口内无更新登记':`${num(d.updateWords)} 字${d.noWordUpdates?' · '+d.noWordUpdates+' 条缺有效字数':''}${d.missed.length?' · 未更新 '+d.missed.length+' 条':''}`;
  const kpis=`<div class="rec-kpis">
    <div class="rec-kpi"><b>${recDays?num(d.writing):'—'}</b><span>写作字数（7 天）</span><small>${recDays?'已记录 '+recDays+' / 7 天':'7 天均未记录'}</small></div>
    <div class="rec-kpi"><b>${updKpi}</b><span>实际更新次数</span><small>${upSmall}</small></div>
    <div class="rec-kpi"><b>${d.readerMissing.length}</b><span>有效阅读数据缺失（天）</span><small>${d.siteF==='全部'?'任意平台有记录即算有':'仅看 '+esc(d.siteF)}</small></div>
    <div class="rec-kpi"><b>${payKpi}</b><span>本周收到稿费</span><small>${d.pays.length?d.pays.length+' 笔'+(d.pay.missing?' · '+d.pay.missing+' 笔金额未填':''):'无稿费记录'}</small></div>
  </div>`;
  const ups=[...d.updated.map(p=>({p,missed:false})),...d.missed.map(p=>({p,missed:true}))].sort((a,b)=>String(b.p.date||'').localeCompare(String(a.p.date||'')));
  const upRows=ups.map(x=>{
    const p=x.p,c=chapter(p.chapterId);
    return row(`<div class="flex">${tag(p.site)}<b>${esc(p.date||'')}</b>${x.missed?tag('未更新','amber'):(c?`<button type="button" class="chapterTitle" ${attrs('read',c.id)}>${esc(chName(c))}</button>`:muted('章节已不在稿件库'))}${p.stage?tag(p.stage):''}${p.note?`<small>${esc(p.note)}</small>`:''}</div>`,
      x.missed?'':(recWordKnown(p)?`<b class="rec-num">${num(p.words)} 字</b>`:'<span class="muted">有效字数未填</span>'));
  }).join('');
  const payRows=d.pays.map(p=>`<div class="rec-dayrow"><b>${esc(p.date||'')}</b><span>${tag(p.site)}${tag(p.kind||'其他','amber')} ${recAmt(p)!=null?`<b class="rec-num">${recYuan(recAmt(p))}</b>`:'<span class="muted">金额未填</span>'}${p.note?' · '+esc(p.note):''}</span></div>`).join('');
  const payBody=d.pays.length?payRows+`<div class="rec-total"><span>本周稿费合计${d.pay.missing?'（另有 '+d.pay.missing+' 笔金额未填，未计入）':''}</span><b>${recYuan(d.pay.total)}</b></div>`:muted('窗口内没有稿费记录。');
  const miss=`<div class="rec-misses">
    <p><b>写作未记录：</b>${d.writeMissing.length?esc(d.writeMissing.join('、')):'无'}</p>
    <p><b>阅读/收藏无有效记录：</b>${d.readerMissing.length?esc(d.readerMissing.join('、')):'无'}</p>
    <p><b>更新记录缺有效字数：</b>${d.noWordUpdates} 条</p>
    <p class="rec-chartnote">缺失不等于 0：未记录的字数不计入合计，缺字数的更新不计入字数，未填金额的稿费不计入合计。</p>
  </div>`;
  return bar+`<div class="cols">
    <div class="stack">
      ${panel('最近 7 天 · 写作',kpis+dayRows,btn('recWeekExport','导出 Markdown','Download','tiny'))}
      ${panel('窗口内实际更新 '+tag(ups.length+' 条'),upRows||empty('PenLine','窗口内没有更新记录','在“发布与投稿”里逐条登记实际发布的章节后，这里会自动汇总。',btn('go','去记录更新','PenLine','', 'publish')))}
    </div>
    <div class="stack">
      ${panel('有效数据缺失',miss)}
      ${panel('窗口内收到稿费',payBody)}
    </div>
  </div>`;
}

/* ---------------- AI 使用登记 ---------------- */
function recAIForm(rec){
  const p=rec||{date:today(),tool:'',purpose:'',scope:'',adopted:false,pending:false,note:''};
  modal(rec?'修改 AI 使用登记':'登记 AI 使用',
    grid(field('使用日期',inp('date',p.date||today(),'','type="date" required max="'+today()+'"')),field('工具 / 产品',inp('tool',p.tool,'如 某写作助手','required maxlength="60"')))+
    grid(field('用途',inp('purpose',p.purpose,'如 润色对话 / 检查错别字','required maxlength="80"')),field('处理范围',inp('scope',p.scope,'只写范围，如 第 3 章开头三段','required maxlength="160"')))+
    `<div class="flex">${check('adopted','实际采用了 AI 输出（含修改后采用）',!!p.adopted)}${check('pending','平台对 AI 辅助的要求待核实',!!p.pending)}</div>`+
    field('备注 · 可空',inp('note',p.note,'如 改动程度、后续处理'))+
    notice('只登记工具、用途与处理范围；不要粘贴原稿全文、对话全文或未公开设定。'),
    o=>save(s=>{
      if(!o.date)throw Error('请填写使用日期');
      if(o.date>today())throw Error('使用日期不能晚于今天');
      o.tool=String(o.tool||'').trim();o.purpose=String(o.purpose||'').trim();o.scope=String(o.scope||'').trim();o.note=String(o.note||'').trim();
      if(!o.tool)throw Error('请填写工具或产品名称');
      if(!o.purpose)throw Error('请填写用途');
      if(!o.scope)throw Error('请填写处理范围');
      const adopted=o.adopted==='1',pending=o.pending==='1';
      s.aiUse??=[];
      const item={...p,...o,adopted,pending,id:p.id||id(),created:p.created||new Date().toISOString()};
      const i=s.aiUse.findIndex(x=>x.id===item.id);
      if(i<0)s.aiUse.unshift(item);else s.aiUse[i]=item;
    },'AI 使用登记已保存'),
    '保存','wide',
    rec?btn('recAIDel','删除','Trash2','danger tiny',rec.id):'');
}

function recAIMd(){
  const list=[...(state.aiUse||[])].sort(recByDate);
  const L=['# AI 使用登记','','生成日期：'+today(),'','只登记工具与处理范围；不包含原稿全文、对话全文或未公开设定。',''];
  if(!list.length)L.push('暂无登记。');
  else{
    L.push('| 日期 | 工具 | 用途 | 处理范围 | 实际采用 | 平台 AI 要求 | 备注 |','|---|---|---|---|---|---|---|');
    for(const r of list)L.push('| '+[r.date,r.tool,r.purpose,r.scope,r.adopted?'已采用':'未采用',r.pending?'待核实':'未标记待核',r.note||''].map(recMdCell).join(' | ')+' |');
  }
  return L.join('\n');
}

function recAIPanel(){
  const list=[...(state.aiUse||[])].sort(recByDate);
  const rows=list.map(r=>row(`<div class="flex"><b>${esc(r.date||'')}</b>${tag(r.tool||'工具未填','lilac')}${tag(r.purpose||'用途未填')}${r.adopted?tag('已采用','jade'):tag('未采用')}${r.pending?tag('平台要求待核','amber'):''}</div>
    <small>处理范围：${esc(r.scope||'未填')}${r.note?' · '+esc(r.note):''}</small>`,
    `<div class="flex">${iconbtn('recAIEdit','修改','PencilLine',r.id)}${iconbtn('recAIDel','删除','Trash2',r.id)}</div>`)).join('');
  const body=notice('只登记工具、用途与处理范围，不粘贴原稿全文。平台对 AI 辅助的要求未确认时勾选“待核实”。')+
    (rows?`<div class="rec-list">${rows}</div>`:empty('Sparkles','还没有 AI 使用记录','把用过的工具和用途记一笔即可；只写处理范围，不粘贴原稿或对话全文。',btn('recAINew','登记 AI 使用','Plus','primary')))+
    (rows?`<div class="mt">${btn('recAIExport','导出 Markdown','Download')}</div>`:'');
  return panel('使用记录 '+tag(list.length+' 条'),body,btn('recAINew','新增登记','Plus','tiny'));
}

/* ---------------- 变现路线 ---------------- */
function recPrefs(){
  const p=state.profile||{};
  return {site:p.site||'',candidates:Array.isArray(p.candidates)?p.candidates.filter(Boolean):splitName(p.candidates),priorities:p.priorities||'',conditions:p.conditions||'',rights:p.rights||'',contract:p.contract||''};
}
/* 只对填了结构化门槛的已核条款做计数核对；缺记录不给“达标”结论。 */
const recCount=ruleComparison;
function recWhy(r){
  if(r.pending)return '待核实活动';
  if(r.until&&r.until<today())return '已过期';
  if(r.from&&r.from>today())return '未生效';
  if(!r.checked)return '未勾选';
  if(!String(r.name||'').trim()||!String(r.quote||'').trim()||!String(r.source||'').trim()||!String(r.date||'').trim())return '资料不全';
  return '不在有效期';
}
const recRulePaid=r=>recPaySum((state.payments||[]).filter(p=>p.ruleId===r.id&&p.site===r.site)).total;
function recMoneyData(){
  const prefs=recPrefs();
  const blocks=sites.map(s=>{
    const rules=state.rules.filter(r=>r.site===s);
    const valid=rules.filter(validRule),invalid=rules.filter(r=>!validRule(r));
    const counted=valid.filter(r=>r.minWords||r.maxGap),plain=valid.filter(r=>!r.minWords&&!r.maxGap);
    const pays=(state.payments||[]).filter(p=>p.site===s);
    return {s,rules,valid,invalid,counted,plain,pays,pay:recPaySum(pays)};
  });
  return {prefs,blocks};
}
function recMoneyMd(){
  const {prefs,blocks}=recMoneyData();
  const L=['# 变现路线清单','','生成日期：'+today(),'','## 作者偏好与授权范围','','- 目标平台：'+(prefs.site||'尚未选择'),'- 候选平台：'+(prefs.candidates.length?prefs.candidates.join('、'):'未填写'),'- 个人优先序：'+(prefs.priorities||'未填写'),'- 可接受的签约条件：'+(prefs.conditions||'未填写'),'- 已有授权与签约限制：'+(prefs.rights||'未填写'),'- 入V及签约情况说明：'+(prefs.contract||'未填写'),'','> 只依据已核条款、登记的更新记录与稿费台账；不排序、不估算收入；条款上限与实际到账分开。',''];
  for(const b of blocks){
    L.push('## '+b.s,'');
    if(!b.rules.length)L.push('暂无条款记录。','');
    if(b.counted.length){
      L.push('### 计数核对（按已登记记录）','');
      for(const r of b.counted){const c=recCount(r);L.push('- **'+recMdLine(r.name)+'** — '+c.label+'：'+c.text+(r.cap!==''&&r.cap!=null?'；金额上限 '+recYuan(r.cap):'')+(r.backend?'；平台后台显示 '+recMdLine(r.backend)+(r.backendDate?'（'+r.backendDate+'）':''):''));}
      L.push('');
    }
    if(b.plain.length){
      L.push('### 已核条款','');
      for(const r of b.plain){
        let line='- **'+recMdLine(r.name)+'**（'+(r.category||'未分类')+'）';
        if(r.summary)line+='：'+recMdLine(r.summary);
        if(r.phase&&r.phase!=='不限')line+='；阶段 '+r.phase;
        if(r.freq)line+='；发生方式 '+r.freq;
        if(r.cap!==''&&r.cap!=null)line+='；金额上限 '+recYuan(r.cap);
        if(r.backend)line+='；平台后台显示 '+recMdLine(r.backend)+(r.backendDate?'（'+r.backendDate+'）':'');
        line+='；核对日 '+(r.date||'未填')+(r.until?'，有效期至 '+r.until:'');
        const lp=recRulePaid(r);if(lp)line+='；台账关联实收 '+recYuan(lp);
        L.push(line);
      }
      L.push('');
    }
    if(b.invalid.length){
      L.push('### 待核 / 未生效','');
      for(const r of b.invalid)L.push('- '+recMdLine(r.name||'未命名条款')+' — '+recWhy(r));
      L.push('');
    }
    L.push('### 实际到账','');
    if(b.pays.length){
      L.push('| 日期 | 类型 | 金额 | 周期 | 备注 |','|---|---|---|---|---|');
      for(const p of b.pays)L.push('| '+[p.date||'',p.kind||'其他',recAmt(p)!=null?recYuan(recAmt(p)):'金额未填',p.period||'',p.note||''].map(recMdCell).join(' | ')+' |');
      L.push('','合计：'+recYuan(b.pay.total)+(b.pay.missing?'（另有 '+b.pay.missing+' 笔金额未填，未计入）':''));
    }else L.push('暂无实际到账记录；不按条款上限估算。');
    L.push('');
  }
  L.push('## 说明','','“待核 / 未生效”条款不计入有效；计数核对只依据已登记的更新记录；实际到账以稿费台账为准。');
  return L.join('\n');
}
function recPlainRow(r){
  const lp=recRulePaid(r);
  return `<div class="row"><div class="grow"><div class="flex"><b>${esc(r.name)}</b>${tag(r.category,recCatColor(r.category))}${tag(r.phase||'不限')}${r.cap!==''&&r.cap!=null?tag('上限 '+recYuan(r.cap),'amber'):''}</div>${r.summary?`<p>${esc(r.summary)}</p>`:''}<small>${r.freq?esc(r.freq):'发生方式未注明'} · 核对 ${esc(r.date||'未填')}${r.until?' · 有效期至 '+esc(r.until):''}${r.backend?' · 平台后台显示 '+esc(r.backend)+(r.backendDate?'（'+esc(r.backendDate)+'）':''):''}${lp?' · 台账关联实收 '+recYuan(lp):''}</small></div></div>`;
}
function recMoneyPanel(){
  const {prefs,blocks}=recMoneyData();
  const prefRow=(label,val)=>`<div class="rec-prefrow"><b>${esc(label)}</b><div>${val}</div></div>`;
  const pref=`<div class="rec-pref">
    ${prefRow('目标平台',muted(prefs.site||'尚未选择'))}
    ${prefRow('候选平台',prefs.candidates.length?`<div class="flex">${prefs.candidates.map(x=>tag(x)).join('')}</div>`:muted('未填写'))}
    ${prefRow('个人优先序',muted(prefs.priorities||'未填写'))}
    ${prefRow('可接受的签约条件',muted(prefs.conditions||'未填写'))}
    ${prefRow('已有授权与签约限制',muted(prefs.rights||'未填写'))}
    ${prefRow('入V及签约情况说明',muted(prefs.contract||'未填写'))}
  </div>`+notice('这里只汇总你在“作者档案”里已填的内容，不替你排序或改主意。路线只依据已勾选且资料齐全的条款、登记的更新记录与稿费台账；不估算收入，金额上限与实到账分开。');
  const sections=blocks.map(b=>{
    const tagsHtml=(b.s===prefs.site?tag('目标平台','rose'):'')+(prefs.candidates.includes(b.s)&&b.s!==prefs.site?tag('候选平台'):'');
    const parts=[];
    if(!b.rules.length&&!b.pays.length)return panel(esc(b.s)+' '+tagsHtml,muted('该站尚无条款与到账记录；不估算收入。'),'');
    if(b.counted.length){
      parts.push('<h3 class="rec-h">计数核对（按已登记更新记录）</h3>');
      parts.push(b.counted.map(r=>{const c=recCount(r);return row(`<div class="flex"><b>${esc(r.name)}</b>${tag(r.category,recCatColor(r.category))}${tag(c.label,c.color)}${r.freq?tag(r.freq):''}</div>${r.summary?`<p>${esc(r.summary)}</p>`:''}<small>${esc(c.text)}${r.cap!==''&&r.cap!=null?' · 金额上限 '+recYuan(r.cap):''}${r.backend?' · 平台后台显示 '+esc(r.backend)+(r.backendDate?'（'+esc(r.backendDate)+'）':''):''}</small>`)}).join(''));
    }
    if(b.plain.length){
      parts.push('<h3 class="rec-h">已核条款</h3>');
      parts.push(b.plain.map(r=>recPlainRow(r)).join(''));
    }
    if(b.invalid.length){
      parts.push('<h3 class="rec-h">待核 / 未生效</h3>');
      parts.push(b.invalid.map(r=>row(`<div class="flex"><b>${esc(r.name||'未命名条款')}</b>${tag(r.category||'未分类',recCatColor(r.category))}${tag(recWhy(r),'amber')}</div>${r.summary?`<p>${esc(r.summary)}</p>`:''}<small>${r.date?'核对 '+esc(r.date):'缺核对日期'}${r.checked?'':' · 未勾选'}${r.until?' · 有效期至 '+esc(r.until):''}</small>`)).join(''));
    }
    parts.push('<h3 class="rec-h">实际到账</h3>');
    if(b.pays.length){
      parts.push(b.pays.map(p=>row(`<div class="flex"><b>${esc(p.date||'')}</b>${tag(p.kind||'其他','amber')}${p.period?muted(p.period):''}</div>${p.note?`<small>${esc(p.note)}</small>`:''}`,`<b class="rec-num">${recAmt(p)!=null?recYuan(recAmt(p)):'<span class="muted">金额未填</span>'}</b>`)).join(''));
      parts.push(`<div class="rec-total"><span>实际到账合计${b.pay.missing?'（另有 '+b.pay.missing+' 笔金额未填，未计入）':''}</span><b>${recYuan(b.pay.total)}</b></div>`);
    }else parts.push(muted('暂无实际到账记录；不按条款上限估算。'));
    return panel(esc(b.s)+' '+tagsHtml,parts.join(''),'');
  }).join('');
  return panel('作者偏好与授权范围',pref)+sections;
}
/* ---------------- 页面 ---------------- */
pages.records=()=>{
  const tab=['data','week','ai','money'].includes(ui.rec)?ui.rec:'data';
  const act={
    data:btn('recDataNew','录入阅读数据','Plus','primary'),
    week:btn('recWeekExport','导出 Markdown','Download','primary'),
    ai:btn('recAINew','登记 AI 使用','Plus','primary'),
    money:btn('recMoneyExport','导出清单','Download','primary')
  }[tab];
  const body=tab==='week'?recWeekPanel():tab==='ai'?recAIPanel():tab==='money'?recMoneyPanel():recDataPanel();
  return pageHead('连载复盘','按相同的统计口径比较相邻章节，缺少数据时保留空白。',act)+
    tabs([['data','阅读与收藏'],['week','周复盘'],['ai','AI 使用登记'],['money','变现路线']],tab,'recTab')+body;
};

Object.assign(actions,{
  recTab:v=>{ui.rec=v;render()},
  recDataNew:()=>recDataForm(),
  recDataEdit:v=>{const r=(state.readerStats||[]).find(x=>x.id===v);if(!r)throw Error('未找到这条阅读数据');recDataForm(r)},
  recDataDel:v=>save(s=>{s.readerStats=(s.readerStats||[]).filter(x=>x.id!==v)},'阅读数据已删除'),
  recWeekExport:()=>{const d=recWeekData();download('连载复盘-'+d.end+'.md',recWeekMd(d))},
  recAINew:()=>recAIForm(),
  recAIEdit:v=>{const r=(state.aiUse||[]).find(x=>x.id===v);if(!r)throw Error('未找到这条 AI 使用登记');recAIForm(r)},
  recAIDel:v=>save(s=>{s.aiUse=(s.aiUse||[]).filter(x=>x.id!==v)},'AI 使用登记已删除'),
  recAIExport:()=>download('AI使用登记-'+today()+'.md',recAIMd()),
  recMoneyExport:()=>download('变现路线清单-'+today()+'.md',recMoneyMd()),
});

hooks.records=()=>{
  const bind=(id,key,extra)=>{const el=$(id);if(!el)return;el.onchange=()=>{ui[key]=el.value;if(extra)extra();render()}};
  const tab=ui.rec||'data';
  if(tab==='data'){
    bind('#recSite','recSite',()=>{ui.recBasis='全部'});
    bind('#recBasis','recBasis');
  }else if(tab==='week'){
    bind('#recWeekEnd','recWeekEnd');
    bind('#recWeekSite','recWeekSite');
  }
};
})();
