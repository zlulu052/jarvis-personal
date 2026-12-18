// Run locally with Node.js 24. Synthetic fixtures only, no network, in-memory database.
const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const root=path.join(__dirname,'..');
const readFile=f=>fs.readFileSync(path.join(root,f),'utf8');
const fmt=require('../health-format.js');
const day=d=>new Date(Date.now()-d*86400000).toISOString().slice(0,10);
const key=day(0);
const clock=(t,d=key)=>d+' '+t+':00 +0800';
const metrics=(...items)=>({data:{metrics:items}});
const seg=(value,a,b,d)=>({value,start:clock(a,d),end:clock(b,d)});
const sleep=(...data)=>metrics({name:'sleep_analysis',units:'hr',data});
const daily=(name,units,qty,d)=>({name,units,data:[{date:clock('00:00',d),qty}]});
const night=seg('Core','00:30','07:30');
const nap=[seg('睡眠时长','12:30','13:10'),seg('清醒','13:10','13:12'),seg('睡眠时长','13:12','13:37')];
const good=sleep(night,...nap);
const bad=sleep(night,{...nap[0],value:'unknown-private',source:'do-not-store'});
const sum={date:clock('00:00'),totalSleep:8+5/60,sleepStart:night.start,sleepEnd:nap[2].end,core:7,asleep:65/60,deep:0,rem:0};
const mainData=metrics(sleep(sum).data.metrics[0],daily('step_count','count',3600),daily('active_energy','kJ',418.4),
 daily('walking_running_distance','m',3600),daily('heart_rate','bpm',75),daily('resting_heart_rate','count/min',70),
 daily('respiratory_rate','count/min',16),daily('heart_rate_variability_sdnn','ms',36));
const workout={id:'sample-1',start:clock('10:30'),end:clock('11:00'),duration:1800,activeEnergyBurned:{qty:100,units:'kcal'},distance:{qty:2,units:'mi'},heartRate:{avg:{qty:115,units:'bpm'}}};
const gym=(...workouts)=>({data:{workouts}});
const check=fmt.inspect;
const n=check(good);assert.equal(n.skipped,0);assert.equal(n.rows.length,1);
const s=n.rows[0].value;
assert.equal(s.sessions.length,2);assert.equal(Math.round(s.sessions[1].total*60),65);
assert.equal(Math.round(s.sessions[1].stages.awake*60),2);
assert.equal(fmt.verifiedSplit(check(mainData).rows[0].value,s).nap,s.sessions[1].total);
assert.equal(check(sleep(night,{...nap[0],value:'睡眠時長'})).rows[0].value.sessions[1].class,'nap');
assert.equal(check(bad).reports[0].held,1);assert.equal(check(bad).rows.length,0);
assert.equal(check(bad).reports[0].issues[0].code,'unknownStage');
for(const [input,expected] of [
 [sleep({...night,value:'未指定'}),'unclear'],[sleep({...night,value:100}),'stageCode'],
 [sleep({...night,end:null}),'missingTime'],[sleep({...night,end:clock('00:20')}),'invalidRange'],
 [sleep({...night,end:'2020-02-30 04:00:00 +0800'}),'invalidTime'],
 [sleep(night,seg('Deep','05:00','07:00')),'overlap'],[sleep(sum,night),'mixed'],
 [metrics(daily('active_energy','g',12)),'unit'],[metrics(daily('heart_rate','count/min',-3)),'value'],
 [metrics(daily('step_count','count',10),daily('step_count','count',2)),'duplicate'],
 [metrics({name:'step_count',units:'count',data:[{date:clock('12:10'),qty:2}]}),'daily'],
 [metrics(daily('unknown-private','count',50)),'unsupported'],
 [gym({...workout,duration:0}),'duration'],[gym({...workout,id:null}),'missingId'],
 [gym({...workout,end:workout.start}),'endpoints'],[gym({...workout,avgHeartRate:{qty:700,units:'bpm'},heartRate:undefined}),'value'],
 [null,'json']])assert.equal(check(input).reports[0].issues[0].code,expected);
assert.equal(check(gym()).reports[0].issues.length,0);
assert.equal(check(gym(workout)).rows[0].value.hr,115);
assert.equal(check(gym(workout)).rows[0].value.distance,3.22);
assert.equal(check(mainData).rows.length,8);assert.equal(check(mainData).rows[2].value.val,100);
assert.equal(check(mainData).rows[3].value.val,3.6);
assert.equal(check(sleep({...night,start:clock('23:30',day(1))})).rows[0].day,key);
assert.equal(check(sleep(night,...nap,...nap)).rows[0].value.sessions[1].total,s.sessions[1].total);
assert.equal(check(sleep({...nap[0],value:'睡眠时长',start:clock('01:00'),end:clock('07:00')})).rows[0].value.sessions[0].class,'night');
assert.equal(check(sleep(...bad.data.metrics[0].data,seg('Core','00:30','07:30',day(1)))).rows[0].day,day(1));
console.log('PASS: supported metrics, stages, rest days, units, bad times, channel isolation and duplicate imports');
const upload='u'.repeat(36),token='r'.repeat(36);
Object.assign(process.env,{CF_ACCOUNT_ID:'local',CF_D1_DATABASE_ID:'local',CF_D1_API_TOKEN:'local',JARVIS_HEALTH_INGEST_TOKEN:upload,JARVIS_HEALTH_READ_TOKEN:token});
const api=require('../api/health-sync.js'),db=new DatabaseSync(':memory:');db.exec(readFile('health-schema.sql'));
global.fetch=async(url,opt)=>{
 const {sql,params}=JSON.parse(opt.body);
 const results=db.prepare(sql).all(...params);
 return {ok:true,json:async()=>({success:true,result:[{success:true,results}]})};
};
const req=async(method,body,auth=method==='POST'?upload:token,query={from:day(10),to:key},erase=false)=>{
 const result={};
 const headers={authorization:'Bearer '+auth};if(erase)headers['x-confirm-delete']='delete-all-health';
 await api({method,headers,body,query},{setHeader(){},status(n){result.status=n;return this},json(v){result.data=v}});
 return result;
};
const post=x=>req('POST',x),get=async()=>{const r=await req('GET');assert.equal(r.status,200);return r.data};
const memory=new Map([['health_enabled',true]]);
const state={entries:[{id:'manual',eventDate:key,structured:{kind:'nap',napMinutes:9}}]};
const elements={};
function el(id){
 return elements[id]??={value:'',textContent:'',innerHTML:'',style:{},classList:{toggle(){},add(){},remove(){},contains(){return true}},
 querySelectorAll:()=>[],addEventListener(){},focus(){},scrollIntoView(){},dataset:{}};
}
const storage={getItem:()=>token,setItem(){},removeItem(){}};
let offline=false,currentPage=null;
const ctx={$,metaGet:async(k,d)=>memory.has(k)?memory.get(k):d,metaSet:async(k,v)=>memory.set(k,structuredClone(v)),state,
 document:{querySelectorAll:()=>[],addEventListener(){}},window:{addEventListener(){}},sessionStorage:storage,localStorage:storage,
 setInterval(){},setTimeout,clearTimeout,AbortController,URLSearchParams,
 navigate:p=>currentPage=p,requestAnimationFrame:f=>f(),openModal(){},closeModal(){},renderAll(){},buildEntry:()=>({}),
 escapeHTML:s=>String(s).replaceAll('<','&lt;'),entryDateTime:()=>new Date().toISOString(),localDay:()=>key,dateKey:x=>new Date(x).toISOString().slice(0,10),
 saveEntry:async e=>{state.entries=state.entries.filter(old=>old.id!==e.id).concat(e)},
 fetch:async(url,init)=>{
  if(offline)throw Error('network unavailable');
  const q=Object.fromEntries(new URL(url,'https://local.invalid').searchParams),r=await req('GET',undefined,init.headers.Authorization.slice(7),q);
  return {ok:r.status===200,status:r.status,json:async()=>r.data};
 }
};
function $(id){return el(id)}
vm.createContext(ctx);
const run=code=>vm.runInContext(code,ctx);
for(const f of ['health-format.js','health-checks.js','health-ui.js'])run(readFile(f));
const pull=()=>ctx.healthPull(14);
const alert=()=>!el('#healthAttention').hidden;
const status=()=>el('#healthCheckBody').innerHTML;
const view=()=>{el('#healthDetailDay').value=key;ctx.healthRenderDetail();return el('#healthDetailContent').innerHTML};
const model=args=>run('JarvisChecks').analyze({entries:state.entries,days:Array.from({length:8},(_,i)=>day(i)),now:Date.now(),localHour:18,
 cloud:true,enabled:true,view:ctx.healthSleepView,threshold:6,...args});
async function main(){
 assert.equal((await req('POST',good,token)).status,401);
 assert.equal((await req('GET',null,upload)).status,401);
 assert.equal((await get()).checks.reports.length,0);
 assert.equal((await post(mainData)).status,200);
 assert.equal((await post(good)).status,200);
 assert.equal((await post(gym())).status,200);
 const before=await get();assert.equal(before.rows.length,9);assert.equal(before.checks.reports.length,3);
 assert(!before.checks.lastGood.workout);assert(before.checks.lastGood.sleep);
 await ctx.healthCheckInit(true);await pull();assert(!alert(),status());
 assert(view().includes('65分钟'));assert(status().includes('Jarvis Sleep'));
 const fail=await post(bad);assert.equal(fail.status,422);assert.equal(fail.data.sleepInfo.unknownStage,1);
 assert(!JSON.stringify(fail).includes(key));
 const after=await get();assert.deepEqual(after.rows,before.rows);assert.equal(after.lastUpload,before.lastUpload);
 assert(!JSON.stringify(after).includes('unknown-private'));assert(!JSON.stringify(after).includes('do-not-store'));
 await pull();assert(alert());assert(status().includes('阶段名称无法识别'));assert(status().includes('未覆盖'));
 assert(view().includes('65分钟'));
 await post(mainData);await pull();assert(alert(),'Health success must not clear a Sleep failure');
 el('#healthAttention').onclick();assert.equal(currentPage,'settings');assert(el('#healthChecks').open);
 el('#healthCheckBody').onclick({target:{closest:()=>({dataset:{reviewDay:key}})}});
 assert.equal(el('#healthDetailDay').value,key);
 await post(good);await pull();assert(!alert(),status());
 const mix=metrics(daily('active_energy','unknown-private',120),daily('step_count','count',4050));
 assert.equal((await post(mix)).data.warnings,1);await pull();
 assert(alert());assert(status().includes('活动热量 · 单位不兼容'));
 assert.equal(ctx.healthDayData(key).activity.metrics.active_kcal,100);
 assert.equal(ctx.healthDayData(key).activity.metrics.steps,4050);
 await post(mainData);await pull();assert(!alert());
 await post(sleep(night));await pull();
 assert(alert());assert(status().includes('少 65 分钟'));assert(status().includes('Jarvis Sleep'));
 assert.equal(ctx.healthDayData(key).sleep.metrics.apple_nap_hours,undefined);
 await post(good);await post(good);await pull();
 assert.equal(ctx.healthDayData(key).sleep.metrics.apple_nap_hours,s.sessions[1].total);assert(!alert());
 assert.equal(state.entries.length,3);assert.equal(state.entries[0].structured.napMinutes,9);
 assert.equal((await post(gym({...workout,id:null}))).status,422);
 await pull();assert(status().includes('锻炼 ID'));assert(alert());
 await post(gym(workout));await pull();assert(!alert());
 assert.equal((await post('not json')).status,400);
 await pull();assert(alert(),status());
 await post(mainData);await pull();assert(!alert());
 offline=true;await pull();assert(alert()&&status().includes('本机记录'));offline=false;await pull();assert(!alert());
 console.log('PASS: D1 mock & UI, authentication, old snapshot protected, partial errors, alert navigation, recovery and retry');
 const ago=h=>new Date(Date.now()-3600000*h).toISOString();
 const stale={lastGood:{health:ago(9),workout:ago(0),sleep:ago(2)},reports:[]};
 assert(model({snapshot:stale}).notices.some(n=>n.title.includes('6 小时')));
 assert(!model({snapshot:stale,threshold:0}).notices.length);
 assert(!model({snapshot:stale,threshold:12}).notices.length);
 assert(!model({snapshot:{lastGood:{health:ago(0),workout:ago(100)}}}).notices.length);
 assert(model({snapshot:{lastGood:{health:ago(0),sleep:ago(48)}}}).notices[0].title.includes('36 小时'));
 const entries=state.entries.filter(x=>x.healthImported).map(x=>({...x,id:x.id.replace(key,day(2)),eventDate:day(2)}));
 const gaps=model({entries}).notices.filter(n=>n.title.includes('缺少'));
 assert(gaps.length&&gaps[0].body.includes(day(1).slice(5).replace('-','/')));
 assert(!model({entries,hidden:['apple-sleep:'+day(1),'apple-activity:'+day(1)]}).notices.some(n=>n.title.includes('缺少')));
 assert(!model({entries,localHour:9}).notices.some(n=>n.title.includes('缺少')));
 assert(model({entries:[],orphans:[key]}).notices[0].body.includes('Jarvis Health'));
 const missing=structuredClone(state.entries);delete missing.find(x=>x.id==='apple-sleep:'+key).structured.sleepDetail;
 assert(model({entries:missing,localHour:21,snapshot:stale}).notices.some(n=>n.title.includes('分段明细')));
 const sensors=Array.from({length:7},(_,i)=>({healthImported:true,eventDate:day(i+1),id:'apple-activity:'+day(i+1),metrics:{steps:600,...(i>1?{heart_rate:71}:{})}}));
 assert(model({entries:sensors}).notices.some(n=>n.title.includes('连续两天')));
 sensors[0].metrics.heart_rate=72;
 assert(!model({entries:sensors}).notices.some(n=>n.title.includes('连续两天')));
 assert(!model({entries:[]}).notices.some(n=>n.title.includes('连续两天')));
 const local=async input=>ctx.healthFileLoad({target:{files:[{size:200,text:async()=>JSON.stringify(input)}]}});
 await local(bad);assert(alert()&&status().includes('本地文件'));await local(good);assert(!alert(),status());
 const badWorkout=gym({...workout,distance:{qty:35,units:'unsupported'}});
 assert.equal((await post(badWorkout)).status,422);
 assert.equal((await get()).rows.find(r=>r.id==='workout:sample-1').value.distance,3.22);
 const tooLarge=gym(...Array.from({length:601},(_,i)=>({...workout,id:'many'+i})));
 assert.equal((await post(tooLarge)).status,413);assert.equal((await get()).checks.reports.find(r=>r.channel==='workout').issues[0].code,'limit');
 assert.equal((await req('DELETE')).status,400);assert((await get()).rows.length);
 assert.equal((await req('DELETE',null,token,undefined,true)).status,200);
 assert.deepEqual((await get()).checks.reports,[]);assert.equal((await get()).lastUpload,null);
 const bulk=gym(...Array.from({length:207},(_,i)=>({...workout,id:'ex'+i})));
 await post(bulk);const page=await get();assert.equal(page.rows.length,200);assert(page.next);
 const next=(await req('GET',null,token,{from:key,to:key,after:page.next})).data;
 assert.equal(next.rows.length,7);assert.equal(next.next,null);
 console.log('PASS: stale channel detection, missing days, privacy deletions, local JSON, pagination, cleanup');
}
main().catch(e=>{console.error(e);process.exitCode=1});
