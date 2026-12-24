const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const c=vm.createContext({console});vm.runInContext(read('ask-images.js'),c);const run=s=>vm.runInContext(s,c);
assert.equal(run('ASK_IMAGE_LIMIT'),40);assert.equal(run('ASK_IMAGE_BATCH'),5);
assert.equal(run('askCropPlan(1170,2532).length'),1);
assert(run('askCropPlan(1170,13000).length')>5);
assert.equal(run('askCropPlan(4000,3000).length'),1);
assert.throws(()=>run('askCropPlan(10000,10000)'),/过大/);
c.overlap='2026/12/18 18:20\n左侧：这里是一条足够长的测试内容，用于保留准确的聊天上下文。\n右侧：收到这条测试消息，稍后会进行核对，避免对重复内容进行重复统计。';
assert.equal(run('askOverlapLines("第一条\\n"+overlap,overlap+"\\n之后")'),3);
assert.equal(run('askOverlapLines("好的\\n好","好的\\n好")'),0);
c.ctx={kind:'image_batch',mode:'chat',count:1,items:[{number:1,text:'示例',uncertainty:'',overlap_with_previous:0}]};
c.msgs=[{role:'user',createdAt:'2026-12-18',imageBatch:{count:1,context:c.ctx,confirmedNote:'确认内容'}}];
assert.equal(run('askPriorImageContext(msgs,null).included[0].confirmed_note'),'确认内容');
assert.equal(run('askPriorImageContext(msgs,{text:"a".repeat(180000)}).omitted.length'),1);
async function endpoint(file,body,output,env={}){
 let request=null;const ctx=vm.createContext({process:{env:{OPENAI_API_KEY:'fake',OPENAI_MODEL:'fake',...env}},AbortSignal,fetch:async(_url,opts)=>{request=JSON.parse(opts.body);return{ok:true,json:async()=>({output_text:JSON.stringify(output)})}}});
 vm.runInContext(read(file).replace('export default async function handler','async function handler'),ctx);let status,data;
 await ctx.handler({method:'POST',body},{status(n){status=n;return this},json(x){data=x;return x}});return{status,data,request};
}
(async()=>{
 const img=id=>({id,image:'data:image/jpeg;base64,AAAA'});
 const request={mode:'chat',images:[img('1-1'),img('2-1'),img('3-1')]};
 const r=await endpoint('api/ask-images.js',request,{results:[{id:'1-1',text:'左侧：你好',uncertainty:''},{id:'3-1',text:'',unreadable:true}]});
 assert.equal(r.status,200);assert.equal(r.data.results[0].ok,true);assert.equal(r.data.results[1].ok,false);assert.equal(r.data.results[2].ok,false);
 assert.equal(r.request.input[0].content.filter(x=>x.type==='input_image').length,3);assert(r.request.instructions.includes('不可从时长猜内容'));assert.equal(r.request.store,false);
 assert.equal((await endpoint('api/ask-images.js',{mode:'chat',images:Array.from({length:6},(_,i)=>img((i+1)+'-1'))},{})).status,400);
 assert.equal((await endpoint('api/ask-images.js',{mode:'chat',images:[img('1-1'),img('1-1')]},{})).status,400);
 const answer=await endpoint('api/ask.js',{question:'分析',image_context:c.ctx,image_history:[]},{answer:'回复',image_memory_candidate:'背景'});
 assert.equal(answer.status,200);assert.equal(answer.data.image_memory_candidate,'背景');assert(answer.request.instructions.includes('不能从片段断定'));
 assert.equal(JSON.parse(answer.request.input).image_context.items[0].text,'示例');
 assert.equal((await endpoint('api/ask.js',{question:'分析',image_context:{...c.ctx,count:2}},{})).status,400);
 console.log('PASS: 40-image limits, crop splitting, conservative overlap, scoped archives, partial OCR failed results, provider input, archive validation');
})().catch(e=>{console.error(e);process.exit(1)});
