const stages=[
 ['一句话说清作品的核心冲突','确认主要人物与行动目标','梳理世界规则和故事结局'],
 ['整理第一批章节与散稿','核对人物设定与原文出处','检查开篇三章与伏笔'],
 ['比较候选平台与授权条件','备好简介、设定集与前三章','核对投稿材料并记录提交'],
 ['整理编辑反馈与站内信','核对独家、期限、改编分成和解约条件','记录签约决定及生效日'],
 ['确认首发站点及上架包装','自查首章内容与字数要求','记录首章实际发布时间'],
 ['设定可持续的更新频率','核对可发存稿与更新记录','完成本周复盘']
];
const stageIcons=['Sprout','Feather','Send','ScrollText','BookOpen','Flag'];
const dailyTip=(day=today())=>tips[Math.floor(Date.parse(day)/86400000)%tips.length];
const logFor=day=>state.days[day]||{};
const stageDone=i=>stages[i].every((_,j)=>state.checklist[i+'-'+j]);
function todoList(){let a=stage(),g=a<0?[['start','选择当前导演关卡','stage'],['import','导入第一批章节或散稿','import'],['card','核对第一张设定卡','newCard']].map(([key,title,action])=>({key,title,action,done:key==='import'?!!state.chapters.length:key==='card'?!!activeCards().length:false})):
 stages[a].map((title,j)=>({key:a+'-'+j,title,done:state.checklist[a+'-'+j],action:'toggleGoal'}));
 return [...state.tasks.filter(t=>!t.date||t.date===today()||(!t.done&&t.date<today())).map(t=>({...t,key:t.id,action:'tick'})),...g]}
const dayLabel=(day=today())=>new Date(day+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
function stageStrip(){
 return `<div class="stages">${stageNames.map((n,i)=>`<button ${attrs('stage',i)} class="${stageDone(i)?'done':i===stage()?'now':''}"><span>${ic(stageDone(i)?'Check':stageIcons[i],20)}</span>${n}</button>`).join('')}</div>`;
}
function briefTips(){let warnings=[];if(!state.profile.site)warnings.push('尚未选定发布平台，先按通用词表自查。');else if(!state.rules.some(x=>x.site===state.profile.site&&validRule(x)))warnings.push('目标平台暂无已核规则，更新要求待核对。');else warnings.push(...requirements(state.profile.site).map(x=>x.name+' · '+x.result));
 const due=dueRules().filter(r=>!state.profile.site||r.site===state.profile.site).length;if(due)warnings.push('有 '+due+' 条平台要求需复查，请查看三站对照。');
 if(state.cards.some(c=>c.status==='待复核'))warnings.push('有设定引用的原稿已更新，请复核原句。');return warnings}
pages.home=()=>{
 let p=state.profile,d=logFor(today()),a=stage(),ts=todoList(),percent=p.target&&d.words!=null?Math.max(0,Math.round(100*d.words/Number(p.target))):null;
 const wt=state.chapters.reduce((a,c)=>a+c.words,0),n=new Date().getHours(),greet=n<5?'夜深了':n<11?'早上好':n<14?'中午好':n<18?'下午好':'晚上好';
 const tasks=ts.map(t=>`<div class="trow ${t.done?'complete':''}"><button aria-label="处理任务 ${esc(t.title)}" class="tick" ${attrs(t.action,t.key)}>${t.done?ic('Check',15):''}</button><button class="grow" ${attrs(t.action,t.key)}>${esc(t.title)}</button>${t.id?iconbtn('task','编辑任务','PencilLine',t.key):tag(a<0?'初次使用':'关卡任务',t.done?'jade':'')} </div>`).join('');
 const tip=dailyTip();
 return `<div class="hero">
 <div class="heroText"><div class="date">${ic('CalendarDays',16)}${new Date().getFullYear()}年${dayLabel()}</div>
 <h1>${greet}，${esc(p.name||'执笔人')}</h1>
 <p>${!state.chapters.length?'从一份散稿开始，慢慢理清笔下的江湖。':`${p.title?'《'+esc(p.title)+'》 · ':''}已收录 ${state.chapters.length} 份稿件，约 ${num(wt)} 字。`}</p>
 <div class="flex">${state.chapters.length?btn('go','全书总览','GalleryHorizontalEnd','primary large','atlas'):btn('import','导入稿件','FileUp','primary large')}${btn('progress','记录进度','PenLine','large')}</div></div></div>
 <div class="homegrid">
 <div class="stack">${panel('今日待办 '+tag(ts.filter(t=>!t.done).length+' 项待做'),`<div class="todolist">${tasks}</div>`,btn('task','添加任务','Plus','ghost tiny'))}
 ${panel('导演关卡',stageStrip()+`<div class="stagefoot"><div>${a<0?'选择你正在进行的阶段，从这里接着走。':'第'+(a+1)+'关 · '+stageNames[a]+'　'+(stageDone(a)?'已验收 ✓':'已完成 '+stages[a].filter((_,j)=>state.checklist[a+'-'+j]).length+' / 3')}</div>${linkBtn('stage',a<0?'选择关卡':'调整关卡')}</div>`,linkBtn('go','查看清单','goals'))}
 ${panel('最近稿件',state.chapters.length?[...state.chapters].sort((a,b)=>String(b.modified).localeCompare(String(a.modified))).slice(0,4).map(c=>row(`<button ${attrs('read',c.id)}>${ic('BookOpen',16)}　${esc(chName(c))}</button>`,muted(num(c.words)+' 字'))).join(''):row(muted('可直接接收 TXT、Word 文档或粘贴的文字。'),linkBtn('import','导入')),linkBtn('go','稿件库','library'))}</div>
 <div class="stack">${panel('写作进度',`<div class="progress-row"><div class="ring" style="--value:${Math.min(100,percent||0)*3.6}deg"><div>${percent==null?ic('Feather',32):percent+'%'}</div></div>
 <div><p>今日新增</p><b class="big">${d.words==null?'—':num(d.words)}</b> 字 <p>${p.target?'目标 '+num(p.target)+' 字':linkBtn('profileTab','设定日目标')}</p></div></div>
 <div class="spread progressfoot"><span>本周已记录 <b>${num(weekSum())}</b> 字</span>${linkBtn('go','写作日历','progress')}</div>`,iconbtn('progress','记录写作进度','PenLine'))}
 ${panel('写作晨报',`<div class="daily"><div class="flex">${tag('每日一则','jade')}</div><h3>${tip[0]}</h3><p>${tip[1]}</p></div>`,linkBtn('go','看晨报','brief'),'briefcard')}
 ${panel('快速入口',`<div class="shortcut">${[['cast','人物速查','UsersRound'],['check','段落自查','ShieldCheck'],['opening','开篇诊断','BookHeart'],['platform','平台规则','ScrollText']].map(([k,t,i])=>btn('go',t,i,'ghost',k)).join('')}</div>`)}</div></div>`;
};
function weekSum(){return Array.from({length:(new Date().getDay()+6)%7+1},(_,i)=>+logFor(isoDay(-i)).words||0).reduce((a,b)=>a+b,0)}
pages.goals=()=>pageHead('导演关卡','按你的节奏推进，验收通过会点亮对应的关卡印记。',btn('stage','选择当前关卡','Flag','primary'))+`<div class="two">${stages.map((s,i)=>panel(`${chip(stageIcons[i],stageDone(i)?'jade':'')} ${stageNames[i]}`,s.map((t,j)=>`<button class="trow fill ${state.checklist[i+'-'+j]?'complete':''}" ${attrs('toggleGoal',i+'-'+j)}><span class="tick">${state.checklist[i+'-'+j]?ic('Check',15):''}</span><span class="grow">${t}</span></button>`).join(''),stageDone(i)?tag('已通关 · '+['初芽','成卷','飞鸿','金契','开篇','长青'][i],'jade'):stage()===i?tag('进行中','rose'):linkBtn('stage','切换至此',i))).join('')}</div>`;
pages.progress=()=>pageHead('写作日历','只统计你记录的净增字数，缺失日期留空。',btn('progress','记录进度','Plus','primary'))+panel('最近 28 天',`<div class="calendar">${Array.from({length:28},(_,i)=>{let date=isoDay(i-27),d=logFor(date);return `<button class="${d.words!=null?'filled':''}" ${attrs('progress',date)}><small>${date.slice(-5)}</small><b>${d.words!=null?num(d.words)+' 字':'—'}</b></button>`}).join('')}</div>`)+`<div class="mt">${panel('全部记录',Object.keys(state.days).sort().reverse().map(k=>row(esc(k)+'　'+num(logFor(k).words)+' 字　'+muted(logFor(k).note||''),linkBtn('progress','编辑',k))).join('')||muted('尚无手记'))}</div>`;
Object.assign(actions,{
 stage:(v)=>modal('选择当前关卡',`<p class="mb">选择后，今日待办将带入这关的三项清单，可随时切换。</p><div class="two">${stageNames.map((n,i)=>`<button type="button" class="chooseStage ${(v!==''?Number(v):stage())===i?'chosen':''}" ${attrs('setStage',i)}>${chip(stageIcons[i])}<div><b>${n}关</b><small>第 ${i+1} 关${i===stage()?' · 当前':''}</small></div></button>`).join('')}</div>`),
 setStage:v=>save(s=>s.profile.stage=stageNames[+v],'关卡已更新'),
 toggleGoal:k=>save(s=>{s.checklist[k]=!s.checklist[k]},'验收清单已更新'),
 task:v=>{const task=state.tasks.find(t=>t.id===v)||{};modal(v?'修改任务':'添加任务',field('要完成的事',inp('title',task.title,'例如 核对沈微的三处称呼','required maxlength="100"'))+field('日期',inp('date',task.date||today(),'','type="date" required')),o=>save(s=>{if(!o.title.trim())throw Error('请填写任务');if(v)Object.assign(s.tasks.find(t=>t.id===v),o);else s.tasks.unshift({...o,id:id(),done:false})}),'保存','',v?btn('removeTask','移除','Trash2','danger tiny',v):'')},
 removeTask:v=>save(s=>{s.tasks=s.tasks.filter(x=>x.id!==v)},'已移除，可在备份中找回'),
 tick:v=>save(s=>{let t=s.tasks.find(t=>t.id===v);t.done=!t.done},'任务已更新'),
 profileTab:()=>go('profile'),
 progress:v=>{const day=v||today(),existing=logFor(day);let f=modal('记录写作进度',grid(field('记录日期',inp('date',day,'',`type="date" required max="${today()}"`)),field('当天净增字数',inp('words',existing.words??'','','type="number" required step="1"')))+field('随手记 · 可选',inp('note',existing.note||'','今天理清了哪条线？'))+`<details><summary>粘贴同章两版，自动算净增</summary>${field('当天起始稿',area('before','','仅本次计算，不保存正文'))+field('当前稿',area('after','','计入标点，忽略空白'))+btn('diff','计算差额','Check')}</details><p class="small mt">按日期覆盖当天数值。这里的字数不计为平台有效更新。</p>`,o=>save(s=>{s.days[o.date]={words:Number(o.words),note:o.note}},'写作记录已保存'));f.date.onchange=()=>{let d=logFor(f.date.value);f.words.value=d.words??'';f.note.value=d.note||''}},
 diff:()=>{let f=$('.dialog form');if(!f.elements.after.value)throw Error('请先粘贴当前稿');f.words.value=len(f.elements.after.value)-len(f.elements.before.value);notify('已填入差额。起始稿空白按 0 字计算。')}
});
