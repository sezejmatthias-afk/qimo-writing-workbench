function sample(){
 const strings=[
 ['溪桥','沈微在青蒲渡拾起一枚旧铜钱，钱眼里系着绛色丝线。\n渡口的船家指向北岸，那里只剩一座白墙小院。','沈微','沈微、船家','身世线'],
 ['夜访','顾衡到了松雨堂，将信递给师父陆宁。\n陆宁问他：“你可还记得初学剑法的那一夜？”','顾衡','顾衡、陆宁','师门线'],
 ['故人','沈微独自到了青蒲渡。\n十年前的上元夜，顾衡把兔灯递给沈微，叫了她一声“小满”。\n她忽然记起，旧铜钱当年也系在灯柄上。','沈微','沈微、顾衡','身世线'],
 ['归舟','沈微与顾衡在青蒲渡一起上船。\n她指了指铜钱，顾衡说：“那是师父陆宁的信物。”','沈微','沈微、顾衡','身世线']];
 const chapters=strings.map(([title,text,pov,cast,thread],i)=>({title,text,pov,cast,thread,id:'c'+i,source:'青蒲渡·示例.txt',number:'第'+(i+1)+'章',words:len(text),summary:text.split('\n')[0],version:1,status:i<2?'可发布':'整理中',modified:isoDay(i-4),segments:i===2?'1-1|沈微|沈微|当下|暮春|青蒲渡\n2-2|沈微|沈微、顾衡|回忆|十年前|\n3-3|沈微|沈微|当下|暮春|青蒲渡':''}));
 const card=(type,name,c,p,more={})=>({id:id(),type,name,chapter:'c'+c,atNumber:chapters[c].number,version:1,status:'已确认',paragraph:p,quote:chapters[c].text.split('\n')[p-1],voice:'叙述明示',...more});
 return {profile:{name:'青禾',title:'青蒲渡',target:1800,stage:'改文整合',site:'晋江文学城',pace:1,add:0},checklist:{'1-0':true},chapters,
 cards:[
 card('人物','沈微',2,2,{alias:'小满',speaker:'顾衡',occasion:'十年前的上元夜',fact:'顾衡在上元夜叫过她“小满”。'}),
 card('人物','顾衡',1,1,{fact:'曾到松雨堂递信。'}),card('人物','陆宁',1,1,{fact:'顾衡的师父。',left:'陆宁',right:'顾衡',rel:'师徒'}),
 card('地点','青蒲渡',0,1,{fact:'沈微拾起铜钱的渡口。'}),card('地点','松雨堂',1,1),
 card('事件','拾钱',0,1,{people:'沈微',location:'青蒲渡',time:'暮春清晨',order:'10',hint:'旧铜钱',thread:'身世线',step:'埋下'}),
 card('事件','夜访松雨堂',1,1,{people:'顾衡、陆宁',time:'当晚',order:'11',thread:'师门线',location:'松雨堂'}),
 card('事件','上元赠灯',2,2,{left:'顾衡',right:'沈微',rel:'旧识',people:'沈微、顾衡',time:'十年前的上元夜',order:'1',mode:'回忆',thread:'身世线',cp:'相识'}),
 card('故事线','灯柄上的铜钱',2,3,{hint:'旧铜钱',thread:'身世线',step:'推进',people:'沈微',order:'12'}),
 card('事件','同舟',3,1,{people:'顾衡、沈微',location:'青蒲渡',time:'次日',order:'13',thread:'身世线',left:'顾衡',right:'沈微',rel:'同行',cp:'并肩'}),
 card('事件','认出信物',3,2,{hint:'旧铜钱',thread:'身世线',step:'回收',people:'顾衡、沈微',order:'14',status:'草稿'})],
 days:{[today()]:{words:1120},[isoDay(-1)]:{words:950}},tasks:[{id:id(),title:'回看第 3 章的两处称谓',date:today()}]};
}
async function start(){
 state=prepare(await api('state'));render();
 if(!small&&typeof morning==='function')morning();
}
window.addEventListener('focus',async()=>{
 if(preview||busy||!state)return;
 try{const fresh=await api('state');if(preview||busy||fresh.rev===state.rev)return;
 if($('.dialog')||$('#view form')||$('main textarea')){notify('另一窗口有更新，请先保留当前输入，再刷新。');return}
 state=prepare(fresh);render()}catch{}
});
document.addEventListener('click',e=>{if(matchMedia('(max-width:910px)').matches&&document.body.classList.contains('collapse')&&!e.target.closest('[data-a="menu"]'))document.body.classList.remove('collapse')},true);
start().catch(e=>{$('#view').innerHTML=empty('CircleAlert','工作台未能启动',e.message,'请通过启动程序打开，不要直接双击网页文件。');console.error(e)});
