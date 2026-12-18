const crypto=require('node:crypto');
const {normalize,dayOK,importFailure}=require('../health-format.js');
const env=process.env;
function authorized(req,token){const raw=req.headers.authorization||'';if(!token||token.length<32||!raw.startsWith('Bearer '))return false;const a=Buffer.from(raw.slice(7)),b=Buffer.from(token);return a.length===b.length&&crypto.timingSafeEqual(a,b)}
async function query(sql,params=[]){const r=await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/d1/database/${env.CF_D1_DATABASE_ID}/query`,{method:'POST',headers:{Authorization:`Bearer ${env.CF_D1_API_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),signal:AbortSignal.timeout(15000)});const j=await r.json();if(!r.ok||!j.success||!j.result?.[0]?.success)throw Error('D1 database request failed');return j.result[0].results||[]}
module.exports=async function(req,res){res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');const m=req.method;
 if(!['GET','POST','DELETE'].includes(m))return res.status(405).json({error:'Method not allowed'});
 if(!env.CF_ACCOUNT_ID||!env.CF_D1_DATABASE_ID||!env.CF_D1_API_TOKEN||!env.JARVIS_HEALTH_INGEST_TOKEN||!env.JARVIS_HEALTH_READ_TOKEN||env.JARVIS_HEALTH_READ_TOKEN===env.JARVIS_HEALTH_INGEST_TOKEN)return res.status(503).json({error:'健康同步服务尚未配置'});
 if(!authorized(req,m==='POST'?env.JARVIS_HEALTH_INGEST_TOKEN:env.JARVIS_HEALTH_READ_TOKEN))return res.status(401).json({error:'健康同步密钥无效'});
 try{
  if(m==='POST'){let payload=req.body;if(typeof payload==='string')payload=JSON.parse(payload);let n;try{n=normalize(payload)}catch(e){return res.status(400).json({error:e.message})}
   // Return fixed counters only. No sample labels, timestamps or source names.
   const diagnostics=n.sleepInfo?{sleepInfo:n.sleepInfo}:{};
   if(!n.rows.length)return res.status(422).json({error:importFailure(n),skipped:n.skipped,version:'5.7.4',...diagnostics});
   if(n.rows.length>600)return res.status(413).json({error:'批次过大，请缩短日期范围或启用分批上传'});const now=new Date().toISOString();
   // D1 binds at most 100 variables per statement. Idempotent daily snapshots or workout UUIDs.
   for(let i=0;i<n.rows.length;i+=15){const batch=n.rows.slice(i,i+15);await query('INSERT INTO health_rows (id,day,kind,value,updated_at) VALUES '+batch.map(()=>'(?,?,?,?,?)').join(',')+' ON CONFLICT(id) DO UPDATE SET day=excluded.day,kind=excluded.kind,value=excluded.value,updated_at=excluded.updated_at',batch.flatMap(x=>[x.id,x.day,x.kind,JSON.stringify(x.value),now]));}
   return res.status(200).json({accepted:n.rows.length,skipped:n.skipped,receivedAt:now,version:'5.7.4',...diagnostics});}
  if(m==='DELETE'){if(req.headers['x-confirm-delete']!=='delete-all-health')return res.status(400).json({error:'缺少删除确认'});await query('DELETE FROM health_rows');return res.status(200).json({ok:true})}
  const {from,to,after=''}=req.query||{};if(!dayOK(from)||!dayOK(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>366||typeof after!=='string'||after.length>180)return res.status(400).json({error:'日期范围无效（最多366天）'});
  const rows=await query('SELECT id,day,kind,value,updated_at FROM health_rows WHERE day>=? AND day<=? AND id>? ORDER BY id LIMIT 201',[from,to,after]);const latest=await query('SELECT MAX(updated_at) AS last_upload FROM health_rows');const page=rows.slice(0,200);return res.status(200).json({rows:page.map(x=>({id:x.id,day:x.day,kind:x.kind,value:JSON.parse(x.value),receivedAt:x.updated_at})),next:rows.length>200?page.at(-1).id:null,lastUpload:latest[0]?.last_upload||null});
 }catch(e){return res.status(502).json({error:'健康同步存储或请求失败；请检查 D1 配置与网络，重试不会增加重复记录。'})}
};
