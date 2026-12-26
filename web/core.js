'use strict';
const $=(q,r=document)=>r.querySelector(q), $$=(q,r=document)=>[...r.querySelectorAll(q)];
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id=()=>crypto.randomUUID(),num=n=>Number(n||0).toLocaleString('zh-CN'),len=s=>[...String(s||'').replace(/\s/g,'')].length;
const today=(date=new Date())=>new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
const isoDay=(n=0)=>{let d=new Date();d.setDate(d.getDate()+n);return today(d)};
const splitName=x=>[...new Set(String(x||'').split(/[,，、\n;；]+/).map(s=>s.trim()).filter(Boolean))];
const ic=(k,size=18)=>k?`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPHS[k]||GLYPHS.Circle}</svg>`:'';
const attrs=(a,v='')=>`data-a="${esc(a)}" data-v="${esc(v)}"`;
const btn=(a,t='',i='',cls='',v='',more='')=>`<button type="button" class="btn ${cls}" ${attrs(a,v)} ${more}>${ic(i,cls.includes('tiny')?15:17)}${esc(t)}</button>`;
const iconbtn=(a,t,i,v='',cls='')=>btn(a,'',i,'icon '+cls,v,`title="${esc(t)}" aria-label="${esc(t)}"`);
const linkBtn=(a,t,v='',i='ChevronRight')=>`<button type="button" class="inline" ${attrs(a,v)}>${esc(t)}${ic(i,15)}</button>`;
const tag=(x,c='')=>`<span class="tag ${c}">${esc(x)}</span>`;
const muted=x=>`<span class="muted">${esc(x)}</span>`;
const row=(left,right='',cls='')=>`<div class="row ${cls}"><div class="grow">${left}</div>${right}</div>`;
const field=(label,el,extra='')=>`<label class="field ${extra}"><span>${esc(label)}</span>${el}</label>`;
const inp=(name,v='',ph='',attr='')=>`<input name="${name}" value="${esc(v)}" placeholder="${esc(ph)}" ${attr}>`;
const area=(name,v='',ph='',rows=3,attr='')=>`<textarea name="${name}" rows="${rows}" placeholder="${esc(ph)}" ${attr}>${esc(v)}</textarea>`;
const opts=(values,v)=>values.map(pair=>{let [a,b]=Array.isArray(pair)?pair:[pair,pair];return `<option value="${esc(a)}" ${String(a)===String(v)?'selected':''}>${esc(b)}</option>`}).join('');
const sel=(name,values,v='',attr='')=>`<select name="${name}" ${attr}>${opts(values,v)}</select>`;
const grid=(...items)=>`<div class="fields">${items.join('')}</div>`;
const notice=(s,cls='')=>`<div class="notice ${cls}">${ic('Info',16)}<span>${esc(s)}</span></div>`;
const check=(n,t,on=false,v=1)=>`<label class="choice"><input type="checkbox" name="${n}" value="${esc(v)}" ${on?'checked':''}>${esc(t)}</label>`;
const chip=(i,color='')=>`<span class="chip ${color}">${ic(i,20)}</span>`;
const panel=(heading,body,actions='',cls='')=>`<section class="card ${cls}">${heading?`<div class="sectionhead"><h2>${heading}</h2><div class="flex">${actions}</div></div>`:''}${body}</section>`;
const pageHead=(title,sub,buttons='')=>`<div class="pagehead"><div><h1>${esc(title)}</h1><p>${esc(sub)}</p></div><div class="flex">${buttons}</div></div>`;
const empty=(i,title,desc,cta='')=>`<div class="empty">${chip(i)}<h3>${esc(title)}</h3><p>${esc(desc)}</p>${cta}</div>`;
const tabs=(arr,val,a)=>`<div class="tabs">${arr.map(v=>{let [k,t]=Array.isArray(v)?v:[v,v];return btn(a,t,'',k===val?'selected':'',k)}).join('')}</div>`;
const storageKey='qimo.writer';
const stageNames=['构思完善','改文整合','平台投稿','签约','首章发布','稳定更新'];
const sites=['起点女生网','晋江文学城','番茄小说'];
const kinds=['人物','势力','地点','事件','故事线','章节','世界规则'];
const nav=[['home','今日工作台','House',''],['atlas','全书总览','GalleryHorizontalEnd','创作中枢'],['library','稿件库','BookOpen'],['cards','设定集','BookMarked'],['cast','人物与称谓','UsersRound'],['story','关系与时间线','Waypoints'],['threads','故事线与地图','Map'],['review','全书检查','FileSearch'],['opening','开篇与节奏','BookOpen'],['agent','导演任务夹','MessagesSquare'],['check','合规自查','ShieldCheck','运营中枢'],['platform','平台与收益','Landmark'],['watch','规则订阅','RefreshCw'],['publish','发布与投稿','Send'],['records','连载复盘','ChartNoAxesCombined'],['goals','导演关卡','Flag'],['brief','晨报与周报','Newspaper']];
const defaults={genre:'女频 · 古风 · 低武侠 · 群像',estimate:'25–30 万字（含散稿）',focus:'理清人物、时间线与各线交点',candidates:sites,experience:'首次写小说',title:'',name:'',target:'',stage:'',site:''};
const defaultTerms=[['打卡','style','现代打卡语境可能与时代不合'],['KPI','style','检查是否混入现代工作语汇'],['搞定','style','结合说话人的身份检查语气'],['下线','style','留意网络语境'],['点赞','style','检查是否指社交媒体行为'],['朋友圈','style','结合上下文核对年代'],['热搜','style','可能是现代网络表达'],['二维码','risk','核实是否含引流或个人信息'],['加群','risk','检查站外引导语境'],['身份证号','risk','检查有无真实个人信息'],['转账','risk','核对是否涉及实际支付引导'],['包过','risk','留意是否有绝对化承诺']].map(([word,type,reason],i)=>({id:'builtin'+i,word,type,reason,enabled:true}));
let state,preview=false,busy=false,route='',flashTimer,returnFocus,small=new URLSearchParams(location.search).has('compact');
const actions={},pages={},hooks={},ui={};
function prepare(s){
  for(const k of ['tasks','chapters','cards','rules','submissions','payments','notices','published','places','chapterDrafts','jobReceipts','reports','parkedCards'])s[k]??=[];
  s.days??={};s.profile={...defaults,...s.profile};s.checklist??={};
  if(!s.terms?.length&&!s.hasTerms)s.terms=structuredClone(defaultTerms);s.hasTerms=true;
  return s;
}
function activeCards(s=state){
 const index=new Map(s.chapters.map(h=>[h.id,h]));
 return s.cards.filter(c=>{const h=index.get(c.chapter);return c.status==='已确认'&&!!h?.number&&h.version===c.version&&!!c.quote?.trim()&&h.text.includes(c.quote)})
}
function chapter(x){return state.chapters.find(c=>c.id===x)}
function chName(c){return c?((c.number||'待归章')+' '+(c.title||(!c.number?c.source:''))).trim():'未关联章节'}
function stage(){return stageNames.indexOf(state.profile.stage)}
function notify(t){clearTimeout(flashTimer);$('#toast').textContent=t;$('#toast').classList.add('on');flashTimer=setTimeout(()=>$('#toast').classList.remove('on'),3600)}
async function api(path,payload,asFile=false){
 const res=await fetch('/api/'+path,payload===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 if(!res.ok){let d=await res.json().catch(()=>({}));throw Error(res.status===409?'另一窗口已更新数据。请复制未存的内容，刷新后重试。':d.error||'本机服务未能完成操作')}
 return asFile?res.blob():res.json();
}
async function save(change,msg='已保存到本机',after=''){
 if(busy)throw Error('正在保存，请稍候');busy=true;
 try{
 const next=structuredClone(state);change(next);
 for(const e of next.ruleSnapshots||[])if(e.temporary&&e.temporary<today())delete e.snippet;
 state=prepare(preview?next:await api('state',next));closePop();
 if(after)go(after);else render();
 if(msg)notify(preview?'示例模式 · 更改仅在当前页有效':msg);
 }finally{busy=false}
}
function closePop(){
 $('#pop').replaceChildren();document.body.classList.remove('locked');
 if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
}
function modal(title,body,submit,ok='保存',size='',tail=''){
 if(!$('#pop').children.length)returnFocus=document.activeElement;
 $('#pop').innerHTML=`<div class="veil"><div class="dialog ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="dlghead"><h2>${esc(title)}</h2>${iconbtn('close','关闭','X')}</div><form><div class="dlgbody">${body}</div><footer><div class="grow flex">${tail}</div>${btn('close',submit?'取消':'关闭','','ghost')}${submit?`<button type="submit" class="btn primary">${esc(ok)}</button>`:''}</footer></form></div></div>`;
 document.body.classList.add('locked');
 const form=$('.dialog form');
 form.onsubmit=async e=>{e.preventDefault();if(!submit)return;let b=$('button[type="submit"]',form);b.disabled=true;
 try{let d=new FormData(form);await submit(Object.fromEntries(d),d,form)}catch(err){showError(err)}finally{b.disabled=false}};
 const f=$('[autofocus],input:not([type=checkbox]):not([type=file]),select,textarea',form);
 if(f)f.focus({preventScroll:true});else $('.dialog button').focus({preventScroll:true});
 return form;
}
function showError(e){console.warn(e);notify(e.message==='Failed to fetch'?'本机服务未连接，请重新启动栖墨。':e.message||'操作未完成，请重试')}
function download(name,content,mime='text/plain;charset=utf-8'){
 let url=URL.createObjectURL(content instanceof Blob?content:new Blob([content],{type:mime}));let a=document.createElement('a');a.href=url;a.download=name.replace(/[\\/:*?"<>|]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
async function zip(title,files){if(!files.length)throw Error('还没有可导出的资料');download(title+'.zip',await api('export',{title,files},true))}
function fileData(file){return new Promise((ok,no)=>{let r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(Error('无法读取文件'));r.readAsDataURL(file)})}
function go(page){closePop();if(!pages[page])page='home';if(page==='check'&&route!=='library')ui.scan='';let hash='#'+page;if(location.hash!==hash)location.hash=hash;else{render();window.scrollTo(0,0)}}
function render(){
 route=location.hash.slice(1);if(!pages[route])route=small?'quick':'home';
 const p=state.profile;const title=nav.find(n=>n[0]===route)?.[1]||({profile:'作者档案',settings:'资料与备份',quick:'写作速查',agent:'导演对话',progress:'写作日历',inbox:'任务与回传',compare:'三站对照'}[route]||'今日工作台');
 document.title=title+' · 栖墨';
 document.body.classList.toggle('compact',small);document.body.classList.toggle('preview',preview);
 $('#side').innerHTML=`<button class="brand" ${attrs('go','home')}><img src="assets/mark.svg" alt=""><div><b>栖墨</b><span>写作导演工作台</span></div></button>
 <nav>${nav.map(([k,t,i,g])=>`${g?`<h4>${g}</h4>`:''}<button class="navitem ${route===k||k==='agent'&&route==='inbox'||k==='platform'&&route==='compare'?'current':''}" ${attrs('go',k)}>${ic(i,19)}${t}${k==='cards'&&state.cards.length-activeCards().length?`<small>${state.cards.length-activeCards().length}</small>`:''}</button>`).join('')}</nav>
 <div class="sfoot"><button class="navitem ${route==='settings'?'current':''}" ${attrs('go','settings')}>${ic('Settings',19)}资料与备份</button>
 <button class="person" ${attrs('go','profile')}><span class="avatar">${esc((p.name||'墨').slice(0,1))}</span><div class="grow"><b>${esc(p.name||'作者档案')}</b><small>${esc(p.title||'我的第一部作品')}</small></div>${ic('ChevronRight',15)}</button></div>`;
 $('header').innerHTML=`<div class="headleft">${iconbtn('menu','收放侧栏','PanelLeft')}<span class="crumb">${esc(title)}</span></div><div class="headright">
 <button class="search" ${attrs('search')}>${ic('Search',16)}<span>搜索人物、章节与规则</span><kbd>Ctrl K</kbd></button>
 ${preview?btn('demo','退出示例','X','soft'):btn('demo','体验示例','BookHeart','ghost tiny')}
 ${btn('quick','速查窗','PictureInPicture2','tiny')}${iconbtn('go','导演任务与诊断包','MessagesSquare','agent','director')}</div>`;
 $('#view').innerHTML=(small&&route!=='quick'?btn('go','返回速查','ArrowLeft','tiny quickback','quick'):'')+(preview?`<div class="demo">正在体验《青蒲渡》虚构示例，修改仅在当前页面有效。${linkBtn('demo','返回我的作品')}</div>`:'')+pages[route]();
 hooks[route]?.();
}
Object.assign(actions,{go,close:closePop,menu:()=>document.body.classList.toggle('collapse'),
 demo:async()=>{if(!preview){state=prepare(sample());preview=true}else{state=prepare(await api('state'));preview=false}for(let k in ui)delete ui[k];go('home')},
 search:()=>{
 let form=modal('在这本书中查找',inp('query','','输入人物名、原句、章名或规则关键词','autofocus')+'<div id="matches" class="results"></div>');
 const items=[...state.cards.map(c=>[c.type,c.name,(c.fact||'')+' '+(c.alias||'')+' '+c.quote,'card',c.id]),...state.chapters.map(c=>['稿件',chName(c),c.text,'read',c.id]),...state.rules.map(c=>[c.site,c.name,(c.summary||'')+' '+c.quote,'rule',c.id]),...nav.map(([k,t])=>['页面',t,'','go',k])];
 const draw=()=>{let q=form.query.value.trim().toLowerCase();$('#matches').innerHTML=items.filter(x=>!q||(x[1]+x[2]+x[0]).toLowerCase().includes(q)).slice(0,40).map(([k,h,t,a,v])=>{let i=Math.max(0,t.toLowerCase().indexOf(q)-15);return `<button type="button" class="searchrow" ${attrs(a,v)}>${tag(k)}<b>${esc(h)}</b><small>${esc(t.slice(i,i+46))}</small>${ic('ChevronRight',15)}</button>`}).join('')||muted('没有找到匹配内容')};form.query.oninput=draw;draw();
 },
 quick:async()=>{if(window.documentPictureInPicture&&!preview&&!small){
   try{let w=await documentPictureInPicture.requestWindow({width:396,height:645});w.document.body.style.margin='0';let frame=w.document.createElement('iframe');frame.style='border:0;width:100vw;height:100vh;display:block';frame.src='/?compact=1#quick';w.document.body.append(frame);return}catch{}
 } if(preview||small)go('quick');else window.open('/?compact=1#quick','qimo-quick','width=410,height=690,popup')||go('quick')}
});
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-a]');if(!b||b.disabled)return;e.preventDefault();
 const a=actions[b.dataset.a];if(!a)return;
 try{await a(b.dataset.v,b,e)}catch(err){showError(err)}
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){closePop();return}
 if(e.ctrlKey&&e.key.toLowerCase()==='k'&&!$('.dialog')){e.preventDefault();actions.search()}
 if(e.key==='Tab'&&$('.dialog')){const fs=$$('.dialog :is(input,textarea,button,select,a[href]):not([disabled])').filter(el=>el.offsetParent!==null);let last=fs.at(-1),first=fs[0];if(e.shiftKey&&document.activeElement===first){last.focus();e.preventDefault()}else if(!e.shiftKey&&document.activeElement===last){first.focus();e.preventDefault()}}
});
window.addEventListener('hashchange',()=>{closePop();render();scrollTo(0,0)});
