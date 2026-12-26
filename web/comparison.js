/* 只使用本地已经核对的条款。公开页面由作者选择要保留的原文。 */
(()=>{
'use strict';
const dimensions=['签约条款','更新要求','版权与AI','收益福利','活动任务'];
const label=d=>d==='版权与AI'?'版权与 AI':d;
const status=r=>r.until&&r.until<today()?'已过期':r.from&&r.from>today()?'未生效':r.pending?'待核实':!r.checked?'未启用':validRule(r)?'已核对':'待补出处';
const old=r=>r.date&&r.date<=isoDay(-30);
const urlOk=s=>{try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password}catch{return false}};
const snapshots=()=>state.ruleSnapshots||[];
const bySite=(site)=>state.rules.filter(r=>r.site===site);
const enabled=site=>bySite(site).filter(validRule);
const fmt=r=>[r.phase&&r.phase!=='不限'?r.phase:'',r.freq,r.minWords>0?(r.metric==='日合计'?'每日合计':'单次')+' ≥ '+num(r.minWords)+' 字':'',r.maxGap>0?'间隔参考 '+r.maxGap+' 天':'',r.cap!==''&&r.cap!=null?'上限 '+num(r.cap)+' 元':''].filter(Boolean).join(' · ');
const needsReview=r=>!!(validRule(r)&&(old(r)||(r.until&&r.until<=isoDay(7))));
window.dueRules=()=>state.rules.filter(needsReview);
window.ruleEvidence=s=>s.rules.filter(validRule).map(r=>Object.fromEntries('site name category summary phase quote source date from until minWords metric maxGap cap freq'.split(' ').filter(k=>r[k]!==undefined).map(k=>[k,r[k]])));
window.captureRuleSource=(s,r,snippet)=>{
 if(!r.checked||r.pending||!r.date||!urlOk(r.source)||!r.quote)return;
 const raw=typeof snippet==='string'?snippet.trim():'';
 if(raw&&!raw.includes(r.quote))throw Error('保存的页面片段里找不到这句原文，请核对后再启用。');
 const same=x=>x.site===r.site&&x.source===r.source;
 let all=s.ruleSnapshots||[],item=all.find(x=>same(x)&&x.date===r.date);
 if(!item){item={id:id(),site:r.site,source:r.source,date:r.date,quotes:[]};all.unshift(item)}
 const sample={name:r.name,quote:r.quote,until:r.until||'',freq:r.freq||'',rule:r.id};
 if(!item.quotes.some(x=>x.name===sample.name&&x.quote===sample.quote))item.quotes.push(sample);
 if(raw){item.snippet=raw;item.temporary=r.freq==='一次性'?r.until||'':''}
 all=all.sort((a,b)=>b.date.localeCompare(a.date));
 let n=0;s.ruleSnapshots=all.filter(x=>!same(x)||++n<=3);
};
function briefRow(r){
 return `<button class="co-record" type="button" ${attrs('rule',r.id)}><b>${esc(r.name)}</b>
 <span>${esc(r.summary||r.quote)}</span>${fmt(r)?`<small>${esc(fmt(r))}</small>`:''}
 <small>${esc(r.date)} 核对${old(r)?' · 建议复查':''}${r.until?' · 至 '+esc(r.until):''}</small></button>`;
}
function matrix(){
 return `<div class="co-wrap"><table class="co-table"><thead><tr><th>核对维度</th>${sites.map(s=>`<th><div class="flex"><b>${esc(s)}</b>${state.profile.site===s?tag('目标','rose'):state.profile.candidates.includes(s)?tag('候选','jade'):''}</div><small>已核 ${enabled(s).length} 条</small></th>`).join('')}</tr></thead>
 <tbody>${dimensions.map(d=>`<tr><th>${label(d)}</th>${sites.map(s=>{
 const arr=enabled(s).filter(r=>r.category===d);
 const pending=bySite(s).filter(r=>!validRule(r)&&r.category===d).length;
 return `<td>${arr.map(briefRow).join('')||muted('尚无已核资料')}${pending?`<button type="button" class="co-pending" ${attrs('coFilter',s+'|'+d)}>另有 ${pending} 条未生效或待核</button>`:''}</td>`
 }).join('')}</tr>`).join('')}
 <tr><th>核对入口</th>${sites.map(s=>`<td>${linkBtn('coFilter','查看该站条款',s)}</td>`).join('')}</tr></tbody></table></div>`;
}
function sources(){
 const list=snapshots();
 if(!list.length)return empty('BookOpen','尚未归档来源','在条款中填好原句和来源，再勾选启用。需要保存上下文时，可以额外粘贴可公开的页面文字。之前录入的条款可再次核对后存入。',btn('go','查看条款','ArrowLeft','soft tiny','platform'));
 return notice('按站点、链接和核对日保存摘录。同一来源只保留最近三个核对日。只有手动粘贴的页面片段会留存，未自动访问外部网页。','jade')+
 list.map(x=>`<details class="mt"><summary>${esc(x.date)}　${esc(x.site)}　·　${x.quotes.length} 条引用</summary>
 <p class="jw-path">${urlOk(x.source)?`<a href="${esc(x.source)}" target="_blank" rel="noopener noreferrer">${esc(x.source)} ${ic('ExternalLink',14)}</a>`:''}</p>
 ${x.quotes.map(q=>`<p><b>${esc(q.name)}</b></p><blockquote>${esc(q.quote)}</blockquote>`).join('')}
 ${x.snippet&&(!x.temporary||x.temporary>=today())?`<details><summary>展开保存的页面片段</summary><p class="jw-report">${esc(x.snippet)}</p></details>`:''}</details>`).join('')
}
function review(){
 const list=state.rules.filter(r=>!validRule(r)||needsReview(r));
 return list.map(r=>row(`<div class="flex">${tag(r.site)}<b>${esc(r.name)}</b>${tag(validRule(r)?(old(r)?'已满 30 天':'即将到期'):status(r),'amber')}</div>
 <small>核对日　${esc(r.date||'待补')}${r.until?'　·　截止 '+esc(r.until):''}</small>`,btn('rule','查看原句','BookOpen','tiny',r.id))).join('')||
 empty('Check','目前没有待复核条款','这里只检查已经录入的资料。新活动仍需查看官方页面。')
}
function comparisonText(){
 const p=state.profile;
 const out=['# 投稿平台对照 · '+today(),'','题材　'+(p.genre||'未填'),'优先考虑　'+(p.priorities||'未填'),'授权限制　'+(p.rights||'待核对'),'计划日发　'+(p.pace==null||p.pace===''?'未设置':p.pace+' 章'),'','仅整理已核对、有效期内的本机资料。金额为条款上限，实际资格、签约和收入另行核实。'];
 for(const s of sites){
  out.push('','## '+s+(p.site===s?' · 目标平台':p.candidates.includes(s)?' · 候选':''),'');
  for(const d of dimensions){
   out.push('### '+label(d),'');
   const rows=enabled(s).filter(r=>r.category===d);
   if(!rows.length)out.push('尚无已核资料。','');
   for(const r of rows)out.push('**'+r.name+'**　'+fmt(r),r.summary||'','', '> '+r.quote.replaceAll('\n','\n> '),'','来源　'+r.source,'核对日　'+r.date+(old(r)?'　·　建议复查':'')+(r.until?'　·　截止 '+r.until:''),'');
  }
 }
 return out.join('\n')
}
pages.compare=()=>{
 const p=state.profile,due=state.rules.filter(r=>needsReview(r)||!validRule(r)),tab=ui.coTab||'matrix';
 return pageHead('三站对照','按你的创作目标核对投稿条件。空白代表资料不足，不能据此判断平台优劣。',btn('go','返回条款','ArrowLeft','tiny','platform')+btn('coExport','导出对照','Download')+btn('coAgent','准备比较任务','MessagesSquare','primary'))+
 panel('',`<div class="co-profile"><div><small>题材</small><b>${esc(p.genre||'未填')}</b></div><div><small>优先考虑</small><b>${esc(p.priorities||'未填')}</b></div><div><small>授权限制</small><b>${esc(p.rights||'尚未确认')}</b></div><div><small>计划日发</small><b>${p.pace!=null&&p.pace!==''?esc(p.pace)+' 章':'未设置'}</b></div>${linkBtn('go','补充档案','profile')}</div>`,'','co-overview')+
 panel('',tabs([['matrix','有效条款对照'],['review','待复核与过期 · '+due.length],['sources','来源摘录 · '+snapshots().length]],tab,'coTab')+
 (tab==='sources'?sources():tab==='review'?review():matrix()+`<p class="mt small">点条款可查看官方链接、原句与适用期。核对满 30 天或距到期 7 天以内会提醒复查。日发章数与平台有效字数分开核对。</p>`));
};
Object.assign(actions,{
 coTab:v=>{ui.coTab=v;render()},
 coFilter:v=>{let [site,cat]=v.split('|');ui.platSite=site;ui.platCat=cat||'全部';ui.ruleQ='';ui.platValid=false;go('platform')},
 coAgent:()=>{ui.purpose='平台比较';ui.extract='';ui.selectForTask=[];go('agent')},
 coExport:()=>download('三站对照-'+today()+'.md',comparisonText())
});
})();
