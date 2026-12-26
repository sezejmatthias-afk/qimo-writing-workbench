/* 运营中枢 · 平台与收益 / 发布与投稿 */
(()=>{
'use strict';
const ruleCats=['更新要求','收益福利','签约条款','版权与AI','活动任务'];
const catColor={'更新要求':'rose','收益福利':'amber','签约条款':'lilac','版权与AI':'blue','活动任务':'jade'};
const rulePhases=['不限','签约前','签约后','入V前','入V后'];
const ruleFreqs=[['','未注明'],['一次性','一次性'],['每日','每日'],['每周','每周'],['每月','每月'],['周期性','周期性'],['不定期','不定期']];
const subStatuses=['准备中','已投递','等待回复','编辑回复中','签约流程','已签约','未通过','已搁置'];
const subColor={'准备中':'','已投递':'blue','等待回复':'amber','编辑回复中':'amber','签约流程':'lilac','已签约':'jade','未通过':'','已搁置':''};
const payKinds=['稿酬','全勤','活动奖励','签约奖励','其他'];
const pubStages=['未注明','免费期','入V后','完结','其他'];
const contractTemplate=['授权范围（独家 / 非独家、语种与载体）','合同期限与续约方式','稿酬标准与结算周期','改编、衍生与分成','解约条件与违约责任','版权归属与署名方式','AI 生成内容相关约定','更新义务与全勤条件'];
const yuan=n=>{n=Number(n);if(!Number.isFinite(n))return '—';return (Number.isInteger(n)?num(n):n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}))+' 元'};
const numField=(v,label)=>{v=String(v??'').trim();if(v==='')return '';const n=Number(v);if(!Number.isFinite(n)||n<0)throw Error(label+'需为不小于 0 的数字');return n};
const safeUrl=u=>/^https?:\/\//i.test(String(u||'').trim())?String(u).trim():'';
const wordKnown=p=>p&&p.words!==null&&p.words!==undefined&&String(p.words).trim()!==''&&Number.isFinite(Number(p.words));
const amtNum=p=>{const v=p&&p.amount;if(v===null||v===undefined||String(v).trim()==='')return null;const n=Number(v);return Number.isFinite(n)&&n>=0?n:null};
/* 选择框保留旧值：编辑旧数据时，不在预设列表里的当前值不能被悄悄改成第一项。 */
const anyOpts=(list,v)=>{const arr=list.map(p=>Array.isArray(p)?p:[p,p]);if(v!==''&&v!=null&&!arr.some(([a])=>String(a)===String(v)))arr.push([v,String(v)]);return arr};
const selAny=(name,list,v='',attr='')=>`<select name="${name}" ${attr}>${opts(anyOpts(list,v),v)}</select>`;

/* 有效条款：作者已勾选、非待核活动、资料齐全、标明平台，且在有效期内。缺一项都不算有效。 */
function validRule(r){
  if(!r||r.pending||!r.checked)return false;
  if(!sites.includes(r.site)||!safeUrl(r.source)||r.date>today())return false;
  if(!String(r.name||'').trim()||!String(r.quote||'').trim()||!String(r.source||'').trim()||!String(r.date||'').trim())return false;
  const t=today();
  return (!r.from||r.from<=t)&&(!r.until||r.until>=t);
}
window.validRule=validRule;

const ruleStatus=r=>{
  const t=today();
  if(r.pending)return['待核实','amber','wait'];
  if(!sites.includes(r.site))return['平台待确认','amber','wait'];
  if(r.until&&r.until<t)return['已过期','','off'];
  if(r.from&&r.from>t)return['未生效','blue','wait'];
  if(r.date>t||!safeUrl(r.source))return['待核对','amber','wait'];
  if(!r.checked)return['未勾选','','off'];
  if(!String(r.name||'').trim()||!String(r.quote||'').trim()||!String(r.source||'').trim()||!String(r.date||'').trim())return['资料不全','amber','wait'];
  return['有效','jade','ok'];
};
/* 只按本页亲手登记的记录给出事实性比对；缺记录、缺字数都交给人工，不当零，也不自动判更或达标。 */
function ruleCheck(r){return ruleComparison(r).text}
/* 首页与合规页复用的“要求”：更新要求类，或填了结构化门槛的已核条款。缺数据只显示待核对。 */
function requirements(site){
  return state.rules.filter(r=>r.site===site&&validRule(r)&&(r.category==='更新要求'||r.minWords||r.maxGap))
    .map(r=>({name:r.name,result:ruleCheck(r)}));
}
window.requirements=requirements;

const siteStats=s=>{
  const rs=state.rules.filter(r=>r.site===s);
  return {total:rs.length,valid:rs.filter(validRule).length,pending:rs.filter(r=>r.pending).length,benefits:rs.filter(r=>r.category==='收益福利').length,last:rs.map(r=>r.date).filter(Boolean).sort().at(-1)||''};
};

/* 库存：该站未发布、状态可发布；同内容（hash）只计一次，已在该站发布过的内容其同文副本也不计入。 */
function inventory(site){
  const doneIds=new Set(state.published.filter(p=>p.site===site&&p.chapterId).map(p=>p.chapterId));
  const doneHash=new Set();
  for(const c of state.chapters)if(doneIds.has(c.id)&&c.hash)doneHash.add(c.hash);
  const seen=new Set();
  return state.chapters
    .filter(c=>c.status==='可发布'&&!doneIds.has(c.id)&&!(c.hash&&doneHash.has(c.hash)))
    .filter(c=>{const k=c.hash||('id:'+c.id);if(seen.has(k))return false;seen.add(k);return true});
}
const lastPub=site=>state.published.filter(p=>p.site===site&&!p.missed).map(p=>p.date).sort().at(-1)||'';
/* 更新次数按“章节 + 日期”去重，旧数据里的重复记录不重复展示。 */
const updateCount=site=>new Set(state.published.filter(p=>p.site===site&&!p.missed).map(p=>String(p.chapterId||p.id)+'|'+String(p.date))).size;
const paceVals=()=>{const pace=Math.max(0,Number(state.profile.pace)||0),add=Math.max(0,Number(state.profile.add)||0);return {pace,add}};
const paceLine=()=>{const {pace,add}=paceVals();return !pace&&!add?'尚未设定计划节奏：设定每日计划发布与每日新增后，可按平台预测库存净消耗。':'计划每日发布 '+pace+' 章 · 每日新增 '+add+' 章 · 当前每日净'+(pace-add>0?'消耗 '+(pace-add)+' 章':'不消耗库存');};
function forecast(site){
  const {pace,add}=paceVals(),n=inventory(site).length;
  if(!pace&&!add)return paceLine();
  const net=pace-add;
  if(net>0){
    if(!n)return '库存已空，按当前节奏需先有新增存稿。';
    const days=Math.floor(n/net);
    return '库存 '+n+' 章，每日净消耗 '+net+' 章，约可用 '+days+' 天'+(days?'（至 '+isoDay(days)+'）':'（不足一天）')+'。';
  }
  return '库存 '+n+' 章，每日新增不低于消耗（计划 '+pace+' / 新增 '+add+'），库存可保持。';
}

/* ---------------- 平台与收益 ---------------- */
function ruleForm(record){
  const r=record||{site:sites.includes(ui.platSite)?ui.platSite:(state.profile.site||sites[0]),category:'更新要求',phase:'不限',date:today(),freq:'',from:'',until:'',minWords:'',maxGap:'',cap:'',backend:'',backendDate:'',note:'',checked:false,pending:false};
  const paid=record?state.payments.filter(p=>p.ruleId===record.id).reduce((a,p)=>a+(amtNum(p)||0),0):0;
  const compare=record?`<div class="biz-compare"><div><small>按本页登记记录核对</small><br><b>${esc(ruleCheck(record))}</b></div>${record.backend?`<div><small>平台后台（${esc(record.backendDate||'未记日期')}）</small><br><b>${esc(record.backend)}</b></div>`:''}<div class="grow"></div><small class="biz-subtle">两侧不一致时以平台后台为准人工复核；本页不自动判定断更或达标。</small></div>`:'';
  const link=safeUrl(r.source)?`<p class="small">已登记出处：${esc(safeUrl(r.source))}</p>`:'';
  const form=modal(record?'查看 / 修改条款':'新增条款',
    grid(field('条款名称',inp('name',r.name,'例如 全勤奖 / 每日更新要求','required maxlength="80"')),field('适用平台',selAny('site',sites,r.site)))+
    grid(field('分类',selAny('category',ruleCats,r.category)),field('适用阶段',selAny('phase',rulePhases,r.phase||'不限')))+
    field('一句话要点',inp('summary',r.summary,'概括适用条件与结果','maxlength="450"'))+
    field('准确原句 · 逐字核对',area('quote',r.quote,'从官方页面复制原句，保留原标点',3))+
    grid(field('官方出处链接',inp('source',r.source,'https://…','type="url"')),field('核对日期',inp('date',r.date||today(),'','type="date" required')))+
    grid(field('有效期起 · 可空',inp('from',r.from,'','type="date"')),field('有效期止 · 可空',inp('until',r.until,'','type="date"')))+
    `<details><summary>结构化核对项与收益字段 · 可选</summary><p class="small">填写后可与本页登记的更新记录自动比对；留空则只作人工核对，未知不会判为达标或断更。</p>`+
    grid(field('字数统计口径',sel('metric',['单次更新','日合计'],r.metric)),field('回看天数 · 仅用于本地比对',inp('lookback',r.lookback||14,'','type="number" min="1" max="366" step="1"')))+
    grid(field('有效字数下限',inp('minWords',r.minWords,'如 3000','type="number" min="0" step="1"')),field('更新间隔参考天数',inp('maxGap',r.maxGap,'如 1 表示日更','type="number" min="0" step="1"')))+
    grid(field('金额上限（元）· 收益项可填',inp('cap',r.cap,'只记上限，实收见台账','type="number" min="0" step="0.01"')),field('平台后台显示数字',inp('backend',r.backend,'按后台实际显示填写')))+
    grid(field('后台数字核对日',inp('backendDate',r.backendDate,'','type="date"')),field('发生方式',selAny('freq',ruleFreqs,r.freq||'')))+
    `</details>`+
    (paid?`<p class="small mt">台账中关联此条款的实收合计：<b>${yuan(paid)}</b></p>`:'')+
    field('备注 · 可空',inp('note',r.note,'适用条件、例外情况'))+
    link+compare+
    '<details><summary>保存来源页面片段 · 可选</summary>'+field('可公开的上下文',area('sourceCopy','','粘贴含有上面整句引用的原文，去除账号和其他私密信息。仅勾选启用时存入来源摘录。',4,'maxlength="40000"'))+'</details>'+
    check('pending','尚待核实，暂不计入有效条款',!!r.pending)+
    check('checked','我已核对原句、数字与官方出处，启用此条款',!!r.checked),
    o=>save(s=>{
      o.name=String(o.name||'').trim();if(!o.name)throw Error('请填写条款名称');
      if(!sites.includes(o.site))throw Error('请选择平台');
      o.summary=String(o.summary||'').trim();o.quote=String(o.quote||'').trim();o.source=String(o.source||'').trim();o.note=String(o.note||'').trim();
      if(o.date>today()||o.backendDate>today())throw Error('核对日期不能晚于今天');
      if(r.id&&s.payments.some(p=>p.ruleId===r.id)&&(r.site!==o.site||o.category!=='收益福利'))throw Error('已关联到账记录，请先在稿费台账中解除关联。');
      if(o.from&&o.until&&o.until<o.from)throw Error('有效期止不能早于有效期起');
      o.minWords=numField(o.minWords,'字数下限');o.maxGap=numField(o.maxGap,'间隔天数');o.cap=numField(o.cap,'金额上限');
      const checked=o.checked==='1',pending=o.pending==='1';
      if(checked&&!o.quote)throw Error('勾选启用前请粘贴准确原句');
      if(checked&&!o.source)throw Error('勾选启用前请填写官方出处链接');
      if(checked&&!/^https?:\/\//i.test(o.source))throw Error('勾选启用前请把出处改为以 http(s):// 开头的链接');
      if(checked&&!o.date)throw Error('勾选启用前请填写核对日期');
      const snippet=o.sourceCopy;delete o.sourceCopy;
      if(snippet.trim()&&(!checked||pending))throw Error('页面片段只用于已核条款。请确认启用，或清空片段再存为待核。');
      const item={...r,...o,checked,pending,id:r.id||id(),created:r.created||today()};
      captureRuleSource(s,item,snippet);
      if(item.checked&&s.rules.some(x=>x.id!==item.id&&x.site===item.site&&x.name===item.name&&x.phase===item.phase&&validRule(x)&&validRule(item)))throw Error('该平台和阶段已有同名有效条款。请在原记录更新，或先停用旧条款。');
      const i=s.rules.findIndex(x=>x.id===item.id);
      if(i<0)s.rules.unshift(item);else s.rules[i]=item;
    },'条款已保存','platform'),
    '保存条款','wide',
    record?btn('delRule','删除此条款','Trash2','danger tiny',record.id):'');
  const fields=form.elements;
  fields.checked.onchange=()=>{if(fields.checked.checked){fields.pending.checked=false;fields.date.value=today()}};
  fields.pending.onchange=()=>{if(fields.pending.checked)fields.checked.checked=false};
}

pages.platform=()=>{
  const fs=ui.platSite||'全部',fc=ui.platCat||'全部';
  const scoped=state.rules.filter(r=>(fs==='全部'||r.site===fs)&&(fc==='全部'||r.category===fc));
  const validCount=scoped.filter(validRule).length;
  let list=ui.platValid?scoped.filter(validRule):scoped;
  list=[...list].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const compare=`<div class="biz-sitegrid">${sites.map(s=>{
    const st=siteStats(s);
    return `<section class="card biz-site"><div class="spread"><h3>${esc(s)}</h3>${s===state.profile.site?tag('目标平台','rose'):''}</div>
    ${s==='起点女生网'?'<p class="biz-subtle">含「文以载道」等官方计划，请以官网原句逐条核对。</p>':''}
    <div class="biz-kpis"><div class="biz-kpi"><b>${st.valid}</b><span>有效条款</span></div><div class="biz-kpi"><b>${st.total-st.valid}</b><span>未生效 / 待核</span></div><div class="biz-kpi"><b>${st.benefits}</b><span>收益项</span></div></div>
    <div class="biz-meta"><span>${st.last?'最近核对 '+esc(st.last):'尚无核对记录'}</span>${st.pending?'<span>'+st.pending+' 条待核实</span>':''}</div>
    <div class="mt">${linkBtn('platSite','筛选此平台',s)}</div></section>`}).join('')}</div>`;
  const bar=`<div class="biz-filterbar">${tabs(['全部',...sites],fs,'platSite')}<div class="grow"></div><input type="search" id="ruleQ" placeholder="搜索名称、原句或出处" value="${esc(ui.ruleQ||'')}"><select id="platCat" class="auto">${opts([['全部','全部分类'],...anyOpts(ruleCats,fc)],fc)}</select>${btn('platValid',ui.platValid?'仅看有效 · 开':'仅看有效','ListFilter','tiny'+(ui.platValid?' selected':''))}</div>`;
  const rows=list.map(r=>{
    const [lab,col,dot]=ruleStatus(r);
    const paid=state.payments.filter(p=>p.ruleId===r.id&&p.site===r.site).reduce((a,p)=>a+(amtNum(p)||0),0);
    const link=safeUrl(r.source)?`<a href="${esc(safeUrl(r.source))}" target="_blank" rel="noopener noreferrer">${ic('Link2',12)} 官方出处</a>`:(r.source?'<span class="red">出处链接需修正为 http(s)</span>':'<span class="red">缺少出处链接</span>');
    return `<div class="row biz-rule" data-q="${esc(((r.name||'')+' '+(r.summary||'')+' '+(r.quote||'')+' '+(r.source||'')+' '+(r.site||'')+' '+(r.category||'')).toLowerCase())}"><div class="grow">
      <div class="flex"><span class="biz-dot ${dot}"></span><b>${esc(r.name)}</b>${tag(r.site)}${tag(r.category,catColor[r.category]||'')}${tag(lab,col)}${r.phase&&r.phase!=='不限'?tag(r.phase):''}${r.freq?tag(r.freq):''}</div>
      ${r.summary?`<p>${esc(r.summary)}</p>`:''}
      ${r.quote?`<div class="biz-quote">${esc(r.quote)}</div>`:''}
      <div class="biz-meta">${r.date?`<span>核对于 ${esc(r.date)}</span>`:''}${r.until?`<span>有效期至 ${esc(r.until)}</span>`:''}${link}${r.minWords?`<span>${r.metric==='日合计'?'每日':'每更'} ≥ ${num(r.minWords)} 字</span>`:''}${r.cap!==''&&r.cap!=null?`<span>金额上限 ${yuan(r.cap)}</span>`:''}${r.category==='收益福利'&&paid?`<span>台账已记 ${yuan(paid)}</span>`:''}</div>
    </div><div class="flex">${iconbtn('ruleToggle',r.checked?'取消勾选':'勾选启用',r.checked?'CheckCheck':'Check',r.id)}${iconbtn('rule','查看 / 修改','PencilLine',r.id)}</div></div>`;
  }).join('');
  const reqs=fs!=='全部'?requirements(fs):[];
  const reqPanel=fs!=='全部'?panel('更新要求 · 与记录比对',
    (reqs.length?reqs.map(x=>row(`<b>${esc(x.name)}</b>`,muted(x.result))).join(''):muted('此平台暂无生效中的更新要求或结构化门槛。勾选启用后会出现在这里。'))+
    '<p class="biz-subtle mt">仅依据本页亲手登记的更新记录计算；无记录、无有效字数时不作断更或达标判断。</p>'):'';
  return pageHead('平台与收益','原句、链接和核对日期齐全，经你确认后启用。金额上限和实收分别记录。',btn('go','规则订阅','RefreshCw','soft','watch')+btn('go','三站对照','Scale','','compare')+btn('batchRule','批量整理','FileJson')+btn('ruleNew','新增条款','Plus','primary'))+
    compare+bar+reqPanel+
    panel('条款清单 '+tag(list.length+' 条 · 其中有效 '+validCount),rows||empty('ScrollText','还没有符合条件的条款','可从「规则订阅」选取官方原句，或手动录入。核实适用条件后再启用。',btn('ruleNew','新增条款','Plus','primary')));
};

/* ---------------- 发布与投稿 ---------------- */
function pubForm(rec){
  const p=rec||{site:ui.pubSite&&ui.pubSite!=='全部'?ui.pubSite:(state.profile.site||sites[0]),date:today(),stage:'未注明',missed:false};
  const chOpts=[['','— 选择章节 —'],...state.chapters.map(c=>[c.id,(c.status==='可发布'?'✓ ':'')+(c.number?'':'（待归章）')+chName(c)])];
  if(rec&&rec.chapterId&&!state.chapters.some(c=>c.id===rec.chapterId))chOpts.push([rec.chapterId,'（原章节已不在稿件库）'+String(rec.chapterId).slice(0,8)]);
  const f=modal(rec?'修改更新记录':'记录实际更新',
    grid(field('平台',selAny('site',sites,p.site)),field('日期',inp('date',p.date,'','type="date" required max="'+today()+'"')))+
    field('章节',selAny('chapterId',chOpts,p.chapterId||''))+
    '<small id="localCount"></small>'+grid(field('平台有效字数',inp('words',p.missed?'':(p.words??''),'按后台填写，未知留空','type="number" min="0" step="1"')),field('阶段',selAny('stage',pubStages,p.stage||'未注明')))+
    field('签约阶段 · 可选',sel('signed',['未注明','签约前','签约后'],p.signed))+
    check('missed','当天未更新（只记录事实，不作断更判定）',!!p.missed)+
    field('备注 · 可空',inp('note',p.note,'如 双更 / 补更 / 请假')),
    o=>save(s=>{
      if(!o.date)throw Error('请填写日期');
      if(o.date>today())throw Error('日期不能晚于今天');
      const missed=o.missed==='1';
      if(s.published.some(x=>x.id!==p.id&&x.site===o.site&&x.date===o.date&&!!x.missed!==missed))throw Error('当天已有相反的更新记录，请先修正原记录。');
      if(!missed){
        if(!o.chapterId)throw Error('请选择更新的章节；若当天未更新请勾选“未更新”');
        const ch=s.chapters.find(c=>c.id===o.chapterId);
        if(!ch&&o.chapterId!==(p.chapterId||''))throw Error('未找到所选章节');
        const raw=String(o.words??'').trim();
        if(raw==='')o.words=null;
        else o.words=numField(raw,'有效字数');
        if(s.published.some(x=>x.id!==p.id&&x.site===o.site&&x.chapterId===o.chapterId&&!x.missed))throw Error('该章在此平台已有发布记录，请在原记录上修改');
      }else{
        o.chapterId='';o.words=0;
        if(s.published.some(x=>x.id!==p.id&&x.site===o.site&&x.date===o.date&&x.missed))throw Error('当天在此平台已有“未更新”记录');
      }
      o.note=String(o.note||'').trim();
      const item={...p,...o,missed,id:p.id||id(),created:p.created||new Date().toISOString()};
      const i=s.published.findIndex(x=>x.id===item.id);
      if(i<0)s.published.unshift(item);else s.published[i]=item;
    },'更新记录已保存','publish'),
    '保存','',rec?btn('delPub','删除','Trash2','danger tiny',rec.id):'');
  const paintLocal=()=>{const c=chapter(f.elements.chapterId.value);$('#localCount',f).textContent=c?'本地计数 '+num(c.words)+' 字，仅供对照。':''};
  f.elements.chapterId.onchange=()=>{f.elements.words.value='';paintLocal()};paintLocal();
}

function editedSubmission(v,clearMessage=false){
  const form=$('.dialog form'),draft=Object.fromEntries(new FormData(form)),msg=$('#msgText')?.value||'',top=$('.dlgbody').scrollTop;
  return ()=>{actions.subEdit(v);const f=$('.dialog form');for(const [name,val] of Object.entries(draft)){if(f.elements[name])f.elements[name].value=val}
    if(!clearMessage&&$('#msgText'))$('#msgText').value=msg;
    $('.dlgbody').scrollTop=top
  }
}
function subForm(rec){
  const sb=rec||{site:sites.includes(ui.pubSite)?ui.pubSite:(state.profile.site||sites[0]),date:today(),status:'准备中',work:state.profile.title||'',materials:'前三章正文\n作品简介\n大纲与人物小传',note:'',messages:[],points:[]};
  const editable=!!rec;
  const points=editable?(sb.points||[]):[];
  const msgs=editable?(sb.messages||[]):[];
  modal(rec?'投稿进度 · 查看 / 修改':'登记投稿',
    grid(field('平台',selAny('site',sites,sb.site)),field('状态',selAny('status',subStatuses,sb.status||'准备中')))+
    grid(field('登记日期',inp('date',sb.date||today(),'','type="date" required')),field('作品 / 说明',inp('work',sb.work,'默认当前作品')))+
    field('材料清单 · 每行一项',area('materials',sb.materials,'前三章正文\n作品简介\n大纲',4))+
    `<div class="spread mb mt"><h3>合同关键点 · 非法律判断</h3>${editable?btn('subTemplate','载入常用清单','ListChecks','tiny',sb.id):''}</div>`+
    notice('以下为核对清单，不构成法律意见；有疑义处请保留到签署前与编辑确认。')+
    (editable?points.length?`<div class="biz-points">${points.map(pt=>`<div class="biz-point ${pt.status==='已确认'?'ok':pt.status==='有疑义'?'doubt':''}"><button type="button" class="tick" ${attrs('subPoint',sb.id+'|'+pt.id)} title="点击切换状态">${pt.status==='已确认'?ic('Check',15):pt.status==='有疑义'?ic('CircleHelp',15):''}</button><span class="grow">${esc(pt.label)}</span>${tag(pt.status||'未确认',pt.status==='已确认'?'jade':pt.status==='有疑义'?'amber':'')}</div>`).join('')}</div>`:muted('尚无关键点。点“载入常用清单”，再逐条核对并切换状态。'):muted('保存后可在本记录中维护合同关键点与站内信。'))+
    `<h3 class="mb mt">站内信 / 沟通记录</h3>`+
    (editable?msgs.length?`<div class="biz-msgs">${msgs.map(m=>`<div class="biz-msg"><small>${esc(m.date)}</small><span>${esc(m.text)}</span></div>`).join('')}</div>`:muted('暂无记录'):'')+
    (editable?`<div class="flex mt"><input id="msgText" placeholder="记一笔新的沟通" maxlength="200" autocomplete="off">${btn('subMsg','添加','Plus','tiny',sb.id)}</div>`:'')+
    `<div class="mt"></div>`+
    field('进展备注 · 可空',area('note',sb.note,'',2)),
    o=>save(s=>{
      o.work=String(o.work||'').trim();
      if(!o.date)throw Error('请填写登记日期');
      const item={...sb,...o,id:sb.id||id(),messages:[...(sb.messages||[])],points:sb.points||[]};
      const msg=$('#msgText')?.value.trim();if(msg)item.messages.push({id:id(),date:today(),text:msg});
      const i=s.submissions.findIndex(x=>x.id===item.id);
      if(i<0)s.submissions.unshift(item);else s.submissions[i]=item;
    },'投稿进度已保存','publish'),
    '保存','wide',
    rec?btn('delSub','删除','Trash2','danger tiny',rec.id):'');
}

function payForm(rec){
  const p=rec||{site:sites.includes(ui.pubSite)?ui.pubSite:(state.profile.site||sites[0]),date:today(),kind:'稿酬',amount:'',period:'',note:'',ruleId:''};
  /* 关联条款只列同一平台的收益福利条款；旧数据若跨平台，保留当前值并标注，保存时要求更正。 */
  const ruleList=(site,current)=>{
    const list=[['','不关联'],...state.rules.filter(r=>r.category==='收益福利'&&r.site===site).map(r=>[r.id,r.name])];
    if(current&&!list.some(([v])=>v===current)){
      const cur=state.rules.find(r=>r.id===current);
      if(cur)list.push([cur.id,'（需更正）'+cur.site+' · '+cur.name]);
    }
    return list;
  };
  const f=modal(rec?'修改稿费记录':'登记实收稿费',
    grid(field('平台',selAny('site',sites,p.site)),field('到账日期',inp('date',p.date||today(),'','type="date" required')))+
    grid(field('金额（元）',inp('amount',p.amount,'实收金额','type="number" min="0" step="0.01" required')),field('类型',selAny('kind',payKinds,p.kind||'稿酬')))+
    grid(field('归属周期 · 可空',inp('period',p.period,'如 2026-05')),field('关联条款 · 可空',`<select name="ruleId" id="payRule">${opts(ruleList(p.site,p.ruleId||''),p.ruleId||'')}</select>`))+
    field('备注 · 可空',inp('note',p.note,'如 渠道 / 批次'))+
    notice('台账只记实际到账金额；条款里的“金额上限”不自动计入这里。关联条款仅用于核对实收，不改变金额。'),
    o=>save(s=>{
      if(!sites.includes(o.site))throw Error('请选择平台');
      if(!o.date||o.date>today())throw Error('请按实际到账日期登记，不能晚于今天');
      o.amount=numField(o.amount,'金额');if(o.amount==='')throw Error('请填写金额');
      if(o.ruleId){
        const rr=s.rules.find(x=>x.id===o.ruleId);
        if(!rr)throw Error('关联条款不存在，请重新选择');
        if(rr.site!==o.site)throw Error('关联条款与到账平台不一致，请重新选择');
        if(rr.category!=='收益福利')throw Error('只能关联收益福利类条款');
      }
      o.period=String(o.period||'').trim();o.note=String(o.note||'').trim();
      const item={...p,...o,id:p.id||id(),created:p.created||new Date().toISOString()};
      const i=s.payments.findIndex(x=>x.id===item.id);
      if(i<0)s.payments.unshift(item);else s.payments[i]=item;
    },'稿费已记入台账','publish'),
    '保存','',rec?btn('delPay','删除','Trash2','danger tiny',rec.id):'');
  f.elements.site.onchange=()=>{
    const site=f.elements.site.value,cur=f.elements.ruleId.value;
    const curRule=state.rules.find(r=>r.id===cur);
    const keep=curRule&&curRule.category==='收益福利'&&curRule.site===site?cur:'';
    f.elements.ruleId.innerHTML=opts(ruleList(site,keep),keep);
  };
}

const wordCell=p=>{
  if(p.missed)return '<b class="muted">未更新</b>';
  return wordKnown(p)?`<b class="biz-num">${num(p.words)} 字</b>`:'<b class="muted">有效字数未填</b>';
};
const amountCell=p=>{const a=amtNum(p);return a==null?'<b class="muted">金额未填</b>':`<b class="biz-num">${yuan(a)}</b>`};

pages.publish=()=>{
  const fs=ui.pubSite||'全部';
  const bar=tabs(['全部',...sites],fs,'pubTab');
  const recs=state.published.filter(p=>fs==='全部'||p.site===fs).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const recRows=recs.map(p=>{
    const c=chapter(p.chapterId);
    const title=p.missed?tag('未更新','amber'):(c?`<button type="button" class="chapterTitle" ${attrs('read',c.id)}>${esc(chName(c))}</button>`:muted('章节已不在稿件库'));
    return row(`<div class="flex">${tag(p.site)}<b>${esc(p.date)}</b>${title}${p.stage?tag(p.stage,p.stage==='入V后'?'rose':p.stage==='完结'?'jade':''):''}${p.note?`<small>${esc(p.note)}</small>`:''}</div>`,
      `<div class="flex">${wordCell(p)}${iconbtn('pubUpdate','修改','PencilLine',p.id)}${iconbtn('delPub','删除','Trash2',p.id)}</div>`);
  }).join('');
  const updPanel=panel('实际更新记录 '+tag(recs.length+' 条'),recRows||empty('PenLine','还没有更新记录','选择已经发表的章节，登记日期和平台有效字数。',btn('pubUpdate','记录更新','Plus','primary')),btn('pubUpdate','记录更新','Plus','tiny'));
  const subs=state.submissions.filter(sb=>fs==='全部'||sb.site===fs).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const subRows=subs.map(sb=>{
    const mat=String(sb.materials||'').split(/\n/).filter(x=>x.trim()).length;
    const pts=sb.points||[],ok=pts.filter(p=>p.status==='已确认').length;
    return row(`<div class="flex">${tag(sb.site)}${tag(sb.status||'准备中',subColor[sb.status]||'')}<b>${esc(sb.work||'投稿登记')}</b></div><small>${esc(sb.date||'')} · 材料 ${mat} 项 · 合同关键点 ${ok}/${pts.length} · 站内信 ${(sb.messages||[]).length} 条${sb.note?' · '+esc(sb.note):''}</small>`,
      `<div class="flex">${iconbtn('subEdit','查看 / 修改','PencilLine',sb.id)}${iconbtn('delSub','删除','Trash2',sb.id)}</div>`);
  }).join('');
  const subPanel=panel('投稿进度与材料 '+tag(subs.length+' 份'),subRows||empty('Send','还没有投稿记录','登记起投平台、材料清单、合同关键点与站内信；清单只是核对工具，不构成法律判断。',btn('subNew','登记投稿','Plus','primary')),btn('subNew','登记投稿','Plus','tiny'));
  const pays=state.payments.filter(p=>fs==='全部'||p.site===fs).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const knownPays=pays.filter(p=>amtNum(p)!=null);
  const total=knownPays.reduce((a,p)=>a+amtNum(p),0);
  const missAmt=pays.length-knownPays.length;
  const byKind={};for(const p of knownPays)byKind[p.kind||'其他']=(byKind[p.kind||'其他']||0)+amtNum(p);
  const payRows=pays.map(p=>{
    const r=state.rules.find(x=>x.id===p.ruleId);
    return row(`<div class="flex">${tag(p.site)}<b>${esc(p.date)}</b>${tag(p.kind||'其他','amber')}${p.period?muted(p.period):''}${r?muted('关联 '+r.name+(r.site!==p.site?'（平台不一致）':'')):''}</div>${p.note?`<small>${esc(p.note)}</small>`:''}`,
      `<div class="flex">${amountCell(p)}${iconbtn('payEdit','修改','PencilLine',p.id)}${iconbtn('delPay','删除','Trash2',p.id)}</div>`);
  }).join('');
  const kindNote=Object.keys(byKind).length>1?'（'+Object.entries(byKind).map(([k,v])=>esc(k)+' '+yuan(v)).join(' · ')+'）':'';
  const payBody=pays.length?payRows+`<div class="biz-total"><span>实收合计${kindNote}${missAmt?'（'+missAmt+' 笔金额未填，未计入）':''}</span><b>${yuan(total)}</b></div>`:empty('Coins','还没有稿费记录','只登记实际到账的金额，以平台后台为准；金额上限记在条款里，二者分开。',btn('payNew','记一笔稿费','Plus','primary'));
  const payPanel=panel('实际稿费台账 '+tag(pays.length+' 笔'),payBody,btn('payNew','记稿费','Plus','tiny'));
  let invSection;
  const invNote='<p class="biz-subtle">库存按“可发布、该站无发布记录、同内容去重”统计；独家、首发等授权范围请对照合同或授权限制，本页不判断。</p>';
  if(fs==='全部'){
    const siteRows=sites.map(s=>{
      const inv=inventory(s),words=inv.reduce((a,c)=>a+(Number(c.words)||0),0),last=lastPub(s);
      return row(`<div class="flex"><b>${esc(s)}</b>${tag(inv.length+' 章可发','jade')}<small>${num(words)} 字 · 已记录更新 ${updateCount(s)} 次 · 最近 ${last?esc(last):'—'}</small></div>`,linkBtn('pubTab','按此平台查看',s));
    }).join('');
    invSection=panel('可发布库存 · 三站概览',`<div class="biz-forecast">${esc(paceLine())}</div>`+siteRows+invNote,btn('pubPlan','调整计划节奏','SlidersHorizontal','tiny'));
  }else{
    const inv=inventory(fs),words=inv.reduce((a,c)=>a+(Number(c.words)||0),0),last=lastPub(fs);
    invSection=panel('可发布库存与消耗预测 · '+esc(fs),
      `<div class="biz-kpis"><div class="biz-kpi"><b>${inv.length}</b><span>可发存稿 · 章</span></div><div class="biz-kpi"><b>${num(words)}</b><span>合计字数</span></div><div class="biz-kpi"><b>${updateCount(fs)}</b><span>已记录更新次数</span></div><div class="biz-kpi"><b>${last?esc(last):'—'}</b><span>最近更新日期</span></div></div>`+
      `<div class="biz-forecast mt">${esc(forecast(fs))}</div>`+
      (inv.length?`<div class="biz-invgrid">${inv.slice(0,8).map(c=>btn('read',chName(c),'BookOpen','tiny',c.id)).join('')}${inv.length>8?muted('等 '+inv.length+' 章'):''}</div>`:'')+invNote,
      btn('pubPlan','调整计划节奏','SlidersHorizontal','tiny')+btn('pubUpdate','记录更新','PenLine','primary'));
  }
  return pageHead('发布与投稿','登记投稿进度、平台实际更新和到账稿费。存稿按平台分别计算。',btn('subNew','登记投稿','Send')+btn('payNew','记稿费','Coins')+btn('pubUpdate','记录更新','PenLine','primary'))+
    bar+invSection+
    `<div class="cols"><div class="stack">${updPanel}</div><div class="stack">${subPanel}${payPanel}</div></div>`;
};

Object.assign(actions,{
  platSite:v=>{ui.platSite=v;render()},
  platValid:()=>{ui.platValid=!ui.platValid;render()},
  ruleNew:()=>ruleForm(),
  rule:v=>{const r=state.rules.find(x=>x.id===v);if(!r)throw Error('未找到这条条款，可能已被删除');ruleForm(r)},
  ruleToggle:v=>state.rules.find(x=>x.id===v)?.pending?actions.rule(v):save(s=>{const r=s.rules.find(x=>x.id===v);if(!r)throw Error('未找到这条条款');if(!r.checked){if(r.date>today())throw Error('请检查核对日期');if(!String(r.quote||'').trim()||!String(r.source||'').trim()||!String(r.date||'').trim())throw Error('请先在条款中补全原句、出处和核对日期，再勾选启用');if(!safeUrl(r.source))throw Error('出处链接需以 http(s):// 开头，请先修正');}r.checked=!r.checked;if(r.checked){captureRuleSource(s,r,'')}},'条款勾选状态已更新'),
  delRule:v=>save(s=>{s.rules=s.rules.filter(x=>x.id!==v)},'条款已删除，可在备份中找回','platform'),
  pubTab:v=>{ui.pubSite=v;render()},
  pubPlan:()=>modal('计划节奏',grid(field('计划每日发布（章）',inp('pace',state.profile.pace??'','如 1；可留空','type="number" min="0" step="0.1"')),field('每日新增可发布（章）',inp('add',state.profile.add??'','如 0.5；可留空','type="number" min="0" step="0.1"')))+notice('仅用于库存净消耗预测，可随时调整；留空表示未设定。'),o=>save(s=>{const pace=numField(o.pace,'计划日发'),add=numField(o.add,'每日新增');s.profile.pace=pace===''?'':pace;s.profile.add=add===''?'':add},'计划节奏已更新','publish')),
  pubUpdate:v=>{const p=v?state.published.find(x=>x.id===v):null;if(v&&!p)throw Error('未找到这条更新记录');pubForm(p||null)},
  delPub:v=>save(s=>{s.published=s.published.filter(x=>x.id!==v)},'更新记录已删除，可在备份中找回','publish'),
  subNew:()=>subForm(),
  subEdit:v=>{const sb=state.submissions.find(x=>x.id===v);if(!sb)throw Error('未找到这份投稿记录');subForm(sb)},
  subTemplate:async v=>{const reopen=editedSubmission(v);await save(s=>{const sb=s.submissions.find(x=>x.id===v);if(!sb)throw Error('未找到这份投稿记录');sb.points=sb.points||[];const has=new Set(sb.points.map(p=>p.label));for(const label of contractTemplate)if(!has.has(label))sb.points.push({id:id(),label,status:'未确认'})},'已载入常用合同关键点');reopen()},
  subPoint:async v=>{const [sid,pid]=v.split('|');const reopen=editedSubmission(sid);await save(s=>{const sb=s.submissions.find(x=>x.id===sid);const pt=sb&&sb.points?sb.points.find(p=>p.id===pid):null;if(!pt)throw Error('未找到该关键点');pt.status=pt.status==='已确认'?'有疑义':pt.status==='有疑义'?'未确认':'已确认'},'');reopen()},
  subMsg:async v=>{const el=$('#msgText');if(!el)throw Error('请先打开这份投稿记录');const t=el.value.trim();if(!t)throw Error('请先填写沟通内容');const reopen=editedSubmission(v,true);await save(s=>{const sb=s.submissions.find(x=>x.id===v);if(!sb)throw Error('未找到这份投稿记录');sb.messages=sb.messages||[];sb.messages.push({id:id(),date:today(),text:t})},'已记入站内信');reopen()},
  delSub:v=>save(s=>{s.submissions=s.submissions.filter(x=>x.id!==v)},'投稿记录已删除，可在备份中找回','publish'),
  payNew:()=>payForm(),
  payEdit:v=>{const p=state.payments.find(x=>x.id===v);if(!p)throw Error('未找到这笔稿费记录');payForm(p)},
  delPay:v=>save(s=>{s.payments=s.payments.filter(x=>x.id!==v)},'稿费记录已删除，可在备份中找回','publish'),
});

hooks.platform=()=>{
  const q=$('#ruleQ');
  const apply=()=>{const v=(ui.ruleQ||'').trim().toLowerCase();$$('.biz-rule').forEach(el=>{el.style.display=!v||(el.dataset.q||'').includes(v)?'':'none'})};
  if(q)q.oninput=()=>{ui.ruleQ=q.value;apply()};
  apply();
  const c=$('#platCat');if(c)c.onchange=()=>{ui.platCat=c.value;render()};
};
})();
