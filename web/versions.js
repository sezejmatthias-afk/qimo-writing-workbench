/* 按非空段落做只读对照。共同段落作为锚点，再突出各次改动。 */
(()=>{
'use strict';
const lines=text=>text.split(/\n/).filter(x=>x.trim());
function anchors(left,right){
 // 通过反向枚举重复段落的匹配位置获取顺序一致的最长子序列。
 const index=new Map();
 right.forEach((s,n)=>{if(!index.has(s))index.set(s,[]);index.get(s).push(n)});
 const tails=[],nodes=[];
 let budget=300000,limited=false;
 for(let i=0;i<left.length;i++){
  const at=index.get(left[i])||[];
  if(at.length>budget){limited=true;continue}
  budget-=at.length;
  for(let k=at.length-1;k>=0;k--){
   const j=at[k];let l=0,h=tails.length;
   while(l<h){let m=(l+h)>>1;if(tails[m]<j)l=m+1;else h=m}
   if(tails[l]===j)continue;
   tails[l]=j;nodes[l]={i,j,prev:l?nodes[l-1]:null};
  }
 }
 let matched=[],t=nodes.at(-1);
 while(t){matched.push([t.i,t.j]);t=t.prev}
 return {matched:matched.reverse(),limited};
}
function fragment(before,after){
 const a=Array.from(before),b=Array.from(after);let front=0,back=0;
 while(front<Math.min(a.length,b.length)&&a[front]===b[front])front++;
 while(front+back<Math.min(a.length,b.length)&&a[a.length-1-back]===b[b.length-1-back])back++;
 const fmt=chars=>esc(chars.slice(0,front).join(''))+'<mark>'+esc(chars.slice(front,chars.length-back).join(''))+'</mark>'+esc(chars.slice(chars.length-back).join(''));
 return [fmt(a),fmt(b)];
}
function delta(old,c){
 const left=lines(old.text),right=lines(c.text);
 const {matched,limited}=anchors(left,right);
 let a=0,b=0,parts=[];
 for(const [i,j] of [...matched,[left.length,right.length]]){
  let na=i-a,nb=j-b;
  if(na||nb){
   const oldBlock=left.slice(a,i).join('\n'),newBlock=right.slice(b,j).join('\n');
   let pair=na===1&&nb===1?fragment(oldBlock,newBlock):[esc(oldBlock),esc(newBlock)];
   const cell=(start,n,s,cls)=>`<div class="ver-half ${cls}"><small>${n?'第 '+(start+1)+(n>1?'–'+(start+n):'')+' 段':'—'}</small><p>${s||' '}</p></div>`;
   parts.push(`<div class="ver-pair">${cell(a,na,pair[0],'ver-before')}${cell(b,nb,pair[1],'ver-after')}</div>`)
  }
  a=i+1;b=j+1;
 }
 return {limited,parts,count:matched.length};
}
function occurrences(t,q){
 if(!q?.trim())return 0;
 const pos=t.indexOf(q);return pos<0?0:t.indexOf(q,pos+q.length)<0?1:2;
}
function openCompare(v,version){
 const c=chapter(v),prior=(c?.history||[]).slice().reverse();
 if(!prior.length)throw Error('还没有可比较的历史稿件');
 const old=prior.find(h=>h.version===Number(version))||prior[0],net=c.words-len(old.text);
 const changes=delta(old,c);
 const pending=state.cards.filter(k=>k.chapter===v&&k.version===old.version&&k.status!=='已确认');
 const links=pending.map(k=>{const n=occurrences(c.text,k.quote);return row(`<b>${esc(k.name)}</b>　${tag(n===1?'原句仍在':n?'多处匹配':'原句已变化',n===1?'jade':'amber')}<p>${esc(k.quote?.slice(0,125))}</p>`,btn('card','核对卡片','PencilLine','tiny',k.id))}).join('');
 const form=modal(chName(c)+' · 两稿对照',`<div class="ver-switch">${field('对照稿',sel('base',prior.map(h=>[h.version,'第 '+h.version+' 稿 · '+num(len(h.text))+' 字']),old.version))}<span>${ic('ArrowRight',20)}</span><div><small>当前版本</small><h3>第 ${c.version} 稿 · ${num(c.words)} 字</h3></div></div>
 <div class="flex mb">${tag('净变化 '+(net>0?'+':'')+num(net)+' 字',net>=0?'jade':'rose')}${tag(changes.parts.length+' 处变化')+tag(changes.count+' 段相同')}</div>
 ${links?`<details class="mb" open><summary>引用对照稿的待核设定 · ${pending.length}</summary><p class="small">即使字面未变，也请核对语境。确认后才会进入关系与时间线。</p>${links}</details>`:''}
 <p class="small mb">仅比较非空段落。按原文顺序展示变动范围，空白行差异不计入。${changes.limited?'大量重复段落已合并为区块，建议再核对原稿。':''}</p>
 <div class="ver-pair ver-caption"><b>对照稿 · 第 ${old.version} 稿</b><b>当前稿 · 第 ${c.version} 稿</b></div>
 ${changes.parts.join('')||notice('本次比较的非空段落完全相同。','jade')}`,null,'','xl',btn('read','回看当前稿','BookOpen','tiny',v));
 form.elements.base.onchange=()=>openCompare(v,form.elements.base.value);
}
actions.compareVersions=v=>openCompare(v);
actions.sourceHistory=v=>{
 const k=state.cards.find(x=>x.id===v);if(!k)throw Error('没有找到这条设定');
 const c=chapter(k.chapter),old=c?.history?.find(h=>h.version===k.version);
 if(!old){if(c)readChapter(c.id);notify('无法定位这份旧稿，请核对历史备份');return}
 const paras=lines(old.text);
 modal('引用时的原稿 · 第 '+old.version+' 稿',notice('当前已经是第 '+c.version+' 稿。这里显示建卡时的原句，重新确认请回到卡片。')+
 `<h3 class="mt">${esc(chName(old))} · ${esc(k.name)}</h3><blockquote>${esc(k.quote)}</blockquote>
 <div class="textbody">${paras.map((p,i)=>`<div class="para ${k.paragraph===i+1?'source':''}"><small>${i+1}</small><span>${esc(p)}</span></div>`).join('')}</div>`,null,'','xl',btn('card','核对卡片','PencilLine','soft tiny',v)+btn('compareVersionsAt','对照新稿','BookOpen','tiny',v));
 $('.para.source')?.scrollIntoView({block:'center'})
};
actions.compareVersionsAt=v=>{const k=state.cards.find(x=>x.id===v);openCompare(k.chapter,k.version)};
})();
