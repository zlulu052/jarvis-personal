const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const ctx=vm.createContext({console,setTimeout,clearTimeout});
vm.runInContext(read('app.js').replace(/\binit\(\);\s*$/,''),ctx);
const run=code=>vm.runInContext(code,ctx);
const a={presentation:'conversational',core:'先说核心',behavior_patterns:[{behavior:'反复查看消息',interpretation:'可能在寻求确定感'},{behavior:'<script>',interpretation:'&'}],observations:['发现'],judgment:'可能的机制',actions:['延迟15分钟'],plan_needed:false,plan_suggestion:'不需要',uncertainties:[]};
ctx.entry={id:'test',title:'测试',tagIds:[],analysis:a};
let html=run('renderAnalysisHTML(entry)');
for(const text of ['先说核心','你的表现','可能反映什么','反复查看消息','&lt;script&gt;','&amp;','你可以怎么做','延迟15分钟'])assert(html.includes(text),text);
for(const text of ['问题核心','长期计划','还不能确定的事','<script>'])assert(!html.includes(text),text);
ctx.entry.analysis={core:'普通日常',presentation:'conversational',actions:[]};html=run('renderAnalysisHTML(entry)');assert(!html.includes('你可以怎么做'));assert(!html.includes('你的表现'));
ctx.entry.analysis={core:'历史分析',actions:[]};assert(run('renderAnalysisHTML(entry)').includes('问题核心'));
ctx.message={role:'assistant',data:{presentation:'conversational',answer:'先回答',behavior_patterns:a.behavior_patterns,actions:[{action:'延迟15分钟'}]}};
html=run('renderChatMessage(message)');assert(html.includes('你的表现'));assert(html.includes('你可以怎么做'));assert(!html.includes('chat-actions'));assert.equal(html.split('延迟15分钟').length,2);
ctx.message.data={answer:'旧对话',actions:[{action:'旧建议'}]};assert(run('renderChatMessage(message)').includes('chat-actions'));
async function endpoint(file,modelOutput,body){let payload;const c=vm.createContext({process:{env:{OPENAI_API_KEY:'fake',OPENAI_MODEL:'fake'}},fetch:async(_url,opts)=>{payload=JSON.parse(opts.body);return {ok:true,json:async()=>({output_text:JSON.stringify(modelOutput)})}}});vm.runInContext(read(file).replace('export default async function handler','async function handler'),c);let response;const res={status(n){assert.equal(n,200);return this},json(x){response=x;return x}};await c.handler({method:'POST',body},res);return {payload,response};}
(async()=>{
let x=await endpoint('api/analyze.js',{need_clarification:false,analysis:{...a,behavior_patterns:[...a.behavior_patterns,{behavior:7,interpretation:'bad'}]}},{text:'测试',tag_catalog:[{name:'情绪'}]});assert(x.payload.instructions.includes('如果')||x.payload.instructions.includes('只有'));assert(x.payload.instructions.includes('不要深挖'));assert(x.response.analysis.presentation==='conversational');assert.equal(x.response.analysis.behavior_patterns.length,2);assert(x.payload.instructions.includes('仅 settled'));
x=await endpoint('api/analyze.js',{need_clarification:true,questions:[{question:'测试'}]},{text:'测试'});assert(x.response.need_clarification);assert(!x.response.analysis);
x=await endpoint('api/ask.js',{answer:'测试',actions:[{action:'实际建议'}],behavior_patterns:a.behavior_patterns,evidenceRefs:[{id:'real',note:'ok'},{id:'fake',note:'bad'}]},{question:'测试',selected_evidence:[{id:'real',text:'测试'}]});assert(x.response.presentation==='conversational');assert.equal(x.response.evidenceRefs.length,1);assert.equal(x.response.behavior_patterns.length,2);assert(x.payload.instructions.includes('不强行心理分析'));
console.log('PASS: new/legacy rendering, escaping, empty sections, visible actions, mock API payloads, clarification, citation ID filtering');
})().catch(e=>{console.error(e);process.exit(1)});
