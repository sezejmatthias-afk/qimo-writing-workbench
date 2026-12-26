/* 平台规则订阅：只读官方公开来源，保存原文与候选；是否启用条款始终由作者自己勾选。 */
(()=>{
'use strict';

const PREVIEW_ONLY='示例模式只展示版式，不会读取来源服务，也不会保存订阅设置或导入条款。';
const POLL_MS=2000;
const ATTENTION=new Set(['需登录','受限','失败','待核对']);
const STATUS_CLASS={'已更新':'jade','未变化':'','检查中':'blue','等待':'blue','需登录':'amber','受限':'amber','失败':'rose','待核对':'amber','已停止':'','未检查':''};
const CATEGORY_CLASS={'更新要求':'rose','收益福利':'amber','签约条款':'lilac','版权与AI':'blue','活动任务':'jade'};
const KIND_CLASS={'规则':'lilac','动态':'blue'};
const classOf=(map,key)=>Object.prototype.hasOwnProperty.call(map,key)?map[key]:'';

let data=null,dataToken='',loading=true,loadError='',pollPaused=false;
let active=false,seq=0,pollTimer=null;
let runBusy=false,configBusy=false,stopBusy=false,importBusy=false;
let filterSite='全部';
const selected=new Set();
const tokens=new Map(),tokenKeys=new Map();
let tokenSeq=0;

const clean=v=>typeof v==='string'?v:(typeof v==='number'||typeof v==='boolean')?String(v):'';
const trim=v=>clean(v).trim();
const listOf=v=>Array.isArray(v)?v:[];
const dateOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const stamp=s=>{const t=Date.parse(trim(s).replace(' ','T'));return Number.isFinite(t)?t:0};

function hrefOf(raw){
 try{
  const u=new URL(trim(raw));
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return '';
  return u.href;
 }catch{return ''}
}
function assetHref(raw){
 try{
  const u=new URL(trim(raw),location.href);
  if(!['http:','https:'].includes(u.protocol)||u.origin!==location.origin||u.pathname!=='/api/sources/picture')return '';
  return u.href;
 }catch{return ''}
}
function errorMessage(e,fallback){
 const m=clean(e&&e.message);
 if(/failed to fetch|networkerror|load failed|fetch failed/i.test(m))return '本机服务未连接，请确认栖墨仍在运行后重试。';
 return m||fallback;
}

const keyOf=(site,source,quote)=>[trim(site),trim(source),trim(quote)].join('\u001f');
const ruleKey=r=>keyOf(r&&r.site,r&&r.source,r&&r.quote);
const ruleKeySet=src=>new Set(listOf(src&&src.rules).map(ruleKey));
const candidateKey=c=>keyOf(c&&c.site,c&&c.source,c&&c.quote);

function tokenFor(key){
 let t=tokens.get(key);
 if(!t){t='w'+(++tokenSeq);tokens.set(key,t);tokenKeys.set(t,key)}
 return t;
}

function normalizeItem(x){
 const snapshots=listOf(x&&x.snapshots).filter(o=>o&&typeof o==='object').map(o=>({
  id:clean(o.id),date:trim(o.date),title:clean(o.title),url:clean(o.url),text:clean(o.text),manual:o.manual===true,picture:o.picture&&/^[0-9a-f]{32}$/.test(o.id)&&x.id==='qd-welfare'?'/api/sources/picture?id=qd-welfare&snapshot='+o.id:''
 })).sort((a,b)=>stamp(b.date)-stamp(a.date)).slice(0,3);
 const candidates=listOf(x&&x.candidates).filter(o=>o&&typeof o==='object').map(o=>({
  name:clean(o.name),category:clean(o.category),quote:clean(o.quote),source:clean(o.source),date:clean(o.date),site:clean(o.site)
 }));
 const news=listOf(x&&x.news).filter(o=>o&&typeof o==='object').map(o=>({
  title:clean(o.title),url:clean(o.url),date:clean(o.date),text:clean(o.text)
 }));
 return {
  id:trim(x&&x.id),site:trim(x&&x.site),name:clean(x&&x.name),url:clean(x&&x.url),kind:trim(x&&x.kind),
  enabled:x&&x.enabled===true,status:trim(x&&x.status)||'未检查',checked:trim(x&&x.checked),message:clean(x&&x.message),next:trim(x&&x.next),
  snapshots,candidates,
  added:listOf(x&&x.added).map(clean).filter(Boolean),
  removed:listOf(x&&x.removed).map(clean).filter(Boolean),
  news
 };
}
function normalizeData(raw){
 if(!raw||typeof raw!=='object'||!Array.isArray(raw.items))throw Error('来源列表格式无法识别，请重新读取。');
 return {running:raw.running===true,auto:raw.auto===true,paused:trim(raw.paused),items:raw.items.filter(x=>x&&typeof x==='object').map(normalizeItem)};
}

function demoData(){
 const day=isoDay(-1),before=isoDay(-2);
 return {running:false,auto:false,items:[
  {
   id:'demo-rule',site:'起点女生网',name:'起点女生网 · 公开规则页（虚构示例）',url:'https://example.com/qimo-demo/rules',kind:'规则',enabled:true,status:'已更新',
   checked:day+' 09:40',
   message:'示例：页面新增了一条关于更新要求的说明，并改动了一处旧表述。下面的文字都是虚构内容，只用来说明版式。',
   next:'',
   snapshots:[
    {id:'demo-snapshot-new',date:day+' 09:40',title:'公开规则页 · 本次快照（示例）',url:'https://example.com/qimo-demo/rules',text:'这是虚构的示例正文，用来展示来源快照。\n\n第二段保留了换行，方便你逐句对照。'},
    {id:'demo-snapshot-old',date:before+' 09:05',title:'公开规则页 · 上次快照（示例）',url:'https://example.com/qimo-demo/rules',text:'这是上一次的虚构示例正文，用来展示“上次与本次”的差异。'}
   ],
   candidates:[
    {name:'示例候选 · 更新说明',category:'更新要求',quote:'这只是示例原句，用来展示候选如何逐条核对，不是任何平台的真实规则。',source:'https://example.com/qimo-demo/rules#update',date:day,site:'起点女生网'},
    {name:'示例候选 · 活动说明',category:'活动任务',quote:'示例中的第二条原句，用来展示候选列表的排版与勾选方式。',source:'https://example.com/qimo-demo/rules#event',date:day,site:'起点女生网'}
   ],
   added:['这是示例中本次新增的原句。'],removed:['这是示例中本次移除的旧原句。'],news:[]
  },
  {
   id:'demo-news',site:'晋江文学城',name:'晋江文学城 · 公开公告（虚构示例）',url:'https://example.com/qimo-demo/news',kind:'动态',enabled:false,status:'需登录',
   checked:before+' 18:20',
   message:'示例：检查时遇到了登录或验证页面，因此停在这里。请在浏览器里自行处理后，再回来主动刷新。栖墨不会自动登录，也不会绕过验证。',
   next:isoDay(5),snapshots:[],candidates:[],added:[],removed:[],
   news:[
    {title:'示例新闻 · 公告页原文',url:'https://example.com/qimo-demo/news/1',date:before,text:'这是一条虚构的新闻摘要，只用来演示原页跳转和日期排版，不代表任何真实公告。'},
    {title:'示例新闻 · 另一篇公告',url:'https://example.com/qimo-demo/news/2',date:before,text:'第二条虚构新闻，用来检查多条新闻时的排版。'}
   ]
  },
  {
   id:'demo-wait',site:'番茄小说',name:'番茄小说 · 公开规则页（虚构示例）',url:'https://example.com/qimo-demo/fanqie',kind:'规则',enabled:false,status:'未检查',
   checked:'',message:'这个示例来源还没有检查，用来展示未检查时的空白状态。',next:'',
   snapshots:[],candidates:[],added:[],removed:[],news:[]
  }
 ]};
}

function siteValues(d){
 const out=[];
 for(const item of listOf(d&&d.items)){const s=trim(item.site);if(s&&!out.includes(s))out.push(s)}
 return out;
}
function visibleItems(d){
 const all=listOf(d&&d.items);
 return filterSite==='全部'?all:all.filter(item=>trim(item.site)===filterSite);
}
function enabledIds(d){
 return [...new Set(listOf(d&&d.items).filter(item=>item.enabled&&trim(item.id)).map(item=>trim(item.id)))];
}
function candidateIssue(c){
 if(!c||typeof c!=='object')return '候选内容无法识别';
 if(!trim(c.site))return '缺少候选站点';
 if(!trim(c.category))return '缺少候选分类';
 if(!trim(c.name))return '缺少候选名称';
 if(!trim(c.quote))return '缺少候选原句';
 if(!dateOk(trim(c.date)))return '候选日期不是 YYYY-MM-DD';
 if(!hrefOf(c.source))return '候选出处不是 http(s) 链接';
 return '';
}
function sourceCandidates(item,rk){
 const seen=new Set(),out=[];
 for(const c of listOf(item&&item.candidates)){
  const k=candidateKey(c);
  if(seen.has(k))continue;
  seen.add(k);
  const issue=candidateIssue(c);
  out.push({c,k,issue,existing:rk.has(k),token:tokenFor(k)});
 }
 return out;
}
function allVisibleCandidates(d){
 const rk=ruleKeySet(state),seen=new Set(),out=[];
 for(const item of visibleItems(d)){
  for(const c of listOf(item.candidates)){
   const k=candidateKey(c);
   if(seen.has(k))continue;
   seen.add(k);
   const issue=candidateIssue(c);
   out.push({item,c,k,issue,existing:rk.has(k),token:tokenFor(k)});
  }
 }
 return out;
}
function visibleImportable(d){return allVisibleCandidates(d).filter(x=>!x.issue&&!x.existing)}

function pruneSelection(d){
 let changed=false;
 const sites=siteValues(d);
 if(filterSite!=='全部'&&!sites.includes(filterSite)){filterSite='全部';changed=true}
 const allowed=new Set(visibleImportable(d).map(x=>x.k));
 for(const k of [...selected])if(!allowed.has(k)){selected.delete(k);changed=true}
 return changed;
}
function currentData(){return preview?demoData():data}

function applyData(next){
 const token=JSON.stringify(next);
 const changed=!data||token!==dataToken;
 data=next;dataToken=token;loading=false;
 return changed;
}
function commitData(next){data=next;dataToken=JSON.stringify(next);loading=false}
function configNext(d,autoValue,ids){
 const on=new Set(listOf(ids).map(trim).filter(Boolean));
 return {...d,auto:autoValue===true,items:d.items.map(item=>({...item,enabled:trim(item.id)?on.has(trim(item.id)):item.enabled}))};
}

function schedulePoll(){
 clearTimeout(pollTimer);pollTimer=null;
 if(!active||preview||pollPaused||route!=='watch'||!data||!data.running)return;
 pollTimer=setTimeout(()=>{
  pollTimer=null;
  if(active&&!preview&&route==='watch')load();
 },POLL_MS);
}
function announceFinish(prev,next){
 if(!prev||!prev.running||next.running)return;
 if(!active||preview||route!=='watch')return;
 const items=next.items;
 const stopped=items.filter(item=>item.status==='已停止');
 const attention=items.filter(item=>ATTENTION.has(item.status));
 const updated=items.filter(item=>item.status==='已更新');
 if(stopped.length){
  notify('检查已停下：'+stopped.length+' 个来源显示“已停止”'+(attention.length?'，另有 '+attention.length+' 个需要你处理':'')+'。可稍后主动再检查。');
  return;
 }
 if(attention.length){
  const labels=[...new Set(attention.map(item=>item.status))].join('、');
  notify('检查结束：'+attention.length+' 个来源需要你处理（'+labels+'）。请查看说明，手动处理后再主动刷新。');
  return;
 }
 if(updated.length){notify('检查结束：'+updated.length+' 个来源有更新，请查看原文与候选。');return}
 notify('检查结束：这次没有发现来源变化。');
}
async function load(){
 if(preview)return;
 const my=++seq;
 clearTimeout(pollTimer);pollTimer=null;
 try{
  const raw=await api('sources');
  if(my!==seq)return;
  const next=normalizeData(raw),prev=data;
  const hadError=!!loadError||pollPaused;
  const changed=applyData(next);
  const pruned=pruneSelection(next);
  loadError='';pollPaused=false;
  if(active&&!preview&&route==='watch'){
   if(changed||pruned||hadError||!prev)render();
   announceFinish(prev,next);
  }
  schedulePoll();
 }catch(e){
  if(my!==seq)return;
  pollPaused=true;
  loadError=errorMessage(e,'来源订阅暂时没能加载，请稍后重试。');
  loading=false;
  if(active&&!preview&&route==='watch')render();
 }
}

function extLink(raw,label){
 const href=hrefOf(raw),text=label||'打开原页';
 if(!href)return `<span class="watch-linkoff">${esc(text)} <small>链接无效，未打开</small></span>`;
 if(preview)return `<span class="watch-linkoff">${esc(text)} <small>示例中不打开</small></span>`;
 return `<a class="watch-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(text)}${ic('ExternalLink',13)}</a>`;
}
function statusTag(status){
 const st=status||'未检查';
 return `<span class="watch-status">${st==='检查中'?'<span class="watch-pulse" aria-hidden="true"></span>':''}${tag(st,classOf(STATUS_CLASS,st))}</span>`;
}
function statusHelp(item){
 const st=item.status;
 if(st==='需登录')return '请在专用 Edge 窗口中自行验证，关闭该窗口后再点「我已处理，再检查」。本轮不会自动重试。';
 if(st==='受限')return '官网限制了本次访问。你可以稍后再试，或粘贴自己已经能公开打开的正文。';
 if(st==='失败')return '这次检查没有成功。可以点“再试一次”，或粘贴公开正文。';
 if(st==='待核对')return '这次留下了需要你核对的内容，请对照原文后再决定是否导入候选。';
 if(st==='已停止')return '检查在结束前停下了。需要时可以点“重新检查”。';
 return '';
}
function refreshLabel(status){
 if(status==='需登录')return '我已处理，再检查';
 if(status==='受限'||status==='失败')return '再试一次';
 if(status==='已停止')return '重新检查';
 return '刷新';
}
const emptyLine=(text)=>`<p class="watch-quiet">${esc(text)}</p>`;

function diffSection(item){
 const added=item.added,removed=item.removed;
 const head=`<div class="watch-sechead"><h4>上次与本次差异${added.length||removed.length?` <span class="watch-count">+${added.length} / −${removed.length}</span>`:''}</h4></div>`;
 if(!added.length&&!removed.length){
  return `<section class="watch-sec">${head}${emptyLine(item.snapshots.length>1?'这次没有新增或移除的原句。':'还没有可比较的上一份快照，暂时没有差异可看。')}</section>`;
 }
 const block=(title,list,cls,sign)=>`<div class="watch-diffcol ${cls}"><div class="watch-diffhead">${esc(title)}</div><ul class="watch-difflist">${list.map(line=>`<li><span class="watch-diffsign" aria-hidden="true">${sign}</span><p>${esc(line)}</p></li>`).join('')}</ul></div>`;
 return `<section class="watch-sec">${head}
  <div class="watch-diff">${added.length?block('新增原句',added,'is-add','+'):''}${removed.length?block('移除的原句',removed,'is-remove','−'):''}</div>
 </section>`;
}
function snapshotPhoto(snapshot){
 if(preview)return '';
 const href=assetHref(snapshot.picture);
 if(!href)return '';
 return `<a class="watch-photo" href="${esc(href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">打开完整福利长图 ↗<img loading="lazy" alt="起点女生福利图页快照" src="${esc(href)}"></a>`;
}
function snapshotSection(item){
 const list=item.snapshots;
 const head='<div class="watch-sechead"><h4>原文快照 <span class="watch-count">最近 '+list.length+' 份</span></h4><small>按最新在先，最多保留 3 份</small></div>';
 if(!list.length)return `<section class="watch-sec">${head}${emptyLine('还没有快照。第一次检查，或手工粘贴正文后，会在这里留下公开原文。')}</section>`;
 return `<section class="watch-sec">${head}<div class="watch-snaps">${list.map((snapshot,index)=>`<details class="watch-snap"${index===0?' open':''}>
  <summary><span class="watch-snapdate">${esc(snapshot.date||'日期未记')}</span><span class="watch-snaptitle">${esc(snapshot.title||'未命名快照')}</span></summary>
  <div class="watch-snapbody"><div class="watch-snapmeta">${extLink(snapshot.url,'查看快照原页')}<span>${snapshot.manual?'手动补充':'公开页面'}</span></div>${snapshotPhoto(snapshot)}<div class="watch-snaptext" tabindex="0">${esc(snapshot.text||'这份快照没有保存正文。')}</div></div>
 </details>`).join('')}</div></section>`;
}
function newsSection(item){
 if(!item.news.length&&item.kind!=='动态')return '';
 return `<section class="watch-sec"><div class="watch-sechead"><h4>相关新闻 <span class="watch-count">${item.news.length} 条</span></h4><small>打开原页阅读</small></div>
  ${item.news.length?item.news.map(news=>`<article class="watch-newsitem"><div class="watch-newshead">${extLink(news.url,trim(news.title)||'打开新闻原页')}${news.date?`<span class="watch-newsdate">${esc(news.date)}</span>`:''}</div><p class="watch-newstext">${esc(trim(news.text)||'这条新闻没有提供摘要。')}</p></article>`).join(''):emptyLine('这次没有相关新闻。')}
 </section>`;
}
function candidateSection(item,rk,entries){
 const importable=entries.filter(entry=>!entry.issue&&!entry.existing).map(entry=>entry.k);
 const allPicked=importable.length>0&&importable.every(k=>selected.has(k));
 const canAll=!preview&&!importBusy&&!!item.id&&importable.length>0;
 const head=`<div class="watch-sechead"><h4>候选摘录 <span class="watch-count">${entries.length} 条</span></h4>${canAll||importable.length?btn('watchPickAll',allPicked?'取消本来源':'全选本来源','Check','tiny',item.id,(canAll?'':'disabled')):''}</div>`;
 if(!entries.length)return `<section class="watch-sec">${head}${emptyLine('这次没有摘到候选。你仍可以对照下面的原文和新闻。')}</section>`;
 return `<section class="watch-sec">${head}<div class="watch-cands">${entries.map(entry=>{
  const c=entry.c,canPick=!preview&&!importBusy&&!entry.issue&&!entry.existing;
  const checked=canPick&&selected.has(entry.k);
  const label=(canPick?'选择候选：':'不可选择候选：')+(trim(c.name)||'未命名候选');
  return `<div class="watch-cand">
   <label class="watch-candcheck" title="${canPick?'选中这条候选':'这条候选暂时不能选择'}"><input type="checkbox" ${attrs('watchPick',entry.token)} ${checked?'checked':''} ${canPick?'':'disabled'} aria-label="${esc(label)}"><span class="watch-sr">${esc(canPick?'选择这条候选':'暂时不能选择')}</span></label>
   <div class="watch-candbody">
    <div class="watch-candtop"><b>${esc(trim(c.name)||'未命名候选')}</b>${tag(trim(c.category)||'分类未标明',classOf(CATEGORY_CLASS,trim(c.category)))}${tag(trim(c.site)||'站点未标明')}${entry.existing?tag('条款库已有','jade'):''}${entry.issue?tag(entry.issue,'amber'):''}</div>
    <blockquote class="watch-quote">${esc(trim(c.quote)||'（没有原句）')}</blockquote>
    <div class="watch-candmeta"><span>摘录日期 ${esc(trim(c.date)||'未填')}</span>${extLink(c.source,'查看候选出处')}</div>
   </div>
  </div>`;
 }).join('')}</div></section>`;
}
function selectionBar(d){
 const all=allVisibleCandidates(d);
 if(!all.length)return '';
 const importable=all.filter(entry=>!entry.issue&&!entry.existing);
 const picked=importable.filter(entry=>selected.has(entry.k));
 const allPicked=importable.length>0&&picked.length===importable.length;
 const lock=preview||importBusy;
 const note=preview?'示例只展示版式，这里的开关不会运行，候选也不会被导入。':(importable.length?'只保存为待核条款，不会自动勾选，也不会推断金额。':'当前候选都已在条款库中或信息不全，暂时没有可导入项。');
 return `<div class="watch-pickbar" aria-label="候选导入">
  <div class="watch-pickcopy"><span class="watch-eyebrow">候选摘录</span><b>共 ${all.length} 条，已选 ${picked.length} 条</b><p>${note}</p></div>
  <div class="watch-pickactions">
   ${btn('watchPickAll',allPicked?'取消筛选内选择':'全选筛选内候选','Check','tiny','',(lock||!importable.length)?'disabled':'')}
   ${btn('watchClearPick','清空选择','X','tiny','',(lock||!selected.size)?'disabled':'')}
   ${btn('watchImport','导入所选（'+picked.length+' 条）','Plus','primary','',(lock||!picked.length)?'disabled':'')}
  </div>
 </div>`;
}

function hero(d){
 const items=d.items,enabled=enabledIds(d).length,none=!items.length;
 const need=items.filter(item=>ATTENTION.has(item.status)).length;
 const checking=items.filter(item=>item.status==='检查中'||item.status==='等待').length;
 const checkValue=d.running?(checking?String(checking):'进行中'):'—';
 const autoSwitch=`<button type="button" class="watch-switch${d.auto?' on':''}" role="switch" aria-checked="${d.auto?'true':'false'}" aria-label="自动补查" ${attrs('watchAuto')} ${(preview||configBusy||runBusy||stopBusy||d.running||(!d.auto&&!enabled))?'disabled':''}><span></span></button>`;
 const autoNote=d.auto
  ?(enabled?'规则每月、动态每周随程序补查。检查时仍会打开独立可见的 Edge，不登录账号。':(none?'自动补查已开启，但当前还没有来源。请先重新读取来源列表。':'自动补查已开启，但还没有来源参加。请在下方打开来源的“定期补查”。'))
  :(enabled?'默认关闭。打开后，规则每月、动态每周随程序补查；下方来源的“定期补查”决定谁参加。':(none?'暂时没有可参加定期补查的来源。请先重新读取来源列表。':'目前没有来源参加定期补查。请先在下方打开至少一个来源，再开启自动补查。'));
 return `<section class="watch-hero" aria-labelledby="watch-hero-title">
  <div class="watch-herocopy">
   <span class="watch-kicker">${ic('Landmark',14)}官方公开来源 · 只读检查</span>
   <h2 id="watch-hero-title">${d.running?'正在逐站检查公开页面':items.some(x=>x.checked)?items.filter(x=>x.checked).length+' 个来源已检查，'+items.reduce((n,x)=>n+x.candidates.length,0)+' 条候选摘录':'从三家平台的官方页面开始'}</h2>
   <p>${items.some(x=>x.checked)?'展开来源可看原文和历史差异。图页保留原图，数字和适用条件请逐条核实。':'点「检查已启用」读取全部已选来源。也可以先在下方选一家平台，单独刷新感兴趣的页面。'}</p>
   <div class="watch-stats" aria-label="来源摘要">
    <div class="watch-stat"><b>${items.length}</b><span>来源</span></div>
    <div class="watch-stat"><b>${enabled}</b><span>已纳入补查</span></div>
    <div class="watch-stat"><b>${need}</b><span>待你处理</span></div>
    <div class="watch-stat"><b>${esc(checkValue)}</b><span>当前检查</span></div>
   </div>
  </div>
  <div class="watch-autocard">
   <div class="watch-autotop"><div><span class="watch-eyebrow">自动补查</span><b>${d.auto?'已开启':'已关闭'}</b></div>${autoSwitch}</div>
   <p>${autoNote}</p>
   ${configBusy?'<small class="watch-saving">正在保存设置…</small>':''}
  </div>
 </section>`;
}
function advisory(){
 return notice('检查时会打开独立的 Edge 窗口，只读公开页面。需要登录或验证时会暂停，请手动处理，关闭窗口后再回来刷新。');
}
function guide(){
 return `<ol class="watch-guide">
  <li><span class="watch-guide-num">1</span><div><b>先检查，或粘贴正文</b><p>点“检查已启用”或某个来源的“刷新”。也可以用“粘贴正文”收下你已能公开打开的页面。</p></div></li>
  <li><span class="watch-guide-num">2</span><div><b>对照原文和差异</b><p>新增、移除的原句逐条列出，快照保留原文。先看原文，不只看标题。</p></div></li>
  <li><span class="watch-guide-num">3</span><div><b>自己挑，再导入</b><p>候选逐条勾选或全选，导入后仍是“待核实”。不会自动勾选，也不会替你填金额。</p></div></li>
 </ol>`;
}
function filterCard(d,visible){
 const sitesNow=siteValues(d),counts=Object.fromEntries(sitesNow.map(site=>[site,d.items.filter(item=>trim(item.site)===site).length]));
 const tabsList=[['全部','全部来源'],...sitesNow.map(site=>[site,site+' · '+(counts[site]||0)])];
 return `<section class="card watch-filter" aria-label="按站点筛选">
  <div class="watch-filterline"><div><h3>来源清单</h3><p>筛选只改变显示范围。右上角的检查按钮会读取全部已启用来源。</p></div><span class="watch-filternote">当前显示 ${visible.length} / 共 ${d.items.length} 个来源</span></div>
  <div class="watch-filtertabs">${tabs(tabsList,filterSite,'watchSite')}</div>
 </section>`;
}
const expanded=new Set();
document.addEventListener('toggle',e=>{const key=e.target.dataset?.watchDetails;if(!key||route!=='watch'||!e.target.isConnected)return;if(e.target.open)expanded.add(key);else expanded.delete(key)},true);
function sourceCard(item,rk,isRunning){
 const entries=sourceCandidates(item,rk);
 const status=item.status||'未检查';
 const configLock=preview||configBusy||runBusy||stopBusy||isRunning||!item.id;
 const actionLock=preview||!item.id;
 const busy=runBusy||configBusy||stopBusy||importBusy;
 const runLock=actionLock||busy||isRunning;
 const pasteLock=actionLock||busy||isRunning;
 const help=statusHelp(item);
 const itemName=clean(item.name)||'未命名来源';
 const live=item.snapshots.find(s=>!s.manual&&!s.picture);
 const impacted=live&&item.kind==='规则'?state.rules.filter(x=>x.checked&&!x.pending&&x.source===item.url&&x.site===item.site&&x.quote&&!live.text.includes(x.quote)):[];
 const switchBtn=`<button type="button" class="watch-switch${item.enabled?' on':''}" role="switch" aria-checked="${item.enabled?'true':'false'}" aria-label="${esc(itemName+' 参加定期补查')}" ${attrs('watchToggle',item.id)} ${configLock?'disabled':''}><span></span></button>`;
 return `<article class="watch-source" aria-label="${esc(itemName)}">
  <div class="watch-sourcehead">
   <div class="watch-sourcemain">
    <div class="watch-tags">${tag(trim(item.site)||'站点未标明')}${tag(trim(item.kind)||'类型未标明',classOf(KIND_CLASS,trim(item.kind)))}${statusTag(status)}${item.enabled?tag('已纳入补查','jade'):''}</div>
    <h3>${esc(itemName)}</h3>
    <div class="watch-official">${extLink(item.url,'打开预设的官方来源')}</div>
   </div>
   <div class="watch-sourceactions">
    <div class="watch-subtoggle"><span>定期补查</span>${switchBtn}<small class="watch-substate">${configBusy?'保存中…':(item.enabled?'已纳入':'未纳入')}</small></div>
    ${btn('watchOne',refreshLabel(status),'RefreshCw','tiny',item.id,(runLock||!item.id)?'disabled':'')}
    ${btn('watchPaste','粘贴正文','Clipboard','tiny',item.id,(pasteLock||!item.id)?'disabled':'')}
   </div>
  </div>
  <p class="watch-message"><span class="watch-summarylabel">来源摘要</span>${esc(clean(item.message)||'这条来源暂时没有补充说明。')}</p>
  ${impacted.length?`<div class="watch-help"><div>最新公开正文里找不到以下已启用的引文，请核对后再使用。${impacted.map(r=>row(esc(r.name),btn("rule","核对原条款","BookOpen","tiny",r.id))).join("")}</div></div>`:""}
  ${help?`<div class="watch-help">${ic('CircleAlert',15)}<span>${esc(help)}</span></div>`:''}
  <dl class="watch-meta">
   <div><dt>上次检查</dt><dd>${esc(trim(item.checked)||'尚未检查')}</dd></div>
   <div><dt>下次补查</dt><dd>${esc(trim(item.next)||'暂未排期')}</dd></div>
   <div><dt>快照</dt><dd>${item.snapshots.length} 份</dd></div>
   <div><dt>候选</dt><dd>${entries.length} 条</dd></div>
  </dl>
  <details class="watch-detail" data-watch-details="${esc(item.id)}" ${expanded.has(item.id)?'open':''}><summary>查看${item.kind==='动态'?'公告与快照':'候选原句、变化与快照'}${entries.length?' · '+entries.length+' 条':''}</summary>
  ${candidateSection(item,rk,entries)}
  ${diffSection(item)}
  ${snapshotSection(item)}
  ${newsSection(item)}</details>
 </article>`;
}
function errorBlock(message,retry=true){
 return `<div class="watch-errorcard card" role="alert">${ic('CircleAlert',22)}<div class="grow"><b>来源订阅暂时没能加载</b><p>${esc(message)}</p>${retry?'<p class="watch-errorhint">如果服务刚重启，也可以刷新整个页面后再试。</p>':''}</div>${retry?btn('watchReload','重新读取','RefreshCw','primary'):''}</div>`;
}
function loadingBlock(){
 return `<div class="watch-loading card" role="status" aria-live="polite"><span class="watch-spinner" aria-hidden="true"></span><div><b>正在读取订阅来源</b><p>只读取本机的来源列表，不会打开浏览器。</p></div></div>`;
}
function headButtons(d){
 let runText='检查已启用',runDisabled=preview||!d||!!(d&&d.running)||runBusy||configBusy||stopBusy||importBusy;
 if(preview)runText='示例中不可检查';
 else if(d&&d.running)runText='检查进行中';
 else if(runBusy)runText='正在开始检查…';
 else if(d&&!d.items.length){runText='还没有来源';runDisabled=true}
 else if(d&&!enabledIds(d).length){runText='先启用一个来源';runDisabled=true}
 if(!d)runDisabled=true;
 const reloadDisabled=preview||runBusy||configBusy||stopBusy||importBusy;
 return [
  btn('watchGo','返回平台与收益','ArrowLeft','tiny','platform'),
  btn('watchGo','去三站对照','Scale','tiny','compare'),
  btn('watchReload','重新读取','RefreshCw','tiny','',reloadDisabled?'disabled':''),
  btn('watchRun',runText,'Globe','primary','',runDisabled?'disabled':'')
 ].join('');
}

async function configCommit(autoValue,ids,message){
 if(preview)throw Error(PREVIEW_ONLY);
 if(runBusy||stopBusy)throw Error('正在开始或停止检查，请稍候再试。');
 if(data&&data.running)throw Error('检查正在进行，请等它结束或先停止，再调整订阅设置。');
 if(configBusy)throw Error('订阅设置正在保存，请稍候。');
 configBusy=true;
 if(active&&!preview&&route==='watch')render();
 try{
  const res=await api('sources/config',{auto:autoValue,enabled:ids});
  if(res&&res.ok===false)throw Error('订阅设置没有保存，请稍后重试。');
  if(data)commitData(configNext(data,autoValue,ids));
  notify(message);
  if(active&&!preview&&route==='watch'&&data){render();await load()}
 }catch(e){
  showError(Error(errorMessage(e,'订阅设置没有保存，请稍后重试。')));
 }finally{
  configBusy=false;
  if(active&&!preview&&route==='watch')render();
 }
}
async function startCheck(ids){
 if(preview)throw Error(PREVIEW_ONLY);
 if(!data)throw Error('来源列表还没读取完成，请稍候再试。');
 if(data.running)throw Error('已经有一次检查在进行，请等它结束或先停止。');
 if(runBusy||configBusy||stopBusy||importBusy)throw Error('正在处理上一项操作，请稍候再试。');
 const list=[...new Set(listOf(ids).map(trim).filter(Boolean))];
 if(!list.length)throw Error('请先打开至少一个来源的“定期补查”，再检查已启用来源。');
 runBusy=true;
 if(active&&!preview&&route==='watch')render();
 try{
  const res=await api('sources/run',{ids:list});
  if(res&&res.ok===false)throw Error('检查没能开始，请稍后重试。');
  if(data){commitData({...data,running:true});pollPaused=false}
  if(active&&!preview&&route==='watch'){
   notify('已开始检查。请留意独立打开的 Edge：遇到登录或验证会停下；处理后再回来主动刷新。');
   render();await load();
  }
 }catch(e){
  showError(Error(errorMessage(e,'检查没能开始，请稍后重试。')));
 }finally{
  runBusy=false;
  if(active&&!preview&&route==='watch')render();
 }
}

pages.watch=()=>{
 const d=preview?demoData():data;
 const head=pageHead('平台规则订阅','查看官方原句与改动，勾选需要的条款。核对并启用后才参与统计。',headButtons(d));
 if(!d){
  if(loadError)return `<div class="watch-page">${head}${errorBlock(loadError)}</div>`;
  return `<div class="watch-page">${head}${loadingBlock()}</div>`;
 }
 const rk=ruleKeySet(state);
 const sitesNow=siteValues(d);
 const fs=filterSite==='全部'||sitesNow.includes(filterSite)?filterSite:'全部';
 const visible=fs==='全部'?d.items:d.items.filter(item=>trim(item.site)===fs);
 const candCount=allVisibleCandidates(d).length;
 let body='';
 if(preview)body+=notice('示例模式：下面都是虚构的示例文字，只用来展示版式；检查、订阅开关、粘贴和导入在这里都不会运行，链接也不会打开。','jade');
 if(loadError)body+=errorBlock(loadError);
 if(d.running){
  body+=`<div class="watch-running${loadError?' is-stale':''}" role="status" aria-live="polite"><span class="watch-spinner" aria-hidden="true"></span><div class="grow"><b>${loadError?'与来源服务的连接中断':'正在检查来源'}</b><p>${loadError?'检查可能仍在 Edge 中继续。重新读取后，这里会继续显示进度。':'独立可见的 Edge 正在查看官方页面；遇到登录、验证或访问受限会停下，需要你手动处理。你可以离开本页，回来后会继续显示进度。'}</p></div>${btn('watchStop',stopBusy?'正在发送停止请求…':'停止检查','Square','danger','',(preview||stopBusy)?'disabled':'')}</div>`;
 }
 body+=hero(d);
 if(d.paused)body+=notice('自动检查已暂停。'+(d.paused==='stopped'?'重新发起一次手动检查即可继续。':'请先处理「'+(d.items.find(x=>x.id===d.paused)?.name||'上次中止的来源')+'」，关闭专用窗口后再手动刷新此来源。'));
 body+=advisory();
 if(!d.items.length){
  body+=empty('Globe','还没有订阅来源','来源只由栖墨预设的官方公开来源组成，不需要你填写网址。请先重新读取；若仍为空，请确认本机服务已经更新到带有来源订阅的版本。',btn('watchReload','重新读取','RefreshCw','primary'));
 }else{
  if(!d.items.some(x=>x.checked))body+=guide();
  if(sitesNow.length)body+=filterCard(d,visible);
  if(candCount)body+=selectionBar(d);
  body+=`<div class="watch-sources" aria-label="订阅来源">${visible.length?visible.map(item=>sourceCard(item,rk,!!d.running)).join(''):empty('Globe','这个站点暂时没有来源','切换回全部来源，或重新读取最新列表。',btn('watchSite','查看全部来源','ArrowLeft','soft tiny','全部'))}</div>`;
 }
 return `<div class="watch-page">${head}${body}</div>`;
};

hooks.watch=()=>{
 if(preview){
  active=false;clearTimeout(pollTimer);pollTimer=null;seq++;selected.clear();
  return;
 }
 if(active)return;
 active=true;pollPaused=false;load();
};

Object.assign(actions,{
 watchGo:v=>{
  if(v!=='platform'&&v!=='compare')throw Error('没有找到这个页面。');
  go(v);
 },
 watchSite:v=>{
  const d=currentData();
  if(!d)return;
  if(v!=='全部'&&!siteValues(d).includes(v))return;
  if(filterSite===v)return;
  filterSite=v;selected.clear();render();
 },
 watchReload:async()=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(runBusy||configBusy||stopBusy||importBusy)throw Error('正在处理上一项操作，请稍候再试。');
  pollPaused=false;loadError='';
  if(!data)loading=true;
  if(active&&!preview&&route==='watch')render();
  await load();
 },
 watchAuto:()=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(!data)throw Error('来源列表还没读取完成，请稍候再试。');
  if(data.running)throw Error('检查正在进行，请等它结束或先停止，再调整订阅设置。');
  const target=!data.auto,ids=enabledIds(data);
  if(target&&!ids.length)throw Error('请先在下方打开至少一个来源的“定期补查”，再开启自动补查。');
  const message=target?'自动补查已开启：规则每月、动态每周随程序补查。检查时仍会打开独立可见的 Edge。':'自动补查已关闭。已经开始的检查不会因此停下。';
  return configCommit(target,ids,message);
 },
 watchToggle:v=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(!data)throw Error('来源列表还没读取完成，请稍候再试。');
  if(data.running)throw Error('检查正在进行，请等它结束或先停止，再调整订阅设置。');
  if(configBusy)throw Error('订阅设置正在保存，请稍候。');
  const item=data.items.find(source=>trim(source.id)===trim(v)&&trim(source.id));
  if(!item)throw Error('没有找到这个来源，请重新读取后再试。');
  const on=!item.enabled,ids=enabledIds(data);
  if(!on&&data.auto&&ids.length<=1)throw Error('自动补查开启时至少要保留一个来源。请先关闭自动补查，再调整来源。');
  const next=on?[...new Set([...ids,item.id])]:ids.filter(x=>x!==item.id);
  const name=clean(item.name)||'这个来源';
  let message=on?'已把「'+name+'」加入定期补查。':'已将「'+name+'」移出定期补查。';
  if(!data.auto)message+=on?'自动补查目前关闭，打开后才会按计划运行。':'自动补查目前关闭。';
  return configCommit(data.auto,next,message);
 },
 watchRun:()=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(!data)throw Error('来源列表还没读取完成，请稍候再试。');
  const ids=enabledIds(data);
  return startCheck(ids);
 },
 watchOne:v=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(!data)throw Error('来源列表还没读取完成，请稍候再试。');
  const item=data.items.find(source=>trim(source.id)===trim(v)&&trim(source.id));
  if(!item)throw Error('没有找到这个来源，请重新读取后再试。');
  return startCheck([item.id]);
 },
 watchStop:async()=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(!data||!data.running){notify('现在没有正在进行的检查。');return}
  if(stopBusy)return;
  stopBusy=true;
  if(active&&!preview&&route==='watch')render();
  try{
   const res=await api('sources/stop',{});
   if(res&&res.ok===false)throw Error('停止请求没有成功。');
   notify('已发出停止请求，正在等待检查结束。');
   pollPaused=false;
   if(active&&!preview&&route==='watch')await load();
  }catch(e){
   showError(Error(errorMessage(e,'停止检查没有成功，请稍后重试。')));
  }finally{
   stopBusy=false;
   if(active&&!preview&&route==='watch')render();
  }
 },
 watchPaste:v=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(!data)throw Error('来源列表还没读取完成，请稍候再试。');
  if(data.running)throw Error('检查正在进行，请等它结束或先停止，再粘贴正文。');
  if(runBusy||configBusy||stopBusy||importBusy)throw Error('正在处理上一项操作，请稍候再试。');
  const item=data.items.find(source=>trim(source.id)===trim(v)&&trim(source.id));
  if(!item)throw Error('没有找到这个来源，请重新读取后再试。');
  const title='粘贴公开正文 · '+(clean(item.name)||trim(item.site)||'来源');
  modal(title,
   notice('只粘贴你在独立浏览器里能公开看到、无需登录的正文；不要粘贴账号、验证码、订单或其他个人信息。')+
   `<p class="watch-pastemeta">${esc(trim(item.site)||'站点未标明')} · ${esc(clean(item.name)||'未命名来源')}</p>`+
   field('来源正文',area('text','','把公开页面上的正文粘贴到这里，保留原有换行。',10,'required autofocus')),
   async o=>{
    if(preview)throw Error(PREVIEW_ONLY);
    const body=clean(o.text).trim();
    if(!body)throw Error('请先粘贴来源正文。');
    try{
     const res=await api('sources/paste',{id:item.id,text:body});
     if(res&&res.ok===false)throw Error('这份正文没有处理成功，请稍后重试。');
    }catch(e){
     throw Error(errorMessage(e,'这份正文没有处理成功，请稍后重试。'));
    }
    if(route!=='watch')return;
    closePop();
    notify('粘贴正文已交给栖墨摘录。请查看原文变化和候选，再决定是否导入。');
    await load();
   },'交给栖墨摘录','wide');
 },
 watchPick:v=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(importBusy)throw Error('正在导入，请稍候。');
  if(!/^w\d+$/.test(v)||!tokenKeys.has(v))throw Error('这条候选已经刷新，请重新选择。');
  const d=data;
  if(!d)throw Error('来源列表还没读取完成，请稍候再试。');
  const entry=visibleImportable(d).find(item=>item.k===tokenKeys.get(v));
  if(!entry)throw Error('这条候选已经不在可导入列表中，请重新读取后再看。');
  if(selected.has(entry.k))selected.delete(entry.k);else selected.add(entry.k);
  render();
  const box=[...document.querySelectorAll('input[data-a="watchPick"]')].find(el=>el.dataset.v===v);
  if(box&&!box.disabled)box.focus({preventScroll:true});
 },
 watchPickAll:v=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(importBusy)throw Error('正在导入，请稍候。');
  const d=data;
  if(!d)throw Error('来源列表还没读取完成，请稍候再试。');
  let keys=[];
  if(trim(v)){
   const item=d.items.find(source=>trim(source.id)===trim(v));
   if(!item)throw Error('没有找到这个来源，请重新读取后再试。');
   keys=[...new Set(sourceCandidates(item,ruleKeySet(state)).filter(entry=>!entry.issue&&!entry.existing).map(entry=>entry.k))];
  }else{
   keys=[...new Set(visibleImportable(d).map(entry=>entry.k))];
  }
  if(!keys.length){notify('这里没有可以导入的候选。');return}
  const all=keys.every(k=>selected.has(k));
  if(all)keys.forEach(k=>selected.delete(k));else keys.forEach(k=>selected.add(k));
  render();
 },
 watchClearPick:()=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(importBusy)throw Error('正在导入，请稍候。');
  selected.clear();render();
 },
 watchImport:async()=>{
  if(preview)throw Error(PREVIEW_ONLY);
  if(!data)throw Error('来源列表还没读取完成，请稍候再试。');
  if(importBusy)throw Error('正在导入，请稍候。');
  const chosen=visibleImportable(data).filter(entry=>selected.has(entry.k));
  if(!chosen.length)throw Error('请先勾选要导入的候选。');
  importBusy=true;
  if(active&&!preview&&route==='watch')render();
  const chosenKeys=[];
  let added=0,skipped=0;
  try{
   await save(s=>{
    const have=ruleKeySet(s),fresh=[];
    for(const entry of chosen){
     const c=entry.c;
     const rec={
      id:id(),
      name:trim(c.name),
      site:trim(c.site),
      category:trim(c.category),
      quote:trim(c.quote),
      source:trim(c.source),
      date:trim(c.date),
      summary:'',
      pending:true,
      checked:false,
      created:today()
     };
     const k=keyOf(rec.site,rec.source,rec.quote);
     if(have.has(k)){skipped++;continue}
     have.add(k);fresh.push(rec);chosenKeys.push(k);
    }
    if(!fresh.length)throw Error('选中的候选都已经在条款库中，没有重复导入，也没有覆盖原有条款。');
    s.rules.unshift(...fresh);
    added=fresh.length;
   },'','');
   for(const k of chosenKeys)selected.delete(k);
   notify(skipped?'已导入 '+added+' 条待核候选，跳过 '+skipped+' 条已在条款库中的候选。请到“平台与收益”逐条核对原句。':'已导入 '+added+' 条待核候选。它们还没有勾选，请到“平台与收益”逐条核对原句与出处。');
  }finally{
   importBusy=false;
   if(active&&!preview&&route==='watch')render();
  }
 }
});

window.addEventListener('hashchange',()=>{
 if(location.hash.slice(1)==='watch')return;
 active=false;clearTimeout(pollTimer);pollTimer=null;seq++;
});

})();
