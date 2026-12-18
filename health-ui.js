/* Jarvis 5.4: opt-in Apple Health bridge, using existing IndexedDB entries. */
let healthBusy=false,healthLastCheck=0;
const HEALTH_TOKEN_KEY='jarvis.health.readToken';
const healthRound=v=>Math.round(v*100)/100;
const healthMetricLabels={steps:'步数',active_kcal:'活动热量 (kcal)',distance_km:'步行跑步距离 (km)',heart_rate:'平均心率 (bpm)',resting_hr:'静息心率 (bpm)',hrv_ms:'HRV (ms)',resp_rate:'呼吸频率 (次/分)'};
// A receipt confirms only a later upload, not that Apple Health will never revise the day.
function healthReceiptState(day,receipt,today=localDay()){
 if(day===today)return 'live';
 if(!day||day>today||typeof receipt!=='string'||!Number.isFinite(Date.parse(receipt)))return 'pending';
 return dateKey(receipt)>day?'settled':'pending';
}
function healthMetricState(e,key,today=localDay()){
 if(!e?.healthImported)return 'manual';
 return healthReceiptState(e.eventDate,e.healthReceipts?.[key],today);
}
function healthMetricEligible(e,key){return !e.healthImported||healthMetricState(e,key)==='settled';}
function healthEntryCoverage(e){if(!e.healthImported)return null;return Object.fromEntries(Object.keys(e.metrics||{}).map(k=>[k,healthMetricState(e,k)]));}
function healthDaySettlement(day){const {sleep,activity}=healthDayData(day);const core=[['睡眠',sleep,'apple_sleep_hours'],['步数',activity,'steps'],['活动热量',activity,'active_kcal']];const missing=core.filter(([,e,k])=>e?.metrics?.[k]==null).map(([l])=>l);const pending=core.filter(([,e,k])=>e?.metrics?.[k]!=null&&healthMetricState(e,k)!=='settled').map(([l])=>l);return {state:day===localDay()?'live':missing.length||pending.length?'pending':'settled',missing,pending};}
function healthSettlementText(day){const x=healthDaySettlement(day);return x.state==='live'?'今日 · 持续更新（非全天最终值）':x.state==='settled'?'已结算 · 三项核心指标均收到跨日补传，仍可修正':'待结算 · '+[x.missing.length?'缺少 '+x.missing.join('、'):'',x.pending.length?'待跨日补传 '+x.pending.join('、'):''].filter(Boolean).join('；');}
const healthToken=()=>sessionStorage.getItem(HEALTH_TOKEN_KEY)||localStorage.getItem(HEALTH_TOKEN_KEY)||'';
const healthLocalEntry=(id,day)=>state.entries.find(e=>e.id===id&&e.healthImported===true);
function healthEntry(id,day,title,text,metrics,tags,kind,extra){const old=healthLocalEntry(id,day);if(state.entries.some(e=>e.id===id&&!e.healthImported))return null;return {...(old||buildEntry(text,{},'note',tags)),id,healthImported:true,eventDate:day,createdAt:old?.createdAt||entryDateTime(day),title,text,metrics,metricMeta:Object.fromEntries(Object.keys(metrics).map(k=>[k,{source:'apple_health',reason:'Apple 健康导出数据（设备估算）'}])),structured:{kind,day,...extra},tagIds:old?.tagIds||tags};}
function healthShowStatus(s){const e=$('#healthSyncStatus');if(e)e.textContent=s;const d=$('#healthSummaryStatus');if(d)d.textContent=s;}
let healthPullState='idle',healthLatestUpload=null;
function healthDayData(day){return {sleep:healthLocalEntry('apple-sleep:'+day,day),activity:healthLocalEntry('apple-activity:'+day,day),workouts:state.entries.filter(e=>e.healthImported&&e.structured?.kind==='health_workout'&&e.eventDate===day)}}
function healthFmtHours(n){if(n==null||!Number.isFinite(Number(n)))return '—';const mins=Math.round(n*60);return `${Math.floor(mins/60)}小时${mins%60}分`}
function healthRender(){const box=$('#healthTodayValues');if(!box)return;const day=localDay(),{sleep,activity,workouts}=healthDayData(day),v=activity?.metrics||{},total=workouts.reduce((a,e)=>a+(e.metrics.apple_workout_minutes||0),0);const vals=[['睡眠总量',sleep?healthFmtHours(sleep.metrics.apple_sleep_hours):'—'],['步数',v.steps==null?'—':Math.round(v.steps).toLocaleString('zh-CN')],['活动热量',v.active_kcal==null?'—':`${Math.round(v.active_kcal)} kcal`],['已记录运动',workouts.length?`${Math.round(total)} 分钟`:'—']];box.innerHTML=vals.map(([k,x])=>`<button type="button" class="health-tile" aria-label="查看${k}详情"><small>${k}</small><b>${escapeHTML(x)}</b><span aria-hidden="true">›</span></button>`).join('');box.querySelectorAll('button').forEach(b=>b.onclick=()=>healthOpenDetail(day));healthRenderHint();healthCheckRender();if(!$('#healthDetailModal').classList.contains('hidden'))healthRenderDetail();}
// Sleep UI 5.7.5. Re-read session summaries already in IndexedDB, including when
// the daily comparison failed. Only the strict result may enter saved metrics.
function healthSleepView(v){
 const detail=v?.sleepDetail;
 if(!detail)return {status:'missing',issues:['等待睡眠明细']};
 const invalid=reason=>({status:'invalid',issues:[reason]});
 const ss=detail.sessions;
 if(detail.detailVersion!==1||!Array.isArray(ss)||!ss.length||ss.length>48)
  return invalid('明细中没有可核验的起止时段');
 const wall=x=>{
  if(typeof x!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(x))return NaN;
  const t=Date.parse(x+'Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,19)===x?t:NaN;
 };
 const summaryWall=x=>typeof x==='string'&&/^[0-9 T:.-]+(?: ?[+-]\d\d:?\d\d|Z)$/.test(x)?wall(x.slice(0,19).replace(' ','T')):NaN;
 if(ss.some(s=>!s||!['night','nap','other'].includes(s.class)||s.mixed||
     !Number.isFinite(s.total)||s.total<=0||s.total>24||
     !Number.isFinite(wall(s.start))||!Number.isFinite(wall(s.end))||
     wall(s.end)<=wall(s.start)||s.total*3600000>wall(s.end)-wall(s.start)+1500||
     (v.day&&s.end.slice(0,10)!==v.day)))
  return invalid('有时段的日期、时区或时长异常，暂不计算');
 const sessions=ss.slice().sort((a,b)=>wall(a.start)-wall(b.start));
 if(sessions.some((s,i)=>i>0&&s.start<sessions[i-1].end))return invalid('睡眠时段重叠，暂不合计');
 const byClass=k=>sessions.filter(s=>s.class===k);
 const sum=list=>list.reduce((a,s)=>a+s.total,0);
 const naps=byClass('nap'),nights=byClass('night'),other=byClass('other');
 if(nights.length>1||naps.some(s=>s.start.slice(0,10)!==s.end.slice(0,10)||s.start.slice(11,16)<'10:00'||s.end.slice(11,16)>'20:00'||s.total>3))
  return invalid('时段分类异常，暂不计算');
 const total=sum(sessions);
 if(total>24.01)return invalid('分段合计超过一天，暂不计算');
 const verified=JarvisHealthFormat.verifiedSplit(v,detail);
 const issues=[];
 if(!Number.isFinite(detail.total)||Math.abs(detail.total-total)>0.01)issues.push('分段小计与时段之和不符');
 if(Number.isFinite(v.total)){
  const diff=total-v.total;
  if(Math.abs(diff)>0.085||Math.abs(detail.total-v.total)>0.085)issues.push('分段合计 '+healthFmtHours(total)+'，比全天汇总'+(diff>0?'多':'少')+Math.round(Math.abs(diff)*60)+'分钟');
 }else issues.push('缺少全天总量');
 const compare=(label,session,summary)=>{
  const end=summaryWall(summary);
  if(!Number.isFinite(end)){issues.push('汇总缺少有效的'+label+'时间');return}
  const delta=wall(session)-end;
  if(Math.abs(delta)>300000)issues.push(label+'时间相差'+Math.round(Math.abs(delta)/60000)+'分钟（明细 '+session.slice(11,16)+'，汇总 '+summary.slice(11,16)+'）');
 };
 compare('开始',sessions[0].start,v.start);
 compare('结束',sessions.at(-1).end,v.end);
 if(!verified&&!issues.length)issues.push('明细与汇总的时长或时间格式有差异');
 return {status:verified?'verified':'pending',issues,sessions,main:nights[0],naps,nap:sum(naps),other,total,verified};
}
function healthNapLabel(d){
 if(!d.naps?.length)return d.status==='verified'&&!d.other?.length?'无记录':'未识别';
 return d.nap*60<0.5?'不足1分钟':Math.round(d.nap*60)+'分钟';
}
function healthRenderHint(){
 const el=$('#healthSleepHint');if(!el)return;
 const {sleep}=healthDayData(localDay());
 const prefix=healthPullState==='loading'?'同步中… ':'';
 if(!sleep){el.textContent=prefix+'今日睡眠尚未收到。';return}
 const d=healthSleepView(sleep.structured);
 if(!d.sessions){el.textContent=prefix+(d.status==='missing'?'已收到全天总量，等待睡眠明细。':d.issues[0]);return}
 const parts=['夜间 '+(d.main?healthFmtHours(d.main.total):'未识别'),'午睡 '+healthNapLabel(d)];
 if(d.status==='pending'&&(!healthAudit.ready||!healthAudit.enabled))parts.push('明细待核对');
 else if(d.other.length)parts.push('另有时段待确认');
 el.textContent=prefix+parts.join(' · ');
}
function healthOpenDetail(day=localDay()){$('#healthDetailDay').max=localDay();$('#healthDetailDay').value=day;healthRenderDetail();openModal('healthDetailModal')}
function healthSleepBreakdown(v){
 const d=healthSleepView(v);
 if(d.status==='missing')return '<p class="muted-copy">仅有全天汇总。缺少分段明细。请用 Jarvis Sleep 补传当天睡眠分析，关闭汇总。</p>';
 if(d.status==='invalid')return '<p class="muted-copy">'+escapeHTML(d.issues[0])+'。保留全天汇总。</p>';
 const pending=d.status==='pending';
 const time=s=>s.slice(11,16);
 const range=s=>(s.start.slice(0,10)===s.end.slice(0,10)?'':s.start.slice(5,10)+' ')+time(s.start)+' – '+time(s.end);
 const kind={night:'夜间睡眠',nap:'白天午睡',other:'待确认时段'};
 const tile=(label,value,note)=>'<div><small>'+label+'</small><b>'+value+'</b>'+(note?'<small style="margin:6px 0 0">'+note+'</small>':'')+'</div>';
 const night=tile('夜间睡眠',d.main?healthFmtHours(d.main.total):'未识别',d.main?range(d.main):'');
 const nap=tile(!d.naps.length?'白天午睡':pending?'白天午睡（待核对）':'白天午睡（已识别）',healthNapLabel(d),
    d.naps.length===1?range(d.naps[0]):d.naps.length>1?'共 '+d.naps.length+' 次':'');
 const sessions=d.sessions.map(s=>'<div class="health-detail-row"><span>'+kind[s.class]+'<br>'+range(s)+'</span><strong>'+healthFmtHours(s.total)+'</strong></div>').join('');
 const stages=d.main?.stages;
 const nightStages=stages&&!d.main.conflict&&[stages.core,stages.deep,stages.rem].some(x=>x>0)?
  '<div class="health-detail-row"><span>夜间核心 / 深睡 / REM</span><strong>'+[stages.core,stages.deep,stages.rem].map(t=>Number.isFinite(t)&&t>0?healthFmtHours(t):'—').join(' / ')+'</strong></div>':'';
 const notes=[];
 const held=[...(healthAudit.snapshot?.reports||[]),...healthAudit.local].some(r=>r.channel==='sleep'&&r.held&&r.issues?.some(q=>q.day===v.day));
 if(held)notes.push('最近一次明细有异常，当前时长沿用上次导入的记录。');
 if(pending)notes.push('分段待核对，暂不计入夜间和午睡趋势。'+d.issues.map(t=>escapeHTML(t)+'。').join(''));
 if(!d.naps.length&&(pending||d.other.length))notes.push(d.other.length?'下方有待确认时段。':'明细中未找到独立的白天睡眠时段。');
 else if(d.other.length)notes.push('另有 '+d.other.length+' 段未分类，未计入午睡。');
 if(pending){
  const diff=v.total-d.total;
  notes.push(diff>0.085?'请核对 Jarvis Sleep 的当日明细（关闭汇总）。':diff< -0.085?'请核对 Jarvis Health 的当日日汇总。':'请核对两条自动化的日期和数据来源。');
 }
 return '<div class="health-split-grid">'+night+nap+'</div>'+
  (notes.length?'<p class="muted-copy" style="margin:8px 0;line-height:1.6">'+notes.join(' ')+'</p>':'')+
  '<details class="health-split-sessions"'+(d.other.length&&!d.naps.length?' open':'')+'><summary>查看各次睡眠（'+d.sessions.length+'段）</summary>'+
  sessions+nightStages+'<p class="muted-copy">按导出的当地时间分组。时长只合计实际睡眠，可能短于起止时间跨度。请勿与全天总量相加。</p></details>';
}
function healthRenderDetail(){const day=$('#healthDetailDay').value;if(!JarvisHealthFormat.dayOK(day))return;const {sleep,activity,workouts}=healthDayData(day),v=sleep?.structured||{},m=activity?.metrics||{};const val=(n,unit='')=>n==null?'—':`${escapeHTML(n)}${unit}`;const row=(name,value)=>`<div class="health-detail-row"><span>${name}</span><strong>${value}</strong></div>`;const stage=[['全天核心睡眠','core'],['全天深睡','deep'],['全天 REM','rem'],['全天清醒','awake']];const manual=state.entries.some(e=>e.eventDate===day&&['sleep','nap'].includes(e.structured?.kind)&&!e.healthImported);$('#healthNextDay').disabled=day>=localDay();$('#healthDetailContent').innerHTML=`<p class="muted-copy">${escapeHTML(healthSettlementText(day))}</p><section class="health-detail-section"><h3>全天睡眠</h3>${sleep?`<div class="health-detail-big">${healthFmtHours(sleep.metrics.apple_sleep_hours)}</div>${healthSleepBreakdown(v)}<details class="health-split-sessions"><summary>全天睡眠阶段与导出时段</summary>${row('导出时段开始',escapeHTML(v.start||'未提供'))}${row('导出时段结束',escapeHTML(v.end||'未提供'))}${stage.map(([l,k])=>row(l,v[k]==null?'未提供':healthFmtHours(v[k]))).join('')}${row('未细分阶段睡眠',v.asleep==null?'未提供':healthFmtHours(v.asleep))}<p class="muted-copy">全天总量可能包含午睡。未细分阶段仅代表缺少分期，不能据此判断午睡时长。</p></details><button type="button" class="text-btn" id="healthOpenSleepRecord">查看原始导入记录</button>`:'<p class="muted-copy">当天暂无 Apple 健康睡眠数据；不代表没有睡眠。</p>'}${manual?'<p class="muted-copy">当天另有手动睡眠或午睡记录，请勿与自动睡眠总量相加。</p>':''}</section><section class="health-detail-section"><h3>日常活动与身体指标</h3>${[['步数','steps',' 步'],['活动热量','active_kcal',' kcal'],['步行跑步距离','distance_km',' km'],['平均心率','heart_rate',' bpm'],['静息心率','resting_hr',' bpm'],['心率变异性 HRV','hrv_ms',' ms'],['呼吸频率','resp_rate',' 次/分']].map(([l,k,u])=>row(l,val(m[k],u))).join('')}</section><section class="health-detail-section"><h3>独立锻炼</h3>${workouts.length?workouts.map((e,i)=>`<button type="button" class="health-detail-workout" data-health-workout="${i}"><strong>${escapeHTML(e.structured.name||'运动')}</strong><small>${val(e.metrics.apple_workout_minutes,' 分钟')} · ${val(e.structured.kcal,' kcal')}</small></button>`).join(''):'<p class="muted-copy">当天暂无导入的独立锻炼记录。</p>'}<p class="muted-copy">独立运动消耗可能已包含在全天活动热量中，不重复相加。</p></section>`;$('#healthOpenSleepRecord')?.addEventListener('click',()=>{closeModal('healthDetailModal');openRecordDetail(sleep.id)});document.querySelectorAll('[data-health-workout]').forEach(b=>b.onclick=()=>{closeModal('healthDetailModal');openRecordDetail(workouts[Number(b.dataset.healthWorkout)].id)});}
function healthShiftDay(n){const day=$('#healthDetailDay').value;if(!JarvisHealthFormat.dayOK(day))return;const d=new Date(day+'T12:00:00');d.setDate(d.getDate()+n);const next=dateKey(d);if(next>localDay())return;$('#healthDetailDay').value=next;healthRenderDetail()}
async function healthApply(rows){const hidden=new Set(await metaGet('health_hidden_ids',[]));const daily=new Map(),dailyReceipts=new Map(),sleepDetails=new Map(),out=[];const receipt=r=>typeof r.receivedAt==='string'&&Number.isFinite(Date.parse(r.receivedAt))?r.receivedAt:null;const putReceipt=(e,key,r)=>{if(e)e.healthReceipts={...(e.healthReceipts||{}),[key]:receipt(r)};return e};for(const r of rows){if(!r||!JarvisHealthFormat.dayOK(r.day)||typeof r.id!=='string'||!r.value)continue;const v=r.value,day=r.day;if(r.kind==='metric'){if(!Object.hasOwn(healthMetricLabels,v.field)||typeof v.val!=='number'||!Number.isFinite(v.val))continue;const id='apple-activity:'+day;if(!daily.has(day))daily.set(day,{...(healthLocalEntry(id,day)?.metrics||{})});daily.get(day)[v.field]=v.val;if(!dailyReceipts.has(day))dailyReceipts.set(day,{...(healthLocalEntry(id,day)?.healthReceipts||{})});dailyReceipts.get(day)[v.field]=receipt(r);continue}
 if(r.kind==='sleep'){if(r.id==='sleep-detail:'+day&&v.detailVersion===1){sleepDetails.set(day,{value:v,receipt:receipt(r)});continue}if(r.id!=='sleep:'+day)continue;if(typeof v.total!=='number'||v.total<0||v.total>24)continue;const id='apple-sleep:'+day,manual=state.entries.some(e=>e.eventDate===day&&e.structured?.kind==='sleep');const details=[`【Apple 健康 · 睡眠汇总】${day} · 总睡眠 ${v.total} 小时（可能含午睡）`,v.start&&v.end?`导出时段：${v.start} → ${v.end}`:'',...Object.entries({core:'核心睡眠',deep:'深睡',rem:'REM',awake:'清醒'}).filter(([k])=>typeof v[k]==='number').map(([k,l])=>`${l} ${v[k]} 小时`),manual?'另有手动夜间记录，两者不可相加。':''].filter(Boolean).join('；');out.push(putReceipt(healthEntry(id,day,'Apple 健康 · 睡眠',details,{apple_sleep_hours:v.total},['sleep','health'],'health_sleep',{...v,sleepDetail:healthLocalEntry(id,day)?.structured?.sleepDetail||null,sleepDetailReceipt:healthLocalEntry(id,day)?.structured?.sleepDetailReceipt||null}),'apple_sleep_hours',r));continue}
 if(r.kind==='workout'&&/^workout:[a-zA-Z0-9_-]{1,128}$/.test(r.id)&&typeof v.minutes==='number'&&Number.isFinite(v.minutes)&&v.minutes>0){const id='apple-'+r.id;const text=`【Apple 健康 · 运动】${v.name} · ${v.minutes} 分钟${v.kcal==null?'':` · 活动热量 ${v.kcal} kcal`}${v.distance==null?'':` · ${v.distance} km`}${v.hr==null?'':` · 平均心率 ${v.hr} bpm`}；${v.start} → ${v.end}。运动热量已可能包含于全天活动热量，不可相加。`;const e=healthEntry(id,day,'Apple 健康 · '+v.name,text,{apple_workout_minutes:v.minutes,...(v.kcal==null?{}:{apple_workout_kcal:v.kcal})},['fitness','health'],'health_workout',{...v});out.push(putReceipt(putReceipt(e,'apple_workout_minutes',r),'apple_workout_kcal',r));}}
 for(const [day,metrics] of daily){const e=healthEntry('apple-activity:'+day,day,'Apple 健康 · 每日活动','【Apple 健康 · 日汇总】'+Object.entries(metrics).filter(([k])=>healthMetricLabels[k]).map(([k,v])=>`${healthMetricLabels[k]} ${v}`).join('；')+'。活动热量不与运动热量相加；缺失项不代表零。',metrics,['health','fitness'],'health_activity',{});if(e)e.healthReceipts=dailyReceipts.get(day);out.push(e);}
 // Merge detail into the existing daily record, never create a second sleep total.
 for(const [day,d] of sleepDetails){let e=out.find(x=>x?.id==='apple-sleep:'+day);if(!e){const old=healthLocalEntry('apple-sleep:'+day,day);if(!old)continue;e={...old,structured:{...old.structured},metrics:{...old.metrics},metricMeta:{...old.metricMeta},healthReceipts:{...old.healthReceipts}};out.push(e)}e.structured.sleepDetail=d.value;e.structured.sleepDetailReceipt=d.receipt;}
 for(const e of out){if(e?.structured?.kind!=='health_sleep')continue;const v=e.structured,d=healthSleepView(v).verified;e.text=e.text.split('；【分段识别】')[0];for(const k of ['apple_night_sleep_hours','apple_nap_hours']){delete e.metrics[k];delete e.metricMeta[k];delete e.healthReceipts[k];}if(d){const a=e.healthReceipts.apple_sleep_hours,b=v.sleepDetailReceipt,receipt=a&&b?(Date.parse(a)<Date.parse(b)?a:b):null;if(d.main){e.metrics.apple_night_sleep_hours=d.night;e.metricMeta.apple_night_sleep_hours={source:'apple_health',reason:'按睡眠分段识别的主夜间睡眠'};e.healthReceipts.apple_night_sleep_hours=receipt;}if(d.other===0){e.metrics.apple_nap_hours=d.nap;e.metricMeta.apple_nap_hours={source:'apple_health',reason:'按分段识别的白天午睡；0仅指未记录到午睡'};e.healthReceipts.apple_nap_hours=receipt;}e.text+='；【分段识别】主夜间睡眠 '+(d.main?healthFmtHours(d.night):'未识别')+'，白天午睡 '+healthFmtHours(d.nap)+'，其他/待确认 '+healthFmtHours(d.other)+'。分段与日汇总基本一致；分类为时间规则估算，勿与全天或手动午睡叠加。'+(d.main?'夜间记录首末：'+d.main.start+' 至 '+d.main.end+'。':'');}}
 let changed=0;for(const e of out){if(!e||hidden.has(e.id))continue;const old=healthLocalEntry(e.id,e.eventDate);if(old&&JSON.stringify(old.metrics)===JSON.stringify(e.metrics)&&old.text===e.text&&JSON.stringify(old.healthReceipts||{})===JSON.stringify(e.healthReceipts||{})&&JSON.stringify(old.structured)===JSON.stringify(e.structured))continue;await saveEntry(e);changed++;}renderAll();healthRender();return changed;}
function healthDayAgo(days){const d=new Date();d.setDate(d.getDate()-days);return dateKey(d)}
async function healthPull(days=14,quiet=false){
 if(healthBusy||!healthToken()||!await metaGet('health_enabled',false)||healthBusy)return;
 healthBusy=true;healthLastCheck=Date.now();healthPullState='loading';healthRenderHint();
 if(!quiet)healthShowStatus('正在读取健康数据…');
 try{
  let after='',rows=[],lastUpload=null,snapshot=null;
  const from=healthDayAgo(days),to=localDay();
  for(let i=0;i<100;i++){
   const q=new URLSearchParams({from,to,after});
   const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),40000);
   let data;
   try{
    const res=await fetch('/api/health-sync?'+q,{headers:{Authorization:'Bearer '+healthToken()},cache:'no-store',signal:abort.signal});
    if(!res.ok)throw Error(res.status===401?'读取密钥未通过验证，请检查贾维斯中保存的读取密钥。':
     res.status===503?'云端服务尚未配置，请检查部署。':'云端读取失败（HTTP '+res.status+'），请稍后重试。');
    data=await res.json();
   }finally{clearTimeout(timer)}
   if(!Array.isArray(data?.rows))throw Error('返回数据格式不兼容，请检查云端版本。');
   rows.push(...data.rows);
   if(!i){lastUpload=data.lastUpload||null;snapshot=data.checks||{legacy:true}}
   if(!data.next)break;
   if(i===99||after===data.next)throw Error('本次记录过多，请缩小日期范围。');
   after=data.next;
  }
  if(!await metaGet('health_enabled',false))return;
  const n=await healthApply(rows);
  healthLatestUpload=lastUpload;healthPullState='ok';healthAudit.error='';healthAudit.snapshot=snapshot;
  const summaries=new Set(rows.filter(r=>r.id==='sleep:'+r.day).map(r=>r.day));
  healthAudit.orphans=rows.filter(r=>r.id==='sleep-detail:'+r.day&&!summaries.has(r.day)).map(r=>r.day);
  await healthCheckSave();
  const label=lastUpload?'最近写入 '+new Date(lastUpload).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})+(n?' · 更新 '+n+' 条':' · 已同步'):'服务器暂无上传数据';
  await metaSet('health_last_status',label);await metaSet('health_last_upload',lastUpload);healthShowStatus(label);
 }catch(e){
  healthPullState='error';
  const message=e.name==='AbortError'?'读取超时，请检查网络后重试。':e.name==='TypeError'?'连接失败，请检查网络。':e.message;
  healthAudit.error=message;healthShowStatus('同步未完成 · '+message);
 }finally{healthBusy=false;healthRender()}
}
async function healthFileLoad(e){
 const f=e.target.files[0];e.target.value='';if(!f)return;
 if(healthBusy){healthShowStatus('正在同步，请稍后再导入');return}
 if(!await metaGet('health_enabled',false)){healthShowStatus('请先阅读并勾选授权，再保存设置。');return}
 if(healthBusy)return;healthBusy=true;
 try{
  if(f.size>15*1024*1024)throw Error('JSON 超过 15 MB，请分段导出');
  let payload;
  try{payload=JSON.parse((await f.text()).replace(/^\uFEFF/,''))}catch{payload=null}
  const n=JarvisHealthFormat.inspect(payload),at=new Date().toISOString();
  healthAudit.local=n.reports.map(r=>({...r,at}));
  const missing=n.rows.filter(r=>r.id==='sleep-detail:'+r.day&&!healthLocalEntry('apple-sleep:'+r.day,r.day));
  if(missing.length){
   const r=healthAudit.local.find(r=>r.channel==='sleep');
   if(r){r.imported-=missing.length;r.issues.push({code:'needSummary',field:'sleep',count:missing.length,day:missing[0].day})}
  }
  await healthCheckSave();
  if(n.fatal)throw Error(n.fatal);
  if(!n.rows.length){
   if(n.reports.every(r=>!r.issues.length)){healthShowStatus('本次未找到锻炼记录。');return}
   throw Error(JarvisHealthFormat.importFailure(n));
  }
  if(missing.length===n.rows.length)throw Error('请先导入同一日期的 Jarvis Health 日汇总，再导入睡眠明细。');
  const count=await healthApply(n.rows);
  const flagged=healthAudit.local.some(r=>r.issues.length);
  healthShowStatus('本地导入 · 更新 '+count+' 条'+(flagged?' · 请查看同步检查':'')+' · 未上传到云端');
 }catch(e){healthShowStatus('导入未完成 · '+e.message)}
 finally{healthBusy=false;healthCheckRender()}
}
async function healthInit(){healthLatestUpload=await metaGet('health_last_upload',null);healthRender();$('#homeHealthDetail').onclick=()=>healthOpenDetail();$('#healthPrevDay').onclick=()=>healthShiftDay(-1);$('#healthNextDay').onclick=()=>healthShiftDay(1);$('#healthDetailDay').onchange=healthRenderDetail;$('#healthTrendLink').onclick=()=>{closeModal('healthDetailModal');$('#insightMetricSelect').value='apple_sleep_hours';navigate('insights')};const enabled=await metaGet('health_enabled',false);await healthCheckInit(enabled);$('#healthConsent').checked=enabled;$('#healthRemember').checked=!!localStorage.getItem(HEALTH_TOKEN_KEY);$('#healthReadToken').placeholder=healthToken()?'已保存密钥（留空不更改）':'粘贴读取密钥';healthShowStatus(await metaGet('health_last_status','尚未同步 · 在设置中连接 Apple 健康'));$('#healthConfigSave').onclick=async()=>{if(healthBusy){healthShowStatus('正在同步，请稍后修改设置');return}const token=$('#healthReadToken').value.trim()||healthToken();const consent=$('#healthConsent').checked;if(consent&&token&&token.length<32){healthShowStatus('读取密钥至少32字符');return}if(consent&&!(await metaGet('health_enabled',false))&&!confirm('允许将导入后的健康摘要加入 Jarvis 记录库？现有 AI 分析、问答和阶段总结可能会把相关摘要发送给你配置的 CloseAI；不会发送原始健康文件。')){$('#healthConsent').checked=false;return}if(token!==healthToken()||!consent)await healthCheckReset(!consent);localStorage.removeItem(HEALTH_TOKEN_KEY);sessionStorage.removeItem(HEALTH_TOKEN_KEY);if(consent&&token)($('#healthRemember').checked?localStorage:sessionStorage).setItem(HEALTH_TOKEN_KEY,token);await metaSet('health_enabled',consent);healthAudit.enabled=consent;healthCheckRender();$('#healthReadToken').value='';$('#healthReadToken').placeholder=token&&consent?'已保存密钥（留空不更改）':'粘贴读取密钥';healthShowStatus(consent?'设置已保存；可以同步或导入 JSON。':'已停止自动拉取（已导入记录仍保留）');if(consent&&token)healthPull(14)};
 $('#healthSyncNow').onclick=async()=>{if(!await metaGet('health_enabled',false)||!healthToken()){healthShowStatus('请先授权并保存读取密钥；无云端时可使用本地 JSON 导入。');return}healthPull(Number($('#healthDays').value))};$('#healthHomeSync').onclick=async()=>{if(!healthToken()||!await metaGet('health_enabled',false)){document.querySelector('[data-page="settings"]')?.click();$('#healthSettings').scrollIntoView({block:'start'});return}healthPull(14)};
 $('#healthFileBtn').onclick=()=>$('#healthFileInput').click();$('#healthFileInput').onchange=healthFileLoad;
 $('#healthClearLocal').onclick=async()=>{if(healthBusy){healthShowStatus('同步进行中，请稍后删除');return}if(!confirm('删除此设备所有 Apple 健康导入记录，并暂停自动同步？手动记录不受影响。云端数据与旧备份不会删除。'))return;await metaSet('health_enabled',false);$('#healthConsent').checked=false;for(const e of state.entries.filter(x=>x.healthImported))await dbDelete('entries',e.id);state.entries=state.entries.filter(x=>!x.healthImported);await metaSet('health_hidden_ids',[]);healthAudit.enabled=false;healthAudit.hidden=[];await healthCheckReset();renderAll();healthRender();healthShowStatus('已删除本机健康记录并停止同步。')};
 $('#healthClearCloud').onclick=async()=>{if(healthBusy){healthShowStatus('同步进行中，请稍后删除');return}if(!healthToken()||!confirm('永久清空 D1 中的全部健康同步数据？请先停用 Health Auto Export 自动化，否则可能重新上传。本地记录和旧备份不会删除。'))return;healthBusy=true;try{const r=await fetch('/api/health-sync',{method:'DELETE',headers:{Authorization:'Bearer '+healthToken(),'X-Confirm-Delete':'delete-all-health'}});if(!r.ok)throw Error('删除失败，请检查配置');await healthCheckReset(false);healthShowStatus('云端健康同步表已清空（本地数据仍保留）。')}catch(e){healthShowStatus(e.message)}finally{healthBusy=false}};
 if(enabled&&healthToken())healthPull(14,true);
 let renderDay=localDay();
 function checkWhenVisible(){
  if(document.hidden)return;
  if(renderDay!==localDay()){renderDay=localDay();healthRender()}
  else healthCheckRender();
  if(healthAudit.enabled&&healthToken()&&Date.now()-healthLastCheck>600000)healthPull(14,true);
 }
 document.addEventListener('visibilitychange',checkWhenVisible);
 window.addEventListener('online',()=>{if(healthPullState==='error'&&!document.hidden)healthPull(14,true)});
 setInterval(checkWhenVisible,60000);
}
