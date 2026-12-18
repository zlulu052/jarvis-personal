/* Shared strict allowlist for Health Auto Export JSON. No raw payload, GPS or arbitrary metadata retained. */
(function(root,factory){const lib=factory();if(typeof module==='object'&&module.exports)module.exports=lib;else root.JarvisHealthFormat=lib})(typeof globalThis!=='undefined'?globalThis:this,function(){
 const specs={step_count:['steps','步数','count',200000],active_energy:['active_kcal','活动热量','kcal',20000],walking_running_distance:['distance_km','步行跑步距离','km',300],heart_rate:['heart_rate','平均心率','bpm',300],resting_heart_rate:['resting_hr','静息心率','bpm',300],heart_rate_variability:['hrv_ms','HRV','ms',2000],heart_rate_variability_sdnn:['hrv_ms','HRV','ms',2000],respiratory_rate:['resp_rate','呼吸频率','count/min',100]};
 const num=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?Math.round(v*100)/100:null;
 const stamp=v=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?(?: ?[+-]\d\d:?\d\d|Z)$/.test(v))return null;const iso=v.replace(' ','T').replace(/ ([+-])/,'$1').replace(/([+-]\d\d)(\d\d)$/,'$1:$2');return dayOK(v.slice(0,10))&&Number(v.slice(11,13))<24&&Number.isFinite(Date.parse(iso))?v:null};
 const dayOf=v=>stamp(v)?.slice(0,10)||null;
 const dayOK=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 const qty=(v,unit,max)=>{if(!v||typeof v!=='object')return null;return convert(v.qty,v.units,unit,max)};
 function convert(v,u,target,max){if(typeof v!=='number')return null;u=typeof u==='string'?u.trim().toLowerCase():'';let x=v;if(target==='kcal'){if(u==='kj')x/=4.184;else if(u!=='kcal')return null}else if(target==='km'){if(u==='mi')x*=1.609344;else if(u==='m')x/=1000;else if(u!=='km')return null}else if(target==='bpm'||target==='count/min'){if(!['count/min','bpm','beats/min'].includes(u))return null}else if(target==='count'){if(!['count','steps'].includes(u))return null}else if(u!==target)return null;return num(x,max)}
 const row=(id,day,kind,value)=>({id,day,kind,value});
 // Sleep detail input is a separate unsummarized sleep-only export. Retain only session summaries.
 const epoch=v=>{const t=stamp(v);return t?Date.parse(t.replace(' ','T').replace(/ ([+-])/,'$1').replace(/([+-]\d\d)(\d\d)$/,'$1:$2')):NaN};
 const offset=v=>{const m=String(v).match(/([+-])(\d\d):?(\d\d)$/);return m?(m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3])):0};
 const localISO=(t,o)=>new Date(t+o*60000).toISOString().slice(0,19);
 // Match only explicit stage names. Never infer sleep from qty, gaps, or a bare
 // numeric value. "AsleepUnspecified" means asleep; "Unspecified" alone does not.
 const sleepKinds=new Map();
 function addStage(kind,names){
  for(const s of names.split('|'))sleepKinds.set(s,kind);
 }
 addStage('core','core|coresleep|asleepcore|核心|核心睡眠|核心睡眠阶段|核心睡眠階段');
 addStage('deep','deep|deepsleep|asleepdeep|深睡|深睡眠|深度|深度睡眠|深层睡眠|深層睡眠');
 addStage('rem','rem|asleeprem|remsleep|rapideyemovement|快速眼动|快速眼動|快速动眼|快速動眼|快速眼动睡眠|快速眼動睡眠|快速动眼睡眠|快速動眼睡眠|快速眼动期|快速眼動期|快速動眼期|快速动眼期|快速眼动阶段|快速眼動階段|快速眼动睡眠期|快速眼動睡眠期|快速眼动rem|快速眼動rem|rem睡眠');
 // In a timestamped sleep_analysis sample, 睡眠时长 denotes sleep without a specific stage.
 // Keep nap classification in splitSegments, based on actual intervals.
 addStage('asleep','asleep|sleeping|asleepunspecified|入睡|已入睡|睡着|睡著|睡眠中|睡眠|已睡|睡着了|已睡着|已睡著|入睡时间|入睡時間|睡眠时间|睡眠時間|睡眠时长|睡眠時長|未分类睡眠|未分類睡眠|未细分阶段睡眠|未細分階段睡眠');
 addStage('awake','awake|wake|清醒|清醒时间|清醒時間|醒着|醒著|醒来|醒來|醒觉|醒覺');
 addStage('ignored','inbed|在床|在床上|卧床|臥床|躺在床上|在床时间|在床時間|卧床时间|臥床時間');
 addStage('unclear','unspecified|未指定|未指明|未分类|未分類|未明确|未明確');
 function sleepKind(label){
  if(typeof label!=='string'||label.length>96)return;
  const key=label.normalize('NFKC').toLowerCase().replace(/[\s_().-]/g,'').replace(/^hkcategoryvaluesleepanalysis/,'');
  return sleepKinds.get(key);
 }
 const stageOf=x=>x?.value??x?.sleepStage??x?.stage??x?.state;
 const detailKeys=x=>x!=null&&typeof x==='object'&&
  (stageOf(x)!=null||x.start!=null||x.end!=null||x.startDate!=null||x.endDate!=null);
 function detailTime(...fields){
  for(const v of fields){
   if(typeof v!=='string'||v.length>64)continue;
   const s=v.trim().replace(/\s+/g,' ').replace(/ Z$/,'Z');
   if(stamp(s)&&dayOK(s.slice(0,10))&&Number(s.slice(11,13))<24)return s;
  }
  return null;
 }
 function sleepDiagnostics(){
  return {points:0,accepted:0,ignored:0,awake:0,unknownStage:0,missingStage:0,
    stageCode:0,missingTime:0,invalidTime:0,invalidRange:0,offsetChange:0,invalidDay:0};
 }
 const reasonTitles={
  unknownStage:'阶段名称无法识别',missingStage:'缺少睡眠阶段',stageCode:'阶段为未支持的数字编号',
  missingTime:'缺少开始或结束时间',invalidTime:'时间格式或时区无法识别',
  invalidRange:'起止时间范围异常',offsetChange:'时区偏移发生变化',invalidDay:'单日分段异常'
 };
 function importFailure(n){
  const d=n.sleepInfo;
  const q=n.reports?.flatMap(r=>r.issues)?.[0];
  if(q&&causes[q.code])return fields[q.field]+' · '+causes[q.code]+'。请在贾维斯查看同步检查。';
  if(!d)return '没有可导入的数据。请核对导出的指标和格式。日汇总与睡眠明细使用不同的自动化。';
  if(d.points===0)return '睡眠分析列表为空，请检查导出日期和读取权限。';
  const reasons=Object.entries(reasonTitles).filter(([k])=>d[k]).map(([k,title])=>title+' '+d[k]);
  if(!reasons.length)reasons.push('没有可计入的入睡时段，仅有清醒、卧床或未指定状态');
  return '未导入睡眠明细。'+reasons.join('，')+'。Jarvis Sleep 请保持关闭汇总。';
 }
 function splitSegments(points,info,problem){
  const seg=[];let skipped=0;

  info.points+=points.length;
  for(const x of points){
   const reject=reason=>{info[reason]++;skipped++;problem(reason,x)};
   const value=stageOf(x),k=sleepKind(value);
   if(k==='unclear'){info.ignored++;problem('unclear',x);continue}
   if(k==='ignored'){info.ignored++;continue}
   if(!k){
    const code=typeof value==='number'||(typeof value==='string'&&/^\d+$/.test(value.trim()));
    reject(value==null?'missingStage':code?'stageCode':'unknownStage');continue;
   }
   const a=detailTime(x.start,x.startDate,x.date),b=detailTime(x.end,x.endDate);
   if(!a||!b){
    reject(!(x.start||x.startDate||x.date)||!(x.end||x.endDate)?'missingTime':'invalidTime');continue;
   }
   const st=epoch(a),en=epoch(b);
   if(!Number.isFinite(st)||!Number.isFinite(en)||en<=st||en-st>86400000){reject('invalidRange');continue}
   if(offset(a)!==offset(b)){reject('offsetChange');continue}
   if(k==='awake')info.awake++;else info.accepted++;
   seg.push({st,en,k,o:offset(a)});
  }
  if(seg.length>10000)throw Error('睡眠明细过多，请缩短导出日期范围');
  const asleep=seg.filter(x=>x.k!=='awake').sort((a,b)=>a.st-b.st||a.en-b.en);const sessions=[];
  for(const x of asleep){const last=sessions.at(-1);if(!last||x.st-last.en>60*60000){sessions.push({st:x.st,en:x.en,o:x.o,mixed:false,parts:[x]});}else{last.en=Math.max(last.en,x.en);last.mixed||=last.o!==x.o;last.parts.push(x);}}
  const groups=new Map();
  for(const z of sessions){const cuts=[...new Set([...z.parts.flatMap(x=>[x.st,x.en]),...seg.filter(x=>x.k==='awake'&&x.st<z.en&&x.en>z.st).flatMap(x=>[Math.max(z.st,x.st),Math.min(z.en,x.en)])])].sort((a,b)=>a-b);const sums={core:0,deep:0,rem:0,asleep:0,awake:0};let conflict=false;
   for(let i=0;i<cuts.length-1;i++){const a=cuts[i],b=cuts[i+1],ks=new Set(z.parts.filter(x=>x.st<=a&&x.en>=b).map(x=>x.k));if(ks.size){const specific=[...ks].filter(k=>k!=='asleep');const k=specific.length===1?specific[0]:'asleep';if(specific.length>1)conflict=true;sums[k]+=b-a;}else if(seg.some(x=>x.k==='awake'&&x.st<=a&&x.en>=b))sums.awake+=b-a;}
   const start=localISO(z.st,z.o),end=localISO(z.en,z.o),day=end.slice(0,10),total=(sums.core+sums.deep+sums.rem+sums.asleep)/3600000;const sh=Number(start.slice(11,13))+Number(start.slice(14,16))/60,eh=Number(end.slice(11,13))+Number(end.slice(14,16))/60;
   const same=start.slice(0,10)===day,night=!z.mixed&&total>=3&&((!same&&sh>=18&&eh<=12)||(same&&sh<6&&eh<=12)),nap=!z.mixed&&same&&sh>=10&&eh<=20&&total<=3;
   if(!groups.has(day))groups.set(day,[]);groups.get(day).push({start,end,total:Math.round(total*10000)/10000,stages:Object.fromEntries(Object.entries(sums).map(([k,v])=>[k,Math.round(v/3600000*10000)/10000])),class:night?'night':nap?'nap':'other',conflict,mixed:z.mixed});}
  const rows=[];for(const [day,ss] of groups){if(ss.length>48){info.invalidDay++;problem('invalidDay',day);continue}const nights=ss.filter(x=>x.class==='night').sort((a,b)=>b.total-a.total);for(const x of nights.slice(1))x.class='other';const total=ss.reduce((a,x)=>a+x.total,0);if(total>24){info.invalidDay++;problem('invalidDay',day);continue}rows.push(row('sleep-detail:'+day,day,'sleep',{detailVersion:1,total:Math.round(total*10000)/10000,sessions:ss}));}return {rows,skipped};
 }
 // Require agreement with the independent daily summary before exposing a split.
 function verifiedSplit(summary,detail){if(!summary||!detail||detail.detailVersion!==1||!Array.isArray(detail.sessions)||!detail.sessions.length||detail.sessions.length>48||!Number.isFinite(summary.total)||!Number.isFinite(detail.total)||Math.abs(summary.total-detail.total)>0.085)return null;
  const ss=detail.sessions;if(ss.some(x=>!x||!['night','nap','other'].includes(x.class)||!Number.isFinite(x.total)||x.total<=0||x.total>24||typeof x.start!=='string'||typeof x.end!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(x.start)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(x.end)||x.mixed))return null;
  if(Math.abs(ss.reduce((a,x)=>a+x.total,0)-detail.total)>0.01)return null;
  const st=stamp(summary.start),en=stamp(summary.end);if(!st||!en)return null;const first=ss.map(x=>x.start).sort()[0],last=ss.map(x=>x.end).sort().at(-1);const local=v=>v.slice(0,19).replace(' ','T');if(Math.abs(Date.parse(first+'Z')-Date.parse(local(st)+'Z'))>5*60000||Math.abs(Date.parse(last+'Z')-Date.parse(local(en)+'Z'))>5*60000)return null;
  const sum=k=>Math.round(ss.filter(x=>x.class===k).reduce((a,x)=>a+x.total,0)*10000)/10000;
  return {night:sum('night'),nap:sum('nap'),other:sum('other'),main:ss.find(x=>x.class==='night')||null,sessions:ss};
 }
 // Parser diagnostics use fixed codes. Never include sample labels, names, IDs,
 // request bodies or user-provided error messages in the stored reports.
 const fields={
  ...Object.fromEntries(Object.values(specs).map(([field,title])=>[field,title])),
  sleep:'全天睡眠',segment:'睡眠明细',workout:'锻炼',energy:'锻炼热量',distance:'锻炼距离',
  pulse:'运动心率',metric:'健康指标',payload:'上传文件'
 };
 const causes={...reasonTitles,needSummary:'需先导入对应日期的日汇总',
  shape:'格式无法识别',json:'无法读取 JSON v2 结构',unit:'单位不兼容',value:'数值缺失或超出范围',
  daily:'未按天汇总',duplicate:'同一指标出现多个冲突值',empty:'未收到可用记录',unsupported:'没有可识别的指标',
  missingId:'缺少有效的锻炼 ID',duration:'时长缺失或无效',mixed:'日汇总与睡眠明细混在一起',
  endpoints:'起止时间缺失或异常',unclear:'阶段只标为未指定',limit:'单次上传过大',
  overlap:'睡眠阶段相互冲突',durationSum:'睡眠阶段之和与总量不一致',stageValue:'分期数值无效'
 };
 const channelFor=r=>r.kind==='workout'?'workout':r.id.startsWith('sleep-detail:')?'sleep':'health';
 function inspect(payload){
  const data=payload?.data, rows=new Map(), groups=new Map();
  let skipped=0,sleepInfo=null,fatal=null;
  function group(channel){
   if(!groups.has(channel))groups.set(channel,{channel,imported:0,held:0,extra:0,issues:[]});
   return groups.get(channel);
  }
  // Aggregate counts with only the latest affected calendar day per reason.
  function flag(channel,field,code,day,count=1){
   const g=group(channel);
   let q=g.issues.find(v=>v.code===code&&v.field===field);
   if(!q){q={field,code,count:0};g.issues.push(q)}
   q.count+=count;
   if(dayOK(day)&&(!q.day||day>q.day))q.day=day;
  }
  function reject(channel,field,code,day){
   flag(channel,field,code,day);skipped++;
  }
  function add(r,field){
   if(!dayOK(r.day)){reject(channelFor(r),field,'invalidDay');return}
   if(rows.has(r.id)&&JSON.stringify(rows.get(r.id).value)!==JSON.stringify(r.value)){
    flag(channelFor(r),field,'duplicate',r.day);
    fatal='同一天同一指标存在不同数值。请使用按天汇总并统一数据来源。';return;
   }
   rows.set(r.id,r);
  }
  function finish(){
   const reports=[...groups.values()];
   if(fatal)rows.clear();
   for(const r of rows.values())group(channelFor(r)).imported++;
   return {rows:[...rows.values()],skipped,...(sleepInfo?{sleepInfo}:{}),reports,fatal};
  }
  if(!data||typeof data!=='object'||(!Array.isArray(data.metrics)&&!Array.isArray(data.workouts))||
     (data.metrics!=null&&!Array.isArray(data.metrics))||(data.workouts!=null&&!Array.isArray(data.workouts))){
   flag('format','payload','json');fatal='需要 Health Auto Export JSON（data.metrics / data.workouts）';return finish();
  }
  const metrics=data.metrics||[], workouts=data.workouts||[];
  const dailyBatch=metrics.some(m=>typeof m?.name==='string'&&Object.hasOwn(specs,m.name));
  const isHour=u=>typeof u==='string'&&['hr','h','hour','hours','小时','小時'].includes(String(u).trim().toLowerCase());
  let extra=0,hasSummary=false,hasDetail=false;
  const rawSleep=[];
  for(const m of metrics){
   const key=m?.name;
   if(typeof key!=='string'||!Array.isArray(m?.data)){reject('health','metric','shape');continue}
   if(key!=='sleep_analysis'&&!Object.hasOwn(specs,key)){extra++;continue}
   if(key==='sleep_analysis'){
    if(!m.data.length&&dailyBatch){flag('health','sleep','empty');continue}
    const summary=m.data.some(p=>p&&typeof p==='object'&&
      (Object.hasOwn(p,'totalSleep')||Object.hasOwn(p,'sleepStart')||Object.hasOwn(p,'sleepEnd')));
    if(summary)hasSummary=true;
    if(!summary||m.data.some(p=>detailKeys(p)&&!Object.hasOwn(p,'totalSleep')))hasDetail=true;
    if(hasSummary&&hasDetail){
     flag('sleep','segment','mixed');fatal='睡眠汇总和分段须分开上传';return finish();
    }
    if(!summary){
     group('sleep');
     if(m.data.length&&!isHour(m.units)){
      flag('sleep','segment','unit');fatal='睡眠明细请使用小时单位 hr，保持关闭汇总。';return finish();
     }
     if(rawSleep.length+m.data.length>10000){
      flag('sleep','segment','limit');fatal='睡眠明细过多，请缩短导出日期范围';return finish();
     }
     for(const p of m.data)rawSleep.push(p);
     continue;
    }
   }
   group('health');
   const field=key==='sleep_analysis'?'sleep':specs[key][0];
   if(!m.data.length&&['sleep','steps','active_kcal'].includes(field))flag('health',field,'empty');
   for(const p of m.data){
    if(!p||typeof p!=='object'){reject('health',field,'shape');continue}
    const day=dayOf(p.date);
    if(!day||!dayOK(day)){reject('health',field,'invalidTime');continue}
    if(!/[ T]00:00:00(?:\.0+)?(?: ?[+-]|Z)/.test(p.date)){reject('health',field,'daily',day);continue}
    if(key==='sleep_analysis'){
     const total=num(p.totalSleep,24);
     if(!isHour(m.units)){reject('health',field,'unit',day);continue}
     if(total===null){reject('health',field,'value',day);continue}
     const val={total,asleep:num(p.asleep,24),core:num(p.core,24),deep:num(p.deep,24),rem:num(p.rem,24),
        awake:num(p.awake,24),start:detailTime(p.sleepStart),end:detailTime(p.sleepEnd)};
     const stages=['core','deep','rem','asleep'];
     if([...stages,'awake'].some(k=>p[k]!=null&&val[k]===null))flag('health',field,'stageValue',day);
     if(stages.every(k=>val[k]!==null)&&Math.abs(stages.reduce((t,k)=>t+val[k],0)-total)>0.085)
      flag('health',field,'durationSum',day);
     if(total&&(!val.start||!val.end||epoch(val.start)>=epoch(val.end)))flag('health',field,'endpoints',day);
     add(row('sleep:'+day,day,'sleep',val),field);continue;
    }
    const [,,unit,max]=specs[key],raw=key==='heart_rate'?(p.Avg??p.qty):p.qty;
    const val=convert(raw,m.units,unit,max);
    if(val===null){reject('health',field,convert(1,m.units,unit,max)===null?'unit':'value',day);continue}
    add(row('metric:'+field+':'+day,day,'metric',{field,val}),field);
   }
  }
  if(hasDetail){
   sleepInfo=sleepDiagnostics();
   const affected=new Set();let uncertainDay=false;
   function problem(reason,x){
    const day=typeof x==='string'?x:dayOf(detailTime(x?.end,x?.endDate,x?.start,x?.startDate,x?.date));
    flag('sleep','segment',reason,day);
    if(!dayOK(day))uncertainDay=true;else affected.add(day);
    if(typeof x==='object'&&x&&!detailTime(x.end,x.endDate))uncertainDay=true;
   }
   const d=splitSegments(rawSleep,sleepInfo,problem);skipped+=d.skipped;
   if(!d.rows.length&&!group('sleep').issues.length)flag('sleep','segment','empty');
   for(const r of d.rows){
    if(r.value.sessions.some(s=>s.mixed))problem('offsetChange',r.day);
    if(r.value.sessions.some(s=>s.conflict))problem('overlap',r.day);
    // A truncated day can appear valid in isolation. Do not overwrite a previous
    // complete day when part of its sleep export could not be interpreted.
    if(uncertainDay||affected.has(r.day)){group('sleep').held++;continue}
    add(r,'segment');
   }
  }
  if(workouts.length||(!metrics.length&&Array.isArray(data.workouts)))group('workout');
  for(const w of workouts){
   const start=detailTime(w?.start),end=detailTime(w?.end),day=dayOf(start);
   if(!start||!end||epoch(end)<=epoch(start)){reject('workout','workout','endpoints',day);continue}
   const seconds=num(w.duration,86400);
   if(!seconds){reject('workout','workout','duration',day);continue}
   if(typeof w.id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(w.id)){reject('workout','workout','missingId',day);continue}
   let incomplete=false;
   const optional=(v,field,unit,max)=>{
    if(v==null)return null;
    const n=qty(v,unit,max);
    if(n===null){incomplete=true;flag('workout',field,convert(1,v.units,unit,max)===null?'unit':'value',day)}
    return n;
   };
   const val={name:typeof w.name==='string'&&w.name?w.name.slice(0,100):'运动',start,end,
    minutes:Math.round(seconds/6)/10,kcal:optional(w.activeEnergyBurned??w.activeEnergy,'energy','kcal',20000),
    distance:optional(w.distance,'distance','km',300),hr:optional(w.heartRate?.avg??w.avgHeartRate,'pulse','bpm',300)};
   if(incomplete){group('workout').held++;skipped++;continue}
   add(row('workout:'+w.id,day,'workout',val),'workout');
  }
  if(extra)group('health').extra=extra;
  if(!groups.size)flag('format','payload','empty');
  if(groups.has('health')&&![...rows.values()].some(r=>channelFor(r)==='health')&&!group('health').issues.length)
   flag('health','metric',extra?'unsupported':'empty');
  if(fatal)for(const g of groups.values())if(!g.issues.length)flag(g.channel,'payload','duplicate');
  return finish();
 }
 function normalize(payload){
  const {reports,fatal,...n}=inspect(payload);
  if(fatal)throw Error(fatal);
  return n;
 }
 return {normalize,inspect,specs,dayOK,verifiedSplit,importFailure,fields,causes};
});
