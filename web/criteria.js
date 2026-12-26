// 仅比较与原句明确相符的记录，三处视图共用同一套口径。
function ruleComparison(r){
 const result=(label,color,text)=>({label,color,text});
 if(!validRule(r))return result('待核对','amber','这条规则尚未启用或已不在有效期内');
 if(!(r.minWords>0||r.maxGap>0))return result('人工核对','','请按原句核对条件');
 const end=today(), days=Math.min(366,Math.max(1,Number(r.lookback)||14));
 const from=[isoDay(1-days),r.from||''].sort().pop();
 const fits=p=>!r.phase||r.phase==='不限'||(r.phase==='入V前'?p.stage==='免费期':r.phase==='入V后'?p.stage==='入V后':r.phase===p.signed);
 const all=state.published.filter(p=>p.site===r.site&&p.date&&p.date<=end&&p.date>=(r.from||''));
 const entries=new Map(all.filter(p=>!p.missed&&fits(p)).map(p=>[p.chapterId||p.id,p]));
 const history=[...entries.values()].sort((a,b)=>a.date.localeCompare(b.date));
 const recent=history.filter(p=>p.date>=from),scope=r.phase&&r.phase!=='不限'?r.phase+' · ':'';
 const parts=[]; let lacks=false,hit=true;
 if(r.minWords>0){
  const grouped=new Map(), byDay=r.metric==='日合计';
  for(const p of recent){
    const k=byDay?p.date:p.id,w=p.words;
    const known=w!=null&&String(w).trim()!==''&&Number.isFinite(+w)&&+w>=0;
    grouped.set(k,!known||grouped.get(k)===null?null:(grouped.get(k)||0)+Number(w));
  }
  const values=[...grouped.values()].filter(w=>w!==null),missing=grouped.size-values.length,unit=byDay?'天':'次';
  const count=values.filter(w=>w>=r.minWords).length;
  if(!values.length||missing)lacks=true;
  if(count<values.length)hit=false;
  parts.push(from+' 至今，'+(byDay?'按日汇总':'按次统计')+'，'+(values.length?count+'/'+values.length+' '+unit+'达到 '+num(r.minWords)+' 字':'暂无已知有效字数')+(missing?'，另有 '+missing+' '+unit+'字数待补':''));
 }
 if(r.maxGap>0){
  const date=history.at(-1)?.date;
  if(!date){lacks=true;parts.push('尚无适用阶段的更新记录')}
  else{
    const diff=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
    const dates=[...new Set(history.map(p=>p.date))];
    let longest=diff(date,end);
    for(let i=1;i<dates.length;i++)if(dates[i]>=from)longest=Math.max(longest,diff(dates[i-1],dates[i]));
    if(longest>r.maxGap)hit=false;
    parts.push('最近一次距今 '+diff(date,end)+' 天，近 '+days+' 天记录的最长间隔 '+longest+' 天，参考值 '+r.maxGap+' 天');
  }
 }
 if(all.some(p=>!p.missed&&p.date>=from&&!fits(p)))parts.push('已排除其他阶段和阶段不明的记录');
 return result(lacks?'数据待补':hit?'已记数据符合计数条件':'已记数据有差异',lacks||!hit?'amber':'jade',scope+parts.join('；')+'。仅比较已登记数据，缺失日期、请假和活动资格仍需核对。');
}
