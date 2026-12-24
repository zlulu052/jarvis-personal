// Jarvis v5.3 private: expert assistant center on shared IndexedDB memory; v5.2.3 routines preserved
const DB_NAME='jarvis_v4_db';
const DB_VERSION=4;
const STORES=['entries','plans','summaries','tags','feedback','meta','snapshots','spaces','conversations','topics','insightReports','actionExperiments'];
const $=s=>document.querySelector(s);
const $$=s=>Array.from(document.querySelectorAll(s));
const uid=()=>crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const nowISO=()=>new Date().toISOString();
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const escapeHTML=s=>String(s??'').replace(/[&<>'"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[m]));

let db;
let state={profile:{},entries:[],plans:[],summaries:[],tags:[],feedback:[],spaces:[],conversations:[],topics:[],insightReports:[],actionExperiments:[],pending:null};
let activeRecordTag='all';
let recordCategory='all';
let recordMonth=null; // null = use latest recorded month on first launch; 'all' = all months
let recordPage=1;
let recordSelectedId=null;
let recordPageSize=6;
let editingEntryId=null;
let currentPage='dashboard';
let quickSelectedTagIds=new Set();
let modalSelectedTagIds=new Set();
let tagCreateContext='settings';
let quickImage=null,modalImage=null,askImage=null;
let selectedSpaceId='general';
let selectedTopicId=null;
let webSearchAvailable=false;
let askBusy=false;

const DEFAULT_TAGS=[
 {id:'love',name:'感情',color:'#ff9fb5',system:true,keywords:['女友','男友','恋爱','暧昧','喜欢','分手','关系','约会','对象']},
 {id:'emotion',name:'情绪',color:'#b99cff',system:true,keywords:['焦虑','难受','烦躁','开心','情绪','担心','害怕','压力','委屈']},
 {id:'diet',name:'饮食',color:'#f2b86b',system:true,keywords:['吃','饮食','早餐','午饭','晚饭','热量','零食','暴食','减脂']},
 {id:'sleep',name:'睡眠',color:'#8aa8ff',system:true,keywords:['睡','失眠','起床','熬夜','午睡','困']},
 {id:'fitness',name:'健身',color:'#75dfa6',system:true,keywords:['健身','训练','跑步','力量','深蹲','卧推','运动','公里']},
 {id:'work',name:'工作',color:'#73d7ff',system:true,keywords:['工作','领导','同事','上班','单位','项目','社区','加班']},
 {id:'study',name:'学习',color:'#78c6ff',system:true,keywords:['学习','考试','考证','复习','课程','刷题']},
 {id:'reading',name:'阅读',color:'#d8b27b',system:true,keywords:['读书','阅读','看书','页','章节']},
 {id:'family',name:'家庭',color:'#f19b80',system:true,keywords:['家人','父母','妈妈','爸爸','姥姥','姥爷','家庭']},
 {id:'social',name:'社交',color:'#7ddacb',system:true,keywords:['朋友','社交','聚会','聊天','人际']},
 {id:'finance',name:'财务',color:'#ffd36d',system:true,keywords:['钱','花费','工资','存钱','消费','买','投资','预算']},
 {id:'health',name:'健康',color:'#79e5cf',system:true,keywords:['身体','健康','疼','头痛','生病','药','症状']},
 {id:'plan',name:'计划',color:'#7ea9ff',system:true,keywords:['计划','目标','坚持','完成','进度']},
 {id:'decision',name:'重要决定',color:'#ff8c8c',system:true,keywords:['决定','辞职','换工作','买房','买车','分手','选择','怎么办']},
 {id:'daily',name:'日常',color:'#92a8b7',system:true,keywords:[]}
];

function openDB(){
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open(DB_NAME,DB_VERSION);
  r.onupgradeneeded=()=>{
   const d=r.result;
   for(const s of STORES){
    if(d.objectStoreNames.contains(s)) continue;
    if(s==='entries'||s==='plans'||s==='tags'||s==='feedback'||s==='snapshots'||s==='spaces'||s==='conversations'||s==='topics'||s==='insightReports'||s==='actionExperiments') d.createObjectStore(s,{keyPath:'id'});
    else if(s==='summaries') d.createObjectStore(s,{keyPath:'days'});
    else d.createObjectStore(s,{keyPath:'key'});
   }
  };
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
}
function txStore(store,mode='readonly'){return db.transaction(store,mode).objectStore(store)}
function dbGetAll(store){return new Promise((resolve,reject)=>{const r=txStore(store).getAll();r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error)})}
function dbGet(store,key){return new Promise((resolve,reject)=>{const r=txStore(store).get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
function dbPut(store,value){return new Promise((resolve,reject)=>{const r=txStore(store,'readwrite').put(value);r.onsuccess=()=>resolve(value);r.onerror=()=>reject(r.error)})}
function dbDelete(store,key){return new Promise((resolve,reject)=>{const r=txStore(store,'readwrite').delete(key);r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error)})}
function dbClear(store){return new Promise((resolve,reject)=>{const r=txStore(store,'readwrite').clear();r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error)})}
async function metaGet(key,fallback=null){const x=await dbGet('meta',key);return x?x.value:fallback}
async function metaSet(key,value){await dbPut('meta',{key,value})}

function parseLegacyAnalysis(raw){
 if(!raw||typeof raw!=='string'||raw.startsWith('[待补充')) return null;
 const names=['问题核心','我观察到的','我的判断','你现在该怎么做','是否需要长期计划','仍有的不确定点','我还需要知道'];
 const out={core:'',observations:[],judgment:'',actions:[],plan_needed:false,plan_suggestion:'',uncertainties:[]};
 const re=/【([^】]+)】/g;let matches=[...raw.matchAll(re)];
 if(!matches.length){out.judgment=raw;return out}
 for(let i=0;i<matches.length;i++){
  const name=matches[i][1],start=matches[i].index+matches[i][0].length,end=i+1<matches.length?matches[i+1].index:raw.length;
  const body=raw.slice(start,end).trim();
  if(name==='问题核心') out.core=body;
  else if(name==='我观察到的') out.observations=body.split(/\n|；/).map(x=>x.replace(/^[-•\d.、\s]+/,'').trim()).filter(Boolean);
  else if(name==='我的判断') out.judgment=body;
  else if(name==='你现在该怎么做') out.actions=body.split(/\n|；/).map(x=>x.replace(/^[-•\d.、\s]+/,'').trim()).filter(Boolean);
  else if(name==='是否需要长期计划'){out.plan_needed=!/不需要|暂时不需要/.test(body);out.plan_suggestion=body}
  else if(name==='仍有的不确定点'||name==='我还需要知道') out.uncertainties=body.split(/\n|；/).map(x=>x.replace(/^[-•\d.、\s]+/,'').trim()).filter(Boolean);
 }
 return out;
}

function localGuessTagIds(text){
 const scores=[];const lower=(text||'').toLowerCase();
 for(const t of state.tags){
  let score=0;for(const k of t.keywords||[]){if(lower.includes(k.toLowerCase())) score+=1}
  if(score>0)scores.push([score,t.id]);
 }
 scores.sort((a,b)=>b[0]-a[0]);
 const ids=scores.slice(0,3).map(x=>x[1]);
 return ids.length?ids:(tagById('daily')?['daily']:[]);
}
function tagById(id){return state.tags.find(t=>t.id===id)}
function tagName(id){return tagById(id)?.name||id}
function tagIdsFromNames(names=[]){
 const ids=[];
 for(const n of names){const t=state.tags.find(x=>x.name===n);if(t&&!ids.includes(t.id))ids.push(t.id)}
 return ids;
}
function manualMetrics(){
 const num=id=>{const v=parseFloat($(id).value);return Number.isFinite(v)?v:null};
 return {mood:num('#metricMood'),energy:num('#metricEnergy'),stress:num('#metricStress'),sleep_hours:num('#metricSleep'),weight_kg:num('#metricWeight')};
}
function mergeMetrics(a={},b={}){const o={...a};for(const [k,v] of Object.entries(b||{})){if(v!==null&&v!==undefined&&v!=='')o[k]=v}return o}
function cleanMetrics(m={}){const o={};for(const [k,v] of Object.entries(m||{})){if(v!==null&&v!==undefined&&v!==''&&!Number.isNaN(Number(v)))o[k]=Number(v)}return o}

async function migrateV3IfNeeded(){
 const done=await metaGet('migration_v3_done',false);if(done)return;
 const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}};
 const oldEntries=read('jarvis3_entries');const oldPlans=read('jarvis3_plans');const oldSummaries=read('jarvis3_summaries');const oldProfile=read('jarvis3_profile');const oldPending=read('jarvis3_pending');
 if(Array.isArray(oldEntries)&&oldEntries.length){
  for(const e of oldEntries){
   const rec={id:e.id||uid(),createdAt:e.time||nowISO(),updatedAt:e.time||nowISO(),text:e.text||'',title:(e.text||'旧记录').slice(0,28),status:e.analysis&&e.analysis!=='[待补充信息后再判断]'?'analyzed':(e.analysis==='[待补充信息后再判断]'?'pending':'note'),importance:e.important?'high':'low',tagIds:localGuessTagIds(e.text||''),metrics:{},analysis:parseLegacyAnalysis(e.analysis),analysisRaw:e.analysis||'',followups:[]};
   await dbPut('entries',rec);
  }
 }
 if(Array.isArray(oldPlans)) for(const p of oldPlans) await dbPut('plans',{...p,id:p.id||uid(),createdAt:p.createdAt||nowISO(),updatedAt:p.updatedAt||nowISO()});
 if(Array.isArray(oldSummaries)) for(const s of oldSummaries){if(s.days)await dbPut('summaries',{...s})}
 if(oldProfile) await metaSet('profile',oldProfile);
 if(Array.isArray(oldPending)&&oldPending.length) await metaSet('pending',{entryId:null,questions:oldPending,createdAt:nowISO()});
 await metaSet('migration_v3_done',true);
}

async function seedTags(){
 const seeded=await metaGet('tags_seeded',false);if(seeded)return;
 const tags=await dbGetAll('tags');
 if(!tags.length)for(const t of DEFAULT_TAGS)await dbPut('tags',t);
 await metaSet('tags_seeded',true);
}
// New expert lenses reuse the existing spaces/topics stores; no destructive schema change.
const EXPERTS={
 general:{icon:'◎',label:'综合 Jarvis',subtitle:'跨领域梳理生活问题',examples:['结合过去30天的记录，我应该先改善哪件事？','最近的情绪、睡眠和执行情况有什么联系？'],priority:['emotion','sleep','work','study','diet','fitness','plan','health','social']},
 relationship:{icon:'♡',label:'情感与人际',subtitle:'关系、沟通与自我边界',examples:['结合事件时间线，哪些事实确定、哪些只是我的猜测？','面对关系中的不确定性，我可以怎么沟通？'],priority:['love','emotion','social','family','decision']},
 sleep:{icon:'☾',label:'睡眠与恢复',subtitle:'作息、夜醒、恢复感及精力',examples:['结合睡眠速记，分析最近为什么醒来还很疲惫？','午睡、夜间睡眠与第二天精力有什么关联？'],priority:['sleep','health','emotion','diet','fitness','work']},
 diet:{icon:'◉',label:'饮食与营养',subtitle:'餐食照片、营养估算及饮食习惯',examples:['结合最近的餐食记录，我的饮食有哪些可以调整的地方？','我最近记录的蛋白质来源够丰富吗？有哪些不确定的地方？'],priority:['diet','health','fitness','sleep','emotion']},
 study:{icon:'▤',label:'学习与成长',subtitle:'执行、拖延、考试与学习计划',examples:['结合学习与睡眠记录，我为什么总难以开始？','我最近的学习计划执行情况如何改善？'],priority:['study','reading','plan','work','sleep','emotion']}
};
function expertKind(space){return space?.assistantKind||({general:'general',relationship:'relationship','sleep-expert':'sleep','diet-expert':'diet','study-expert':'study'}[space?.id]||'custom')}
async function seedSpaces(){
 const existing=await dbGetAll('spaces');
 const presets=[
  {id:'general',name:'综合 Jarvis',assistantKind:'general',tagIds:[],description:'整体状态与跨领域分析'},
  {id:'relationship',name:'情感与人际助理',assistantKind:'relationship',tagIds:['love','emotion','social'],description:'关系事件、沟通与边界'},
  {id:'sleep-expert',name:'睡眠与恢复助理',assistantKind:'sleep',tagIds:['sleep','health'],description:'夜间睡眠、午睡与疲劳恢复'},
  {id:'diet-expert',name:'饮食与营养助理',assistantKind:'diet',tagIds:['diet','health'],description:'结构化餐食与营养估算'},
  {id:'study-expert',name:'学习与成长助理',assistantKind:'study',tagIds:['study','reading','plan'],description:'学习习惯、执行与拖延'}
 ];
 for(const preset of presets){const found=existing.find(x=>x.id===preset.id);if(found){
   // Keep existing names/history/customizations while adding an assistant lens.
   if(found.assistantKind!==preset.assistantKind)await dbPut('spaces',{...found,assistantKind:preset.assistantKind});
  }else await dbPut('spaces',{...preset,system:true,createdAt:nowISO()});}
}

async function loadState(){
 state.tags=await dbGetAll('tags');
 state.entries=(await dbGetAll('entries')).sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt));
 state.plans=(await dbGetAll('plans')).sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt));
 state.summaries=(await dbGetAll('summaries')).sort((a,b)=>a.days-b.days);
 state.feedback=(await dbGetAll('feedback')).sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt));
 state.spaces=(await dbGetAll('spaces')).sort((a,b)=>new Date(a.createdAt||0)-new Date(b.createdAt||0));
 state.conversations=(await dbGetAll('conversations')).sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt));
 state.topics=(await dbGetAll('topics')).sort((a,b)=>new Date(b.updatedAt||b.createdAt)-new Date(a.updatedAt||a.createdAt));
 state.insightReports=(await dbGetAll('insightReports')).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
 state.actionExperiments=(await dbGetAll('actionExperiments')).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
 state.profile=await metaGet('profile',{});state.pending=await metaGet('pending',null);const g=await metaGet('growth_v57',{});state.growth={...growthDefaults(),...g,rules:{...growthDefaults().rules,...(g?.rules||{})},memories:Array.isArray(g?.memories)?g.memories:[],dismissed:Array.isArray(g?.dismissed)?g.dismissed:[]};
}
async function saveEntry(entry){entry.updatedAt=nowISO();await dbPut('entries',entry);const i=state.entries.findIndex(x=>x.id===entry.id);if(i>=0)state.entries[i]=entry;else state.entries.push(entry);state.entries.sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt));scheduleLocalSnapshot();}
async function savePlan(plan){plan.updatedAt=nowISO();await dbPut('plans',plan);const i=state.plans.findIndex(x=>x.id===plan.id);if(i>=0)state.plans[i]=plan;else state.plans.push(plan);scheduleLocalSnapshot();}
async function setPending(p){state.pending=p;await metaSet('pending',p);renderPendingMini()}

function grams(s){s=(s||'').toLowerCase().replace(/\s+/g,'').replace(/[，。！？、,.!?;；:："'“”‘’（）()\[\]{}]/g,'');const set=new Set();for(let i=0;i<s.length-1;i++)set.add(s.slice(i,i+2));return set}
function analysisMode(text){if(/人生|这几年|两年|三年|过去一年|长期变化|半年|长期/.test(text))return'life';if(/最近|这个月|几周|为什么|越来越|反复|总是|经常|趋势|规律/.test(text))return'deep';return'quick'}
function selectHistory(text,currentId=null){
 const all=state.entries.filter(e=>e.id!==currentId),mode=analysisMode(text),rn=mode==='quick'?20:mode==='deep'?35:50,relN=mode==='quick'?30:mode==='deep'?80:140,recent=all.slice(-rn),ids=new Set(recent.map(e=>e.id)),q=grams(text);
 const relevant=all.filter(e=>!ids.has(e.id)).map(e=>{const eg=grams(`${e.text||''} ${e.analysis?.judgment||e.analysisRaw||''}`);let common=0;q.forEach(g=>{if(eg.has(g))common++});const age=(Date.now()-new Date(e.createdAt))/86400000;return[common*4+Math.max(0,8-age/12)+(e.importance==='high'?7:0),e]}).sort((a,b)=>b[0]-a[0]).filter(x=>x[0]>1).slice(0,relN).map(x=>x[1]);
 return {mode,recent,relevant};
}
function serializeEntries(arr){return arr.map(e=>({health_coverage:healthEntryCoverage(e),createdAt:e.createdAt,eventDate:e.eventDate||null,kind:e.structured?.kind||null,structured:e.structured?structuredForAI(e.structured):null,text:e.text,followups:(e.followups||[]).slice(-12).map(f=>({createdAt:f.time||f.createdAt,questions:(f.questions||[]).map(q=>q.question||q),answer:f.text||f.answer||''})),title:e.title,tags:(e.tagIds||[]).map(tagName),metrics:e.metrics||{},metric_meta:e.metricMeta||{},image_context:(e.attachments||[]).map(a=>a.vision?.summary||a.vision?.description).filter(Boolean),importance:e.importance,status:e.status,analysis:e.analysis?{core:e.analysis.core,judgment:e.analysis.judgment,actions:e.analysis.actions,psychology:e.analysis.psychology}:null}))}
async function api(path,body){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});let d;try{d=await r.json()}catch{throw new Error(`服务器返回 ${r.status}`)}if(!r.ok)throw new Error(d.error||`请求失败 ${r.status}`);return d}
function tagCatalog(){return state.tags.map(t=>({name:t.name,system:!!t.system}))}
function feedbackExamples(){return state.feedback.slice(-30).map(f=>({text:f.text,before:f.before,after:f.after}))}
function activePlansForAI(){return state.plans.filter(p=>p.status!=='done').slice(-8).map(p=>({title:p.title||p.goal,goal:p.goal,progress:p.progress||0,status:p.status,spec:p.spec}))}

function buildEntry(text,metrics={},status='note',manualTagIds=[]){
 const chosen=[...new Set(manualTagIds||[])].filter(id=>tagById(id));
 const cm=cleanMetrics(metrics),meta={};for(const k of Object.keys(cm))meta[k]={source:'manual',confidence:1,reason:'用户手动填写'};
 return {id:uid(),createdAt:nowISO(),updatedAt:nowISO(),text:text.trim(),title:text.trim().slice(0,28)||'新记录',status,importance:'low',tagIds:chosen.length?chosen:localGuessTagIds(text),manualTagOverride:chosen.length>0,metrics:cm,metricMeta:meta,attachments:[],analysis:null,analysisRaw:'',followups:[]};
}

function renderManualTagPicker(targetId,selectedSet){
 const el=$(targetId);if(!el)return;
 const tags=[...state.tags].sort((a,b)=>Number(b.system)-Number(a.system)||a.name.localeCompare(b.name,'zh-CN'));
 el.innerHTML=(selectedSet.size===0?'<span class="auto-tag-note">✨ 当前：AI 自动分类</span>':'')+
 tags.map(t=>`<button type="button" class="manual-tag-option ${selectedSet.has(t.id)?'active':''}" data-id="${t.id}" style="--tag-color:${t.color}">${escapeHTML(t.name)}</button>`).join('');
 el.querySelectorAll('.manual-tag-option').forEach(btn=>btn.onclick=()=>{
   const id=btn.dataset.id;
   if(selectedSet.has(id))selectedSet.delete(id);else selectedSet.add(id);
   renderManualTagPicker(targetId,selectedSet);
 });
}
function renderComposerTagPickers(){
 renderManualTagPicker('#quickTagPicker',quickSelectedTagIds);
 renderManualTagPicker('#modalTagPicker',modalSelectedTagIds);
}
function resetComposerTags(source='dashboard'){
 if(source==='modal')modalSelectedTagIds.clear();else quickSelectedTagIds.clear();
 renderComposerTagPickers();
}
function openCreateTag(context='settings'){
 tagCreateContext=context;
 $('#newTagName').value='';
 openModal('tagCreateModal');
}

function clearComposer(){
 $('#quickText').value='';for(const id of ['#metricMood','#metricEnergy','#metricStress','#metricSleep','#metricWeight'])$(id).value='';
 quickSelectedTagIds.clear();clearImageState('dashboard');renderComposerTagPickers();
}
async function saveOnly(text,metrics={},source='dashboard'){
 const attachment=attachmentFor(source);if(!text.trim()&&!attachment)return;
 const selected=source==='modal'?[...modalSelectedTagIds]:[...quickSelectedTagIds];const actualText=text.trim()||attachment?.vision?.suggested_note||'[图片记录]';
 const e=buildEntry(actualText,metrics,'note',selected);if(attachment){e.attachments=[attachment];mergeVisionMetrics(e,attachment.vision)}await saveEntry(e);
 if(source==='modal'){closeModal('recordModal');$('#recordModalText').value='';modalSelectedTagIds.clear();clearImageState('modal');renderComposerTagPickers();setStatus('#recordModalStatus','已实时保存到手机本地。','success')}else{clearComposer();setStatus('#composerStatus','已实时保存到手机本地。','success')}renderAll();
}
async function analyzeText(text,metrics={},source='dashboard'){
 let attachment=attachmentFor(source);if(!text.trim()&&!attachment)return;const statusSel=source==='modal'?'#recordModalStatus':'#composerStatus';setStatus(statusSel,'已先保存到本地，正在检索相关历史并分析…');
 try{if(attachment&&!attachment.vision){await recognizeImage(source);attachment=attachmentFor(source)}}catch{}
 const selected=source==='modal'?[...modalSelectedTagIds]:[...quickSelectedTagIds];const actualText=text.trim()||attachment?.vision?.suggested_note||attachment?.vision?.summary||'[图片记录]';const entry=buildEntry(actualText,metrics,'processing',selected);if(attachment){entry.attachments=[attachment];mergeVisionMetrics(entry,attachment.vision)}await saveEntry(entry);
 try{const h=selectHistory(`${actualText} ${attachment?.vision?.summary||''}`,entry.id);const d=await api('/api/analyze',{profile:state.profile,summaries:state.summaries.slice(-8),active_plans:activePlansForAI(),pending:null,mode:h.mode,recent:serializeEntries(h.recent),relevant:serializeEntries(h.relevant),text:actualText,image_context:attachment?.vision||null,tag_catalog:tagCatalog(),tag_feedback:feedbackExamples()});entry.title=d.title||entry.title;if(!entry.manualTagOverride){const aiTags=tagIdsFromNames(d.tags||[]);entry.tagIds=aiTags.length?aiTags:localGuessTagIds(actualText)}mergeAIResultMetrics(entry,d);entry.importance=d.importance||entry.importance;
  if(d.need_clarification){entry.status='pending';await saveEntry(entry);await setPending({entryId:entry.id,questions:d.questions||[],createdAt:nowISO()});openPendingModal();setStatus(statusSel,'关键信息不足：已暂停判断，等待你补充。','success')}else{entry.status='analyzed';entry.brief=d.brief||'';entry.analysis=d.analysis||null;await saveEntry(entry);await setPending(null);openAnalysis(entry.id);setStatus(statusSel,'分析完成，并已保存到本地。','success')}
  if(source==='modal'){closeModal('recordModal');$('#recordModalText').value='';modalSelectedTagIds.clear();clearImageState('modal');renderComposerTagPickers()}else clearComposer();renderAll()
 }catch(err){entry.status='note';await saveEntry(entry);setStatus(statusSel,`分析失败，但记录已经保存在手机里：${err.message}`,'error');renderAll()}
}
async function submitPending(){
 const p=state.pending;if(!p)return;const reply=$('#pendingReply').value.trim();if(!reply)return;
 const entry=state.entries.find(e=>e.id===p.entryId);if(!entry){setStatus('#pendingStatus','找不到对应记录。','error');return}
 entry.followups=[...(entry.followups||[]),{time:nowISO(),questions:(p.questions||[]).map(q=>({question:q.question||q,reason:q.reason||''})),text:reply}];await saveEntry(entry);setStatus('#pendingStatus','补充内容已保存，正在继续分析…');
 const combined=`【原始问题】\n${entry.text}\n\n【历次追问与补充（按时间顺序，全部保留）】\n${(entry.followups||[]).map((f,n)=>`第${n+1}轮追问：${(f.questions||[]).map(q=>q.question||q).join('；')||'历史问题未保存'}\n用户回答：${f.text||f.answer||''}`).join('\n\n')}`;
 try{
  const h=selectHistory(combined,entry.id);const d=await api('/api/analyze',{profile:state.profile,summaries:state.summaries.slice(-8),active_plans:activePlansForAI(),pending:p.questions||[],mode:'deep',recent:serializeEntries(h.recent),relevant:serializeEntries(h.relevant),text:combined,followup:true,tag_catalog:tagCatalog(),tag_feedback:feedbackExamples()});
  entry.title=d.title||entry.title;
  if(!entry.manualTagOverride){const aiTags=tagIdsFromNames(d.tags||[]);if(aiTags.length)entry.tagIds=aiTags;}
  mergeAIResultMetrics(entry,d);entry.importance=d.importance||entry.importance;
  if(d.need_clarification){entry.status='pending';await saveEntry(entry);await setPending({entryId:entry.id,questions:d.questions||[],createdAt:nowISO()});$('#pendingReply').value='';renderPendingModal();setStatus('#pendingStatus','还缺少少量关键事实，新的问题已保存。')}
  else{entry.status='analyzed';entry.brief=d.brief||'';entry.analysis=d.analysis||null;await saveEntry(entry);await setPending(null);$('#pendingReply').value='';closeModal('pendingModal');openAnalysis(entry.id)}
  renderAll();
 }catch(err){setStatus('#pendingStatus',`分析失败，但你的补充已经保存在手机里：${err.message}`,'error')}
}

function setStatus(sel,text,type=''){const el=$(sel);if(!el)return;el.textContent=text;el.className=`status-line ${type==='error'?'error-text':type==='success'?'success-text':''}`}
function navigate(page){if(askBusy&&page!=='ask'){setStatus('#askStatus','识别或分析正在进行，请等待完成或暂停图片识别。');return}closeAskPanel(false);currentPage=page;document.body.classList.toggle('chat-page-open',page==='ask');if(page==='ask')requestAnimationFrame(sizeAskWorkspace);$$('.page').forEach(p=>p.classList.toggle('active',p.id===`page-${page}`));$$('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));window.scrollTo({top:0,behavior:'smooth'});if(page==='insights'){renderInsights();growthRender();}if(page==='records')renderRecords();if(page==='settings')renderSettings();if(page==='plans'){renderPlans();growthRenderExperiments();}if(page==='ask')renderAsk()}
function openModal(id){$('#'+id).classList.remove('hidden')}
function closeModal(id){$('#'+id).classList.add('hidden')}

function renderPendingMini(){
 const p=state.pending;$('#pendingMiniCard').classList.toggle('hidden',!p);$('#pendingMiniCard').parentElement.classList.toggle('hidden',!p);$('#pendingCount').textContent=p?String((p.questions||[]).length):'0';
 if(!p){$('#pendingMiniContent').innerHTML='目前没有待补充的问题。';return}
 const e=state.entries.find(x=>x.id===p.entryId);$('#pendingMiniContent').innerHTML=`<div class="record-title">${escapeHTML(e?.title||'有一条记录等待补充')}</div><div class="muted-copy" style="margin-top:7px">${escapeHTML((p.questions?.[0]?.question)||'需要补充信息')}</div><button class="text-btn" id="continuePendingMini">继续回答 →</button>`;$('#continuePendingMini')?.addEventListener('click',openPendingModal);
}
function openPendingModal(){if(!state.pending)return;renderPendingModal();openModal('pendingModal')}
function renderPendingModal(){
 const p=state.pending;if(!p)return;$('#pendingQuestions').innerHTML=(p.questions||[]).map((q,i)=>`<div class="analysis-section analysis-uncertainty"><h3>问题 ${i+1}</h3><p>${escapeHTML(q.question||q)}</p>${q.reason?`<div class="muted-copy">为什么要问：${escapeHTML(q.reason)}</div>`:''}</div>`).join('');
}

function importanceClass(x){return x==='high'?'importance-high':x==='medium'?'importance-medium':'importance-low'}
function renderTagChips(ids=[]){return ids.map(id=>{const t=tagById(id);return t?`<span class="tag-chip" style="--tag-color:${t.color}">${escapeHTML(t.name)}</span>`:''}).join('')}
function metricPills(m={},meta={}){const map={apple_sleep_hours:'睡眠总量h',apple_night_sleep_hours:'夜间睡眠h',apple_nap_hours:'午睡h',apple_workout_minutes:'运动min',steps:'步数',active_kcal:'活动kcal',resting_hr:'静息心率',heart_rate:'平均心率',hrv_ms:'HRV ms',mood:'心情',energy:'精力',stress:'压力',sleep_hours:'睡眠h',weight_kg:'体重kg',workout_minutes:'运动min',reading_minutes:'阅读min',sleep_recovery:'恢复感',calories_kcal:'热量kcal',protein_g:'蛋白质g',carbs_g:'碳水g',fat_g:'脂肪g'};return Object.entries(m||{}).filter(([k,v])=>map[k]&&v!==null&&v!==undefined).map(([k,v])=>{const mm=meta?.[k];const mark=mm?.source==='ai'||mm?.source==='ai_photo_estimate'||mm?.source==='user_corrected_photo_estimate'?'≈':'';const tip=mm?.source==='ai'?` title="AI估算 · 置信度 ${Math.round((mm.confidence||0)*100)}%${mm.reason?' · '+escapeHTML(mm.reason):''}"`:'';return `<span class="metric-pill ${mm?.source?.includes('estimate')||mm?.source==='ai'?'metric-ai':''}"${tip}>${map[k]} ${mark}${escapeHTML(v)}${['mood','energy','stress'].includes(k)?'/10':''}</span>`}).join('')}
function analysisSummary(e){return e.brief||e.analysis?.judgment||e.analysisRaw||''}
function followupText(e){return (e.followups||[]).map(f=>f.text||f.answer||'').join(' ')}
function completeRecordText(e){return [`【原始记录】\n${e.text||''}`,...(e.followups||[]).map((f,i)=>`【第${i+1}次补充 · ${f.time?new Date(f.time).toLocaleString():''}】\n${(f.questions||[]).map(q=>`Jarvis：${q.question||q}`).join('\n')}${(f.questions||[]).length?'\n':''}我的回答：${f.text||f.answer||''}`)].join('\n\n')}
function isLongRecordText(text=''){return text.length>120||(text.match(/\n/g)||[]).length>=4}
function renderTimelineCard(e,full=false){
 const date=new Date(e.createdAt),longText=isLongRecordText(e.text);return `<article class="${full?'record-card':'timeline-card'}" data-entry-id="${e.id}">
 <div class="record-top"><div style="display:flex;gap:9px"><span class="importance-dot ${importanceClass(e.importance)}"></span><div><div class="record-title">${escapeHTML(e.title||e.text.slice(0,28))}</div><div class="record-time">${date.toLocaleString()}</div></div></div><span class="status-badge">${e.status==='pending'?'待补充':e.status==='analyzed'?'已分析':e.status==='processing'?'分析中':'记录'}</span></div>
 <div class="record-text ${full?'record-text-long':'record-text-short'}" id="record-text-${e.id}">${escapeHTML(e.text)}</div>${longText?`<button class="text-btn record-expand-btn" data-id="${e.id}" aria-expanded="false">展开全文 ↓</button>`:''}${e.attachments?.[0]?.dataUrl?`<img class="record-thumb" src="${e.attachments[0].dataUrl}" alt="记录图片">`:''}${(e.followups||[]).length?`<div class="record-followup-hint">💬 已保存 ${(e.followups||[]).length} 次补充回答 · 点击「查看全文」可逐条查看</div>`:''}<div class="record-tags">${renderTagChips(e.tagIds)}</div>${metricPills(e.metrics,e.metricMeta)?`<div class="metric-pills">${metricPills(e.metrics,e.metricMeta)}</div>`:''}
 ${analysisSummary(e)?`<div class="analysis-preview">${escapeHTML(analysisSummary(e)).slice(0,220)}${analysisSummary(e).length>220?'…':''}</div>`:''}
 ${full?`<div class="record-actions"><button class="ghost-btn view-record-detail" data-id="${e.id}">查看全文</button>${e.status==='analyzed'?`<button class="ghost-btn view-analysis" data-id="${e.id}">查看分析</button>`:''}<button class="ghost-btn edit-tags" data-id="${e.id}">编辑标签</button>${e.status==='pending'?`<button class="ghost-btn continue-pending" data-id="${e.id}">继续回答</button>`:''}<button class="ghost-btn delete-entry" data-id="${e.id}">删除</button></div>`:`<div class="record-actions"><button class="ghost-btn view-record-detail" data-id="${e.id}">查看全文</button><button class="ghost-btn edit-tags" data-id="${e.id}">改标签</button>${e.status==='analyzed'?`<button class="ghost-btn view-analysis" data-id="${e.id}">看分析</button>`:''}</div>`}
 </article>`
}
function bindRecordActions(root=document){
 root.querySelectorAll('.record-expand-btn').forEach(b=>b.onclick=()=>{const text=document.getElementById(`record-text-${b.dataset.id}`);if(!text)return;const expanded=text.classList.toggle('expanded');b.textContent=expanded?'收起全文 ↑':'展开全文 ↓';b.setAttribute('aria-expanded',expanded?'true':'false')});
 root.querySelectorAll('.view-record-detail').forEach(b=>b.onclick=()=>openRecordDetail(b.dataset.id));
 root.querySelectorAll('.view-analysis').forEach(b=>b.onclick=()=>openAnalysis(b.dataset.id));root.querySelectorAll('.edit-tags').forEach(b=>b.onclick=()=>openTagEditor(b.dataset.id));root.querySelectorAll('.continue-pending').forEach(b=>b.onclick=()=>openPendingModal());root.querySelectorAll('.delete-entry').forEach(b=>b.onclick=()=>deleteEntry(b.dataset.id));
}

// New analyses read like a conversation; older stored reports keep their original layout.
function conversationalParagraph(text,cls=''){
 return typeof text==='string'&&text.trim()?`<p class="${cls}">${escapeHTML(text.trim())}</p>`:'';
}
function renderBehaviorPatterns(rows){
 const valid=Array.isArray(rows)?rows.filter(x=>typeof x?.behavior==='string'&&typeof x?.interpretation==='string'&&x.behavior.trim()&&x.interpretation.trim()).slice(0,6):[];
 return valid.length?`<div class="response-table-wrap"><table class="response-table"><thead><tr><th scope="col">你的表现</th><th scope="col">可能反映什么</th></tr></thead><tbody>${valid.map(x=>`<tr><td>${escapeHTML(x.behavior)}</td><td>${escapeHTML(x.interpretation)}</td></tr>`).join('')}</tbody></table></div>`:'';
}
function renderResponseList(items,ordered=false){
 const list=Array.isArray(items)?items.map(x=>typeof x==='string'?x:x?.action).filter(x=>typeof x==='string'&&x.trim()):[];
 const tag=ordered?'ol':'ul';return list.length?`<${tag}>${list.map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</${tag}>`:'';
}
function renderConversationalAnalysis(e,a){
 const observations=renderResponseList(a.observations),actions=renderResponseList(a.actions,true),unknown=renderResponseList(a.uncertainties);
 const opening=a.core||e.brief||'';
 const judgment=typeof a.judgment==='string'&&a.judgment.trim()!==String(opening).trim()?a.judgment:'';
 return `<div class="eyebrow">${renderTagChips(e.tagIds)}</div><h2 class="analysis-title">${escapeHTML(e.title||'分析')}</h2><div class="conversational-response">${conversationalParagraph(opening,'response-opening')}${renderBehaviorPatterns(a.behavior_patterns)}${observations?`<h3>我还注意到</h3>${observations}`:''}${conversationalParagraph(judgment)}${conversationalParagraph(a.psychology)}${actions?`<h3>你可以怎么做</h3>${actions}`:''}${a.plan_needed?conversationalParagraph(a.plan_suggestion):''}${unknown?`<details class="response-uncertainties"><summary>还不能确定的事</summary>${unknown}</details>`:''}</div><div class="record-actions"><button class="ghost-btn view-record-detail" data-id="${escapeHTML(e.id)}">查看原文与补充回答${(e.followups||[]).length?`（${e.followups.length}次）`:''}</button><button class="ghost-btn edit-tags" data-id="${escapeHTML(e.id)}">编辑标签</button></div>`;
}
function renderAnalysisHTML(e){
 const a=e.analysis||parseLegacyAnalysis(e.analysisRaw)||{};if(a.presentation==='conversational')return renderConversationalAnalysis(e,a);const list=(arr,ordered=false)=>Array.isArray(arr)&&arr.length?`<${ordered?'ol':'ul'}>${arr.map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</${ordered?'ol':'ul'}>`:'<p class="muted-copy">暂无</p>';
 return `<div class="eyebrow">${renderTagChips(e.tagIds)}</div><h2 class="analysis-title">${escapeHTML(e.title||'分析')}</h2>${e.brief?`<div class="analysis-brief">${escapeHTML(e.brief)}</div>`:''}
 <div class="analysis-section"><h3>问题核心</h3><p>${escapeHTML(a.core||'—')}</p></div>
 <div class="analysis-section"><h3>关键观察</h3>${list(a.observations)}</div>
 <div class="analysis-section analysis-judgment"><h3>Jarvis 的判断</h3><p>${escapeHTML(a.judgment||'—')}</p></div>${a.psychology?`<div class="analysis-section psychology-section"><h3>心理学 / 行为科学视角</h3><p>${escapeHTML(a.psychology)}</p></div>`:''}
 <div class="analysis-section analysis-actions"><h3>你现在怎么做</h3>${list(a.actions,true)}</div>
 ${a.plan_suggestion?`<div class="analysis-section"><h3>长期计划</h3><p>${escapeHTML(a.plan_suggestion)}</p></div>`:''}
 <div class="analysis-section analysis-uncertainty"><h3>仍有的不确定点</h3>${list(a.uncertainties)}</div>
 <div class="record-actions"><button class="ghost-btn view-record-detail" data-id="${e.id}">查看原文与补充回答${(e.followups||[]).length?`（${e.followups.length}次）`:''}</button><button class="ghost-btn edit-tags" data-id="${e.id}">编辑标签</button></div>`;
}
function openAnalysis(id){const e=state.entries.find(x=>x.id===id);if(!e)return;$('#analysisModalBody').innerHTML=renderAnalysisHTML(e);bindRecordActions($('#analysisModalBody'));openModal('analysisModal')}

function renderRecordDetail(e){
 const date=new Date(e.createdAt);
 const replies=(e.followups||[]);
 const history=replies.length?`<section class="record-followups"><div class="record-followup-heading">补充回答 · 共 ${replies.length} 次</div>${replies.map((f,i)=>`<article class="record-followup-item"><div class="record-followup-time">第 ${i+1} 次补充 ${f.time?`· ${escapeHTML(new Date(f.time).toLocaleString())}`:''}</div>${(f.questions||[]).length?`<div class="record-followup-questions">${(f.questions||[]).map(q=>`<p><strong>Jarvis 追问：</strong>${escapeHTML(q.question||q)}</p>`).join('')}</div>`:''}<div class="record-followup-answer">${escapeHTML(f.text||f.answer||'')}</div></article>`).join('')}</section>`:'<div class="muted-copy record-followup-empty">还没有补充回答。</div>';
 return `<div class="eyebrow">原始记录 · 完整时间线</div><h2 class="analysis-title">${escapeHTML(e.title||'记录详情')}</h2><div class="record-detail-meta">${date.toLocaleString()}${e.updatedAt&&e.updatedAt!==e.createdAt?` · 最近编辑 ${new Date(e.updatedAt).toLocaleString()}`:''}</div><div class="record-detail-original" id="recordDetailOriginal">${escapeHTML(e.text)}</div>${e.structured?renderStructuredDetail(e):''}${history}${e.attachments?.length?`<div class="record-detail-images">${e.attachments.filter(a=>a.dataUrl).map(a=>`<img class="record-detail-image" src="${a.dataUrl}" alt="记录图片">`).join('')}</div>`:''}<div class="record-tags">${renderTagChips(e.tagIds)}</div>${metricPills(e.metrics,e.metricMeta)?`<div class="metric-pills">${metricPills(e.metrics,e.metricMeta)}</div>`:''}${e.analysisStale?`<div class="record-edit-warning">原文在 AI 分析之后被修改过，现有分析可能基于旧内容。</div>`:''}<div class="record-actions">${e.healthImported?'':e.structured?`<button class="primary-btn small-btn edit-life-record" data-id="${e.id}">编辑${e.structured.kind==='sleep'?'睡眠':e.structured.kind==='nap'?'午睡':'餐食'}数据</button>`:`<button class="primary-btn small-btn edit-record-text" data-id="${e.id}">编辑原文</button>`}${e.status==='analyzed'?`<button class="secondary-btn small-btn view-analysis" data-id="${e.id}">查看 AI 分析</button>`:''}<button class="secondary-btn small-btn copy-record-text" data-id="${e.id}">复制全部内容</button><button class="secondary-btn small-btn delete-record-detail" data-id="${e.id}">删除</button>${e.status==='pending'?`<button class="secondary-btn small-btn continue-pending" data-id="${e.id}">继续补充</button>`:''}</div>`;
}
function openRecordDetail(id){const e=state.entries.find(x=>x.id===id);if(!e)return;$('#recordDetailModalBody').innerHTML=renderRecordDetail(e);bindRecordDetailActions();openModal('recordDetailModal')}
function bindRecordDetailActions(){const root=$('#recordDetailModalBody');if(!root)return;root.querySelectorAll('.view-analysis').forEach(b=>b.onclick=()=>{closeModal('recordDetailModal');openAnalysis(b.dataset.id)});root.querySelectorAll('.copy-record-text').forEach(b=>b.onclick=async()=>{const e=state.entries.find(x=>x.id===b.dataset.id);if(!e)return;try{await navigator.clipboard.writeText(completeRecordText(e));b.textContent='已复制 ✓';setTimeout(()=>b.textContent='复制全部内容',1200)}catch{alert('复制失败，请长按原文手动复制。')}});root.querySelectorAll('.edit-record-text').forEach(b=>b.onclick=()=>startRecordTextEdit(b.dataset.id));root.querySelectorAll('.edit-life-record').forEach(b=>b.onclick=()=>{closeModal('recordDetailModal');openLifeRecordById(b.dataset.id)});root.querySelectorAll('.continue-pending').forEach(b=>b.onclick=()=>{closeModal('recordDetailModal');openPendingModal()});root.querySelectorAll('.delete-record-detail').forEach(b=>b.onclick=async()=>{if(await deleteEntry(b.dataset.id))closeModal('recordDetailModal')})}
function startRecordTextEdit(id){const e=state.entries.find(x=>x.id===id);if(!e)return;$('#recordDetailModalBody').innerHTML=`<div class="eyebrow">编辑原始记录</div><h2 class="analysis-title">修改原文</h2><p class="muted-copy">这里保存的是你最初输入的完整内容。修改后不会自动覆盖已有 AI 分析。</p><textarea id="recordDetailEditText" class="tall record-edit-textarea">${escapeHTML(e.text)}</textarea><div class="modal-actions"><button class="secondary-btn cancel-record-edit" type="button">取消</button><button class="primary-btn save-record-edit" data-id="${e.id}" type="button">保存修改</button></div><div class="status-line" id="recordDetailEditStatus"></div>`;$('#recordDetailModalBody .cancel-record-edit').onclick=()=>openRecordDetail(id);$('#recordDetailModalBody .save-record-edit').onclick=()=>saveRecordTextEdit(id)}
async function saveRecordTextEdit(id){const e=state.entries.find(x=>x.id===id);if(!e)return;const text=$('#recordDetailEditText')?.value.trim()||'';if(!text){setStatus('#recordDetailEditStatus','原始记录不能为空。','error');return}if(text===e.text){openRecordDetail(id);return}e.text=text;e.analysisStale=Boolean(e.analysis||e.analysisRaw);await saveEntry(e);renderAll();openRecordDetail(id)}

async function deleteEntry(id){const imported=state.entries.find(e=>e.id===id)?.healthImported;if(!confirm(imported?'删除本机这条 Apple 健康记录，并在此设备阻止自动重新导入？云端仍保留。':'删除这条记录？这个操作会从手机本地数据库中删除。'))return false;if(imported){const ids=await metaGet('health_hidden_ids',[]);healthAudit.hidden=Array.from(new Set([...ids,id]));await metaSet('health_hidden_ids',[...new Set([...ids,id])]);}await dbDelete('entries',id);state.entries=state.entries.filter(e=>e.id!==id);if(recordSelectedId===id)recordSelectedId=null;if(state.pending?.entryId===id)await setPending(null);renderAll();return true;}

function openTagEditor(id){editingEntryId=id;tagCreateContext='edit';const e=state.entries.find(x=>x.id===id);if(!e)return;$('#tagEditChoices').innerHTML=state.tags.map(t=>`<label class="tag-choice"><input type="checkbox" value="${t.id}" ${(e.tagIds||[]).includes(t.id)?'checked':''}><span style="border-color:${t.color}44">${escapeHTML(t.name)}</span></label>`).join('');openModal('tagEditModal')}
async function saveEditedTags(){
 const e=state.entries.find(x=>x.id===editingEntryId);if(!e)return;const before=(e.tagIds||[]).map(tagName);const selected=$$('#tagEditChoices input:checked').map(x=>x.value);e.tagIds=selected;e.manualTagOverride=true;await saveEntry(e);const after=e.tagIds.map(tagName);if(JSON.stringify(before)!==JSON.stringify(after)){const f={id:uid(),createdAt:nowISO(),entryId:e.id,text:e.text,before,after};await dbPut('feedback',f);state.feedback.push(f)}closeModal('tagEditModal');renderAll();}
async function createTag(){
 const name=$('#newTagName').value.trim(),color=$('#newTagColor').value;if(!name)return;
 const existing=state.tags.find(t=>t.name===name);
 if(existing){
   if(tagCreateContext==='quick')quickSelectedTagIds.add(existing.id);
   if(tagCreateContext==='modal')modalSelectedTagIds.add(existing.id);
   alert('这个标签已经存在。');
   closeModal('tagCreateModal');renderComposerTagPickers();return;
 }
 const t={id:`custom-${uid()}`,name,color,system:false,keywords:[]};await dbPut('tags',t);state.tags.push(t);
 if(tagCreateContext==='quick')quickSelectedTagIds.add(t.id);
 if(tagCreateContext==='modal')modalSelectedTagIds.add(t.id);
 $('#newTagName').value='';closeModal('tagCreateModal');renderAll();renderComposerTagPickers();
 if(tagCreateContext==='edit'&&editingEntryId)openTagEditor(editingEntryId);
}
async function renameTag(id){const t=tagById(id);if(!t)return;const name=prompt('新的标签名称：',t.name);if(!name||name.trim()===t.name)return;if(state.tags.some(x=>x.id!==id&&x.name===name.trim())){alert('已有同名标签');return}t.name=name.trim();await dbPut('tags',t);renderAll()}
async function deleteTag(id){const t=tagById(id);if(!t)return;const msg=t.system?`删除内置标签“${t.name}”？现有记录不会删除，但该标签会从分类系统中移除。`:`删除标签“${t.name}”？现有记录不会删除。`;if(!confirm(msg))return;await dbDelete('tags',id);state.tags=state.tags.filter(x=>x.id!==id);for(const e of state.entries){if((e.tagIds||[]).includes(id)){e.tagIds=e.tagIds.filter(x=>x!==id);await dbPut('entries',e)}}for(const sp of state.spaces||[]){if((sp.tagIds||[]).includes(id)){sp.tagIds=sp.tagIds.filter(x=>x!==id);await dbPut('spaces',sp)}}if(activeRecordTag===id)activeRecordTag='all';renderAll()}

function recordKind(e){const k=e.structured?.kind;return k==='meal'?'meal':(k==='sleep'||k==='nap'||k==='health_sleep')?'sleep':(k==='health_activity'||k==='health_workout')?'health':'journal'}
function recordDay(e){const s=e.eventDate||e.structured?.day;return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)?s:dateKey(e.createdAt)}
function recordMonthKey(day){return day.slice(0,7)}
function changeRecordMonth(delta){
 const base=recordMonth==='all'?localDay().slice(0,7):recordMonth;
 const parts=(base||localDay().slice(0,7)).split('-').map(Number);
 const d=new Date(parts[0],parts[1]-1+delta,1);
 recordMonth=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
 recordPage=1;recordSelectedId=null;renderRecords();
}
function filteredEntries(){
 let arr=[...state.entries];
 const q=$('#recordSearch')?.value.trim().toLowerCase()||'';
 const status=$('#recordStatus')?.value||'all';
 if(recordMonth&&recordMonth!=='all')arr=arr.filter(e=>recordMonthKey(recordDay(e))===recordMonth);
 if(recordCategory!=='all')arr=arr.filter(e=>recordKind(e)===recordCategory);
 if(status!=='all')arr=arr.filter(e=>e.status===status);
 if(activeRecordTag!=='all')arr=arr.filter(e=>(e.tagIds||[]).includes(activeRecordTag));
 if(q)arr=arr.filter(e=>`${e.text||''} ${followupText(e)} ${e.title||''} ${analysisSummary(e)} ${(e.tagIds||[]).map(tagName).join(' ')}`.toLowerCase().includes(q));
 return arr.sort((a,b)=>recordDay(b).localeCompare(recordDay(a))||new Date(b.createdAt)-new Date(a.createdAt));
}
function renderRecordTagFilters(){
 const box=$('#recordTagFilters');if(!box)return;
 const counts=tagCounts(state.entries);
 box.innerHTML=`<button type="button" class="record-tag-chip ${activeRecordTag==='all'?'active':''}" data-tag="all">全部标签</button>`+
  state.tags.filter(t=>counts[t.id]).sort((a,b)=>(counts[b.id]||0)-(counts[a.id]||0)).map(t=>`<button type="button" class="record-tag-chip ${activeRecordTag===t.id?'active':''}" data-tag="${escapeHTML(t.id)}">${escapeHTML(t.name)} <small>${counts[t.id]}</small></button>`).join('');
 box.querySelectorAll('[data-tag]').forEach(b=>b.onclick=()=>{activeRecordTag=b.dataset.tag;recordPage=1;recordSelectedId=null;renderRecords()});
}
function recordTypeInfo(e){
 if(e.healthImported)return {symbol:e.structured?.kind==='health_sleep'?'☾':'♥',name:'Apple 健康',theme:e.structured?.kind==='health_sleep'?'sleep':'journal'};
 const kind=recordKind(e);
 if(kind==='meal')return {symbol:'◉',name:({'breakfast':'早餐','lunch':'午餐','dinner':'晚餐','snack':'加餐'})[e.structured?.mealType]||'饮食',theme:'meal'};
 if(kind==='sleep')return {symbol:e.structured?.kind==='nap'?'☀':'☾',name:e.structured?.kind==='nap'?'午睡':'睡眠',theme:'sleep'};
 return {symbol:'✎',name:'日常',theme:'journal'};
}
function recordShortSummary(e){
 if(e.healthImported)return e.text||'';
 if(recordKind(e)==='meal'){
   const kcal=e.metrics?.calories_kcal;
   return [e.structured?.description||e.text||'',Number.isFinite(Number(kcal))&&kcal!==null&&kcal!==undefined?`${Math.round(Number(kcal))} kcal`:''].filter(Boolean).join(' · ');
 }
 if(recordKind(e)==='sleep'){
   const hours=e.structured?.nightHours;
   const nap=e.structured?.napMinutes;
   return [Number.isFinite(Number(hours))&&hours!==null&&hours!==undefined?`夜间 ${hours} 小时`:'',nap!==null&&nap!==undefined?`午睡 ${nap} 分钟`:'',e.structured?.kind==='nap'?'午睡速记':''].filter(Boolean).join(' · ')||e.text||'';
 }
 return e.text||'';
}
function recordStatusName(e){return e.status==='pending'?'待补充':e.status==='analyzed'?'已分析':e.status==='processing'?'分析中':'已记录'}
function renderCompactRecord(e){
 const info=recordTypeInfo(e);const day=recordDay(e);const short=recordShortSummary(e).replace(/\s+/g,' ').slice(0,110);
 const title=(e.title||e.text||'未命名记录').trim();
 return `<button type="button" class="record-compact-row ${recordSelectedId===e.id?'selected':''}" data-record-id="${escapeHTML(e.id)}" aria-label="查看${escapeHTML(title)}详情" aria-pressed="${recordSelectedId===e.id?'true':'false'}">
  <span class="record-row-date"><b>${escapeHTML(day.slice(8))}</b><small>${escapeHTML(day.slice(5,7))}月</small></span>
  <span class="record-row-type ${info.theme}" aria-hidden="true">${info.symbol}</span>
  <span class="record-row-content"><span class="record-row-title">${escapeHTML(title)}</span><span class="record-row-summary">${escapeHTML(short)}</span></span>
  <span class="record-row-right"><small>${info.name}</small><span>›</span></span>
 </button>`;
}
function renderRecordPreview(){
 const host=$('#recordPreview');if(!host)return;
 const e=state.entries.find(x=>x.id===recordSelectedId);
 if(!e){host.innerHTML='<div class="record-preview-placeholder"><span>▧</span><strong>点选一条记录</strong><p>在右侧查看摘要、标签和操作。<br>手机端点击条目直接打开详情。</p></div>';return}
 const info=recordTypeInfo(e);const preview=recordShortSummary(e).slice(0,550);
 host.innerHTML=`<div class="record-preview-top"><div class="record-preview-type ${info.theme}">${info.symbol} ${info.name}</div><small>${escapeHTML(recordDay(e))}</small></div>
  <h2 class="record-preview-title">${escapeHTML(e.title||'记录详情')}</h2>
  <p class="record-preview-text">${escapeHTML(preview)}</p>
  ${e.attachments?.[0]?.dataUrl?`<img class="record-preview-image" src="${e.attachments[0].dataUrl}" alt="记录配图">`:''}
  <div class="record-preview-tags">${renderTagChips(e.tagIds)}</div>
  <div class="record-preview-status">${escapeHTML(recordStatusName(e))} · ${escapeHTML(new Date(e.createdAt).toLocaleString('zh-CN'))}</div>
  <div class="record-preview-actions">
   <button class="primary-btn" type="button" id="recordPreviewOpen">查看全文 / 编辑</button>
   ${e.status==='analyzed'?'<button type="button" class="secondary-btn" id="recordPreviewAnalysis">查看分析</button>':''}
   <button type="button" class="secondary-btn" id="recordPreviewTags">修改标签</button>
   <button type="button" class="secondary-btn record-preview-delete" id="recordPreviewDelete">删除记录</button>
  </div>`;
 host.querySelector('#recordPreviewOpen').onclick=()=>openRecordDetail(e.id);
 host.querySelector('#recordPreviewAnalysis')?.addEventListener('click',()=>openAnalysis(e.id));
 host.querySelector('#recordPreviewTags').onclick=()=>openTagEditor(e.id);
 host.querySelector('#recordPreviewDelete').onclick=()=>deleteEntry(e.id);
}
function renderRecords(){
 if(!$('#recordList'))return;
 // First view follows the latest month that actually contains data, otherwise today.
 if(recordMonth===null){const months=[...new Set(state.entries.map(e=>recordMonthKey(recordDay(e))))].sort();const current=localDay().slice(0,7);recordMonth=months.includes(current)?current:(months[months.length-1]||current)}
 const q=$('#recordSearch')?.value.trim()||'';
 const monthly=recordMonth==='all'?state.entries:state.entries.filter(e=>recordMonthKey(recordDay(e))===recordMonth);
 for(const kind of ['all','journal','sleep','meal','health']){
  const count=kind==='all'?monthly.length:monthly.filter(e=>recordKind(e)===kind).length;
  const label=$(`[data-record-count="${kind}"]`);if(label)label.textContent=count;
 }
 $$('#recordCategoryTabs [data-record-kind]').forEach(b=>{
  const active=b.dataset.recordKind===recordCategory;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));
 });
 $('#recordMonthLabel').textContent=recordMonth==='all'?'全部日期':recordMonth.replace('-','年')+'月';
 $('#recordAllMonths').classList.toggle('active',recordMonth==='all');
 $('#recordThisMonth').classList.toggle('active',recordMonth===localDay().slice(0,7));
 renderRecordTagFilters();
 const arr=filteredEntries();
 const pageSize=window.innerWidth<=820?5:8;
 recordPageSize=pageSize;
 const pages=Math.max(1,Math.ceil(arr.length/pageSize));recordPage=Math.max(1,Math.min(recordPage,pages));
 const visible=arr.slice((recordPage-1)*pageSize,recordPage*pageSize);
 if(!visible.some(e=>e.id===recordSelectedId))recordSelectedId=visible[0]?.id||null;
 $('#recordList').innerHTML=visible.map(renderCompactRecord).join('');
 $('#recordEmpty').classList.toggle('hidden',arr.length>0);
 $('#recordResultLabel').textContent=({'all':'全部记录','journal':'日常记录','sleep':'睡眠记录','meal':'饮食记录','health':'活动与运动'})[recordCategory];
 $('#recordResultCount').textContent=`${q?'搜索 · ':''}共 ${arr.length} 条`;
 $('#recordPager').classList.toggle('hidden',arr.length===0||pages<=1);
 $('#recordPageInfo').textContent=`${recordPage} / ${pages}`;
 $('#recordPrevPage').disabled=recordPage<=1;$('#recordNextPage').disabled=recordPage>=pages;
 $('#recordList').querySelectorAll('[data-record-id]').forEach(b=>b.onclick=()=>{
  recordSelectedId=b.dataset.recordId;
  if(window.innerWidth<=820){openRecordDetail(recordSelectedId)}
  else {renderRecords()}
 });
 renderRecordPreview();
}
function tagCounts(entries){const c={};for(const e of entries)for(const id of e.tagIds||[])c[id]=(c[id]||0)+1;return c}
function dateKey(d){const x=new Date(d);return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`}
function streakDays(){const days=[...new Set(state.entries.map(e=>dateKey(e.createdAt)))].sort().reverse();if(!days.length)return 0;let streak=0,cur=new Date();cur.setHours(0,0,0,0);for(let i=0;i<400;i++){const k=dateKey(cur);if(days.includes(k)){streak++;cur.setDate(cur.getDate()-1)}else if(i===0){cur.setDate(cur.getDate()-1)}else break}return streak}
function recentEntries(days){return state.entries.filter(e=>(Date.now()-new Date(e.createdAt))/86400000<=days)}
function renderDashboard(){
 const monthStart=new Date();monthStart.setDate(1);monthStart.setHours(0,0,0,0);$('#statMonth').textContent=state.entries.filter(e=>new Date(e.createdAt)>=monthStart).length;$('#statStreak').textContent=streakDays();$('#statPlans').textContent=state.plans.filter(p=>p.status!=='done').length;const c=tagCounts(recentEntries(30)),top=Object.entries(c).sort((a,b)=>b[1]-a[1])[0];$('#statTopTag').textContent=top?tagName(top[0]):'—';
 const recent=[...state.entries].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).filter(e=>!e.healthImported).slice(0,3);$('#dashboardTimeline').innerHTML=recent.length?recent.map(e=>renderTimelineCard(e,false)).join(''):'<div class="muted-copy">还没有记录。先写下今天发生的第一件事。</div>';
 bindRecordActions($('#dashboardTimeline'));
 renderPendingMini();renderFocusSummary();renderTagBars('#dashboardTagBars',recentEntries(30));renderTrend('#dashboardTrendCanvas','#dashboardTrendEmpty',$('#dashboardMetricSelect').value,recentEntries(30));
 const name=state.profile.name?.trim();$('#greetingTitle').textContent=name?`${name}，今天发生了什么？`:'今天想记录什么？';
}
function renderFocusSummary(){const r=recentEntries(14).filter(e=>!e.healthImported),c=tagCounts(r),top=Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([id])=>tagName(id));const pending=state.pending?'还有一件事等待你补充信息。':'';const plans=state.plans.filter(p=>p.status!=='done');let s='';if(top.length)s+=`最近两周，你记录最多的是「${top.join('」和「')}」。`;if(plans.length)s+=` 当前有 ${plans.length} 个长期计划在推进。`;if(pending)s+=` ${pending}`;$('#focusSummary').textContent=s||'记录几天后，这里会自动显示你的近期重点。'}

function aggregateMetric(entries,key){const by={},sumKeys=new Set(['calories_kcal','protein_g','carbs_g','fat_g','apple_workout_minutes']);for(const e of entries){if(!healthMetricEligible(e,key))continue;const v=e.metrics?.[key];if(v===undefined||v===null||Number.isNaN(Number(v)))continue;const k=e.eventDate||dateKey(e.createdAt);by[k]=by[k]||[];by[k].push(Number(v))}return Object.entries(by).sort((a,b)=>a[0].localeCompare(b[0])).map(([date,vals])=>({date,value:key==='weight_kg'?vals[vals.length-1]:sumKeys.has(key)?vals.reduce((a,b)=>a+b,0):vals.reduce((a,b)=>a+b,0)/vals.length}))}
function setupCanvas(canvas){const rect=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;canvas.width=Math.max(1,Math.floor(rect.width*dpr));canvas.height=Math.max(1,Math.floor(rect.height*dpr));const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);return{ctx,w:rect.width,h:rect.height}}
function renderTrend(canvasSel,emptySel,key,entries){const canvas=$(canvasSel),empty=$(emptySel);if(!canvas)return;const pts=aggregateMetric(entries,key);empty.classList.toggle('hidden',pts.length>=2);canvas.classList.toggle('hidden',pts.length<2);if(pts.length<2)return;requestAnimationFrame(()=>drawLine(canvas,pts,key))}
function drawLine(canvas,pts,key){const {ctx,w,h}=setupCanvas(canvas);ctx.clearRect(0,0,w,h);const pad={l:38,r:14,t:18,b:30};let vals=pts.map(p=>p.value),min=Math.min(...vals),max=Math.max(...vals);if(key==='mood'||key==='energy'||key==='stress'){min=1;max=10}else if(max-min<1){min-=1;max+=1}else{const d=(max-min)*.15;min-=d;max+=d}const light=document.documentElement.dataset.theme==='light';ctx.strokeStyle=light?'rgba(52,111,102,.12)':'rgba(137,187,211,.11)';ctx.lineWidth=1;ctx.font='10px system-ui';ctx.fillStyle=light?'#718989':'#607b8d';for(let i=0;i<4;i++){const y=pad.t+(h-pad.t-pad.b)*i/3;ctx.beginPath();ctx.moveTo(pad.l,y);ctx.lineTo(w-pad.r,y);ctx.stroke();const v=max-(max-min)*i/3;ctx.fillText(['sleep_hours','apple_sleep_hours','apple_night_sleep_hours','apple_nap_hours','weight_kg','sleep_recovery','hrv_ms','resp_rate','distance_km'].includes(key)?v.toFixed(1):Math.round(v),4,y+3)}const x=i=>pad.l+(w-pad.l-pad.r)*(pts.length===1?0:i/(pts.length-1)),y=v=>pad.t+(max-v)/(max-min)*(h-pad.t-pad.b);const grad=ctx.createLinearGradient(0,0,w,0);grad.addColorStop(0,light?'#267e73':'#72d8ff');grad.addColorStop(1,light?'#78b9a1':'#8ce6c2');ctx.strokeStyle=grad;ctx.lineWidth=2.5;ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(x(i),y(p.value)):ctx.moveTo(x(i),y(p.value)));ctx.stroke();pts.forEach((p,i)=>{ctx.fillStyle=light?'#2a8b7b':'#b9f1ff';ctx.beginPath();ctx.arc(x(i),y(p.value),3.3,0,Math.PI*2);ctx.fill()});const labelCount=Math.min(4,pts.length);for(let j=0;j<labelCount;j++){const idx=Math.round(j*(pts.length-1)/(labelCount-1||1)),d=pts[idx].date.slice(5);ctx.fillStyle=light?'#718989':'#607b8d';ctx.fillText(d,x(idx)-14,h-8)}}
function renderTagBars(sel,entries){const el=$(sel),c=tagCounts(entries),rows=Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,8),max=rows[0]?.[1]||1;if(!rows.length){el.innerHTML='<div class="muted-copy">还没有足够数据。</div>';return}el.innerHTML=rows.map(([id,n])=>{const t=tagById(id);return `<div class="tag-bar-row"><div class="tag-bar-name">${escapeHTML(t?.name||id)}</div><div class="tag-bar-track"><div class="tag-bar-fill" style="width:${n/max*100}%;${t?`background:linear-gradient(90deg,${t.color},#8ce6c2)`:''}"></div></div><div class="tag-bar-count">${n}</div></div>`}).join('')}
function averageMetric(entries,key){if(INSIGHT_METRICS.includes(key)&&['apple_workout_minutes','apple_sleep_hours','apple_night_sleep_hours','apple_nap_hours','steps','active_kcal','resting_hr','heart_rate','hrv_ms','resp_rate','distance_km'].includes(key)){const pts=aggregateMetric(entries,key);return pts.length?pts.reduce((a,b)=>a+b.value,0)/pts.length:null}const vals=entries.map(e=>e.metrics?.[key]).filter(v=>v!==undefined&&v!==null&&!Number.isNaN(Number(v))).map(Number);return vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null}
function insightEntries(){const v=$('#insightRange').value;if(v==='all')return state.entries;return recentEntries(Number(v))}
function renderInsights(){const arr=insightEntries();renderInsightLifestyleStats(insightAllInRange($('#insightIncludeSensitive')?.checked||false));$('#insightRecords').textContent=arr.length;const mood=averageMetric(arr,'mood'),energy=averageMetric(arr,'energy'),stress=averageMetric(arr,'stress'),sleep=averageMetric(arr,'sleep_hours');$('#insightMood').textContent=mood===null?'—':mood.toFixed(1);$('#insightEnergy').textContent=energy===null?'—':energy.toFixed(1);$('#insightStress').textContent=stress===null?'—':stress.toFixed(1);$('#insightSleep').textContent=sleep===null?'—':`${sleep.toFixed(1)}h`;const c=tagCounts(arr),top=Object.entries(c).sort((a,b)=>b[1]-a[1])[0];$('#insightTopTag').textContent=top?tagName(top[0]):'—';renderTrend('#insightTrendCanvas','#insightTrendEmpty',$('#insightMetricSelect').value,arr);renderTagBars('#insightTagBars',arr);renderInsightFocusOptions(tagCounts(insightAllInRange($('#insightIncludeSensitive').checked)));renderInsightScanPreview();renderInsightHistory();renderInsightExperiments()}
function planProgressAdvice(p){const a=p.lastReview;if(!a)return'';return `<div class="plan-section"><div class="eyebrow">最近复盘 · ${escapeHTML(a.status||'')}</div><div class="muted-copy" style="margin-top:6px">${escapeHTML(a.summary||a.advice||'')}</div>${a.next_actions?.length?`<ul class="plan-list">${a.next_actions.map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</ul>`:''}</div>`}
function renderPlans(){const list=$('#planList'),arr=[...state.plans].sort((a,b)=>new Date(b.updatedAt||b.createdAt)-new Date(a.updatedAt||a.createdAt));$('#planEmpty').classList.toggle('hidden',arr.length>0);list.innerHTML=arr.map(p=>{const spec=p.spec||{};return `<article class="plan-card" data-plan-id="${p.id}"><div class="card-head"><div><h3>${escapeHTML(p.title||p.goal)}</h3><div class="plan-meta"><span>${escapeHTML(p.status||'active')}</span><span>${spec.duration_weeks?`${spec.duration_weeks} 周`:''}</span><span>进度 ${Math.round(p.progress||0)}%</span></div></div><button class="ghost-btn plan-delete" data-id="${p.id}">删除</button></div><div class="progress-track"><div class="progress-fill" style="width:${clamp(p.progress||0,0,100)}%"></div></div>${spec.success_metrics?.length?`<div class="plan-section"><div class="eyebrow">成功标准</div><ul class="plan-list">${spec.success_metrics.map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</ul></div>`:''}${spec.milestones?.length?`<details class="plan-section"><summary>查看阶段里程碑</summary><div>${spec.milestones.map(m=>`<div style="margin-top:10px"><b>${escapeHTML(m.period||'')}</b> · ${escapeHTML(m.objective||'')}<ul class="plan-list">${(m.checklist||[]).map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</ul></div>`).join('')}</div></details>`:''}${spec.first_7_days?.length?`<details class="plan-section" open><summary>前7天行动清单</summary><div>${spec.first_7_days.map(d=>`<div style="margin-top:9px"><b>${escapeHTML(d.day||'')}</b><ul class="plan-list">${(d.tasks||[]).map(t=>`<li>${escapeHTML(typeof t==='string'?t:t.task||'')}${typeof t==='object'&&t.minutes?` · ${escapeHTML(t.minutes)}分钟`:''}</li>`).join('')}</ul></div>`).join('')}</div></details>`:''}${spec.weekly_template?.length?`<details class="plan-section"><summary>每周固定安排</summary><div>${spec.weekly_template.map(d=>`<div style="margin-top:9px"><b>${escapeHTML(d.day||'')}</b><ul class="plan-list">${(d.tasks||[]).map(t=>`<li>${escapeHTML(typeof t==='string'?t:t.task||'')}${typeof t==='object'&&t.minutes?` · ${escapeHTML(t.minutes)}分钟`:''}</li>`).join('')}</ul></div>`).join('')}</div></details>`:''}${spec.review_rules?.length?`<details class="plan-section"><summary>复盘与调整规则</summary><ul class="plan-list">${spec.review_rules.map(x=>`<li>${escapeHTML(x)}</li>`).join('')}${(spec.fallback_rules||[]).map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</ul></details>`:''}${planProgressAdvice(p)}<div class="plan-section"><div class="eyebrow">汇报进度</div><textarea class="checkin-area" data-plan-input="${p.id}" placeholder="例如：这周完成3次训练，周三加班没练，睡眠一般。"></textarea><button class="secondary-btn plan-review" data-id="${p.id}" style="width:100%;margin-top:8px">让 Jarvis 复盘并调整下一步</button><div class="status-line" data-plan-status="${p.id}"></div></div></article>`}).join('');$$('.plan-review').forEach(b=>b.onclick=()=>reviewPlan(b.dataset.id));$$('.plan-delete').forEach(b=>b.onclick=()=>deletePlan(b.dataset.id))}
async function createPlan(){const goal=$('#planGoal').value.trim();if(!goal)return;const btn=$('#createPlanBtn');btn.disabled=true;setStatus('#planCreateStatus','正在拆解里程碑、每周清单和复盘规则…');try{const d=await api('/api/plan',{profile:state.profile,goal,current:$('#planCurrent').value.trim(),constraints:$('#planConstraints').value.trim(),deadline:$('#planDeadline').value,time_budget:$('#planTime').value.trim(),pace:$('#planPace').value,metric:$('#planMetric').value.trim(),summaries:state.summaries.slice(-4)});const p={id:uid(),createdAt:nowISO(),updatedAt:nowISO(),status:'active',progress:0,goal,title:d.plan_title||goal,spec:d,lastReview:null};await savePlan(p);closeModal('planCreateModal');for(const id of ['#planGoal','#planCurrent','#planConstraints','#planDeadline','#planTime','#planMetric'])$(id).value='';renderAll()}catch(e){setStatus('#planCreateStatus',e.message,'error')}finally{btn.disabled=false}}
async function reviewPlan(id){const p=state.plans.find(x=>x.id===id),input=$(`[data-plan-input="${id}"]`),statusEl=`[data-plan-status="${id}"]`;if(!p||!input.value.trim())return;setStatus(statusEl,'进度汇报已保存，正在复盘…');const checkin=input.value.trim();const log=buildEntry(`[计划进度] ${p.title||p.goal}：${checkin}`,{},'note');log.tagIds=['plan'];await saveEntry(log);try{const d=await api('/api/progress',{profile:state.profile,plan:p,checkin,recent:serializeEntries(state.entries.slice(-25))});p.progress=d.progress_percent??p.progress;p.lastReview={...d,createdAt:nowISO()};p.status=d.plan_status||p.status;await savePlan(p);log.analysis={core:`计划「${p.title||p.goal}」的进度复盘`,observations:d.observations||[],judgment:d.summary||d.advice||'',actions:d.next_actions||[],plan_needed:true,plan_suggestion:(d.adjustments||[]).join('；'),uncertainties:[]};log.status='analyzed';log.brief=d.summary||'';await saveEntry(log);renderAll()}catch(e){setStatus(statusEl,e.message,'error')}}
async function deletePlan(id){if(!confirm('删除这个长期计划？相关历史记录不会删除。'))return;await dbDelete('plans',id);state.plans=state.plans.filter(p=>p.id!==id);renderAll()}

function renderSettings(){renderTagManager();fillProfile();renderSummaries()}
function renderTagManager(){const counts=tagCounts(state.entries);$('#tagManagerList').innerHTML=[...state.tags].sort((a,b)=>(counts[b.id]||0)-(counts[a.id]||0)).map(t=>`<div class="tag-manager-item"><div class="tag-manager-left"><span class="tag-color-dot" style="background:${t.color}"></span><div><div class="tag-manager-name">${escapeHTML(t.name)}</div><div class="tag-count">${counts[t.id]||0} 条记录${t.system?' · 系统标签':' · 自定义'}</div></div></div><div class="tag-manager-actions"><button class="tiny-btn rename-tag" data-id="${t.id}">改名</button><button class="tiny-btn delete-tag" data-id="${t.id}">删除</button></div></div>`).join('');$$('.rename-tag').forEach(b=>b.onclick=()=>renameTag(b.dataset.id));$$('.delete-tag').forEach(b=>b.onclick=()=>deleteTag(b.dataset.id))}
function fillProfile(){const p=state.profile;const map={profileName:'name',profileAge:'age',profileSex:'sex',profileHeight:'height',profileWeight:'weight',profileJob:'job',profileSchedule:'schedule',profileGoals:'goals',profileValues:'values',profileNotes:'notes'};for(const [id,k] of Object.entries(map))$('#'+id).value=p[k]||''}
async function saveProfile(){const map={profileName:'name',profileAge:'age',profileSex:'sex',profileHeight:'height',profileWeight:'weight',profileJob:'job',profileSchedule:'schedule',profileGoals:'goals',profileValues:'values',profileNotes:'notes'},p={};for(const [id,k] of Object.entries(map))p[k]=$('#'+id).value.trim();state.profile=p;await metaSet('profile',p);setStatus('#profileStatus','长期档案已实时保存在手机本地。','success');renderDashboard();scheduleLocalSnapshot()}
function renderSummaries(){const el=$('#summaryList');el.innerHTML=state.summaries.length?[...state.summaries].sort((a,b)=>a.days-b.days).map(s=>`<div class="summary-item"><div class="summary-title">最近 ${s.days} 天 · ${new Date(s.updatedAt||Date.now()).toLocaleDateString()}</div><div class="summary-text">${escapeHTML(s.summary||'')}</div>${s.patterns?.length?`<div class="record-tags" style="margin-top:7px">${s.patterns.slice(0,4).map(x=>`<span class="metric-pill">${escapeHTML(x)}</span>`).join('')}</div>`:''}</div>`).join(''):'<div class="muted-copy">还没有阶段总结。</div>'}
async function updateSummary(days){const arr=state.entries.filter(e=>(Date.now()-new Date(e.createdAt))/86400000<=days);if(!arr.length){setStatus('#summaryStatus','这个时间范围还没有记录。');return}setStatus('#summaryStatus',`正在整理最近 ${days} 天的长期记忆…`);try{const d=await api('/api/summarize',{profile:state.profile,days,entries:serializeEntries(arr.filter(e=>!e.healthImported||Object.keys(e.metrics||{}).every(k=>healthMetricEligible(e,k))).slice(-350)),plans:activePlansForAI()});const s={days,updatedAt:nowISO(),...d};await dbPut('summaries',s);const i=state.summaries.findIndex(x=>x.days===days);if(i>=0)state.summaries[i]=s;else state.summaries.push(s);renderSummaries();setStatus('#summaryStatus','阶段总结已更新。','success')}catch(e){setStatus('#summaryStatus',e.message,'error')}}

async function exportData(){const data=await collectBackup();const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`jarvis-v5-2-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);setStatus('#backupStatus','备份文件已生成。iPhone 可选择保存到“文件 → 我的 iPhone”。','success')}
async function collectBackup(){return{version:'5.9.0',exportedAt:nowISO(),profile:state.profile,pending:state.pending,entries:state.entries,plans:state.plans,summaries:state.summaries,tags:state.tags,feedback:state.feedback,spaces:state.spaces,conversations:state.conversations,topics:state.topics,insightReports:state.insightReports,actionExperiments:state.actionExperiments,growth:state.growth}}
async function applyBackupData(d){if(!Array.isArray(d.entries))throw new Error('备份格式不正确');for(const s of ['entries','plans','summaries','tags','feedback','spaces','conversations','topics','insightReports','actionExperiments'])await dbClear(s);for(const x of d.entries||[])await dbPut('entries',x);for(const x of d.plans||[])await dbPut('plans',x);for(const x of d.summaries||[])await dbPut('summaries',x);for(const x of d.tags?.length?d.tags:DEFAULT_TAGS)await dbPut('tags',x);for(const x of d.feedback||[])await dbPut('feedback',x);for(const x of d.spaces||[])await dbPut('spaces',x);for(const x of d.conversations||[])await dbPut('conversations',x);for(const x of d.topics||[])await dbPut('topics',x);for(const x of d.insightReports||[])await dbPut('insightReports',x);for(const x of d.actionExperiments||[])await dbPut('actionExperiments',x);if(!(d.spaces||[]).length)await seedSpaces();await metaSet('profile',d.profile||{});await metaSet('pending',d.pending||null);await metaSet('growth_v57',d.growth||growthDefaults());await loadState();await migrateLegacyTopics();selectedTopicId=null;growthReportId=null;if($('#growthReportContent'))$('#growthReportContent').innerHTML='';renderAll();growthInit()}
async function importData(file){const d=JSON.parse(await file.text());await applyBackupData(d);setStatus('#backupStatus','备份已导入。','success')}
async function createSnapshot(auto=false){const data=await collectBackup(),snap={id:uid(),createdAt:nowISO(),auto,data};await dbPut('snapshots',snap);let all=(await dbGetAll('snapshots')).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));for(const x of all.slice(10))await dbDelete('snapshots',x.id);await metaSet('last_snapshot_at',snap.createdAt);if(!auto)setStatus('#backupStatus','已在手机本地创建恢复点。','success')}
let snapshotTimer=null;function scheduleLocalSnapshot(){if(snapshotTimer)clearTimeout(snapshotTimer);snapshotTimer=setTimeout(async()=>{const last=await metaGet('last_snapshot_at',null);if(!last||Date.now()-new Date(last)>6*3600000)createSnapshot(true)},1200)}
async function restoreSnapshot(){const all=(await dbGetAll('snapshots')).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));if(!all.length){setStatus('#backupStatus','还没有本地恢复点。');return}const s=all[0];if(!confirm(`恢复到 ${new Date(s.createdAt).toLocaleString()} 的本地恢复点？当前数据会被替换。`))return;await applyBackupData(s.data);setStatus('#backupStatus','已恢复最近的本地恢复点。','success')}

// ----- v5 multimodal / metrics / deep insights / Ask Jarvis -----
function imageStateFor(source){return source==='modal'?modalImage:source==='ask'?askImage:quickImage}
function setImageState(source,value){if(source==='modal')modalImage=value;else if(source==='ask')askImage=value;else quickImage=value;renderImagePreview(source)}
function clearImageState(source){setImageState(source,null)}
function imageEls(source){if(source==='modal')return{input:'#modalImageInput',preview:'#modalImagePreview',recognize:'#modalRecognizeBtn',text:'#recordModalText'};if(source==='ask')return{input:'#askImageInput',preview:'#askImagePreview',recognize:null,text:'#askText'};return{input:'#quickImageInput',preview:'#quickImagePreview',recognize:'#quickRecognizeBtn',text:'#quickText'}}
function renderImagePreview(source){const st=imageStateFor(source),els=imageEls(source),box=$(els.preview);if(!box)return;if(!st){box.classList.add('hidden');box.innerHTML='';if(els.recognize)$(els.recognize)?.classList.add('hidden');return}box.classList.remove('hidden');box.innerHTML=`<img src="${st.dataUrl}" alt="待分析图片"><div class="image-preview-meta"><b>${escapeHTML(st.name||'图片')}</b><span>${st.vision?'已识别':'等待识别'}</span><button type="button" class="tiny-btn remove-image">移除</button></div>${st.vision?`<div class="vision-note">${escapeHTML(st.vision.summary||st.vision.description||'已完成识别')}</div>`:''}`;box.querySelector('.remove-image').onclick=()=>clearImageState(source);if(els.recognize)$(els.recognize)?.classList.remove('hidden')}
async function compressImage(file){return new Promise((resolve,reject)=>{const img=new Image(),url=URL.createObjectURL(file);img.onload=()=>{try{const max=1280,scale=Math.min(1,max/Math.max(img.width,img.height)),w=Math.max(1,Math.round(img.width*scale)),h=Math.max(1,Math.round(img.height*scale)),c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);const dataUrl=c.toDataURL('image/jpeg',.78);URL.revokeObjectURL(url);resolve({dataUrl,name:file.name||'image.jpg',width:w,height:h})}catch(e){reject(e)}};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('图片读取失败'))};img.src=url})}
async function chooseImage(source,file){if(!file)return;try{const x=await compressImage(file);setImageState(source,{...x,vision:null})}catch(e){alert(e.message)}}
async function recognizeImage(source){const st=imageStateFor(source);if(!st)return null;const statusSel=source==='modal'?'#recordModalStatus':source==='ask'?'#askStatus':'#composerStatus';setStatus(statusSel,'正在识别图片内容…');try{const d=await api('/api/vision',{image:st.dataUrl,tag_catalog:tagCatalog(),profile:state.profile});st.vision=d;setImageState(source,st);if(source!=='ask'&&d.suggested_note){const el=$(imageEls(source).text);if(el&&!el.value.trim())el.value=d.suggested_note}setStatus(statusSel,'图片识别完成。','success');return d}catch(e){setStatus(statusSel,`识图失败：${e.message}`,'error');throw e}}
function attachmentFor(source){const st=imageStateFor(source);return st?{kind:'image',name:st.name,dataUrl:st.dataUrl,vision:st.vision||null}:null}
function mergeAIResultMetrics(entry,d){entry.metricMeta=entry.metricMeta||{};entry.metrics=entry.metrics||{};for(const [k,v] of Object.entries(cleanMetrics(d.metrics||{}))){if(['manual','vision'].includes(entry.metricMeta?.[k]?.source))continue;entry.metrics[k]=v;entry.metricMeta[k]={source:'ai',confidence:Number(d.metric_meta?.[k]?.confidence||0.6),reason:d.metric_meta?.[k]?.reason||'根据记录内容估算'}}}
function mergeVisionMetrics(entry,vision){if(!vision)return;entry.metricMeta=entry.metricMeta||{};entry.metrics=entry.metrics||{};for(const [k,v] of Object.entries(cleanMetrics(vision.metrics||{}))){if(entry.metricMeta?.[k]?.source==='manual')continue;entry.metrics[k]=v;entry.metricMeta[k]={source:'vision',confidence:0.95,reason:'从图片中明确识别出的数值'}}if(!entry.manualTagOverride){const ids=tagIdsFromNames(vision.tags||[]);if(ids.length)entry.tagIds=ids}}
function metricCoverage(entries){const keys=['mood','energy','stress','sleep_hours','weight_kg','workout_minutes','reading_minutes'],o={};for(const k of keys)o[k]={count:entries.filter(e=>e.metrics?.[k]!==undefined&&e.metrics?.[k]!==null).length,total:entries.length};return o}
function tagCooccurrence(entries){const c={};for(const e of entries){const ids=[...new Set(e.tagIds||[])];for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){const a=tagName(ids[i]),b=tagName(ids[j]),k=[a,b].sort().join(' + ');c[k]=(c[k]||0)+1}}return Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,12).map(([pair,count])=>({pair,count}))}

// ----- v5.1 comprehensive insight engine -----
const INSIGHT_METRICS=['apple_sleep_hours','apple_night_sleep_hours','apple_nap_hours','apple_workout_minutes','steps','active_kcal','resting_hr','heart_rate','hrv_ms','resp_rate','distance_km','mood','energy','stress','sleep_hours','sleep_recovery','calories_kcal','protein_g','carbs_g','fat_g','weight_kg','workout_minutes','reading_minutes'];
const INSIGHT_METRIC_NAMES={apple_sleep_hours:'Apple 健康睡眠总量',apple_night_sleep_hours:'Apple 夜间睡眠（分段识别）',apple_nap_hours:'Apple 午睡（分段识别）',apple_workout_minutes:'Apple 健康运动分钟',steps:'步数',active_kcal:'活动热量',resting_hr:'静息心率',heart_rate:'平均心率',hrv_ms:'HRV',resp_rate:'呼吸频率',distance_km:'步行跑步距离',mood:'心情',energy:'精力',stress:'压力',sleep_hours:'睡眠',sleep_recovery:'醒后恢复感',calories_kcal:'已记录热量',protein_g:'已记录蛋白质',carbs_g:'已记录碳水',fat_g:'已记录脂肪',weight_kg:'体重',workout_minutes:'运动',reading_minutes:'阅读'};
const INSIGHT_DOMAINS={relationship:['love','social','family'],sleep:['sleep'],diet:['diet'],mood:['emotion'],study:['study','reading'],work:['work'],fitness:['fitness'],health:['health'],finance:['finance'],goals:['plan','decision']};
const INSIGHT_DOMAIN_NAMES={relationship:'人际与关系',sleep:'睡眠',diet:'饮食',mood:'情绪压力',study:'学习阅读',work:'工作',fitness:'运动',health:'健康',finance:'财务',goals:'目标决策',other:'其他'};
let displayedInsightReportId=null;
function insightMode(){return document.querySelector('input[name="insightMode"]:checked')?.value||'comprehensive'}
function insightTagAllowed(e,includeSensitive){return includeSensitive||!isPrivateRelationshipEntry(e)}
function insightAllInRange(includeSensitive=false){const days=$('#insightRange')?.value||'30';return state.entries.filter(e=>insightTagAllowed(e,includeSensitive)&&(days==='all'||(Date.now()-new Date(e.createdAt).getTime())/86400000<=Number(days)))}
function insightEntryDomains(e){const ids=e.tagIds||[],result=[];for(const [domain,tags] of Object.entries(INSIGHT_DOMAINS)){if(tags.some(t=>ids.includes(t)))result.push(domain)}return result.length?result:['other']}
function validNumber(v){return v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))}
function insightMetricData(entries){const result={};for(const key of INSIGHT_METRICS){const values=entries.filter(e=>validNumber(e.metrics?.[key])&&healthMetricEligible(e,key));const v=['apple_workout_minutes','apple_sleep_hours','apple_night_sleep_hours','apple_nap_hours','steps','active_kcal','resting_hr','heart_rate','hrv_ms','resp_rate','distance_km'].includes(key)?aggregateMetric(values,key).map(p=>p.value):values.map(e=>Number(e.metrics[key]));const bySource={};for(const e of values){const s=e.metricMeta?.[key]?.source||'unspecified';bySource[s]=(bySource[s]||0)+1}result[key]={count:values.length,days:new Set(values.map(e=>e.eventDate||dateKey(e.createdAt))).size,total:entries.length,excludedUnsettled:entries.filter(e=>validNumber(e.metrics?.[key])&&!healthMetricEligible(e,key)).length,sourceCounts:bySource,average:v.length?Math.round(v.reduce((x,y)=>x+y,0)/v.length*10)/10:null,series:aggregateMetric(entries,key).slice(-110)}}return result}
function insightDomainSummary(entries){const groups={};for(const domain of Object.keys(INSIGHT_DOMAIN_NAMES))groups[domain]={name:INSIGHT_DOMAIN_NAMES[domain],records:0,important:0};for(const e of entries){for(const domain of insightEntryDomains(e)){groups[domain].records++;if(e.importance==='high')groups[domain].important++}}return groups}
function insightCrossLinks(entries){const pairs=new Map();for(const e of entries){const ds=insightEntryDomains(e).filter(d=>d!=='other');for(let i=0;i<ds.length;i++)for(let j=i+1;j<ds.length;j++){const key=[ds[i],ds[j]].sort().join('|'),o=pairs.get(key)||{domains:key.split('|'),count:0,evidenceIds:[]};o.count++;if(o.evidenceIds.length<5)o.evidenceIds.push(e.id);pairs.set(key,o)}}return [...pairs.values()].sort((a,b)=>b.count-a.count).slice(0,12)}
function insightNearbyLinks(entries){
 // 计算相邻两天内不同领域的时间接近次数；这是线索，不是因果证明。
 const ordered=[...entries].sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt)),links=new Map();
 for(let i=0;i<ordered.length;i++){
  const a=ordered[i],domainA=insightEntryDomains(a).filter(d=>d!=='other');
  for(let j=i+1;j<ordered.length;j++){
   const b=ordered[j],diff=new Date(b.createdAt)-new Date(a.createdAt);
   if(diff>2*86400000)break;
   if(dateKey(a.createdAt)===dateKey(b.createdAt))continue;
   for(const x of domainA)for(const y of insightEntryDomains(b)){
    if(x===y||y==='other')continue;
    const id=`${x} → ${y}`,entry=links.get(id)||{from:x,to:y,count:0,exampleIds:[]};
    entry.count++;if(entry.exampleIds.length<6)entry.exampleIds.push(a.id,b.id);links.set(id,entry);
   }
  }
 }
 return [...links.values()].sort((a,b)=>b.count-a.count).slice(0,12)
}
function insightMetricChanges(entries,days){if(days==='all'||!Number.isFinite(Number(days)))return {};const n=Number(days),end=Date.now()-n*86400000,prev=state.entries.filter(e=>new Date(e.createdAt).getTime()>end-n*86400000&&new Date(e.createdAt).getTime()<=end&&insightTagAllowed(e,$('#insightIncludeSensitive').checked));return Object.fromEntries(INSIGHT_METRICS.map(k=>{const a=averageMetric(entries,k),b=averageMetric(prev,k);return[k,{current:a,previous:b,change:a!==null&&b!==null?Math.round((a-b)*10)/10:null,previousSamples:prev.filter(e=>validNumber(e.metrics?.[k])&&healthMetricEligible(e,k)).length}]}))}
function insightStatsFor(entries,scope){const tags=tagCounts(entries),days=$('#insightRange').value,group=insightDomainSummary(entries);return{healthDataPolicy:'自动健康指标趋势仅计入收到跨日补传的指标；未收到不视为零，独立运动仅统计已导入记录。',records:entries.length,days,daysWithRecords:new Set(entries.map(e=>dateKey(e.createdAt))).size,domains:group,metrics:insightMetricData(entries),changes:insightMetricChanges(entries,days),tags:Object.entries(tags).sort((a,b)=>b[1]-a[1]).slice(0,18).map(([id,count])=>({id,name:tagName(id),count})),cooccurrence:tagCooccurrence(entries),crossDomains:insightCrossLinks(entries),nearbyDomainEvents:insightNearbyLinks(entries),importantTotal:entries.filter(e=>e.importance==='high').length,lifestyle:lifestyleStats(entries),plans:(scope.includeSensitive?state.plans:[]).map(p=>({id:p.id,title:p.title||p.goal,status:p.status,progress:p.progress||0,lastReview:p.lastReview?.summary||''})).slice(-12),selection:scope}}
function insightTokenSet(s){return grams(s||'')}
function insightScoreEntry(e,scope,topTagIds,latest){const txt=`${e.text||''} ${followupText(e)} ${(e.tagIds||[]).map(tagName).join(' ')}`,dt=(Date.now()-new Date(e.createdAt).getTime())/86400000;let score=(e.importance==='high'?24:0)+(e.followups?.length?6:0)+(e.analysisStale?3:0)+Math.max(0,12-dt/5);score+=Math.min(12,latest.has(e.id)?6:0);if(scope.mode==='frequent'&&topTagIds.some(id=>(e.tagIds||[]).includes(id)))score+=17;if(scope.mode==='specific'&&(e.tagIds||[]).includes(scope.focusTagId))score+=26;const gr=insightTokenSet(txt),q=insightTokenSet(scope.prompt||'');for(const g of q)if(gr.has(g))score+=2;return score}
function insightSelectEvidence(entries,scope){const tags=tagCounts(entries),top=Object.entries(tags).sort((a,b)=>b[1]-a[1]).slice(0,3).map(x=>x[0]);const recent=new Set(entries.slice(-12).map(x=>x.id));const ranked=[...entries].map(e=>({e,score:insightScoreEntry(e,scope,top,recent)})).sort((a,b)=>b.score-a.score);const pool=new Map();const add=e=>{if(e&&pool.size<65)pool.set(e.id,e)};
 // 先覆盖每个实际有记录的领域、每个时间段，再补充重大事件及高相关记录。
 for(const domain of Object.keys(INSIGHT_DOMAIN_NAMES)){const selected=ranked.filter(x=>insightEntryDomains(x.e).includes(domain)).slice(0,3);selected.forEach(x=>add(x.e))}
 if(entries.length){const chunk=Math.max(1,Math.ceil(entries.length/6));for(let i=0;i<entries.length;i+=chunk){ranked.filter(x=>entries.slice(i,i+chunk).some(e=>e.id===x.e.id)).slice(0,3).forEach(x=>add(x.e))}}
 ranked.filter(x=>x.e.importance==='high').slice(0,18).forEach(x=>add(x.e));ranked.forEach(x=>add(x.e));return [...pool.values()].slice(0,65)}
function insightEvidenceItem(e){return{health_coverage:healthEntryCoverage(e),id:e.id,createdAt:e.createdAt,eventDate:e.eventDate||null,structured:e.structured?structuredForAI(e.structured):null,title:(e.title||'记录').slice(0,90),text:(e.text||'').slice(0,1450),followups:(e.followups||[]).slice(-8).map(f=>({time:f.time,questions:(f.questions||[]).map(q=>typeof q==='string'?q:q.question).slice(0,3),answer:String(f.text||f.answer||'').slice(0,600)})),tags:(e.tagIds||[]).map(tagName),metrics:e.metrics||{},metricMeta:e.metricMeta||{},importance:e.importance,vision:(e.attachments||[]).map(x=>x.vision?.summary||x.vision?.description).filter(Boolean).slice(0,2)}}
function insightPayload(){const mode=insightMode(),includeSensitive=$('#insightIncludeSensitive').checked,entries=insightAllInRange(includeSensitive),counts=tagCounts(entries),sorted=Object.entries(counts).sort((a,b)=>b[1]-a[1]);const focusTagId=mode==='specific'?($('#insightFocusTag').value||'auto'):mode==='frequent'?(sorted[0]?.[0]||null):null;const scope={mode,focusTagId:focusTagId==='auto'?null:focusTagId,focusTag:focusTagId&&focusTagId!=='auto'?tagName(focusTagId):null,range:$('#insightRange').value,includeSensitive};const selected=insightSelectEvidence(entries,scope);const oldHistory=state.entries.filter(e=>!entries.includes(e)&&insightTagAllowed(e,includeSensitive)&&e.importance==='high').slice(-7);return {scope,stats:insightStatsFor(entries,scope),evidence:selected.map(insightEvidenceItem),historicalContext:oldHistory.map(e=>({health_coverage:healthEntryCoverage(e),id:e.id,createdAt:e.createdAt,title:e.title,text:(e.text||'').slice(0,520),tags:(e.tagIds||[]).map(tagName)})),profile:includeSensitive?{goals:state.profile.goals,job:state.profile.job,schedule:state.profile.schedule}:{},summaries:includeSensitive?state.summaries.slice(-3):[],recordIds:entries.map(e=>e.id),allEvidenceIds:[...selected.map(e=>e.id),...oldHistory.map(e=>e.id)]}}
function insightModeLabel(mode){return({comprehensive:'全方位综合分析',frequent:'高频主题深入分析',specific:'指定主题深入分析'})[mode]||'综合分析'}
function renderInsightFocusOptions(counts){const sel=$('#insightFocusTag');if(!sel)return;const old=sel.value;sel.innerHTML='<option value="auto">请选择一个标签</option>'+Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([id,n])=>`<option value="${escapeHTML(id)}">${escapeHTML(tagName(id))} · ${n} 条</option>`).join('');if([...sel.options].some(o=>o.value===old))sel.value=old;else if(sel.options.length>1)sel.selectedIndex=1}
function syncInsightMode(){const m=insightMode();$('#insightFocusRow').classList.toggle('hidden',m!=='specific');$('#aiInsightBtn').textContent=m==='comprehensive'?'开始全方位综合分析':m==='frequent'?'分析高频主题':'深入分析指定主题';renderInsightScanPreview()}
function renderInsightScanPreview(){if(!$('#insightScanPreview'))return;const inc=$('#insightIncludeSensitive').checked,arr=insightAllInRange(inc),all=insightEntries(),metrics=insightMetricData(arr),used=Object.entries(metrics).filter(([,x])=>x.count).map(([k,x])=>`${INSIGHT_METRIC_NAMES[k]} ${x.days}天`),domains=Object.values(insightDomainSummary(arr)).filter(x=>x.records).length;$('#insightScanPreview').textContent=`本地扫描 ${arr.length} 条记录 · ${domains} 个领域 · 数值覆盖：${used.slice(0,4).join(' / ')||'暂缺'}${!inc&&all.length>arr.length?` · ${all.length-arr.length}条私密记录未参与分析`:''}。${arr.length>65?'AI 将抽取不超过 65 条具有代表性的原文，其余参与汇总统计。':''}`}
function insightSafeRefs(ids,report){const allowed=new Set([...(report.evidenceIds||[])]);return[...new Set(Array.isArray(ids)?ids:[])].filter(x=>typeof x==='string'&&allowed.has(x)&&state.entries.some(e=>e.id===x)).slice(0,8)}
function insightRefsHTML(ids,report){const refs=insightSafeRefs(ids,report);return refs.length?`<div class="insight-evidence-refs">证据：${refs.map(id=>{const e=state.entries.find(x=>x.id===id);return `<button type="button" class="insight-evidence-link" data-entry-id="${escapeHTML(id)}" title="查看完整原文与补充回答">${escapeHTML((e?.title||'记录').slice(0,22))} ↗</button>`}).join('')}</div>`:'<div class="insight-evidence-refs muted-copy">此判断未关联到可核查的原始记录，请结合数据概览谨慎阅读。</div>'}
function insightBullets(arr){return Array.isArray(arr)?arr.map(t=>`<li>${escapeHTML(typeof t==='string'?t:(t.text||t.observation||''))}</li>`).join(''):''}
function renderInsightAI(d,report){const f=Array.isArray(d.findings)?d.findings:[],actions=Array.isArray(d.actions)?d.actions:[],lines=[];lines.push(`<div class="insight-report-head"><div><span class="eyebrow">${escapeHTML(insightModeLabel(report.scope?.mode))} · ${escapeHTML(new Date(report.createdAt).toLocaleString())}</span><h3>${escapeHTML(d.headline||'综合洞察')}</h3></div><p>${escapeHTML(d.summary||'没有获得足够的信息来形成整体判断。')}</p></div>`);if(d.coverage_note)lines.push(`<div class="analysis-section analysis-uncertainty"><h3>数据覆盖与局限</h3><p>${escapeHTML(d.coverage_note)}</p></div>`);
 lines.push('<div class="insight-report-section-label">跨领域关联与重点事件</div>');if(!f.length)lines.push('<p class="muted-copy">尚未识别出可核查的模式。可以继续记录，稍后重新分析。</p>');for(let i=0;i<f.length;i++){const x=f[i],certainty=x.certainty==='supported'?'记录支持':'有待验证';lines.push(`<div class="insight-finding"><div class="insight-finding-title"><strong>${i+1}. ${escapeHTML(x.title||'值得关注的观察')}</strong><span class="insight-certainty">${certainty}</span></div><p><b>观察：</b>${escapeHTML(x.observation||'')}</p>${x.hypothesis?`<p><b>可能解释：</b>${escapeHTML(x.hypothesis)}</p>`:''}${x.alternatives?.length?`<details><summary>其他可能性</summary><ul>${insightBullets(x.alternatives)}</ul></details>`:''}${insightRefsHTML(x.evidenceIds,report)}</div>`)}
 if(d.psychology_lens?.application)lines.push(`<div class="analysis-section psychology-section"><h3>心理学 / 行为科学视角：${escapeHTML(d.psychology_lens.theory||'')}</h3><p>${escapeHTML(d.psychology_lens.application)}</p><p class="muted-copy">适用边界：${escapeHTML(d.psychology_lens.limits||'不能由此直接断定因果或进行临床诊断。')}</p></div>`);
 if(actions.length){lines.push('<div class="insight-report-section-label">接下来可以验证的行动</div>');for(let i=0;i<actions.length;i++){const x=actions[i];lines.push(`<div class="action-card insight-action"><b>${i+1}. ${escapeHTML(x.title||x.action||'行动')}</b><p>${escapeHTML(x.why||'')}</p><p>步骤：${escapeHTML(x.how||'')}</p><p>周期：${Math.min(30,Math.max(1,Number(x.durationDays)||7))} 天 · 验证指标：${escapeHTML(x.measure||'记录实施前后差异')}</p><button class="secondary-btn small-btn insight-adopt-action" data-action-index="${i}">加入行动实验</button></div>`)}}
 if(d.questions?.length)lines.push(`<div class="analysis-section analysis-uncertainty"><h3>还需要确认</h3><ul>${insightBullets(d.questions)}</ul></div>`);if(d.caveat)lines.push(`<p class="muted-copy">${escapeHTML(d.caveat)}</p>`);return lines.join('')}
function showInsightReport(report){displayedInsightReportId=report.id;$('#aiInsightContent').innerHTML=renderInsightAI(report.result||{},report);$('#aiInsightContent').querySelectorAll('.insight-evidence-link').forEach(btn=>btn.onclick=()=>openRecordDetail(btn.dataset.entryId));$('#aiInsightContent').querySelectorAll('.insight-adopt-action').forEach(btn=>btn.onclick=()=>adoptInsightAction(report.id,Number(btn.dataset.actionIndex)));renderInsightHistory()}
function renderInsightHistory(){const reports=state.insightReports.filter(r=>!r.scope?.period);const root=$('#insightHistoryList');if(!root)return;root.innerHTML=reports.length?reports.slice(0,20).map(r=>`<div class="insight-history-item"><button class="text-btn insight-open-report" data-id="${escapeHTML(r.id)}">${escapeHTML(new Date(r.createdAt).toLocaleString())} · ${escapeHTML(insightModeLabel(r.scope?.mode))} · ${escapeHTML((r.result?.headline||'洞察报告').slice(0,25))}</button><button class="tiny-btn insight-delete-report" data-id="${escapeHTML(r.id)}">删除</button></div>`).join(''):'<p class="muted-copy">尚无历史报告。</p>';root.querySelectorAll('.insight-open-report').forEach(b=>b.onclick=()=>{const r=state.insightReports.find(x=>x.id===b.dataset.id);if(r)showInsightReport(r)});root.querySelectorAll('.insight-delete-report').forEach(b=>b.onclick=async()=>{if(!confirm('删除这份历史分析？不会删除生活记录或已经加入的行动实验。'))return;await dbDelete('insightReports',b.dataset.id);state.insightReports=state.insightReports.filter(x=>x.id!==b.dataset.id);if(displayedInsightReportId===b.dataset.id){displayedInsightReportId=null;$('#aiInsightContent').innerHTML='<p class="muted-copy">已删除报告。</p>'}renderInsightHistory()})}
async function adoptInsightAction(reportId,index){const report=state.insightReports.find(r=>r.id===reportId),action=report?.result?.actions?.[index];if(!action)return;if(state.actionExperiments.some(e=>e.reportId===reportId&&e.actionIndex===index)){setStatus('#aiInsightStatus','此建议已经加入行动实验。');return}const exp={id:uid(),createdAt:nowISO(),reportId,actionIndex:index,title:action.title||action.action||'行动实验',why:action.why||'',how:action.how||'',measure:action.measure||'',durationDays:clamp(Number(action.durationDays)||7,1,30),checkins:[],status:'active'};await dbPut('actionExperiments',exp);state.actionExperiments.unshift(exp);scheduleLocalSnapshot();renderInsightExperiments();setStatus('#aiInsightStatus','已加入行动实验。可在下方每天登记执行情况。','success')}
function renderInsightExperiments(){growthRenderExperiments()}
function validateInsightResponse(d,allowedIds){if(!d||typeof d!=='object'||Array.isArray(d))throw new Error('模型没有返回有效的结构化报告');const ids=new Set(allowedIds),safe=x=>String(x||'').slice(0,2400);const findings=(Array.isArray(d.findings)?d.findings:[]).slice(0,7).map(x=>({title:safe(x.title),observation:safe(x.observation),hypothesis:safe(x.hypothesis),certainty:x.certainty==='supported'?'supported':'hypothesis',alternatives:(Array.isArray(x.alternatives)?x.alternatives:[]).slice(0,3).map(safe),evidenceIds:[...new Set(Array.isArray(x.evidenceIds)?x.evidenceIds:[])].filter(id=>typeof id==='string'&&ids.has(id)).slice(0,8)}));const actions=(Array.isArray(d.actions)?d.actions:[]).slice(0,4).map(x=>({title:safe(x.title||x.action),why:safe(x.why),how:safe(x.how),durationDays:clamp(Number(x.durationDays)||7,1,30),measure:safe(x.measure)}));return {headline:safe(d.headline),summary:safe(d.summary),coverage_note:safe(d.coverage_note),findings,psychology_lens:{theory:safe(d.psychology_lens?.theory),application:safe(d.psychology_lens?.application),limits:safe(d.psychology_lens?.limits)},actions,questions:(Array.isArray(d.questions)?d.questions:[]).slice(0,5).map(safe),caveat:safe(d.caveat)}}
async function aiInsights(){const btn=$('#aiInsightBtn'),payload=insightPayload();if(!payload.stats.records){setStatus('#aiInsightStatus','所选范围暂无可用记录，或记录被隐私选项排除。','error');return}if(payload.scope.mode==='specific'&&!payload.scope.focusTagId){setStatus('#aiInsightStatus','请选择一个有效标签。','error');return}btn.disabled=true;setStatus('#aiInsightStatus',`本地已扫描 ${payload.stats.records} 条记录，正在分析 ${payload.evidence.length} 条代表性证据…`);try{const response=await api('/api/insights',{scope:payload.scope,stats:payload.stats,evidence:payload.evidence,historicalContext:payload.historicalContext,profile:payload.profile,summaries:payload.summaries,confirmed_memory:growthMemoriesForAI(payload.scope.focusTag||'综合洞察'),activeExperiments:payload.scope.includeSensitive?state.actionExperiments.slice(0,8).map(e=>({title:e.title,how:e.how,measure:e.measure,checkins:(e.checkins||[]).slice(-7),status:e.status,outcome:e.outcome||''})):[]});const result=validateInsightResponse(response,payload.allEvidenceIds);const report={id:uid(),createdAt:nowISO(),scope:payload.scope,stats:payload.stats,evidenceIds:payload.allEvidenceIds,result};await dbPut('insightReports',report);state.insightReports.unshift(report);showInsightReport(report);scheduleLocalSnapshot();setStatus('#aiInsightStatus',`分析完成：扫描 ${payload.stats.records} 条记录；报告与证据编号已保存在本机。`,'success')}catch(e){setStatus('#aiInsightStatus',e.message,'error')}finally{btn.disabled=false}}

// Each topic has its own messages. Legacy v5 messages are grouped as a read-only-compatible topic.
function topicIdForMessage(m){return m.topicId||`legacy-${m.spaceId}`}
async function migrateLegacyTopics(){
 const spaceIds=[...new Set(state.conversations.filter(m=>!m.topicId).map(m=>m.spaceId))];
 for(const sid of spaceIds){const id=`legacy-${sid}`;if(state.topics.some(t=>t.id===id))continue;
  const msgs=state.conversations.filter(m=>m.spaceId===sid&&!m.topicId);
  const topic={id,spaceId:sid,title:'旧版问答历史（已保留）',summary:'之前的连续问答都在这里，新问题可以单独创建话题。',createdAt:msgs[0]?.createdAt||nowISO(),updatedAt:msgs.at(-1)?.createdAt||nowISO(),legacy:true};
  await dbPut('topics',topic);state.topics.push(topic);
 }
 state.topics.sort((a,b)=>new Date(b.updatedAt||b.createdAt)-new Date(a.updatedAt||a.createdAt));
}
async function saveSpace(space){await dbPut('spaces',space);const i=state.spaces.findIndex(x=>x.id===space.id);if(i>=0)state.spaces[i]=space;else state.spaces.push(space)}
async function saveTopic(topic){topic.updatedAt=nowISO();await dbPut('topics',topic);const i=state.topics.findIndex(x=>x.id===topic.id);if(i>=0)state.topics[i]=topic;else state.topics.push(topic);state.topics.sort((a,b)=>new Date(b.updatedAt||b.createdAt)-new Date(a.updatedAt||a.createdAt));scheduleLocalSnapshot()}
async function saveConversation(msg){await dbPut('conversations',msg);state.conversations.push(msg);state.conversations.sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt));scheduleLocalSnapshot()}
function currentSpace(){return state.spaces.find(x=>x.id===selectedSpaceId)||state.spaces[0]}
function isPrivateRelationshipEntry(e){return (e.tagIds||[]).includes('love')||e.private===true||e.sensitive===true||/(暧昧|恋爱|情侣|男朋友|女朋友|分手|复合|亲吻|约会|感情关系)/.test(`${e.title||''} ${e.text||''} ${followupText(e)}`.slice(0,4500))}
function assistantPermitsPrivate(space,explicit=false){return expertKind(space)==='relationship'||Boolean(explicit)}
function assistantRelevantEntries(space,question,includePrivate=false){
 const permitted=assistantPermitsPrivate(space,includePrivate);
 const entries=state.entries.filter(e=>permitted||!isPrivateRelationshipEntry(e));
 const role=expertKind(space),rule=EXPERTS[role]||{priority:[]};
 const terms=grams(`${question||''} ${space.name||''}`);
 const now=Date.now();
 const scored=entries.map((e,i)=>{
  const tags=e.tagIds||[],kind=e.structured?.kind||'',date=Date.parse(e.createdAt||'')||0;
  const days=Math.max(0,(now-date)/86400000);
  const text=String(`${e.title||''} ${e.text||''} ${followupText(e)} ${(tags||[]).map(tagName).join(' ')} ${kind}`).slice(0,2200);
  const tg=grams(text);let matches=0;terms.forEach(t=>{if(tg.has(t))matches++});
  const priorityTags=(rule.priority||[]).reduce((v,t)=>v+(tags.includes(t)?1:0),0);
  const customTags=(space.tagIds||[]).reduce((v,t)=>v+(tags.includes(t)?1:0),0);
  const kindBonus=role==='sleep'&&['sleep','nap','meal'].includes(kind)?12:role==='diet'&&kind==='meal'?14:role==='study'&&tags.some(t=>['study','reading','plan'].includes(t))?8:role==='relationship'&&tags.includes('love')?12:role==='general'&&kind?4:0;
  const qScore=Math.min(matches,18)*3,recency=Math.max(0,10-days/5),important=e.importance==='high'?11:0;
  return {e,score:qScore+priorityTags*7+customTags*5+kindBonus+recency+important,index:i};
 }).sort((a,b)=>b.score-a.score || b.index-a.index);
 // Include current context, high-priority records, and chronology around major events.
 const seed=scored.slice(0,32).map(x=>x.e);
 const nearby=[];
 for(const e of seed.filter(e=>e.importance==='high').slice(0,8)){
  const t=Date.parse(e.eventDate||e.createdAt);if(!Number.isFinite(t))continue;
  nearby.push(...entries.filter(x=>Math.abs(Date.parse(x.eventDate||x.createdAt)-t)<=2*86400000).slice(-5));
 }
 const mostRecent=entries.slice(-12);
 const ids=new Set();const result=[];
 for(const e of [...seed,...nearby,...mostRecent]){if(!ids.has(e.id)){ids.add(e.id);result.push(e)}if(result.length>=52)break}
 return result;
}
function assistantContext(space,question,includePrivate=false,includeOtherTopics=false){
 const allowed=assistantPermitsPrivate(space,includePrivate);
 const entries=state.entries.filter(e=>allowed||!isPrivateRelationshipEntry(e));
 const selection=assistantRelevantEntries(space,question,includePrivate);
 const kinds={sleep:0,nap:0,meal:0,other:0};const tags={};
 for(const e of entries){const k=e.structured?.kind||'other';kinds[k]=(kinds[k]||0)+1;for(const id of e.tagIds||[])tags[tagName(id)]=(tags[tagName(id)]||0)+1}
 const avg=key=>{const nums=entries.map(e=>e.metrics?.[key]).filter(v=>v!==null&&v!==undefined&&Number.isFinite(Number(v)));return nums.length?Number((nums.reduce((a,b)=>a+Number(b),0)/nums.length).toFixed(1)):null};
 const domainSummary={totalRecords:entries.length,selectedRecords:selection.length,structuredCounts:kinds,tagCounts:tags,recordedAverages:{mood:avg('mood'),energy:avg('energy'),stress:avg('stress'),sleepHours:avg('sleep_hours')},note:'统计基于实际记录，缺失不等于正常；AI估算与用户填写可能并存；指标关联不代表因果。'};
 const other=[];
 if(includeOtherTopics){for(const t of state.topics.filter(t=>t.spaceId!==space.id).sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt))){
   if(!allowed&&t.spaceId==='relationship')continue;
   const msgs=state.conversations.filter(m=>topicIdForMessage(m)===t.id);
   if(msgs.some(m=>m.imageBatch))continue; // Image-derived private topics are never cross-topic summaries.
   const last=msgs.filter(m=>m.role==='assistant').at(-1);if(!last)continue;
   other.push({assistant:state.spaces.find(s=>s.id===t.spaceId)?.name||'其他专题',title:t.title,summary:String(last.data?.answer||last.text||'').slice(0,350)});
   if(other.length>=5)break;
 }}
 return {selection,domainSummary,other,allowed};
}
function spaceRelevantEntries(space,question){return assistantRelevantEntries(space,question,false)}
function assistantPlans(allowPrivate){return activePlansForAI().filter(p=>allowPrivate||!/(暧昧|恋爱|情侣|男朋友|女朋友|分手|复合|感情关系)/.test(`${p.title||''} ${p.goal||''}`))}

function spaceTopics(spaceId){return state.topics.filter(t=>t.spaceId===spaceId).sort((a,b)=>new Date(b.updatedAt||b.createdAt)-new Date(a.updatedAt||a.createdAt))}
function currentTopic(){return state.topics.find(t=>t.id===selectedTopicId&&t.spaceId===selectedSpaceId)||null}
function selectTopic(id){if(askBusy||!mayLeaveAskDraft())return;resetAskDraft();selectedTopicId=id;closeAskPanel();renderAsk()}
function startNewTopic(){if(askBusy||!mayLeaveAskDraft())return;resetAskDraft();selectedTopicId=null;closeAskPanel(false);renderAsk();$('#askText').focus()}
async function removeTopic(id){const t=state.topics.find(x=>x.id===id);if(askBusy||!t||!confirm(`删除话题「${t.title}」及其问答？生活记录不会被删除。`))return;for(const m of state.conversations.filter(m=>topicIdForMessage(m)===id))await dbDelete('conversations',m.id);state.conversations=state.conversations.filter(m=>topicIdForMessage(m)!==id);await dbDelete('topics',id);state.topics=state.topics.filter(x=>x.id!==id);if(selectedTopicId===id)selectedTopicId=null;renderAsk();scheduleLocalSnapshot()}
async function clearAsk(){const topic=currentTopic();if(!topic){setStatus('#askStatus','请先选择要删除的话题。');return}await removeTopic(topic.id)}
async function checkWebSearchStatus(){try{const r=await fetch('/api/web-search',{cache:'no-store'});const d=await r.json();webSearchAvailable=Boolean(r.ok&&d.configured);$('#askWebStatus').textContent=webSearchAvailable?'联网搜索已就绪 · 按需开启':'尚未配置联网搜索：在 Vercel 添加 TAVILY_API_KEY';}catch{webSearchAvailable=false;$('#askWebStatus').textContent='联网搜索未就绪，请检查部署 /api/web-search 接口。'}}
function safeWebUrl(url){try{const u=new URL(url);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}}
function renderAsk(){if(!$('#askSpaceList')||!state.spaces.length)return;const sp=currentSpace();if(!sp){selectedSpaceId=state.spaces[0].id;return renderAsk()}
 $('#askSpaceTitle').textContent=sp.name;const role=expertKind(sp),expert=EXPERTS[role];
 $('#askSpaceEyebrow').textContent=expert?'专业分析视角 · 共享记忆':'自定义专题 · 共享记忆';
 const assistants=state.spaces.filter(x=>EXPERTS[expertKind(x)]),customs=state.spaces.filter(x=>!EXPERTS[expertKind(x)]);
 const spaceButton=x=>{const a=EXPERTS[expertKind(x)];return `<button class="space-btn assistant-btn ${x.id===sp.id?'active':''}" data-id="${escapeHTML(x.id)}"><span class="assistant-icon">${a?.icon||'◇'}</span><span class="assistant-text"><strong>${escapeHTML(a?.label||x.name)}</strong><small>${escapeHTML(a?.subtitle||x.description||'自定义专题')}</small></span></button>`};
 $('#askSpaceList').innerHTML=`<div class="ask-space-section-title">专业助理 · 共用个人记忆</div>${assistants.map(spaceButton).join('')}${customs.length?`<div class="ask-space-section-title">我的专题</div>${customs.map(spaceButton).join('')}`:''}`;
 $$('#askSpaceList .space-btn').forEach(b=>b.onclick=()=>{if(askBusy||!mayLeaveAskDraft())return;resetAskDraft();selectedSpaceId=b.dataset.id;selectedTopicId=null;closeAskPanel();renderAsk()});
 $('#askSpaceTitle').textContent=expert?.label||sp.name;$('#askHistoryLabel').textContent=(expert?.label||sp.name)+' · 仅显示当前助理的话题';
 const sensitiveRow=$('#askPrivateContextRow');if(sensitiveRow)sensitiveRow.classList.toggle('hidden',role==='relationship');
 const preview=$('#askEvidencePreview');if(preview){const allow=assistantPermitsPrivate(sp,$('#askPrivateContext').checked);const count=state.entries.filter(e=>allow||!isPrivateRelationshipEntry(e)).length;preview.textContent=`当前允许检索 ${count} 条生活记录 · 提问时最多精选 52 条相关证据${!allow?' · 默认排除关系私密记录':''}`;}
 const ts=spaceTopics(sp.id),topic=currentTopic();
 $('#askTopicList').innerHTML=ts.length?ts.map(t=>{const cnt=state.conversations.filter(m=>topicIdForMessage(m)===t.id&&m.role==='user').length;return `<div class="ask-topic-item ${t.id===topic?.id?'active':''}"><button class="ask-topic-open" data-id="${escapeHTML(t.id)}"><span class="ask-topic-title">${escapeHTML(t.title)}</span><span class="ask-topic-sub">${cnt} 次提问 · ${escapeHTML(new Date(t.updatedAt||t.createdAt).toLocaleDateString())}</span>${t.summary?`<span class="ask-topic-excerpt">${escapeHTML(t.summary).slice(0,75)}</span>`:''}</button><button class="ask-topic-delete" data-id="${escapeHTML(t.id)}" title="删除该话题" aria-label="删除该话题">×</button></div>`}).join(''):'<div class="ask-topic-empty">还没有话题。输入问题，就会自动创建一个。</div>';
 $$('#askTopicList .ask-topic-open').forEach(b=>b.onclick=()=>selectTopic(b.dataset.id));$$('#askTopicList .ask-topic-delete').forEach(b=>b.onclick=()=>removeTopic(b.dataset.id));
 $('#clearAskBtn').disabled=!topic;
 $('#askActiveTopic').textContent=topic?topic.title:'新话题';$('#askActiveTopic').classList.toggle('hidden',!topic);
 const msgs=topic?state.conversations.filter(m=>topicIdForMessage(m)===topic.id):[];
 const thread=$('#askThread');const signature=JSON.stringify([sp.id,topic?.id,msgs.map(m=>m.id)]);
 if(thread.dataset.signature!==signature){thread.dataset.signature=signature;const examples=expert?.examples||['针对我的长期记录，帮我做具体分析。'];thread.innerHTML=msgs.length?msgs.map(renderChatMessage).join(''):`<div class="chat-welcome"><div class="chat-welcome-orb" aria-hidden="true">${expert?.icon||'◇'}</div><h1>今天想聊什么？</h1><p>${escapeHTML(expert?.subtitle||sp.description||'结合你的个人记录与长期记忆')}</p><div class="chat-suggestions">${examples.slice(0,3).map(q=>`<button type="button" class="assistant-example">${escapeHTML(q)}</button>`).join('')}</div></div>`;
 thread.querySelectorAll('.assistant-example').forEach(btn=>btn.onclick=()=>{if(askBusy)return;$('#askText').value=btn.textContent;$('#askText').focus();resizeAskInput()});
 thread.querySelectorAll('.ask-record-reference').forEach(b=>b.onclick=()=>openRecordDetail(b.dataset.record));
 thread.querySelectorAll('[data-ask-note]').forEach(b=>b.onclick=()=>askUpdateArchive(b.dataset.askNote,'note'));
 thread.querySelectorAll('[data-ask-delete]').forEach(b=>b.onclick=()=>askUpdateArchive(b.dataset.askDelete,'delete'));thread.scrollTop=thread.scrollHeight;}
 updateAskControls();
}
function renderChatMessage(m){if(m.role==='user')return `<div class="chat-row user"><div class="chat-bubble user-bubble">${m.imageThumb?`<img class="chat-image" src="${m.imageThumb}" alt="提问图片">`:''}<p>${escapeHTML(m.text)}</p>${m.imageBatch?askArchiveHTML(m):''}</div></div>`;
 const d=m.data||{};
 if(d.need_clarification)return `<div class="chat-row assistant"><div class="chat-bubble"><div class="eyebrow">Jarvis · 需要补充</div>${d.answer?`<p>${escapeHTML(d.answer)}</p>`:''}${(d.questions||[]).map((q,i)=>`<div class="clarify-q"><b>${i+1}. ${escapeHTML(q.question||q)}</b>${q.reason?`<small>${escapeHTML(q.reason)}</small>`:''}</div>`).join('')}</div></div>`;
 const sources=Array.isArray(m.webSources)?m.webSources:[];
 return `<div class="chat-row assistant"><div class="chat-bubble"><div class="eyebrow">JARVIS ${sources.length?'· 已联网检索':''}</div>${d.answer?`<p class="chat-answer">${escapeHTML(d.answer)}</p>`:''}${d.presentation==='conversational'?`<div class="conversational-response">${renderBehaviorPatterns(d.behavior_patterns)}${renderResponseList(d.actions,true)?`<h3>你可以怎么做</h3>${renderResponseList(d.actions,true)}`:''}</div>`:''}${sources.length?`<details class="chat-web-sources"><summary>本次网络来源 · ${sources.length} 条（点开核对）</summary><ol>${sources.map((x,i)=>{const url=safeWebUrl(x.url);return url?`<li><a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">[${i+1}] ${escapeHTML(x.title||url)}</a></li>`:''}).join('')}</ol><small>检索结果是网页摘要，不代表已经逐字核验全文；回答中的 [序号] 对应这里的来源。</small></details>`:''}${d.evidence?.length?`<details><summary>我为什么这样判断</summary><ul>${d.evidence.map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</ul></details>`:''}${d.evidenceRefs?.length?`<details class="ask-references"><summary>查看引用的原始记录（${d.evidenceRefs.length}）</summary>${d.evidenceRefs.map(x=>`<button type="button" class="ask-record-reference" data-record="${escapeHTML(x.id)}">${escapeHTML(x.note||'查看原始记录')} →</button>`).join('')}</details>`:''}${d.psychology?`<details class="chat-theory"><summary>${escapeHTML(d.psychology.theory||'心理学视角')}</summary><p>${escapeHTML(d.psychology.analysis||'')}</p>${d.psychology.limit?`<small>${escapeHTML(d.psychology.limit)}</small>`:''}</details>`:''}${d.alternatives?.length?`<details><summary>其他可能性</summary><ul>${d.alternatives.map(x=>`<li>${escapeHTML(x)}</li>`).join('')}</ul></details>`:''}${d.presentation!=='conversational'&&d.actions?.length?`<details class="chat-actions"><summary>具体可做的事（${d.actions.length}）</summary><ol>${d.actions.map(x=>`<li>${escapeHTML(typeof x==='string'?x:x.action||'')}</li>`).join('')}</ol></details>`:''}${d.caution?`<details><summary>注意事项</summary><small class="chat-caution">${escapeHTML(d.caution)}</small></details>`:''}</div></div>`
}
async function createSpace(){if(askBusy||!mayLeaveAskDraft())return;const name=prompt('专题名称：例如 公务员考试、减脂、工作发展');if(!name?.trim())return;const tagText=prompt('优先关联哪些现有标签？可留空；多个用逗号分隔。','');const names=(tagText||'').split(/[,，]/).map(x=>x.trim()).filter(Boolean),tagIds=tagIdsFromNames(names);const sp={id:`space-${uid()}`,name:name.trim(),system:false,tagIds,description:tagIds.length?`优先读取：${tagIds.map(tagName).join('、')}`:'根据专题名称和问题自动检索相关记录',createdAt:nowISO()};await saveSpace(sp);resetAskDraft();selectedSpaceId=sp.id;selectedTopicId=null;closeAskPanel();renderAsk()}
async function askJarvis(){
 const question=$('#askText').value.trim(),hasImages=askBatchHasImages();
 if((!question&&!hasImages)||askBusy)return;const sp=currentSpace();if(!sp)return;
 askBusy=true;closeAskPanel(false);$('#askText').blur();updateAskControls();
 const activeTopic=currentTopic(),searchOn=$('#askWebToggle').checked;
 let persistedMsg=null,persistedAnswer=null,createdTopic=null;
 try{
  if(hasImages){await askProcessImages();}
  const vision=hasImages?askImageContext():null;
  const text=question||(askImagesMode==='chat'?'请根据这些聊天截图分析实际沟通情况、可能的解释和下一步建议。':'请结合这些图片分析可见内容。');
  let webSources=[];
  if(searchOn){
   setStatus('#askStatus','正在联网查找来源…');
   if(!webSearchAvailable)throw Error('联网搜索尚未配置。请在 Vercel 配置 TAVILY_API_KEY，或关闭联网搜索。');
   if(!question)throw Error('联网搜索需要输入查询文字。');
   const sd=await api('/api/web-search',{query:question.slice(0,300)});webSources=Array.isArray(sd.results)?sd.results:[];
   if(!webSources.length)throw Error('本次没有找到可核实的网页结果，请修改关键词或关闭联网搜索。');
  }
  const topic=activeTopic||{id:`topic-${uid()}`,spaceId:sp.id,title:(question||(vision?.mode==='chat'?'聊天截图分析':'图片分析')).replace(/\s+/g,' ').slice(0,32),summary:'',createdAt:nowISO(),updatedAt:nowISO()};
  const oldMessages=state.conversations.filter(m=>topicIdForMessage(m)===topic.id);
  const archive=askPriorImageContext(oldMessages,vision);
  const history=oldMessages.slice(-16).map(m=>({role:m.role,text:m.text,data:m.role==='assistant'?m.data:null}));
  const selectedContext=assistantContext(sp,text,$('#askPrivateContext').checked,$('#askOtherTopics').checked);
  const selection=vision||archive.included.length?selectedContext.selection.slice(0,16):selectedContext.selection;
  const imageNotice=archive.omitted.length?'（有 '+archive.omitted.length+' 批较早资料超出本次上下文容量）':'';
  setStatus('#askStatus',(vision?'图片识别完成，正在综合分析…':'正在结合你的记录分析…')+imageNotice);
  const d=await api('/api/ask',{assistant_kind:expertKind(sp),space:{name:sp.name,description:sp.description,tag_names:(sp.tagIds||[]).map(tagName)},question:text,confirmed_memory:growthMemoriesForAI(text),image_context:vision,image_history:archive.included,image_history_omitted:archive.omitted.length,profile:selectedContext.allowed?state.profile:{goals:state.profile?.goals,job:state.profile?.job,schedule:state.profile?.schedule},summaries:selectedContext.allowed?state.summaries.slice(-3):[],active_plans:assistantPlans(selectedContext.allowed),selected_evidence:serializeEntries(selection).map((e,i)=>({...e,id:selection[i].id})),domain_summary:selectedContext.domainSummary,other_topic_context:selectedContext.other,conversation_history:history,web_sources:webSources});
  // No files or base64 encoded images written to history. Explicit opt-in for OCR text.
  const imageBatch=vision?{count:vision.count,mode:vision.mode,...(askArchiveDraft?{context:vision,confirmedNote:'',suggestedNote:d.image_memory_candidate||''}:{})}:null;
  if(!activeTopic){await saveTopic(topic);createdTopic=topic;selectedTopicId=topic.id;}
  const userMsg={id:uid(),spaceId:sp.id,topicId:topic.id,role:'user',text,imageBatch,createdAt:nowISO()};
  await saveConversation(userMsg);persistedMsg=userMsg;
  const answer={id:uid(),spaceId:sp.id,topicId:topic.id,role:'assistant',text:d.answer||'',data:d,webSources,createdAt:nowISO()};
  // Candidate memory is kept only with an opted-in archive, not in the assistant message.
  delete answer.data.image_memory_candidate;
  await saveConversation(answer);persistedAnswer=answer;
  topic.summary=(d.answer||d.questions?.[0]?.question||'').slice(0,100);await saveTopic(topic);
  resetAskDraft();renderAsk();
  setStatus('#askStatus',(d.need_clarification?'Jarvis 需要补充信息，请继续回答。':imageBatch?.context?'已保存识别文字，可在当前话题继续追问。':'已保存问答至当前话题。')+imageNotice,'success');
 }catch(e){
  for(const msg of [persistedAnswer,persistedMsg].filter(Boolean)){await dbDelete('conversations',msg.id);state.conversations=state.conversations.filter(m=>m.id!==msg.id)}
  if(createdTopic){await dbDelete('topics',createdTopic.id);state.topics=state.topics.filter(t=>t.id!==createdTopic.id);selectedTopicId=null}
  renderAsk();setStatus('#askStatus',e.message,'error')
 }finally{askBusy=false;updateAskControls();resizeAskInput()}
}

function renderAll(){renderDashboard();if(typeof healthRender==='function')healthRender();renderRecords();renderPlans();renderInsights();renderSettings();renderComposerTagPickers();renderAsk();growthRender()}


// ---------- v5.2 Structured daily routines: sleep and nutrition ----------
const MEAL_LABELS={breakfast:'早餐',lunch:'午餐',dinner:'晚餐',snack:'加餐'};
let editingSleepId=null,editingMealId=null,mealPhoto=null,mealEstimate=null,mealNutritionEdited=false,mealEstimateSignature=null;
const mealInputSignature=()=>JSON.stringify([$('#mealDiningMode').value,$('#mealPeople').value,$('#mealDescription').value.trim()]);
function updateMealMode(){const shared=$('#mealDiningMode').value==='shared';$('#mealSharedFields').classList.toggle('hidden',!shared);$('#mealDescriptionLabel').textContent=shared?'我实际吃了多少？':'吃了什么？';$('#mealDescription').placeholder=shared?'例如：米饭1碗，红烧肉4块，青菜约1/3盘；没有喝汤':'例如：米饭一碗、鸡胸肉、炒青菜';}
function resetMealEstimate(){mealEstimate=null;mealEstimateSignature=null;mealNutritionEdited=false;for(const id of ['mealCalories','mealProtein','mealCarbs','mealFat'])$('#'+id).value='';renderMealFoods();}
const localDay=()=>dateKey(new Date());
const lifeEntries=kind=>state.entries.filter(e=>e.structured?.kind===kind);
const validLifeNumber=(v,min=0,max=99999)=>v!==''&&v!==null&&v!==undefined&&Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max;
const lifeNum=(id,min=0,max=99999)=>{const v=$(id)?.value;return validLifeNumber(v,min,max)?Number(v):null};
const roundLife=(n,dp=1)=>Number(n.toFixed(dp));
function structuredForAI(o){if(o.kind==='nap')return{kind:'nap',day:o.day,napMinutes:o.napMinutes,note:'午睡独立速记；如有对应夜间睡眠记录，数据按起床日期关联'};if(o.kind==='sleep')return{kind:'sleep',day:o.day,...sleepDates(o),bedtime:o.bedtime,wake:o.wake,nightAwakenings:o.nightAwakenings,nightAwakeMinutes:o.nightAwakeMinutes,napMinutes:o.napMinutes,recovery:o.recovery,nightHours:o.nightHours,notes:o.notes};if(o.kind==='meal')return{kind:'meal',day:o.day,mealType:o.mealType,description:o.description,foods:o.foods,estimateSource:o.estimateSource,warning:'照片估算仅供参考，不能据此断言实际营养摄入'};return null}
function clockMinutes(v){if(!/^\d{2}:\d{2}$/.test(v||''))return null;const [h,m]=v.split(':').map(Number);return h<24&&m<60?h*60+m:null}
// Explicit local calendar dates avoid incorrect day inference for nights crossing midnight.
// Legacy v5.2 records only stored the wake date and HH:mm clocks; infer the bedtime
// date when displaying/editing them, without destructively rewriting the database.
function addLifeDays(day,offset){if(!safeDate(day))return '';const [y,m,d]=day.split('-').map(Number);const a=new Date(y,m-1,d,12);a.setDate(a.getDate()+offset);return dateKey(a)}
function sleepDates(o={}){const wakeDate=o.wakeDate||o.day||localDay();const oldCrossesMidnight=clockMinutes(o.bedtime)!==null&&clockMinutes(o.wake)!==null&&clockMinutes(o.bedtime)>=clockMinutes(o.wake);return{bedDate:o.bedDate||(oldCrossesMidnight?addLifeDays(wakeDate,-1):wakeDate),wakeDate}}
function sleepDuration(bedDate,bed,wakeDate,wake,awakeMinutes=0){
 if(!safeDate(bedDate)||!safeDate(wakeDate)||clockMinutes(bed)===null||clockMinutes(wake)===null)return null;
 const start=new Date(`${bedDate}T${bed}:00`),end=new Date(`${wakeDate}T${wake}:00`);
 if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime()))return null;
 const span=(end.getTime()-start.getTime())/60000;
 const awake=Number(awakeMinutes);
 if(!Number.isFinite(awake)||span<60||span>1440||awake<0||awake>=span)return null;
 return{elapsed:roundLife(span/60,2),hours:roundLife((span-awake)/60,2)};
}
function safeDate(day){if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return false;const d=new Date(day+'T12:00:00');return !Number.isNaN(d.getTime())&&dateKey(d)===day}
function entryDateTime(day){return new Date(day+'T12:00:00').toISOString()}
// Fast sleep entry: one wake date + two clocks, date inferred by their order.
// Expanded override handles atypical schedules without requiring four fields every day.
function guessedBedDate(day,bed,wake){
 if(!safeDate(day))return '';
 const b=clockMinutes(bed),w=clockMinutes(wake);
 return b!==null&&w!==null&&b>w?addLifeDays(day,-1):day;
}
function actualSleepBedDate(){
 const day=$('#sleepWakeDate').value;
 return $('#sleepManualDate').checked?$('#sleepBedDate').value:guessedBedDate(day,$('#sleepBedtime').value,$('#sleepWakeTime').value);
}
function syncSleepDateOverride(){
 const enabled=$('#sleepManualDate').checked;
 $('#sleepManualDateRow').classList.toggle('hidden',!enabled);
 if(!enabled)$('#sleepBedDate').value=guessedBedDate($('#sleepWakeDate').value,$('#sleepBedtime').value,$('#sleepWakeTime').value);
 updateSleepPreview();
}
function setSleepNapSelection(value,preserveCustom=false){
 const special=value==='custom';
 $('#sleepNapCustomRow').classList.toggle('hidden',!special);
 if(!special)$('#sleepNap').value=value;
 else if(!preserveCustom)$('#sleepNap').value='';
 $$('#sleepLogModal .life-nap-pill').forEach(el=>{
  const active=el.dataset.nap===value;
  el.classList.toggle('selected',active);
  el.setAttribute('aria-pressed',String(active));
 });
 updateSleepPreview();
}
// v5.2.3: nap quick logging is associated by wake date, not by retyping sleep clocks.
// If there is no night record yet, keep one nap-only entry and merge on night save.
const sleepEntryForDay=day=>state.entries.find(e=>e.structured?.kind==='sleep'&&(e.structured.wakeDate||e.structured.day)===day);
const napOnlyEntryForDay=day=>state.entries.find(e=>e.structured?.kind==='nap'&&e.structured.day===day);
function napValueForDay(day){const solo=napOnlyEntryForDay(day);return solo?solo.structured.napMinutes:(sleepEntryForDay(day)?.structured.napMinutes??null)}
function napSummary(value){return value===null||value===undefined?'未记录':Number(value)===0?'没有午睡':`${value} 分钟`}
function formatSleepText(s){const dates=sleepDates(s);return `【睡眠】${dates.bedDate} ${s.bedtime} → ${dates.wakeDate} ${s.wake}，夜间约 ${s.nightHours} 小时${s.napMinutes!==null&&s.napMinutes!==undefined?`，起床当天午睡 ${s.napMinutes} 分钟`:''}${s.recovery?`，醒后恢复感 ${s.recovery}/10`:''}${s.notes?`。${s.notes}`:''}`}
let quickNapChoice=null;
function setQuickNapChoice(value){
 quickNapChoice=value;
 $$('.life-nap-quick-choices [data-quick-nap]').forEach(el=>{const active=el.dataset.quickNap===value;el.classList.toggle('selected',active);el.setAttribute('aria-pressed',String(active))});
 $('#napQuickCustomRow').classList.toggle('hidden',value!=='custom');
 updateQuickNapPreview();
}
function updateQuickNapPreview(){
 const day=$('#napQuickDate').value;
 const dayGood=safeDate(day);
 $('#napQuickDayText').textContent=dayGood?(day===localDay()?`今天 · ${day}`:day):'请先选择日期';
 const existsNight=dayGood&&Boolean(sleepEntryForDay(day));
 $('#napQuickLinkHint').textContent=existsNight?'已找到夜间记录，保存后直接更新同一条记录':'尚无夜间记录，将先单独保存，之后自动合并';
 let t='请选择午睡时长。';
 if(quickNapChoice==='')t='将清除此日期已有的午睡时长，不会删除夜间睡眠记录。';
 else if(quickNapChoice!==null){const n=quickNapChoice==='custom'?$('#napQuickCustomMinutes').value:quickNapChoice;t=n!==''?`午睡：${napSummary(Number(n))}。${existsNight?'将更新当天已有睡眠记录。':'将创建/更新临时午睡记录。'}`:'请填写分钟数。'}
 $('#napQuickPreview').textContent=t;
}
function openNapQuick(day=localDay()){
 const d=safeDate(day)?day:localDay();
 $('#napQuickDate').value=d;
 $('#napQuickDateDetails').open=false;
 $('#napQuickCustomMinutes').value='';
 const current=napValueForDay(d);
 const preset=current===null||current===undefined?null:[0,20,30,60].includes(Number(current))?String(current):'custom';
 if(preset==='custom')$('#napQuickCustomMinutes').value=current;
 setQuickNapChoice(preset);
 setStatus('#napQuickStatus','');
 openModal('napQuickModal');
}
async function deleteNapOnlyRecord(entry){
 if(!entry)return;
 await dbDelete('entries',entry.id);
 state.entries=state.entries.filter(e=>e.id!==entry.id);
}
async function saveQuickNap(){
 const button=$('#saveNapQuick'),day=$('#napQuickDate').value;
 if(!safeDate(day)||day>localDay()){setStatus('#napQuickStatus','请选择今天或以前的有效日期。','error');return}
 if(quickNapChoice===null){setStatus('#napQuickStatus','先选择「没有」「20分钟」「30分钟」「1小时」或「其他」。','error');return}
 const nap=quickNapChoice==='custom'?lifeNum('#napQuickCustomMinutes',0,600):quickNapChoice===''?null:Number(quickNapChoice);
 if(quickNapChoice==='custom'&&nap===null){setStatus('#napQuickStatus','请填写 0～600 分钟的有效时长。','error');return}
 button.disabled=true;
 try{
  const sleep=sleepEntryForDay(day),napOnly=napOnlyEntryForDay(day);
  if(sleep){
   sleep.structured={...sleep.structured,napMinutes:nap};
   sleep.text=formatSleepText(sleep.structured);
   if(sleep.analysis||sleep.analysisRaw)sleep.analysisStale=true;
   await saveEntry(sleep);
   await deleteNapOnlyRecord(napOnly);
  }else if(nap===null){await deleteNapOnlyRecord(napOnly)}
  else{
   const e=napOnly||buildEntry('',{},'note',['sleep']);
   e.structured={kind:'nap',day,napMinutes:nap};e.eventDate=day;
   if(!napOnly)e.createdAt=entryDateTime(day);
   e.title=`午睡 · ${day}`;e.text=`【午睡】${day} · ${napSummary(nap)}`;e.status='note';
   e.tagIds=[...new Set([...(e.tagIds||[]),'sleep'])];
   await saveEntry(e);
  }
  closeModal('napQuickModal');renderAll();
  setStatus('#composerStatus',nap===null?`已清除 ${day} 午睡信息。`:`已保存 ${day} 的午睡：${napSummary(nap)}。${sleep?'已关联原有夜间睡眠记录。':'以后补填夜间睡眠会自动合并。'}`,'success');
 }catch(e){setStatus('#napQuickStatus',`保存失败：${e.message}`,'error')}
 finally{button.disabled=false}
}
function syncNapForNightDate(){
 const day=$('#sleepWakeDate').value;
 const current=state.entries.find(e=>e.id===editingSleepId);
 const sameDay=current&&(current.structured?.wakeDate||current.structured?.day)===day;
 const nap=sameDay?current.structured?.napMinutes:napValueForDay(day);
 const preset=nap===null||nap===undefined?'':[0,20,30,60].includes(Number(nap))?String(nap):'custom';
 $('#sleepNap').value=nap??'';
 setSleepNapSelection(preset,true);
}
function openSleepLog(id=null){
 const rec=id?state.entries.find(e=>e.id===id&&e.structured?.kind==='sleep'):null;
 editingSleepId=rec?.id||null;
 const d=rec?.structured||{};
 const dates=rec?sleepDates(d):{wakeDate:localDay(),bedDate:addLifeDays(localDay(),-1)};
 $('#sleepWakeDate').value=dates.wakeDate;
 $('#sleepBedtime').value=d.bedtime||'';
 $('#sleepWakeTime').value=d.wake||'';
 const auto=guessedBedDate(dates.wakeDate,d.bedtime,d.wake);
 const manual=Boolean(rec&&dates.bedDate!==auto);
 $('#sleepManualDate').checked=manual;
 $('#sleepBedDate').value=dates.bedDate;
 $('#sleepManualDateRow').classList.toggle('hidden',!manual);
 $('#sleepWakeCount').value=d.nightAwakenings===null||d.nightAwakenings===undefined?'':String(d.nightAwakenings);
 $('#sleepWakeMinutes').value=d.nightAwakeMinutes??'';
 const nap=d.napMinutes??napOnlyEntryForDay(dates.wakeDate)?.structured.napMinutes??null;
 const preset=nap===null||nap===undefined?'':[0,20,30,60].includes(Number(nap))?String(nap):'custom';
 $('#sleepNap').value=nap??'';
 setSleepNapSelection(preset,true);
 $('#sleepRecovery').value=d.recovery??0;
 $('#sleepNotes').value=d.notes||'';
 $('#sleepAdvanced').open=Boolean(manual||d.nightAwakenings!==null&&d.nightAwakenings!==undefined||d.nightAwakeMinutes!==null&&d.nightAwakeMinutes!==undefined||d.recovery||d.notes);
 setStatus('#sleepLogStatus','');updateSleepPreview();openModal('sleepLogModal');
}
function updateSleepPreview(){
 const w=$('#sleepWakeMinutes').value;
 const bedDate=actualSleepBedDate(),wakeDate=$('#sleepWakeDate').value;
 if(!$('#sleepManualDate').checked)$('#sleepBedDate').value=bedDate;
 $('#sleepNapDayLabel').textContent=safeDate(wakeDate)?`${wakeDate.slice(5).replace('-','月')}日的午睡`:'起床当天的午睡';
 const bed=$('#sleepBedtime').value,wake=$('#sleepWakeTime').value;
 const m=sleepDuration(bedDate,bed,wakeDate,wake,w===''?0:Number(w));
 let text;
 if(!bed||!wake){text='填入睡和起床时间后，自动推算日期并显示睡眠时长。'}
 else if(!m){text='当前时段不合理，请检查时间；如跨日期推算不符合实际，可打开「更多选项」手动选日期（时段须为 1～24 小时）。'}
 else{
  const nap=$('#sleepNap').value;
  text=`${bedDate.slice(5)} ${bed} → ${wakeDate.slice(5)} ${wake} · 夜间约 ${m.hours} 小时${w!==''?'（已扣除夜醒）':''}${nap!==''?` · 当天午睡 ${nap} 分钟`:''}`;
 }
 $('#sleepDurationPreview').textContent=text;
 $('#sleepRecoveryValue').textContent=Number($('#sleepRecovery').value)>0?`${$('#sleepRecovery').value}/10`:'未评分';
}
async function saveSleepLog(){
 const bedDate=actualSleepBedDate(),day=$('#sleepWakeDate').value,bedtime=$('#sleepBedtime').value,wake=$('#sleepWakeTime').value;
 const awake=lifeNum('#sleepWakeMinutes',0,720),wakes=$('#sleepWakeCount').value,recovery=Number($('#sleepRecovery').value)||null;
 const napOnly=napOnlyEntryForDay(day);
 const nap=lifeNum('#sleepNap',0,600)??(napOnly?.structured.napMinutes??null);
 const duration=sleepDuration(bedDate,bedtime,day,wake,awake??0);
 if(document.querySelector('#sleepLogModal .life-nap-pill.selected')?.dataset.nap==='custom'&&$('#sleepNap').value===''){setStatus('#sleepLogStatus','选择「其他」午睡时长后，请输入分钟数；如果不确定，可以选「未记录」。','error');return}
 if(!duration||($('#sleepWakeMinutes').value!==''&&awake===null)||($('#sleepNap').value!==''&&nap===null)){
  setStatus('#sleepLogStatus','请检查起床日期、入睡/起床时间。特殊跨天情况可在「更多选项」中手动选入睡日期。','error');return;
 }
 if(new Date(`${day}T${wake}:00`).getTime()>Date.now()){
  setStatus('#sleepLogStatus','起床时间还没到，不能记录未来睡眠。','error');return;
 }
 const s={kind:'sleep',day,bedDate,wakeDate:day,bedtime,wake,nightAwakenings:wakes===''?null:Number(wakes),nightAwakeMinutes:awake,napMinutes:nap,recovery,nightHours:duration.hours,elapsedHours:duration.elapsed,notes:$('#sleepNotes').value.trim()};
 const existing=state.entries.find(e=>e.structured?.kind==='sleep'&&(e.structured.wakeDate||e.structured.day)===day&&e.id!==editingSleepId);
 if(existing&&editingSleepId){setStatus('#sleepLogStatus',`起床日期 ${day} 已有另一条睡眠记录，请关闭当前编辑后打开那条记录修改。`,'error');return}
 if(existing&&!confirm(`${day} 已有睡眠记录，是否覆盖当天这条记录？`))return;
 let e=state.entries.find(x=>x.id===(existing?.id||editingSleepId))||napOnly||buildEntry('',{},'note',['sleep']);
 e.structured=s;e.eventDate=day;e.createdAt=entryDateTime(day);
 e.text=formatSleepText(s);
 e.title=`睡眠 · ${day}`;e.status='note';e.tagIds=[...new Set([...(e.tagIds||[]),'sleep'])];
 e.metrics={...e.metrics,sleep_hours:duration.hours};e.metricMeta={...e.metricMeta,sleep_hours:{source:'manual',reason:'由用户填写的入睡/起床时间、起床日期（或手动指定日期）及夜醒时长计算'}};
 if(recovery!==null){e.metrics.sleep_recovery=recovery;e.metricMeta.sleep_recovery={source:'manual',reason:'用户填写的醒后恢复感'}}
 else{delete e.metrics.sleep_recovery;delete e.metricMeta.sleep_recovery}
 await saveEntry(e);if(napOnly&&e.id!==napOnly.id)await deleteNapOnlyRecord(napOnly);closeModal('sleepLogModal');editingSleepId=null;renderAll();setStatus('#composerStatus',`已保存 ${day} 睡眠记录。`,'success');
}
function openMealLog(id=null){const rec=id?state.entries.find(e=>e.id===id&&e.structured?.kind==='meal'):null;editingMealId=rec?.id||null;const m=rec?.structured||{};$('#mealDate').value=m.day||localDay();$('#mealType').value=m.mealType||'lunch';$('#mealDescription').value=m.description||'';$('#mealDiningMode').value=m.diningMode==='shared'?'shared':'personal';$('#mealPeople').value=m.people||3;updateMealMode();$('#mealCalories').value=rec?.metrics?.calories_kcal??'';$('#mealProtein').value=rec?.metrics?.protein_g??'';$('#mealCarbs').value=rec?.metrics?.carbs_g??'';$('#mealFat').value=rec?.metrics?.fat_g??'';mealPhoto=rec?.attachments?.[0]||null;mealEstimate=m.estimateSource&&m.estimateSource!=='manual'?{foods:m.foods||[],summary:m.description,source:m.estimateSource,assumptions:m.assumptions||[],range:m.calorieRange||null}:null;mealEstimateSignature=mealEstimate?mealInputSignature():null;mealNutritionEdited=m.estimateSource==='user_corrected_photo_estimate';renderMealPhoto();renderMealFoods();setStatus('#mealLogStatus','');openModal('mealLogModal')}
async function chooseMealPhoto(file){if(!file)return;try{mealPhoto=await compressImage(file);mealEstimate=null;mealNutritionEdited=false;for(const id of ['mealCalories','mealProtein','mealCarbs','mealFat'])$('#'+id).value='';renderMealFoods();renderMealPhoto();setStatus('#mealLogStatus','图片已加载。点击 AI 估算营养（需要支持识图的模型）。','success')}catch(e){setStatus('#mealLogStatus',e.message,'error')}}
function renderMealPhoto(){const root=$('#mealPhotoPreview');if(!mealPhoto){root.innerHTML='';root.classList.add('hidden');return}root.classList.remove('hidden');root.innerHTML=`<img src="${mealPhoto.dataUrl}" alt="所选餐食照片"><div class="life-photo-meta"><b>${escapeHTML(mealPhoto.name||'餐食图片')}</b><small>图片将在 AI 识别时发送给配置的模型服务</small><button class="tiny-btn" type="button" id="removeMealPhoto">移除照片</button></div>`;$('#removeMealPhoto').onclick=()=>{mealPhoto=null;mealEstimate=null;mealNutritionEdited=true;renderMealPhoto();renderMealFoods()}}
function renderMealFoods(){const root=$('#mealFoodItems');$('#mealResetEstimate').classList.toggle('hidden',!mealEstimate);if(!mealEstimate){root.classList.add('hidden');root.innerHTML='';return}root.classList.remove('hidden');root.innerHTML=`<strong>个人实际摄入估算（可修改）</strong>${mealEstimate.foods.slice(0,10).map(f=>`<div class="life-food-line"><span>${escapeHTML(f.name||'未知食物')} · ${escapeHTML(f.estimated_grams??'?')}g</span><small>${escapeHTML(f.calories_kcal??'?')} kcal · 蛋白质 ${escapeHTML(f.protein_g??'?')}g</small></div>`).join('')}${mealEstimate.range&&!mealNutritionEdited?`<p>热量参考范围：${escapeHTML(mealEstimate.range.min)}–${escapeHTML(mealEstimate.range.max)} kcal</p>`:''}${(mealEstimate.assumptions||[]).map(a=>`<p class="muted-copy">${escapeHTML(a)}</p>`).join('')}<p class="muted-copy">分量与用油量不确定；请检查合计是否仅为本人摄入。</p>`}
function mealNutritionTotalFromFood(foods,key){const valid=(foods||[]).map(f=>f[key]).filter(x=>validLifeNumber(x,0,20000));return valid.length?roundLife(valid.reduce((a,b)=>a+Number(b),0),1):null}
async function estimateMealImage(){if(!mealPhoto){setStatus('#mealLogStatus','请先选择一张餐食照片。','error');return}const shared=$('#mealDiningMode').value==='shared',people=Number($('#mealPeople').value),description=$('#mealDescription').value.trim();if(shared&&(!Number.isInteger(people)||people<2||people>100||!description)){setStatus('#mealLogStatus','请填写用餐人数及本人实际食用份量，不能只凭整桌照片估算个人摄入。','error');return}const signature=mealInputSignature();const btn=$('#mealRecognizeBtn');btn.disabled=true;$('#saveMealLog').disabled=true;setStatus('#mealLogStatus','正在识别食物并估算营养…');try{const r=await api('/api/vision',{mode:'food',image:mealPhoto.dataUrl,description,dining_mode:shared?'shared':'personal',people:shared?people:1});if(signature!==mealInputSignature())throw Error('用餐信息已改变，请重新估算');const foods=Array.isArray(r.foods)?r.foods.slice(0,10):[];mealEstimate={foods,summary:r.summary||'',source:'photo_estimate',assumptions:r.assumptions||[],range:r.calorie_range||null};mealNutritionEdited=false;mealPhoto={...mealPhoto,vision:{summary:r.summary||'餐食识别',foods:foods.map(f=>({name:f.name,estimated_grams:f.estimated_grams}))}};if(!$('#mealDescription').value.trim()&&r.summary)$('#mealDescription').value=r.summary;mealEstimateSignature=mealInputSignature();for(const [id,key] of [['mealCalories','calories_kcal'],['mealProtein','protein_g'],['mealCarbs','carbs_g'],['mealFat','fat_g']]){const total=validLifeNumber(r.total?.[key],0,100000)?Number(r.total[key]):(shared?null:mealNutritionTotalFromFood(foods,key));$("#"+id).value=total??''}renderMealPhoto();renderMealFoods();setStatus('#mealLogStatus','已获得照片估算，请检查份量、油脂和营养合计，再点击保存。','success')}catch(e){setStatus('#mealLogStatus',`识别未成功：${e.message}。仍可手动填写保存。`,'error')}finally{btn.disabled=false;$('#saveMealLog').disabled=false}}
async function saveMealLog(){const day=$('#mealDate').value,type=$('#mealType').value,desc=$('#mealDescription').value.trim();if(!safeDate(day)||!MEAL_LABELS[type]){setStatus('#mealLogStatus','请选择有效日期和餐次。','error');return}if(day>localDay()){setStatus('#mealLogStatus','不能记录未来餐食。','error');return}if(!desc&&!mealPhoto){setStatus('#mealLogStatus','请填写食物内容或上传餐食照片。','error');return}const shared=$('#mealDiningMode').value==='shared',people=Number($('#mealPeople').value);if(shared&&(!Number.isInteger(people)||people<2||people>100)){setStatus('#mealLogStatus','请输入有效用餐人数。','error');return}if(mealEstimate&&mealEstimateSignature!==mealInputSignature()){setStatus('#mealLogStatus','用餐信息已修改，请重新估算，或清空估算后手动填写。','error');return}const values={},meta={};const src=mealEstimate?(mealNutritionEdited?'user_corrected_photo_estimate':'ai_photo_estimate'):'manual';for(const [id,key] of [['mealCalories','calories_kcal'],['mealProtein','protein_g'],['mealCarbs','carbs_g'],['mealFat','fat_g']]){const val=$('#'+id).value;if(val==='')continue;const num=lifeNum('#'+id,0,100000);if(num===null){setStatus('#mealLogStatus','营养数据须为不小于 0 的有效数字，未知请留空。','error');return}values[key]=roundLife(num,1);meta[key]={source:src==='manual'?'manual':src,reason:src==='manual'?'用户手动填写':'基于照片估算，可能经过用户确认修改'}}const m={kind:'meal',day,mealType:type,description:desc,foods:mealEstimate?.foods||[],estimateSource:src,diningMode:shared?'shared':'personal',people:shared?people:1,assumptions:mealEstimate?.assumptions||[],calorieRange:mealNutritionEdited?null:mealEstimate?.range||null};let e=state.entries.find(x=>x.id===editingMealId)||buildEntry('',{},'note',['diet']);e.structured=m;e.eventDate=day;e.createdAt=entryDateTime(day);e.text=`【${MEAL_LABELS[type]}】${shared?`共享餐（${people}人，本人摄入）：`:''}${desc||mealEstimate?.summary||'餐食照片'}${values.calories_kcal!==undefined?` · 热量约 ${values.calories_kcal} kcal`:''}${values.protein_g!==undefined?` · 蛋白质约 ${values.protein_g}g`:''}`;e.title=`${MEAL_LABELS[type]} · ${day}`;e.status='note';e.tagIds=[...new Set([...(e.tagIds||[]),'diet'])];for(const k of ['calories_kcal','protein_g','carbs_g','fat_g']){delete e.metrics[k];delete e.metricMeta[k]}Object.assign(e.metrics,values);Object.assign(e.metricMeta,meta);e.attachments=mealPhoto?[{kind:'image',name:mealPhoto.name,dataUrl:mealPhoto.dataUrl,vision:mealPhoto.vision||null}]:[];await saveEntry(e);closeModal('mealLogModal');editingMealId=null;mealPhoto=null;mealEstimate=null;renderAll();setStatus('#composerStatus',`已保存 ${day} ${MEAL_LABELS[type]}。营养数据仅供趋势参考。`,'success')}
function openLifeRecordById(id){const e=state.entries.find(x=>x.id===id);if(e?.structured?.kind==='sleep')openSleepLog(id);else if(e?.structured?.kind==='nap')openNapQuick(e.structured.day);else if(e?.structured?.kind==='meal')openMealLog(id)}
function renderStructuredDetail(e){const s=e.structured||{};if(s.kind==='sleep')return `<section class="life-record-detail"><h3>☾ 睡眠结构化数据</h3><p>入睡：${escapeHTML(sleepDates(s).bedDate)} ${escapeHTML(s.bedtime)} · 起床：${escapeHTML(sleepDates(s).wakeDate)} ${escapeHTML(s.wake)} · 夜间睡眠：约 ${escapeHTML(s.nightHours)} 小时</p><p>夜醒次数：${s.nightAwakenings??'未填'} · 夜醒分钟：${s.nightAwakeMinutes??'未填'} · 午睡分钟：${s.napMinutes??'未填'} · 醒后恢复感：${s.recovery??'未评分'}</p>${s.notes?`<p>备注：${escapeHTML(s.notes)}</p>`:''}</section>`;if(s.kind==='nap')return `<section class="life-record-detail"><h3>☀️ 午睡快捷记录</h3><p>${escapeHTML(s.day)} · ${escapeHTML(napSummary(s.napMinutes))}。如尚未记录夜间睡眠，之后会自动合并。</p></section>`;if(s.kind==='meal')return `<section class="life-record-detail"><h3>◉ 餐食结构化数据</h3><p>${escapeHTML(MEAL_LABELS[s.mealType]||'餐食')} · ${escapeHTML(s.day)} · ${escapeHTML(s.description||'')}</p><p>热量：${e.metrics?.calories_kcal??'未填'} kcal · 蛋白质：${e.metrics?.protein_g??'未填'} g · 碳水：${e.metrics?.carbs_g??'未填'} g · 脂肪：${e.metrics?.fat_g??'未填'} g</p>${s.diningMode==='shared'?`<p>家庭共享 / 聚餐 · ${escapeHTML(s.people)} 人 · 仅本人摄入</p>`:''}${s.calorieRange?`<p>热量参考范围：${escapeHTML(s.calorieRange.min)}–${escapeHTML(s.calorieRange.max)} kcal</p>`:''}<p class="muted-copy">来源：${s.estimateSource==='manual'?'手动填写':'照片估算（可能经人工修改）'}，不视为精确测量</p></section>`;return ''}
function lifestyleStats(arr){const sleeps=arr.filter(e=>e.structured?.kind==='sleep'),meals=arr.filter(e=>e.structured?.kind==='meal');const sum=(xs,key)=>{const v=xs.map(e=>e.metrics?.[key]).filter(x=>Number.isFinite(Number(x))&&x!==null&&x!==undefined);return v.length?roundLife(v.reduce((a,b)=>a+Number(b),0),1):null};const avg=(xs,key)=>{const v=xs.map(e=>e.metrics?.[key]).filter(x=>Number.isFinite(Number(x))&&x!==null&&x!==undefined);return v.length?roundLife(v.reduce((a,b)=>a+Number(b),0)/v.length,1):null};const mealDays=new Set(meals.map(e=>e.structured.day)).size;return{sleep:{records:sleeps.length,avgHours:avg(sleeps,'sleep_hours'),avgRecovery:avg(sleeps,'sleep_recovery'),nightAwakeningDays:sleeps.filter(e=>e.structured.nightAwakenings>0).length,napDays:new Set(arr.filter(e=>['sleep','nap'].includes(e.structured?.kind)&&e.structured.napMinutes>0).map(e=>e.structured.day)).size},nutrition:{records:meals.length,days:mealDays,calories:sum(meals,'calories_kcal'),protein:sum(meals,'protein_g'),carbs:sum(meals,'carbs_g'),fat:sum(meals,'fat_g'),photoEstimated:meals.filter(e=>e.structured.estimateSource?.includes('photo')).length},note:'餐食统计仅包括已录入的餐次，不代表完整日摄入；照片估算存在份量和调味误差。'}}
function lifestyleMetricHTML(label,val,unit='',sub=''){return `<div class="life-metric"><span>${escapeHTML(label)}</span><b>${val===null||val===undefined?'—':escapeHTML(val)}${val===null||val===undefined?'':unit}</b>${sub?`<small>${escapeHTML(sub)}</small>`:''}</div>`}
function renderLifestyleOverview(){const r=$('#lifestyleOverview');if(!r)return;const today=localDay();const last7=state.entries.filter(e=>{const day=e.eventDate||dateKey(e.createdAt);return new Date(day+'T12:00:00').getTime()>Date.now()-8*86400000}),stats=lifestyleStats(last7);const todayMeal=state.entries.filter(e=>e.structured?.kind==='meal'&&e.structured.day===today),todaySleep=state.entries.find(e=>e.structured?.kind==='sleep'&&e.structured.day===today);const todayKcal=todayMeal.reduce((acc,e)=>acc+(e.metrics?.calories_kcal||0),0);r.innerHTML=lifestyleMetricHTML('今日夜间睡眠',todaySleep?.structured?.nightHours??null,' h','睡眠日期按起床日')+lifestyleMetricHTML('今日午睡',napValueForDay(today),' 分钟','没有午睡记 0；未记录显示 —')+lifestyleMetricHTML('今日已记录餐食',todayMeal.length,' 餐','未记录的餐次不计入')+lifestyleMetricHTML('今日已记录热量',todayMeal.some(e=>e.metrics?.calories_kcal!==undefined)?roundLife(todayKcal,0):null,' kcal','粗略估算')+lifestyleMetricHTML('今日已记录蛋白质',todayMeal.some(e=>e.metrics?.protein_g!==undefined)?roundLife(todayMeal.reduce((a,e)=>a+(e.metrics?.protein_g||0),0),1):null,' g','粗略估算')+lifestyleMetricHTML('今日已记录碳水',todayMeal.some(e=>e.metrics?.carbs_g!==undefined)?roundLife(todayMeal.reduce((a,e)=>a+(e.metrics?.carbs_g||0),0),1):null,' g','粗略估算')+lifestyleMetricHTML('今日已记录脂肪',todayMeal.some(e=>e.metrics?.fat_g!==undefined)?roundLife(todayMeal.reduce((a,e)=>a+(e.metrics?.fat_g||0),0),1):null,' g','粗略估算')+lifestyleMetricHTML('近7天平均睡眠',stats.sleep.avgHours,' h',`记录 ${stats.sleep.records} 晚`);for(const [id,kind,empty] of [['#recentSleepLogs','sleep','还没有睡眠记录'],['#recentMealLogs','meal','还没有餐食记录']]){const el=$(id);if(!el)continue;const list=(kind==='sleep'?state.entries.filter(e=>['sleep','nap'].includes(e.structured?.kind)):lifeEntries(kind)).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,5);el.innerHTML=list.length?list.map(e=>`<button class="life-recent-item" data-id="${escapeHTML(e.id)}"><span>${escapeHTML(e.title)}</span><small>${kind==='sleep'?(e.structured.kind==='nap'?napSummary(e.structured.napMinutes):`${e.structured.nightHours} h · 午睡 ${napSummary(e.structured.napMinutes)}`):`${e.metrics?.calories_kcal??'—'} kcal · 蛋白 ${e.metrics?.protein_g??'—'}g`}</small></button>`).join(''):`<p class="muted-copy">${empty}</p>`;el.querySelectorAll('.life-recent-item').forEach(b=>b.onclick=()=>openRecordDetail(b.dataset.id))}}
function renderInsightLifestyleStats(arr){const el=$('#insightLifestyleStats');if(!el)return;const s=lifestyleStats(arr);el.innerHTML=lifestyleMetricHTML('夜间平均睡眠',s.sleep.avgHours,' h',`${s.sleep.records} 晚`)+lifestyleMetricHTML('醒后平均恢复感',s.sleep.avgRecovery,'/10','未评分不计入')+lifestyleMetricHTML('记录有午睡的天数',s.sleep.napDays,' 天','包含独立午睡速记')+lifestyleMetricHTML('已录入餐次',s.nutrition.records,' 餐',`跨 ${s.nutrition.days} 天`)+lifestyleMetricHTML('已记录热量合计',s.nutrition.calories,' kcal','仅已记录餐次，不等于全部摄入')+lifestyleMetricHTML('已记录蛋白质合计',s.nutrition.protein,' g','估算累计')+lifestyleMetricHTML('已记录碳水合计',s.nutrition.carbs,' g','估算累计')+lifestyleMetricHTML('已记录脂肪合计',s.nutrition.fat,' g','估算累计')}
function bindLifestyleEvents(){for(const [id,fn] of [['openSleepFromHome',()=>openSleepLog()],['openSleepFromRecords',()=>openSleepLog()],['openNapFromHome',()=>openNapQuick()],['openNapFromRecords',()=>openNapQuick()],['openMealFromHome',()=>openMealLog()],['openMealFromRecords',()=>openMealLog()]]){const button=document.getElementById(id);if(button)button.onclick=fn;}['#sleepBedDate','#sleepBedtime','#sleepWakeDate','#sleepWakeTime','#sleepWakeMinutes','#sleepNap','#sleepRecovery'].forEach(id=>{$(id).oninput=updateSleepPreview});$('#sleepManualDate').onchange=syncSleepDateOverride;$('#sleepWakeDate').addEventListener('change',syncNapForNightDate);$$('#sleepLogModal .life-nap-pill').forEach(b=>b.onclick=()=>setSleepNapSelection(b.dataset.nap));$('#saveSleepLog').onclick=saveSleepLog;$('#saveNapQuick').onclick=saveQuickNap;$$('.life-nap-quick-choices [data-quick-nap]').forEach(el=>el.onclick=()=>setQuickNapChoice(el.dataset.quickNap));$('#napQuickDate').onchange=()=>{const d=$('#napQuickDate').value;const current=napValueForDay(d);$('#napQuickCustomMinutes').value='';const preset=current===null||current===undefined?null:[0,20,30,60].includes(Number(current))?String(current):'custom';if(preset==='custom')$('#napQuickCustomMinutes').value=current;setQuickNapChoice(preset)};$('#napQuickCustomMinutes').oninput=updateQuickNapPreview;$('#mealImageBtn').onclick=()=>$('#mealImageInput').click();$('#mealImageInput').onchange=e=>chooseMealPhoto(e.target.files?.[0]);$('#mealDiningMode').onchange=updateMealMode;$('#mealResetEstimate').onclick=resetMealEstimate;$('#mealRecognizeBtn').onclick=estimateMealImage;$('#saveMealLog').onclick=saveMealLog;for(const id of ['mealCalories','mealProtein','mealCarbs','mealFat'])$('#'+id).oninput=()=>{mealNutritionEdited=true;renderMealFoods()}}

// v5.3.2 theme skin: UI-only preference; no IndexedDB migration.
function applyJarvisTheme(value){
 const t=value==='dark'?'dark':'light';
 document.documentElement.dataset.theme=t;
 try{localStorage.setItem('jarvis-theme',t)}catch(e){}
 const meta=document.querySelector('meta[name="theme-color"]');
 if(meta)meta.setAttribute('content',t==='light'?'#f3f5f5':'#0b1220');
 const label=document.getElementById('themeToggleText');
 if(label)label.textContent=t==='light'?'夜间':'日间';
 const symbol=document.querySelector('#themeToggle .theme-symbol');
 if(symbol)symbol.textContent=t==='light'?'☾':'☀';
 document.querySelectorAll('[data-theme-choice]').forEach(el=>{
   const active=el.dataset.themeChoice===t;
   el.classList.toggle('selected',active);
   el.setAttribute('aria-pressed',String(active));
 });
 // Chart canvases may use JS hardcoded colors; redraw after theme change.
 if(typeof renderDashboard==='function' && currentPage==='dashboard')renderDashboard();
 if(typeof renderInsights==='function' && currentPage==='insights')renderInsights();
}
function bindJarvisTheme(){
 document.getElementById('themeToggle')?.addEventListener('click',()=>applyJarvisTheme(document.documentElement.dataset.theme==='light'?'dark':'light'));
 document.querySelectorAll('[data-theme-choice]').forEach(el=>el.addEventListener('click',()=>applyJarvisTheme(el.dataset.themeChoice)));
 applyJarvisTheme(document.documentElement.dataset.theme);
}

// v5.7.3: chat-only layout; existing message storage and API stay unchanged.
let askPanelTrigger=null;
function sizeAskWorkspace(){if(currentPage!=='ask')return;const vv=window.visualViewport;const height=vv?.height||window.innerHeight;const keyboard=window.innerHeight-height>140;document.body.classList.toggle('chat-keyboard',keyboard);const nav=$('.mobile-nav');const navHeight=keyboard?0:(nav?.getBoundingClientRect().height||0);const root=$('#page-ask');root.style.setProperty('--chat-viewport',height+'px');root.style.setProperty('--chat-nav-height',navHeight+'px');root.style.setProperty('--chat-desktop-height',Math.max(360,window.innerHeight-root.getBoundingClientRect().top-16)+'px');}
function openAskPanel(which,trigger){if(askBusy)return;$('#askText').blur();closeAskPanel(false);askPanelTrigger=trigger;$('#askOverlay').classList.remove('hidden');$('#ask'+which+'Panel').classList.remove('hidden');trigger.setAttribute('aria-expanded','true');$('#ask'+which+'Panel').querySelector('[data-ask-dismiss]').focus();}
function closeAskPanel(restore=true){const overlay=$('#askOverlay');if(!overlay)return;overlay.classList.add('hidden');overlay.querySelectorAll('.chat-sheet').forEach(e=>e.classList.add('hidden'));if(askPanelTrigger){askPanelTrigger.setAttribute('aria-expanded','false');if(restore&&currentPage==='ask')askPanelTrigger.focus();askPanelTrigger=null;}}
function mayLeaveAskDraft(){return !($('#askText').value.trim()||askBatchHasImages())||confirm('切换后将清除尚未发送的问题和图片，继续吗？')}
function resizeAskInput(){const t=$('#askText');t.style.height='auto';t.style.height=Math.min(116,Math.max(48,t.scrollHeight))+'px'}
function resetAskDraft(){ $('#askText').value='';['askPrivateContext','askOtherTopics','askWebToggle'].forEach(id=>$('#'+id).checked=false);askClearBatch();$('#askImageInput').value='';setStatus('#askStatus','');resizeAskInput();updateAskControls();}
function updateAskControls(){const options=['askPrivateContext','askOtherTopics','askWebToggle'];$('#askOptionDot').classList.toggle('hidden',!options.some(id=>$('#'+id).checked));['askSendBtn','askNewTopicBtn','askAssistantToggle','askHistoryToggle','askOptionsToggle','askImageBtn','askText',...options].forEach(id=>$('#'+id).disabled=askBusy);renderAskImages();if(!askBusy&&askBatchHasImages())askPrepareThumbs();}
function bindAskWorkspace(){
 $('#askImageBtn').onclick=()=>$('#askImageInput').click();$('#askImageInput').onchange=e=>{askChooseImages(e.target.files);e.target.value='';};$('#askSendBtn').onclick=askJarvis;$('#newSpaceBtn').onclick=createSpace;$('#clearAskBtn').onclick=clearAsk;$('#askNewTopicBtn').onclick=startNewTopic;
 [['History','askHistoryToggle'],['Assistant','askAssistantToggle'],['Options','askOptionsToggle']].forEach(([which,id])=>$('#'+id).onclick=()=>openAskPanel(which,$('#'+id)));
 $$('[data-ask-dismiss]').forEach(e=>e.onclick=()=>closeAskPanel());$('#askOverlayDismiss').onclick=()=>closeAskPanel();
 ['#askPrivateContext','#askOtherTopics'].forEach(id=>$(id).onchange=renderAsk);$('#askWebToggle').onchange=updateAskControls;
 $('#askText').addEventListener('input',()=>{resizeAskInput();$('#askEvidencePreview').textContent='发送提问时，将按问题匹配相关历史（最多52条原文），并汇总其他可用记录。'});
 document.addEventListener('keydown',e=>{if(currentPage!=='ask'||$('#askOverlay').classList.contains('hidden'))return;if(e.key==='Escape'){e.preventDefault();closeAskPanel()}if(e.key==='Tab'){const panel=$('#askOverlay .chat-sheet:not(.hidden)');const focusable=[...panel.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')].filter(el=>el.getClientRects().length);if(!focusable.length)return;const first=focusable[0],last=focusable.at(-1);if(e.shiftKey&&(document.activeElement===first||!panel.contains(document.activeElement))){e.preventDefault();last.focus()}else if(!e.shiftKey&&(document.activeElement===last||!panel.contains(document.activeElement))){e.preventDefault();first.focus()}}});
 window.addEventListener('resize',sizeAskWorkspace);window.visualViewport?.addEventListener('resize',sizeAskWorkspace);resizeAskInput();
}

function bindEvents(){
 bindJarvisTheme();
 bindLifestyleEvents();
 $$('[data-page]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.page)));$$('[data-goto]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.goto)));$$('[data-close]').forEach(b=>b.addEventListener('click',()=>closeModal(b.dataset.close)));$$('.modal-backdrop').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closeModal(m.id)}));
 $('#quickAddTop').onclick=()=>{modalSelectedTagIds.clear();renderComposerTagPickers();openModal('recordModal')};$('#newRecordBtn').onclick=()=>{modalSelectedTagIds.clear();renderComposerTagPickers();openModal('recordModal')};
 $('#saveOnlyBtn').onclick=()=>saveOnly($('#quickText').value,manualMetrics());$('#analyzeBtn').onclick=()=>analyzeText($('#quickText').value,manualMetrics());
 $('#modalSaveOnly').onclick=()=>saveOnly($('#recordModalText').value,{},'modal');$('#modalAnalyze').onclick=()=>analyzeText($('#recordModalText').value,{},'modal');
 $('#quickImageBtn').onclick=()=>$('#quickImageInput').click();$('#quickImageInput').onchange=e=>chooseImage('dashboard',e.target.files[0]);$('#quickRecognizeBtn').onclick=()=>recognizeImage('dashboard');
 $('#modalImageBtn').onclick=()=>$('#modalImageInput').click();$('#modalImageInput').onchange=e=>chooseImage('modal',e.target.files[0]);$('#modalRecognizeBtn').onclick=()=>recognizeImage('modal');
 bindAskWorkspace();
 $('#quickNewTagBtn').onclick=()=>openCreateTag('quick');$('#modalNewTagBtn').onclick=()=>openCreateTag('modal');
 $('#submitPendingBtn').onclick=submitPending;$('#saveEntryTagsBtn').onclick=saveEditedTags;$('#newTagBtn').onclick=()=>openCreateTag('settings');$('#tagEditNewTagBtn').onclick=()=>openCreateTag('edit');$('#createTagBtn').onclick=createTag;
 $$('#recordCategoryTabs [data-record-kind]').forEach(b=>b.onclick=()=>{recordCategory=b.dataset.recordKind;recordPage=1;recordSelectedId=null;renderRecords()});
 $('#recordSearch').oninput=()=>{if($('#recordSearch').value.trim())recordMonth='all';recordPage=1;recordSelectedId=null;renderRecords()};
 $('#recordStatus').onchange=()=>{recordPage=1;recordSelectedId=null;renderRecords()};
 $('#recordPrevMonth').onclick=()=>changeRecordMonth(-1);
 $('#recordNextMonth').onclick=()=>changeRecordMonth(1);
 $('#recordAllMonths').onclick=()=>{recordMonth='all';recordPage=1;recordSelectedId=null;renderRecords()};
 $('#recordThisMonth').onclick=()=>{recordMonth=localDay().slice(0,7);recordPage=1;recordSelectedId=null;renderRecords()};
 $('#recordEmptyShowAll').onclick=()=>{recordCategory='all';recordMonth='all';recordPage=1;recordSelectedId=null;activeRecordTag='all';$('#recordSearch').value='';$('#recordStatus').value='all';renderRecords()};
 $('#recordPrevPage').onclick=()=>{recordPage-=1;recordSelectedId=null;renderRecords()};
 $('#recordNextPage').onclick=()=>{recordPage+=1;recordSelectedId=null;renderRecords()};
 $('#dashboardMetricSelect').onchange=renderDashboard;$('#insightMetricSelect').onchange=renderInsights;$('#insightRange').onchange=renderInsights;$('#aiInsightBtn').onclick=aiInsights;$$('input[name="insightMode"]').forEach(x=>x.onchange=syncInsightMode);$('#insightIncludeSensitive').onchange=()=>{renderInsights();syncInsightMode()};$('#insightFocusTag').onchange=renderInsightScanPreview;
 $('#openPlanCreateBtn').onclick=()=>openModal('planCreateModal');$('#createPlanBtn').onclick=createPlan;
 $('#saveProfileBtn').onclick=saveProfile;$('#exportBtn').onclick=exportData;$('#importBtn').onclick=()=>$('#importFile').click();$('#importFile').onchange=async e=>{try{if(e.target.files[0])await importData(e.target.files[0])}catch(err){setStatus('#backupStatus',err.message,'error')}};$('#createSnapshotBtn').onclick=()=>createSnapshot(false);$('#restoreSnapshotBtn').onclick=restoreSnapshot;$$('.memory-summary-btn').forEach(b=>b.onclick=()=>updateSummary(Number(b.dataset.days)));
 window.addEventListener('resize',()=>{if(currentPage==='dashboard')renderDashboard();if(currentPage==='insights')renderInsights();if(currentPage==='records')renderRecords()});
}

async function init(){
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
 try{db=await openDB();await seedTags();state.tags=await dbGetAll('tags');await seedSpaces();await migrateV3IfNeeded();await loadState();await migrateLegacyTopics();bindEvents();$('#homeExtra').addEventListener('toggle',()=>{if($('#homeExtra').open)renderDashboard()});renderAll();growthInit();syncInsightMode();checkWebSearchStatus();healthInit().catch(e=>healthShowStatus('健康同步初始化失败：'+e.message));scheduleLocalSnapshot()}catch(e){console.error("Jarvis startup error",e);document.body.innerHTML=`<div style="padding:30px;color:var(--text,#263b3a);font-family:system-ui"><h2>Jarvis 启动失败</h2><p>${escapeHTML(e.message)}</p><p>请刷新页面或联系维护者，不要清除站点数据。</p></div>`}
}
init();
