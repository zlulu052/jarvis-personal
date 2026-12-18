/* v5.8.0 • On-device checks. No network, notification permission, or AI calls. */
const JarvisChecks=(()=>{
 const names={health:'Jarvis Health',sleep:'Jarvis Sleep',workout:'Jarvis Workout',format:'导出设置'};
 const hours=3600000;
 const dayText=d=>d.slice(5).replace('-','/');
 function since(t,now){
  const h=(now-Date.parse(t))/hours;
  if(!Number.isFinite(h))return '尚无记录';
  if(h<1/60)return '刚刚';
  if(h<1)return Math.floor(h*60)+' 分钟前';
  if(h<24)return Math.floor(h)+' 小时前';
  return Math.floor(h/24)+' 天前';
 }
 function instruction(channel,q){
  const unit={steps:'count',active_kcal:'kcal 或 kJ',distance_km:'km、mi 或 m',heart_rate:'bpm 或 count/min',
   resting_hr:'bpm 或 count/min',hrv_ms:'ms',resp_rate:'count/min',energy:'kcal 或 kJ',distance:'km、mi 或 m',pulse:'bpm 或 count/min',
   sleep:'hr',segment:'hr'};
  if(q.code==='needSummary')return '先导入 Jarvis Health 日汇总，再导入睡眠明细。';
  if(q.code==='unit')return '检查导出单位，应为 '+(unit[q.field]||'该指标的标准单位')+'。再补传受影响日期。';
  if(q.code==='limit')return '缩短日期范围，分次上传。睡眠明细请选择完整日期。';
  if(q.code==='duplicate')return '同一批中存在冲突值，整批未写入。请统一数据来源，选择完整日期后重传。';
  if(q.code==='mixed')return '把日汇总放在 Jarvis Health，睡眠明细放在 Jarvis Sleep，分开上传。';
  if(q.code==='daily')return '打开「汇总数据」，将「时间分组」设为「天」，再补传对应日期。';
  if(['unclear','unknownStage','stageCode','missingStage'].includes(q.code))
   return '请核对「睡眠分析」里的时段和阶段名称。若再次出现，保留该日未汇总的睡眠 JSON 以便检查，勿反复上传。';
  if(q.code==='overlap')return '同一时段有不同睡眠阶段。请检查首选来源，避免重复导出多台设备的数据。';
  if(q.code==='invalidTime'||q.code==='offsetChange'||q.code==='endpoints'||q.code==='missingTime'||q.code==='invalidRange')
   return '核对记录的起止时间和时区，选择完整日期后再导出 JSON v2。';
  if(q.code==='empty')return '先在苹果「健康」确认有对应记录，再检查读取权限和导出日期。';
  if(channel==='sleep')return '只选「睡眠分析」，关闭「汇总数据」与「批量请求」，按完整日期补传。';
  if(channel==='workout')return '选择「锻炼」和 JSON v2，检查锻炼编号、时间和单位后补传。';
  if(channel==='health')return '检查对应指标及读取权限，按天汇总后补传相应日期。';
  return '确认导出的是 Health Auto Export 的 JSON v2 文件。';
 }
 const validDate=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
 function analyze({entries,days,view,now,localHour,cloud,enabled,threshold,hidden=[],snapshot={},local=[],error='',orphans=[]}){
  const today=days[0], notices=[], history=[], muted=new Set(hidden), seen=new Set();
  const lastGood={...(snapshot?.lastGood||{})}, byDay=new Map(), first={}, orphanSet=new Set(orphans);
  // Keep computing work independent of the number of missing days.
  let seenDetail=false;
  for(const e of entries){
   if(!e.healthImported||!e.eventDate)continue;
   const d=e.eventDate;
   const sleep=e.id==='apple-sleep:'+d, activity=e.id==='apple-activity:'+d;
   if(!sleep&&!activity)continue;
   if(e.structured?.sleepDetail){
    seenDetail=true;
    if(!first.detail||d<first.detail)first.detail=d;
   }
   for(const k of Object.keys(e.metrics||{}))if(Number.isFinite(e.metrics[k])&&(!first[k]||d<first[k]))first[k]=d;
   if(!days.includes(d))continue;
   if(!byDay.has(d))byDay.set(d,{});
   byDay.get(d)[sleep?'sleep':'activity']=e;
  }
  const add=(key,title,body,day='',rank=2,home=true)=>{
   if(seen.has(key))return;
   seen.add(key);notices.push({title,body,day,rank,home});
  };
  if(enabled&&error)add('pull','未能读取云端数据',error+' 当前显示本机记录。','',0);
  if(enabled&&cloud&&snapshot?.legacy)add('legacy','云端还没有同步检查','请确认原项目的 api 文件夹与网页一起更新到了 5.8.0。','',1);
  if(enabled&&!cloud&&snapshot?.version)add('login','读取密钥未保留','在本机设置中重新填写读取密钥并保存，即可继续从云端读取。','',1);
  const reports=enabled&&cloud&&Array.isArray(snapshot?.reports)?snapshot.reports:[];
  const recent=new Set(),affected=new Set();
  for(const r of [...reports,...local]){
   if(!r||!Object.hasOwn(names,r.channel)||!Array.isArray(r.issues)||!r.issues.length)continue;
   const isFile=local.includes(r);
   const prefix=isFile?'本地文件':names[r.channel];
   const visible=!validDate(r.at)||now-Date.parse(r.at)<7*24*hours;
   const key=prefix+':'+r.channel;
   if(!isFile&&visible)recent.add(r.channel);
   for(const q of r.issues){
    if(!q||!Object.hasOwn(JarvisHealthFormat.causes,q.code)||!Object.hasOwn(JarvisHealthFormat.fields,q.field))continue;
    const d=JarvisHealthFormat.dayOK(q.day)&&q.day<=today?q.day:'';
    if(d&&visible)affected.add(d);
    const count=Number.isSafeInteger(q.count)&&q.count>1?'（'+q.count+' 条）':'';
    const field=JarvisHealthFormat.fields[q.field],reason=JarvisHealthFormat.causes[q.code];
    const title=field+' · '+reason+count;
    const where=d?(count?'最近涉及 ':'')+dayText(d)+' · ':'';
    const status=r.held?(r.channel==='workout'?'有 '+r.held+' 条锻炼未写入。':'有 '+r.held+' 天的睡眠明细未覆盖原记录。'):r.imported?'已导入 '+r.imported+' 项，请核对以下问题。':'本次未写入。';
    add(key+q.code+q.field,title,where+prefix+' · '+status+instruction(r.channel,q),d,1,visible);
   }
  }
  if(enabled&&cloud&&threshold&&validDate(lastGood.health)&&now-Date.parse(lastGood.health)>=threshold*hours&&!recent.has('health'))
   add('late','健康汇总已超过 '+threshold+' 小时未更新','Jarvis Health 最近收到有效数据在 '+since(lastGood.health,now)+'。先查看自动化日志和网络，必要时手动上传，再回贾维斯同步。','',2);
  if(enabled&&cloud&&threshold&&validDate(lastGood.sleep)&&now-Date.parse(lastGood.sleep)>=Math.max(36,threshold)*hours&&!recent.has('sleep'))
   add('lateSleep','睡眠明细超过 36 小时未更新','若苹果「健康」已有新睡眠，检查 Jarvis Sleep 的活动日志并补传对应日期。','',3);
  const counts={}, metrics={apple_sleep_hours:'全天睡眠',steps:'步数',active_kcal:'活动热量'};
  const gaps=[],noDetail=[],noSummary=[],pending=[],diffs=[];
  // Only flag a recurring secondary metric after two complete days of gaps.
  // A single missing HRV sample, rest day, or unconfigured sensor is not an error.
  if(enabled&&cloud&&localHour>=12&&!recent.has('health')){
   const regular=['distance_km','heart_rate','resting_hr','hrv_ms','resp_rate'].filter(k=>{
    const has=d=>Number.isFinite(byDay.get(d)?.activity?.metrics?.[k]);
    return days.slice(1,3).every(d=>!has(d)&&byDay.get(d)?.activity&&
     !muted.has('apple-activity:'+d))&&days.slice(3,8).filter(has).length>=4;
   });
   if(regular.length)add('sensors',regular.map(k=>JarvisHealthFormat.fields[k]).join('、')+'连续两天无记录',
    'Jarvis Health · '+dayText(days[2])+' 和 '+dayText(days[1])+' 收到了其他活动指标。若苹果「健康」有这两天的数据，请检查指标勾选、读取权限和导出单位，再补传。',days[1],4);
  }
  const displayDays=ds=>ds.map(dayText).join('、');
  for(const [i,day] of days.entries()){
   const {sleep,activity}=byDay.get(day)||{};
   const paused=muted.has('apple-sleep:'+day),pausedActivity=muted.has('apple-activity:'+day);
   const combined={...sleep?.metrics,...activity?.metrics};
   const has=key=>Number.isFinite(combined[key]);
   const early=i===0||i===1&&localHour<12;
   const missing=Object.keys(metrics).filter(k=>!has(k)&&first[k]&&day>=first[k]&&!(k==='apple_sleep_hours'?paused:pausedActivity)).map(k=>metrics[k]);
   let check='',label='无记录',tone='blank';
   if(sleep||activity){tone='good';label='有记录'}
   if(missing.length&&!early){check='缺'+missing.join('、');gaps.push([day,missing])}
   if(orphanSet.has(day)&&!paused){check='缺日汇总';noSummary.push(day)}
   if(sleep&&!orphanSet.has(day)){
    const v=sleep.structured,split=view(v);
    if(split.status==='missing'){
     if((seenDetail&&day>=first.detail||lastGood.sleep&&day===today)&&v?.total>0){
      const age=now-Date.parse(sleep.healthReceipts?.apple_sleep_hours);
      if(i>0||age>=2*hours||localHour>=19){check='缺明细';noDetail.push(day)}
     }
    }else if(split.status!=='verified'){
     const delta=(v?.total-split.total)*60;
     const detail=Number.isFinite(delta)&&Math.abs(delta)>5.1?'睡眠明细'+(delta>0?'少 ':'多 ')+Math.round(Math.abs(delta))+' 分钟':'睡眠时段待核对';
     const task=delta>5.1||split.status==='invalid'?'Jarvis Sleep（关闭汇总）':delta< -5.1?'Jarvis Health（按天汇总）':'Jarvis Health 和 Jarvis Sleep';
     diffs.push({day,detail,task,why:split.issues.join('。')});check='待核对';
    }
   }
   if(i>0){
    for(const k of Object.keys(combined))if(has(k))counts[k]=(counts[k]||0)+1;
    const complete=Object.keys(metrics).every(has);
    if(complete){
     const ok=Object.keys(metrics).every(k=>healthMetricState(k==='apple_sleep_hours'?sleep:activity,k,today)==='settled');
     label=ok?'已结算':'待结算';tone=ok?'good':'pending';if(!ok&&!early)pending.push(day);
    }else if(sleep||activity){tone='pending';label='部分'}
    if(affected.has(day)&&!check)check='需检查';
    if(check){tone='warn';label=check.startsWith('缺')&&check.length>4?'缺项':check}
    history.push({day,label,tone,description:check||label});
   }
  }
  if(diffs.length){
   const x=diffs[0],more=diffs.length>1?' 另有 '+(diffs.length-1)+' 天待核对，可点日期查看。':'';
   add('diff',dayText(x.day)+' '+x.detail,x.why+'。先核对当天的 '+x.task+'，两边日期和来源应一致。'+more,x.day,2);
  }
  if(noSummary.length)add('summary','已收到明细，缺全天睡眠汇总',displayDays(noSummary)+' · 请用 Jarvis Health 按天补传睡眠分析，再点「立即同步」。',noSummary[0],2);
  if(noDetail.length)add('detail','全天睡眠缺少分段明细',displayDays(noDetail)+' · 用 Jarvis Sleep 补传睡眠分析，关闭「汇总数据」。只有全天汇总无法判断午睡。',noDetail[0],3);
  if(gaps.length){
   const labels=[...new Set(gaps.flatMap(g=>g[1]))];
   add('gaps','近期缺少'+labels.join('、'),gaps.map(([d,m])=>dayText(d)+' 缺'+m.join('、')).join('。')+'。先核对苹果「健康」，有记录时用 Jarvis Health 补传以上日期的日汇总。',gaps[0][0],4);
  }
  if(pending.length)add('pending','日汇总尚未跨日确认',displayDays(pending)+' · 可用 Jarvis Health 补传完整日汇总，确认后再计入趋势。',pending[0],5,false);
  if(enabled&&cloud&&snapshot?.version&&!lastGood.health&&!recent.has('health')&&!noSummary.length)
   add('setup','还没有收到健康日汇总','请检查 Jarvis Health 是否启用，选中睡眠分析、步数与活动热量，开启按天汇总并手动上传一次。','',3);
  if(enabled&&cloud&&lastGood.health&&!lastGood.sleep&&!seenDetail&&!recent.has('sleep'))
   add('detailSetup','尚未收到独立的睡眠明细','如需区分夜间和午睡，请用 Jarvis Sleep 单独导出睡眠分析，关闭汇总。','',6,false);
  notices.sort((a,b)=>Number(b.home)-Number(a.home)||a.rank-b.rank);
  return {notices,history,counts,lastGood,reports};
 }
 return {analyze,names,since,dayText};
})();

// Only a compact line is shown on the home screen. The settings disclosure is
// also the destination for that line; no modal is opened automatically.
const healthAudit={ready:false,enabled:false,threshold:6,snapshot:null,orphans:[],local:[],hidden:[],error:''};
function healthCheckRender(){
 const panel=$('#healthCheckBody'),banner=$('#healthAttention');
 if(!healthAudit.ready||!panel||!banner)return;
 const now=Date.now(),cloud=Boolean(healthAudit.enabled&&healthToken());
 const {notices,history,counts,lastGood,reports}=JarvisChecks.analyze({
  ...healthAudit,cloud,entries:state.entries,days:Array.from({length:8},(_,i)=>healthDayAgo(i)),
  view:healthSleepView,now,localHour:new Date(now).getHours()
 });
 const urgent=notices.filter(n=>n.home), esc=escapeHTML;
 const idle=!healthAudit.enabled&&!healthAudit.local.length;
 const warn=!idle&&urgent.length>0;
 banner.hidden=!warn;
 $('#healthSummaryStatus').hidden=warn;
 if(warn){
  $('#healthAttentionText').textContent=urgent[0].title;
  $('#healthAttentionMore').textContent=(urgent.length>1?'共 '+urgent.length+' 项':'查看')+' ›';
 }
 const status=$('#healthCheckCount');
 status.textContent=idle?'未开启':warn?urgent.length+' 项待处理':healthPullState==='loading'?'检查中':
  !history.some(h=>h.tone!=='blank')&&!lastGood.health&&!healthAudit.local.length?'等待数据':notices.length?'查看提示':'未发现异常';
 status.classList.toggle('has-issues',warn);
 const dateBtn=day=>day?'<button type="button" data-review-day="'+esc(day)+'" class="hc-link">查看当天 ›</button>':'';
 const lines=notices.map(n=>'<div class="hc-issue'+(n.home?'':' hc-note')+'"><strong>'+esc(n.title)+'</strong><p>'+esc(n.body)+'</p>'+dateBtn(n.day)+'</div>').join('');
 const dates=history.slice().reverse().map(h=>'<button class="hc-day hc-'+h.tone+'" type="button" data-review-day="'+h.day+'" aria-label="'+esc(h.day+' '+h.description)+'"><span>'+String(Number(h.day.slice(-2)))+'</span><i></i><small>'+esc(h.label)+'</small></button>').join('');
 const metricList={apple_sleep_hours:'睡眠',steps:'步数',active_kcal:'活动热量',distance_km:'距离',heart_rate:'心率',resting_hr:'静息心率',hrv_ms:'HRV',resp_rate:'呼吸频率'};
 const coverage=Object.entries(metricList).map(([k,label])=>'<div><span>'+label+'</span><b>'+(counts[k]||0)+'/7</b></div>').join('');
 const fmt=t=>!Number.isFinite(Date.parse(t))?'—':new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
 const channelRows=['health','sleep','workout'].map(k=>{
  const r=reports.find(x=>x.channel===k),good=lastGood[k];
  let msg=r?.issues?.length?'需检查':r?.imported?'写入 '+r.imported+' 项':r?'无新增':good?'已有数据':'暂无记录';
  const extra=r?.extra?' · 另有 '+r.extra+' 个支持范围外的指标未导入':'';
  const details=[good?'最近写入 '+fmt(good):'',r?.at&&r.at!==good?'最近请求 '+fmt(r.at):''].filter(Boolean).join(' · ')+extra;
  return '<div class="hc-run"><div><b>'+JarvisChecks.names[k]+'</b><span>'+esc(msg)+'</span></div>'+(details?'<small>'+esc(details)+'</small>':'')+'</div>';
 }).join('');
 const hint=idle?'在上方开启同步后，可在这里查看导入结果。':!cloud?'当前只检查本机数据。保存读取密钥后可查看云端上传情况。':
 '仅显示每类最近一次请求。补传请到 Health Auto Export 的对应自动化，完成后点上方「立即同步」。';
 const local=healthAudit.local.length?'<div class="hc-run"><div><b>本地导入</b><span>'+esc(fmt(healthAudit.local[0].at))+'</span></div><small>仅本机 · 可导入 '+healthAudit.local.reduce((t,r)=>t+r.imported,0)+' 项</small></div>':'';
 const html=(idle?'':lines)+'<p class="hc-help">'+esc(hint)+'</p>'+(cloud?channelRows:'')+local+
  '<div class="hc-head">过去 7 天<small>点日期查看 · 不含今天</small></div><div class="hc-calendar">'+dates+'</div>'+
  '<div class="hc-counts">'+coverage+'</div><p class="hc-help">统计本机有记录的天数。没有采集的指标不计为零值，休息日无需补锻炼。睡眠、步数和活动热量都收到跨日补传后显示已结算。</p>';
 if(panel.lastMarkup!==html){panel.innerHTML=html;panel.lastMarkup=html}
}
async function healthCheckSave(){
 await metaSet('health_audit_v1',{snapshot:healthAudit.snapshot,orphans:healthAudit.orphans,local:healthAudit.local});
}
async function healthCheckReset(clearLocal=true){
 healthAudit.snapshot=null;healthAudit.orphans=[];healthAudit.error='';
 if(clearLocal)healthAudit.local=[];
 healthLatestUpload=null;healthPullState='idle';
 await metaSet('health_last_upload',null);await metaSet('health_last_status','尚未同步');
 await healthCheckSave();healthCheckRender();
}
async function healthCheckInit(enabled){
 const saved=await metaGet('health_audit_v1',{}),limit=await metaGet('health_silence_hours',6);
 Object.assign(healthAudit,{enabled,ready:true,threshold:[0,3,6,12,24].includes(limit)?limit:6,
   hidden:await metaGet('health_hidden_ids',[]),snapshot:saved?.snapshot||null,orphans:saved?.orphans||[],local:saved?.local||[]});
 const panel=$('#healthChecks'),select=$('#healthDelay');
 select.value=String(healthAudit.threshold);
 select.onchange=async()=>{healthAudit.threshold=Number(select.value);healthCheckRender();await metaSet('health_silence_hours',healthAudit.threshold)};
 $('#healthAttention').onclick=()=>{
  navigate('settings');panel.open=true;
  requestAnimationFrame(()=>{panel.scrollIntoView({block:'start'});$('#healthCheckTitle').focus({preventScroll:true})});
 };
 $('#healthCheckBody').onclick=e=>{
  const d=e.target.closest('[data-review-day]')?.dataset.reviewDay;
  if(JarvisHealthFormat.dayOK(d)&&d<=localDay())healthOpenDetail(d);
 };
 panel.addEventListener('toggle',()=>{if(panel.open)healthCheckRender()});
 healthCheckRender();
}
