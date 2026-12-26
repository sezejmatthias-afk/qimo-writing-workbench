const chapterOptions=(all=false)=>[...state.chapters.filter(c=>all||c.number).map(c=>[c.id,chName(c)])];
const statuses=['待整合','整理中','可发布','暂搁'];
const cardColors=['rose','amber','jade','blue','lilac','rose','amber'];
const cardIcons=['Users','Landmark','MapPin','CalendarDays','Waypoints','BookOpen','Globe'];
const chapterCount=(c)=>state.cards.filter(k=>k.chapter===c.id).length;
function pickBook(){
 let list=state.chapters.map((c,i)=>[c,i]).filter(([c])=>!ui.lib||ui.lib==='全部'||(ui.lib==='待归章'?!c.number:c.status===ui.lib));
 return list.map(([c,i])=>row(`<div class="flex">${tag(String(i+1).padStart(2,'0'))}<button class="chapterTitle" ${attrs('read',c.id)}>${esc(chName(c))}</button>${tag(c.number?c.status:'待归章',c.status==='可发布'?'jade':!c.number?'amber':'')}</div><small>${esc(c.source)}　·　${num(c.words)} 字　·　第 ${c.version} 稿　·　${chapterCount(c)} 条设定</small>`,
 `<div class="flex">${iconbtn('up','向前移动一章','ArrowUp',c.id)}${iconbtn('down','向后移动一章','ArrowDown',c.id)}${btn('meta',c.number?'章卡':'归章','PencilLine','tiny',c.id)}${iconbtn('read','打开原文','ChevronRight',c.id)}</div>`)).join('')||empty('BookOpen',state.chapters.length?'这一栏还没有稿件':'从一份存稿开始','可同时选择多份 TXT、MD、DOCX，也可粘贴片段。没想好章次的文字会先放在待归章区。',btn('import','导入稿件','FileUp','primary'))
}
pages.library=()=>pageHead('稿件库','原稿按阅读顺序排列。改稿后重新导入，可以保留旧稿和原文出处。',(state.chapterDrafts.length?btn('openJobs','章卡建议 '+state.chapterDrafts.length,'FileCheck','soft','chapter'):'')+btn('go','导演任务','MessagesSquare','','agent')+btn('import','导入稿件','FileUp','primary'))+
 `<div class="spread mb"><div class="flex">${tag(num(state.chapters.length)+' 份稿件')}${tag(num(state.chapters.reduce((n,c)=>n+c.words,0))+' 字','jade')}${tag(state.chapters.filter(x=>!x.number).length+' 份待归章','amber')}</div>${linkBtn('search','查原句','','Search')}</div>`+panel('',tabs(['全部','待归章',...statuses],ui.lib||'全部','libTab')+pickBook());
function moveChapter(v,d){let idx=state.chapters.findIndex(c=>c.id===v);if(idx+d<0||idx+d>=state.chapters.length){notify('已在边界');return}return save(s=>s.chapters.splice(idx+d,0,s.chapters.splice(idx,1)[0]),'已调整阅读顺序，原有引用不变')}
const updated=c=>{c.modified=new Date().toISOString()};
function bumpVersion(s,c,next){
 c.history??=[];c.history.push({version:c.version,text:c.text,source:c.source,hash:c.hash,number:c.number,title:c.title});
 for(const card of s.cards.filter(k=>k.chapter===c.id)){
  if(card.status==='已确认')card.status='待复核'
 }
 Object.assign(c,{version:c.version+1,text:next.text,hash:next.hash,words:next.words,source:next.source,status:'整理中',stale:true});updated(c)
}
function confirmImport(list,updateId=''){
 if(!list.length)throw Error('未识别到有效正文');
 let titles=new Set(),seen=new Set(state.chapters.map(c=>c.hash).filter(Boolean));
 const rows=list.map((c,i)=>{
  let existing=state.chapters.filter(x=>x.number&&x.number===c.number);
  let match=updateId&&list.length===1?updateId:existing.length===1?existing[0].id:'';
  let dup=seen.has(c.hash),sameNum=c.number&&(titles.has(c.number)||existing.length);seen.add(c.hash);if(c.number)titles.add(c.number);
  return `<div class="row"><div class="grow"><b>${esc(chName(c))}</b>　${tag(num(c.words)+' 字')} ${dup?tag('相同内容','amber'):sameNum?tag('章次相同','rose'):''}<p class="truncate">${esc(c.text.slice(0,60))}</p></div><div class="selectCol">${sel('part'+i,[['skip','跳过'],['add','新增为独立稿件'],...state.chapters.map(h=>[h.id,'替换并留档 · '+chName(h)])],dup?'skip':match&&updateId?match:sameNum?'skip':'add')}</div></div>`;
 });
 modal('确认入库 · '+list.length+' 份',notice('相同内容或章号冲突默认跳过。选择替换会保留旧稿，关联设定将等待复核。')+rows.join(''),async o=>{
 const taken=new Set();let changed=0;ui.lib='全部';
 await save(s=>{list.forEach((c,i)=>{let op=o['part'+i];if(op==='skip')return;
 if(op==='add'){let fresh={...c,id:id(),version:1,status:'待整合',history:[]};updated(fresh);s.chapters.push(fresh)}
 else{if(taken.has(op))throw Error('同一章不能同时被两份稿件替换');taken.add(op);bumpVersion(s,s.chapters.find(x=>x.id===op),c)}changed++});if(!changed)throw Error('没有选择要保存的稿件')},'稿件已入库','library')},'确认入库','wide')
}
function volumeChapters(parts){
 let prefix='';
 return parts.map(c=>{
  if(/^(第.+卷|卷.+)$/.test(c.number)){prefix=[c.number,c.title].filter(Boolean).join(' ');return c}
  return prefix&&c.number?{...c,number:prefix+' · '+c.number}:c
 });
}
function importDialog(existing=''){
 modal(existing?'更新本章原稿':'导入稿件',`<label class="upload">${ic('FolderInput',32)}<b>选择本机文档</b><small>TXT / MD / DOCX · 可多选 · 原件不会改动</small><input name="local" type="file" accept=".txt,.md,.docx" multiple></label>`+
 field('或粘贴正文',area('text','','支持分章正文或未归章片段。保留段落和原句。',6))+field('粘贴来源 · 可选',inp('title','','例如　渡口散稿'))+notice('本机解析，不上传原文。章节、标题和字数将在下一步预览。','jade'),async (o,d,f)=>{
 let batch=[];for(const file of f.local.files){if(file.size>16*1024*1024)throw Error('单个文件请控制在 16 MB 以内');let src=await fileData(file);batch.push(...volumeChapters((await api('import',{filename:file.name,base64:src.split(',')[1]})).chapters))}
 if(o.text.trim())batch.push(...volumeChapters((await api('import',{filename:(o.title||'粘贴的片段')+'.txt',text:o.text})).chapters));
 confirmImport(batch.filter(x=>x.text?.trim()),existing)
 },'解析并预览','wide')
}
function chapterMeta(v){
 const c=chapter(v);modal('章节资料',grid(field('章次 · 无则待归章',inp('number',c.number,'卷一·第3章')),field('章名',inp('title',c.title,'渡口')),field('稿件状态',sel('status',statuses,c.status)),field('主视角',inp('pov',c.pov,'人物名或全知')),field('实际出场人物',inp('cast',c.cast,'多人用顿号分隔')),field('故事线',inp('thread',c.thread,'主线、身世线')))+
 field('百字摘要',area('summary',c.summary,'仅概括本章已揭示的事实'))+field('结尾钩子原句',area('hook',c.hook,'可空，填写时须与正文一致',2))+
 (c.stale?notice('原稿刚更新，请重看本章摘要和片段资料。'):'')+
 ((c.annotationSources||[]).length?`<details class="mb"><summary>章卡原文出处</summary>${c.annotationSources.map(x=>`<small>引用时 ${esc(x.atNumber)} · 第 ${x.version} 稿 · 第 ${x.paragraph} 段</small><blockquote>${esc(x.quote)}</blockquote>`).join('')}</details>`:'')+
 (c.previousMeta?`<details class="mb"><summary>查看上版标注</summary><div class="jw-report">${esc(Object.values(c.previousMeta).filter(Boolean).join('\n'))}</div></details>`:'')+
 `<details><summary>标注章内片段与视角</summary><p class="small mb">每行一段，用竖线分隔。首尾为非空段落序号，后面依次为视角、同场人物、叙事方式、故事时间、地点。留空时整章作为一个片段。</p>${area('segments',c.segments,'1-4 | 沈微 | 沈微、顾衡 | 回忆 | 十年前 | 青蒲渡',3)}</details>`,o=>save(s=>{
 if(!o.number.trim()&&o.status==='可发布')throw Error('请先补充章次');if(o.hook&&!c.text.includes(o.hook))throw Error('钩子句与原稿不符，请复制原句');let prev=0,total=c.text.split(/\n/).filter(x=>x.trim()).length;
 for(let l of o.segments.split('\n').filter(x=>x.trim())){let m=l.match(/^\s*(\d+)\s*[-–]\s*(\d+)\s*[|｜]/);if(!m||+m[1]<=prev||+m[2]<+m[1]||+m[2]>total)throw Error('请检查片段范围、顺序和重叠。共 '+total+' 个非空段。');prev=+m[2]}
 let item=s.chapters.find(k=>k.id===v);o.number=o.number.trim();if(c.number&&!o.number&&s.cards.some(x=>x.chapter===v))throw Error('已有设定引用本章，请保留明确章次');
 if(o.status==='可发布'&&c.status!=='可发布')item.readyDate=today();Object.assign(item,o,{stale:false});updated(item)
 }),'保存章卡','wide',btn('read','查看原文','BookOpen','ghost',v))
}
function readChapter(v){
 const c=chapter(v);if(!c)throw Error('未找到这份稿件');
 const f=modal(chName(c),`<div class="spread mb"><small>${esc(c.source)}　·　${num(c.words)} 字　·　第 ${c.version} 稿</small><div class="flex">${c.history?.length?btn('compareVersions','两稿对照','BookOpen','tiny',v):''}${btn('meta','章卡','PencilLine','tiny',v)}${btn('update','更新原稿','RefreshCw','tiny',v)}${btn('scanChapter','自查','ShieldCheck','tiny',v)}</div></div>
 ${c.summary?`<blockquote>${c.stale?'上版摘要 · 待复核　':''}${esc(c.summary)}</blockquote>`:''}<p class="small">选一句原文，再点下方“据此建卡”。或点击段落左侧的序号，直接引用整段。</p>
 <div class="textbody">${c.text.split(/\n/).filter(x=>x.trim()).map((t,i)=>`<div class="para"><button type="button" ${attrs('quotePara',v)} data-index="${i}">${i+1}</button><span>${esc(t)}</span></div>`).join('')}</div>
 ${(c.history||[]).map(h=>`<details><summary>第 ${h.version} 稿 · ${esc(h.source)}</summary><div class="textbody">${esc(h.text)}</div></details>`).join('')}`,null,'','xl',btn('fromSelection','据此建卡','Plus','primary',v)+btn('extract','交给 AI 梳理','Sparkles','',v));
 ui.selection='';$('.textbody',f).onmouseup=()=>{ui.selection=getSelection().toString().trim()};
}
Object.assign(actions,{libTab:v=>{ui.lib=v;render()},up:v=>moveChapter(v,-1),down:v=>moveChapter(v,1),import:()=>importDialog(),update:importDialog,meta:chapterMeta,read:readChapter,
 fromSelection:v=>cardForm(null,v,ui.selection||''),quotePara:(v,b)=>cardForm(null,v,chapter(v).text.split(/\n/).filter(x=>x.trim())[+b.dataset.index].trim()),
 scanChapter:v=>{ui.scan=v;go('check')},extract:v=>{ui.extract=v;ui.purpose='提取设定卡';go('agent')}
});
const typeColor=t=>cardColors[kinds.indexOf(t)]||'';
function showCards(){
 let arr=state.cards.filter(k=>!ui.kind||ui.kind==='全部'||k.type===ui.kind||ui.kind===k.status||ui.kind==='待确认'&&k.status!=='已确认');
 if(!arr.length)return panel('',empty('BookMarked','这里还没有设定卡','导入稿件后可以在原文中选句建卡，或把 AI 整理的草稿带回来逐张确认。',btn('go','查看稿件','BookOpen','','library')+btn('go','导入草稿','FileJson','soft','agent')));
 return `<div class="books">${arr.map(k=>`<button class="card entity" ${attrs('card',k.id)}><div class="spread"><div class="flex">${chip(cardIcons[kinds.indexOf(k.type)],typeColor(k.type))}<b>${esc(k.name)}</b></div>${tag(k.status,k.status==='已确认'?'jade':'amber')}</div><p>${esc(k.fact||k.quote)}</p><small>${esc(k.type)}　·　${esc(chName(chapter(k.chapter)))}　·　第 ${k.paragraph||'?'} 段</small></button>`).join('')}</div>`;
}
pages.cards=()=>pageHead('设定集','每一张已确认的卡片都能回到原文。草稿和待复核内容暂不计入正式视图。',(state.parkedCards.length?btn('parkedList','暂存 '+state.parkedCards.length,'Archive','tiny'):'')+btn('settingsExport','导出设定集','Download')+btn('newCard','新建设定卡','Plus','primary'))+
 tabs(['全部','待确认',...kinds],ui.kind||'全部','kind')+showCards();
function nextCandidate(k){
 const pending=state.cards.filter(x=>x.id!==k.id&&x.status!=='已确认');
 return pending.find(x=>x.chapter===k.chapter)||pending[0];
}
hooks.cards=()=>{if(ui.nextCard){let cid=ui.nextCard;delete ui.nextCard;let c=state.cards.find(k=>k.id===cid);if(c)cardForm(c)}};
actions.parkCard=async v=>{
 const k=state.cards.find(x=>x.id===v);if(!k||k.status==='已确认')throw Error('目前仅可暂存未确认的建议');
 const next=nextCandidate(k);
 ui.kind=next?'待确认':'全部';
 await save(s=>{s.parkedCards.unshift(k);s.cards=s.cards.filter(x=>x.id!==v)},'已放在暂存区，随时可以取回','cards');
 if(next){if(route==='cards')cardForm(state.cards.find(x=>x.id===next.id));else ui.nextCard=next.id}
};
actions.parkedList=()=>modal('暂不采用的设定',notice('这里的条目不参与核对、关系图和统计。取回后仍然需要确认。')+state.parkedCards.map(k=>row(`<b>${esc(k.name)}</b>　${tag(k.type)}<p>${esc(k.quote||k.fact||'尚无原句')}</p><small>${esc(chName(chapter(k.chapter)))}　·　第 ${k.version} 稿</small>`,btn('unparkCard','取回','RotateCcw','tiny',k.id))).join(''),null,'','wide');
actions.unparkCard=v=>{ui.kind='待确认';return save(s=>{const k=s.parkedCards.find(x=>x.id===v);if(!k)throw Error('未找到这张卡');s.parkedCards=s.parkedCards.filter(x=>x.id!==v);let c=s.chapters.find(x=>x.id===k.chapter);if(!c)throw Error('找不到这张卡的原始稿件');if(c.version!==k.version)k.status='待复核';s.cards.unshift(k)},'已取回，请核对后确认','cards')};
function cardForm(record,chapterId,quote=''){
 const k=record||{type:'人物',chapter:chapterId,quote};if(!state.chapters.length){notify('请先导入原稿，稍后再建卡');return importDialog()}
 let advance=false;const c=chapter(k.chapter)||state.chapters[0];const field2=(n,l,ph='')=>field(l,inp(n,k[n],ph));
 const f=modal(record?'核对设定与出处':'从原句建立设定',grid(field('设定类型',sel('type',kinds,k.type)),field('名称',inp('name',k.name,'人物名、事件名或伏笔名','required maxlength="100"')))+
 field('设定内容',area('fact',k.fact,'只写这段原文能够支持的事实',2))+grid(field('引用章节',sel('chapter',chapterOptions(true),c.id)),field('叙述来源',sel('voice',['叙述明示','人物自述','他人转述','传闻','未明'],k.voice)))+
 (k.status==='待复核'?notice('旧版本的出处仍保留在历史稿中。重新核对后再确认。'):'')+
 `<details class="mb"><summary>展开原文，点选一个段落</summary><div id="original"></div></details>`+
 field('原文原句 · 确认时逐字匹配',area('quote',k.quote,'直接从原稿复制，保留原有标点',2))+`<div id="locator"></div><div id="extras"></div>`+
 field('保存方式',sel('status',['草稿','已确认'],record?.status==='草稿'?'草稿':'已确认')),
 async o=>{
 const autoNext=advance,source=chapter(o.chapter),confirmed=o.status==='已确认';o.name=o.name.trim();if(!o.name)throw Error('请填写名称');
 if(confirmed&&!source?.number)throw Error('散稿需要归章后才能正式确认。也可先存草稿。');
 let matches=o.quote.trim()?(await api('evidence',{text:source.text,quote:o.quote})).matches:[];const hit=matches[Number(o.which??0)];
 if(confirmed&&matches.length>1&&o.which==null)throw Error('该引文在多处出现，请选择一段内的原句再定位。');if(confirmed&&!hit)throw Error(matches.length?'请指定原句在正文中的位置':'请从当前正文选取能逐字匹配的原句');
 if(o.alias&&confirmed&&!o.quote.includes(o.alias))throw Error('原句未出现这项称呼，请补充有依据的原句或留空');
 if(confirmed&&o.type==='章节'&&source.id!==o.chapter)throw Error('请引用本章原文');
 const result={...o,id:k.id||id(),paragraph:hit?.paragraph,occurrence:hit?.occurrence,version:source.version,atNumber:k.version===source.version&&k.chapter===source.id&&k.atNumber?k.atNumber:source.number,modified:today()};
 const next=autoNext&&confirmed?nextCandidate(k):null;advance=false;
 ui.kind=next?'待确认':'全部';await save(s=>{let idx=s.cards.findIndex(x=>x.id===result.id);if(idx<0)s.cards.unshift(result);else s.cards[idx]=result},confirmed?'设定已确认':'已留存草稿','cards');if(next){if(route==='cards')cardForm(state.cards.find(x=>x.id===next.id));else ui.nextCard=next.id}
 },'保存卡片','wide',(k.id?btn('viewSource','回看原文','BookOpen','tiny',k.id):'')+
 (k.id&&k.status!=='已确认'?btn('parkCard','暂不采用','Archive','ghost tiny',k.id)+'<button type="button" id="acceptCard" class="btn soft tiny">确认并看下一张</button>':''));
 const accept=$('#acceptCard',f);if(accept)accept.onclick=()=>{if(!f.reportValidity())return;f.elements.status.value='已确认';advance=true;f.requestSubmit();advance=false};
 const extra=()=>{let t=f.elements.type.value;$('#extras').innerHTML=
 (t==='人物'?grid(field2('alias','称谓','例如 小满'),field('aliasKind',sel('aliasKind',['未明','本名','字','号','绰号','尊称','自称'],k.aliasKind)),field2('speaker','谁这样称呼','顾衡'),field2('occasion','时间与使用场合'),field2('manner','自称、口癖或句长习惯'),field2('age','年龄依据与对应时间')):'')+
 (['事件','人物','故事线','势力'].includes(t)?grid(field2('left','关系起点 · 可选','人物甲'),field2('right','关系终点','人物乙'),field2('rel','关系或变化','师徒、并肩、失散…'),field('change',sel('change',['建立','解除'],k.change))):'')+
 (['事件','故事线'].includes(t)?grid(field2('people','实际参与者','沈微、顾衡'),field2('time','故事时间原话','十年前'),field2('order','世界时间排序值 · 可留空','用小数或整数表示先后'),field2('location','地点'),field2('thread','故事线名称'),field('mode',sel('mode',['当下','回忆','插叙','梦境','转述','未明'],k.mode)),field2('hint','伏笔编号或名称'),field('step',sel('step',['埋下','推进','回收'],k.step)),field('cp',sel('cp',['','相识','试探','误会','并肩','心意'],k.cp)),field('life',sel('life',['','出生','失踪','死亡'],k.life))):'')
 };
 const locate=()=>{const h=chapter(f.elements.chapter.value),q=f.elements.quote.value,found=[];if(q.trim())h.text.split(/\n/).filter(x=>x.trim()).forEach((t,i)=>{let pos=0,n=0;while((pos=t.indexOf(q,pos))!==-1){found.push([found.length,'第 '+(i+1)+' 段 · 第 '+(++n)+' 处']);pos+=q.length}});
 $('#locator').innerHTML=found.length>1?field('原句有多处，请指定一处',sel('which',[['-1','请选择'],...found],k.chapter===h.id&&k.quote===q&&k.version===h.version?k.which??'-1':'-1')):''};
 const renderText=()=>{const h=chapter(f.elements.chapter.value);$('#original').innerHTML=h.text.split(/\n/).filter(x=>x.trim()).map((x,i)=>`<button type="button" class="pick" data-index="${i}">${i+1}　${esc(x)}</button>`).join('');
 $('#original').onclick=e=>{if(e.target.dataset.index!=null){f.elements.quote.value=h.text.split(/\n/).filter(x=>x.trim())[e.target.dataset.index].trim();locate();$('#original').parentElement.open=false}};locate()};
 extra();renderText();f.elements.type.onchange=extra;f.elements.chapter.onchange=renderText;f.elements.quote.oninput=locate;
}
Object.assign(actions,{kind:v=>{ui.kind=v;render()},newCard:()=>cardForm(),card:v=>cardForm(state.cards.find(k=>k.id===v)),viewSource:v=>{let k=state.cards.find(x=>x.id===v);let c=chapter(k.chapter);if(!c||k.version!==c.version)return actions.sourceHistory(v);readChapter(k.chapter);let p=$$('.para')[k.paragraph-1];if(p){p.classList.add('source');p.scrollIntoView({block:'center'})}},
 settingsExport:()=>{let arr=activeCards();if(!arr.length)throw Error('请先确认一张有出处的设定卡');download('设定集.md',cardMd(arr))}});
function cardMd(arr){return arr.map(k=>`## ${k.type} · ${k.name}\n\n${k.fact||''}\n\n${[k.alias?'称谓 '+k.alias+' · '+(k.speaker||'使用人未知'):'',k.manner,k.time,k.location,k.rel,k.thread,k.hint].filter(Boolean).join(' / ')}\n\n${chName(chapter(k.chapter))} · 引用时 ${k.atNumber} · 第 ${k.version} 稿 · 第 ${k.paragraph} 段\n\n> ${k.quote}`).join('\n\n')}
