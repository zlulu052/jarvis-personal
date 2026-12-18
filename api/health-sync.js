const crypto=require('node:crypto');
const {inspect,dayOK,importFailure}=require('../health-format.js');
const env=process.env;
function authorized(req,token){const raw=req.headers.authorization||'';if(!token||token.length<32||!raw.startsWith('Bearer '))return false;const a=Buffer.from(raw.slice(7)),b=Buffer.from(token);return a.length===b.length&&crypto.timingSafeEqual(a,b)}
async function query(sql,params=[]){const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/d1/database/${env.CF_D1_DATABASE_ID}/query`,{method:'POST',headers:{Authorization:`Bearer ${env.CF_D1_API_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(15000)});const j=await r.json();if(!r.ok||!j.success||!j.result?.[0]?.success)throw Error('D1 database request failed');return j.result[0].results||[]}
const version='5.8.0';
// Reserved IDs with an empty day stay outside the date index used by 5.x
// clients. One latest receipt per channel, atomically upserted with small posts.
// Stale reports are excluded when deriving the last valid upload.
const checkId=channel=>'@check:'+channel;
async function write(rows,at){
 for(let i=0;i<rows.length;i+=15){
  const batch=rows.slice(i,i+15);
  await query('INSERT INTO health_rows (id,day,kind,value,updated_at) VALUES '+
   batch.map(()=>'(?,?,?,?,?)').join(',')+
   ' ON CONFLICT(id) DO UPDATE SET day=excluded.day,kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at WHERE excluded.updated_at >= health_rows.updated_at',
   batch.flatMap(x=>[x.id,x.day,x.kind,JSON.stringify(x.value),at]));
 }
}
function receipt(r,at){
 // Explicit allowlist. No record content, request headers, sample IDs or raw timestamps.
 return {id:checkId(r.channel),day:'',kind:'metric',
  value:{channel:r.channel,at,imported:r.imported,extra:r.extra,held:r.held,
   issues:r.issues.map(({field,code,count,day})=>({field,code,count,...(dayOK(day)?{day}:{})}))}};
}
async function statusSnapshot(){
 const parts=await query(`SELECT id, value, updated_at FROM health_rows WHERE day=''
   AND id IN ('@check:health','@check:sleep','@check:workout','@check:format')
   UNION ALL
   SELECT CASE WHEN kind='workout' THEN 'workout' WHEN id LIKE 'sleep-detail:%' THEN 'sleep' ELSE 'health' END AS channel,
   NULL,MAX(updated_at) FROM health_rows WHERE day<>'' GROUP BY 1`);
 const reports=[],lastGood={};
 for(const p of parts){
  if(p.id.startsWith('@check:'))reports.push(JSON.parse(p.value));
  else if(['health','sleep','workout'].includes(p.id))lastGood[p.id]=p.updated_at;
 }
 const lastUpload=Object.values(lastGood).sort().at(-1)||null;
 return {lastUpload,checks:{version,lastGood,reports:reports.filter(r=>r.channel!=='format'||!lastUpload||r.at>lastUpload)}};
}
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const method=req.method;
 if(!['GET','POST','DELETE'].includes(method))return res.status(405).json({error:'Method not allowed'});
 if(!env.CF_ACCOUNT_ID||!env.CF_D1_DATABASE_ID||!env.CF_D1_API_TOKEN||!env.JARVIS_HEALTH_INGEST_TOKEN||!env.JARVIS_HEALTH_READ_TOKEN||env.JARVIS_HEALTH_READ_TOKEN===env.JARVIS_HEALTH_INGEST_TOKEN)
  return res.status(503).json({error:'健康同步服务尚未配置'});
 if(!authorized(req,method==='POST'?env.JARVIS_HEALTH_INGEST_TOKEN:env.JARVIS_HEALTH_READ_TOKEN))
  return res.status(401).json({error:'健康同步密钥无效'});
 try{
  if(method==='POST'){
   const now=new Date().toISOString();
   let payload=req.body;
   if(typeof payload==='string'){try{payload=JSON.parse(payload)}catch{payload=null}}
   const n=inspect(payload);
   const stats={version,skipped:n.skipped,...(n.sleepInfo?{sleepInfo:n.sleepInfo}:{})};
   const large=n.rows.length>600;
   if(large)for(const r of n.reports){
    r.imported=0;r.issues=[{field:'payload',code:'limit',count:1}];
   }
   const reports=n.reports.map(r=>receipt(r,now));
   // An empty workout list is allowed on a rest day. Do not create a fake
   // workout or advance the latest time for actual health data.
   const rest=n.reports.length===1&&n.reports[0].channel==='workout'&&!n.reports[0].issues.length;
   if(n.fatal||large||(!n.rows.length&&!rest)){
    await write(reports,now);
    return res.status(large?413:n.fatal?400:422).json({...stats,error:large?'批次过大，请缩短日期范围':n.fatal||importFailure(n)});
   }
   await write([...n.rows,...reports],now);
   return res.status(200).json({...stats,accepted:n.rows.length,receivedAt:now,
    warnings:n.reports.reduce((v,r)=>v+r.issues.reduce((k,q)=>k+q.count,0),0)});
  }
  if(method==='DELETE'){
   if(req.headers['x-confirm-delete']!=='delete-all-health')return res.status(400).json({error:'缺少删除确认'});
   await query('DELETE FROM health_rows');return res.status(200).json({ok:true});
  }
  const {from,to,after=''}=req.query||{};
  if(!dayOK(from)||!dayOK(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>366||typeof after!=='string'||after.length>180)
   return res.status(400).json({error:'日期范围无效（最多366天）'});
  const rows=await query('SELECT id,day,kind,value,updated_at FROM health_rows WHERE day>=? AND day<=? AND id>? ORDER BY id LIMIT 201',[from,to,after]);
  const page=rows.slice(0,200);
  const snapshot=after?{}:await statusSnapshot();
  return res.status(200).json({rows:page.map(x=>({id:x.id,day:x.day,kind:x.kind,value:JSON.parse(x.value),receivedAt:x.updated_at})),
   next:rows.length>200?page.at(-1).id:null,...snapshot});
 }catch{
  return res.status(502).json({error:'健康同步存储或请求失败，请检查 D1 配置与网络。重复上传不会增加重复记录。'});
 }
};
