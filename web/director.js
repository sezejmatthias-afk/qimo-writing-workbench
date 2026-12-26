const profileFields=(p)=>grid(
 field('笔名',inp('name',p.name,'未定可不填','maxlength="32"')),
 field('作品暂名',inp('title',p.title,'可以以后再定','maxlength="60"')),
 field('频道与题材',inp('genre',p.genre)),field('储备估计',inp('estimate',p.estimate)),
 field('写作经验',inp('experience',p.experience)),field('当前重点',inp('focus',p.focus)),
 field('当前关卡',sel('stage',[['','暂未选择'],...stageNames],p.stage)),
 field('写作目标 · 字 / 日',inp('target',p.target,'可不设目标','type="number" min="1"')),
 field('计划日发 · 章',inp('pace',p.pace,'只计算计划，非实际发布','type="number" min="0" step="0.1"')),
 field('预计日增可发稿 · 章',inp('add',p.add,'可留空','type="number" min="0" step="0.1"')),
 field('目标平台',sel('site',[['','尚未选择'],...sites],p.site)),
 field('个人目标优先序',inp('priorities',p.priorities,'例如 题材适配、更新压力、收入')),
 field('公开发表情况',inp('public',p.public,'未说明')),field('已有授权与签约限制',inp('rights',p.rights,'未核实')),
 field('可接受的签约条件',inp('conditions',p.conditions,'例如 需先核对独家范围')),field('入V及签约情况说明',inp('contract',p.contract,'以实际平台记录为准')));
pages.profile=()=>pageHead('作者档案','只填写已经决定的内容。你的目标、计划和作品事实分开记录。')+panel('作者与作品',`<form id="profileForm">${profileFields(state.profile)}
 <div class="mb">候选平台<div class="flex">${sites.map(x=>check('candidates',x,state.profile.candidates.includes(x),x)).join('')}</div></div><button class="btn primary" type="submit">${ic('Check')}保存档案</button></form>`);
hooks.profile=()=>{$('#profileForm').onsubmit=async e=>{e.preventDefault();try{const d=new FormData(e.target),o=Object.fromEntries(d);o.candidates=d.getAll('candidates');await save(s=>Object.assign(s.profile,o),'作者档案已保存')}catch(e){showError(e)}}};
pages.settings=()=>pageHead('资料与备份','所有作品资料都保存在这台电脑上。')+`<div class="stack">
${panel('本地资料',row(`<h3>状态文件 · 第 ${state.rev??0} 版</h3><p>data / state.json　·　${state.chapters.length} 份稿件　·　${state.cards.length} 张设定卡</p>`,btn('exportState','导出副本','Download'))+
row('<h3>风险词与古风用词</h3><p>管理自查范围，关掉不适合本书的提醒。</p>',linkBtn('terms','管理词表'))+
row('<h3>数据与模型</h3><p>规则订阅默认关闭。检查时使用独立 Edge 配置，网站登录状态仅保存在本机。原稿不会随检查上传。</p>',linkBtn('go','导演对话','agent')))}
${panel('本机服务',row('<h3>栖墨 · 写作导演工作台</h3><p>关闭浏览器后本机服务可继续运行。停止以后，双击启动程序即可再次打开。</p>',btn('quitService','停止服务','Power','tiny')))}
${panel('版本恢复',notice('每次写入前保留旧状态，滚动保留最近 40 份。恢复前也会保存当前版本。请将重要导出文件另存到可靠位置。')+'<div id="backups" class="compactlist mt"></div>')}
</div>`;
hooks.settings=async()=>{const box=$('#backups');if(preview){box.textContent='示例不会读写正式备份。';return}
 try{let list=(await api('backups')).items.filter(x=>!x.name.includes('latest'));box.innerHTML=list.map(x=>row(`<b>${esc(x.time)}</b><br>${muted(x.name+' · '+Math.ceil(x.size/1024)+' KB')}`,btn('restore','恢复','RotateCcw','tiny',x.name))).join('')||muted('暂时没有历史备份。首次保存后会在这里显示。')}catch(e){showError(e)}};
Object.assign(actions,{
 quitService:()=>{if(preview)throw Error('请先退出示例');modal('停止本机服务？',notice('留意其他窗口中未保存的输入。停止后将无法继续查看或生成晨报。'),async()=>{await api('quit',{});closePop();document.body.innerHTML='<div class="empty"><h2>服务已停止</h2><p>可以关闭本页。下次双击「栖墨」重新启动。</p></div>';setTimeout(()=>window.close(),600)},'停止服务')},
 exportState:()=>download('栖墨_资料_'+today()+'.json',JSON.stringify(state,null,2),'application/json'),
 restore:v=>modal('恢复这个版本？',notice('恢复将替换当前全部资料。当前版本会先自动备份。')+`<p class="mt">${esc(v)}</p>`,async()=>{if(preview)throw Error('当前使用示例数据');state=prepare(await api('restore',{name:v,rev:state.rev}));closePop();render();notify('已恢复指定版本')},'确认恢复'),
 terms:()=>modal('自查词表',`<div class="spread mb">${muted('内置词仅为个人自查示例，不代表平台禁用词。')}${btn('term','新增词条','Plus','soft')}</div>${state.terms.map(t=>row(`<b>${esc(t.word)}</b>　${tag(t.type==='style'?'穿帮':'风险',t.type==='style'?'jade':'rose')}　${tag(t.enabled?'启用':'已停用')}<p>${esc(t.reason)}</p>`,iconbtn('term','编辑词条','PencilLine',t.id))).join('')}`,null,'','wide'),
 term:v=>{const t=state.terms.find(x=>x.id===v)||{};modal('自定义提醒',grid(field('字面匹配词',inp('word',t.word,'','required maxlength="100"')),field('词类',sel('type',[['style','古风穿帮'],['risk','内容风险']],t.type)))+
 field('提醒原因',inp('reason',t.reason,'只用于个人自查','required'))+grid(field('适用平台',sel('site',['通用',...sites],t.site)),field('例外短语',inp('exception',t.exception,'仅跳过此完整短语内的命中')))+check('enabled','启用此词条',t.enabled!==false),async o=>{o.enabled=!!o.enabled;o.word=o.word.trim();if(!o.word)throw Error('匹配词不能为空');await save(s=>{if(v)Object.assign(s.terms.find(t=>t.id===v),o);else s.terms.unshift({...o,id:id()})});actions.terms()})}
});
function scanUI(quick=false){
 const c=chapter(ui.scan);
 return `<div id="scan">${quick?'':grid(field('检查范围',sel('source',[['','自行粘贴'],...chapterOptions(true)],ui.scan)),field('参照平台',sel('site',[['','通用'],...sites],state.profile.site)))}
 ${field(quick?'段落自查':'待查正文',area('text',c?.text||'','粘贴要检查的段落。文字只用于本次检查，不会自动入库。',quick?4:9))}
 <div class="spread"><small id="counter">本地计数 ${num(len(c?.text))} 字</small>${btn('checkText','开始自查','Scan','primary')}</div><div id="findings" class="mt"></div></div>`
}
pages.check=()=>pageHead('合规自查','用词、重复句与称谓线索仅供复核，审核结果以平台为准。',btn('terms','管理词表','SlidersHorizontal'))+
 `<div class="cols">${panel('段落与章节',scanUI())}<div class="stack" id="checks"></div></div>`;
function scanHook(){
 const el=$('#scan textarea'),pick=$('#scan [name=source]'),site=$('#scan [name=site]');
 const update=()=>{$('#counter').textContent='本地计数 '+num(len(el.value))+' 字';$('#findings').innerHTML=''};
 if(pick)pick.onchange=()=>{ui.scan=pick.value;el.value=chapter(ui.scan)?.text||'';update()};
 el.oninput=update;
 if(site){const paint=()=>{const rules=site.value?requirements(site.value):[];
 $('#checks').innerHTML=panel('更新要求',rules.map(x=>row(esc(x.name),muted(x.result))).join('')||muted('还没有可以比对的已核要求。先选平台并录入有出处的规则。'),linkBtn('go','平台卡','platform'))+panel('投稿前再看一眼',['入V前后适用的字数口径是否一致','版权、独家与首发范围是否冲突','是否核对 AI 辅助使用与披露要求','断更计算是否考虑请假及平台日界','敏感内容是否结合语境和适用法规复核'].map(t=>check('todo',t)).join('')+'<p class="small mt">勾选仅在当前检查中有效，不作法律判断。</p>')};site.onchange=()=>{paint();update()};paint()}
}
hooks.check=scanHook;
actions.checkText=async()=>{
 const el=$('#scan textarea'),text=el.value;if(!text.trim())throw Error('请先粘贴原文或选择一章');
 const site=$('#scan [name=site]')?.value||state.profile.site,terms=state.terms.filter(t=>t.enabled&&(!t.site||t.site==='通用'||t.site===site));
 const r=await api('check',{text,terms,excludeId:ui.scan||'',chapters:state.chapters.map(c=>({id:c.id,number:chName(c),text:c.text}))});
 if(!el.isConnected||text!==el.value)return;
 const alias=activeCards().filter(k=>k.alias&&text.includes(k.alias));const hits=r.hits.filter(h=>{
 const t=terms.find(x=>x.word===h.word&&x.type===h.type);if(!t?.exception||!t.exception.includes(h.word))return true;
 const p=[...text].slice(0,h.start).join('').length;let i=text.indexOf(t.exception,Math.max(0,p-t.exception.length));while(i!==-1&&i<=p){if(p+h.word.length<=i+t.exception.length)return false;i=text.indexOf(t.exception,i+1)}return true});
 $('#findings').innerHTML=notice('共 '+num(r.words)+' 字，'+(hits.length?hits.length+' 处待看':'本次词表及长重复句未命中')+(r.hits.length>=300?'，已达到 300 条返回上限':'')+'。仅供自查。','jade')+
 hits.map((h,i)=>row(`${tag(({risk:'内容风险',style:'古风穿帮',repeat:'重复句'})[h.type],h.type==='style'?'jade':'rose')}　<b>${esc(h.word)}</b><p>${esc(h.reason)}</p><small>${esc(h.context)}</small>`,linkBtn('locate','定位',h.start+'-'+h.end))).join('')+`<h3 class="mt">称谓核对</h3>`+
 (alias.map(k=>row(esc((k.speaker||'原文')+' → '+k.name+' · '+k.alias)+`<p>${esc(k.occasion||'没有限定使用范围')}</p>`,linkBtn('card','依据',k.id))).join('')||muted('没有匹配的已确认称谓。说话人不明确时请对照原文。'))
};
actions.locate=v=>{const t=$('#scan textarea');let [a,b]=v.split('-').map(Number),s=[...t.value];t.focus();t.setSelectionRange(s.slice(0,a).join('').length,s.slice(0,b).join('').length);t.scrollTop=t.scrollHeight*a/Math.max(s.length,1)-45};
pages.quick=()=>`<div class="stack"><div class="spread"><h2>栖墨 · 速查</h2>${btn('progress','记进度','PenLine','tiny')}</div>${notice(logFor(today()).words==null?'今天还没有记录净增字数':'今日新增 '+logFor(today()).words+' 字','jade')}
 ${panel('人物与规则',inp('q','','输入姓名、称谓或规则关键词')+'<div id="peek"></div>')}
 ${panel('',scanUI(true))}
 ${panel('卡壳求助',muted('准备原句与卡点，交给 Agent 讨论 2–3 个方向。')+'<div class="mt">'+btn('brainstorm','准备诊断包','MessagesSquare','soft')+'</div>')}
 ${small?btn('go','返回速查','ArrowLeft','','quick'):btn('go','回到今日','House','','home')}</div>`;
actions.brainstorm=()=>{ui.extract='';ui.purpose='卡壳求助';go('agent')};
hooks.quick=()=>{scanHook();$('input[name=q]').oninput=e=>{const q=e.target.value.trim();
 $('#peek').innerHTML=q?[...activeCards().filter(k=>k.type==='人物'&&(k.name+(k.alias||'')+(k.speaker||'')).includes(q)).map(k=>row(esc(k.name)+'<p>'+esc([k.alias,k.fact,k.manner].filter(Boolean).join(' · '))+'</p>',linkBtn('viewSource','原句',k.id))),...state.rules.filter(x=>validRule(x)&&(x.site+x.name+x.summary).includes(q)).map(k=>row(esc(k.site+' · '+k.name)+'<p>'+esc(k.summary)+'</p>',linkBtn('rule','原文',k.id)))].slice(0,18).join('')||muted('暂无已确认记录'):''}};
