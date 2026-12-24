// End-to-end control-flow simulation using the actual browser scripts, mocked DOM/storage/provider.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const elements=new Map(),calls=[],asks=[],removed=[];
const el=id=>{if(!elements.has(id))elements.set(id,{value:'',checked:false,disabled:false,dataset:{},classList:{toggle(){},add(){},remove(){}},blur(){},focus(){}});return elements.get(id)};
const ctx=vm.createContext({console,crypto,setTimeout,clearTimeout,confirm:()=>true,prompt:()=>'已确认测试背景',URL:{createObjectURL:f=>'blob:'+f.name,revokeObjectURL:u=>removed.push(u)},document:{querySelector:el},calls,asks});
vm.runInContext(read('ask-images.js'),ctx);vm.runInContext(read('app.js').replace(/\binit\(\);\s*$/,''),ctx);
const run=s=>vm.runInContext(s,ctx);
run(`
 let mockFail=true,mockAskFail=false,mockPause=false,lastStatus='';
 renderAskImages=()=>{};renderAsk=()=>{};closeAskPanel=()=>{};resizeAskInput=()=>{};updateAskControls=()=>{};scheduleLocalSnapshot=()=>{};
 setStatus=(_s,t)=>{lastStatus=t};
 state.spaces=[{id:'general',name:'综合 Jarvis',tagIds:[],description:''}];
 saveTopic=async t=>{const i=state.topics.findIndex(x=>x.id===t.id);if(i<0)state.topics.push(t);else state.topics[i]=t};
 saveConversation=async m=>{state.conversations.push(m)};
 dbDelete=async()=>{};dbPut=async()=>{};
 assistantContext=()=>({allowed:true,selection:[],domainSummary:{},other:[]});assistantPlans=()=>[];growthMemoriesForAI=()=>[];serializeEntries=()=>[];
 askLoadOriginal=async x=>({naturalWidth:x.file.width||1170,naturalHeight:x.file.height||2532,src:''});
 askEncodeCrop=()=> 'data:image/jpeg;base64,AAAA';
 api=async (path,data)=>{
   if(path==='/api/ask-images'){
      calls.push(data.images.map(x=>x.id));
      if(mockPause){mockPause=false;askStopRequested=true;}
      return {results:data.images.map(x=>({id:x.id,ok:!(mockFail&&x.id==='3-1'),text:'左侧：测试 '+x.id+'\\n右侧：收到',uncertainty:'',error:'模拟失败'}))}
   }
   if(path==='/api/ask'){
      asks.push(data);if(mockAskFail)throw Error('模拟最终分析失败');
      return {answer:'模拟问答完成。',presentation:'conversational',image_memory_candidate:'候选背景'};
   }
   throw Error('unexpected API '+path);
 };
`);
const makeFiles=n=>Array.from({length:n},(_,i)=>({name:'fake-'+(i+1)+'.png',type:'image/png'}));
(async()=>{
 ctx.files=makeFiles(40);run('askChooseImages(files)');assert.equal(run('askImagesDraft.length'),40);
 ctx.extra=makeFiles(1);run('askChooseImages(extra)');assert.equal(run('askImagesDraft.length'),40);assert(run('lastStatus').includes('最多40张'));
 run('askArchiveDraft=true;$("#askText").value="分析聊天"');await run('askJarvis()');
 assert.equal(calls.length,8);assert.equal(asks.length,0);assert.equal(run('askImageCompleteCount()'),39);assert.equal(run('state.conversations.length'),0);
 run('mockFail=false;mockAskFail=true');await run('askJarvis()');
 assert.equal(calls.length,9);assert.deepEqual(Array.from(calls.at(-1)),['3-1']);assert.equal(asks.length,1);assert.equal(run('askImageCompleteCount()'),40);
 assert.equal(run('state.conversations.length'),0);assert(run('lastStatus').includes('模拟最终分析失败'));
 run('mockAskFail=false');await run('askJarvis()');assert.equal(calls.length,9);assert.equal(asks.length,2);assert.equal(asks[1].image_context.items.length,40);
 assert.equal(run('state.conversations.length'),2);assert.equal(run('state.conversations[0].imageBatch.context.count'),40);
 assert(!JSON.stringify(asks[1]).includes('data:image/jpeg'));assert(!run('JSON.stringify(state.conversations)').includes('data:image/jpeg'));assert.equal(removed.length,40);
 assert.equal(run('askImagesDraft.length'),0);assert.equal(run('state.conversations[0].imageBatch.suggestedNote'),'候选背景');
 const userId=run('state.conversations[0].id');ctx.userId=userId;await run('askUpdateArchive(userId,"note")');assert.equal(run('state.conversations[0].imageBatch.confirmedNote'),'已确认测试背景');
 run('$("#askText").value="追问"');await run('askJarvis()');assert.equal(asks[2].image_history[0].context.count,40);assert.equal(asks[2].image_history[0].confirmed_note,'已确认测试背景');
 const backup=await run('collectBackup()');assert.equal(backup.conversations[0].imageBatch.context.count,40);
 await run('askUpdateArchive(userId,"delete")');assert.equal(run('state.conversations[0].imageBatch.context'),undefined);
 run('$("#askText").value="删除后追问"');await run('askJarvis()');assert.equal(asks[3].image_history.length,0);
 // New topic, long screenshot split; pause and retry; no archive opt-in.
 ctx.long=[{name:'long.png',type:'image/png',width:1170,height:12000}];run('selectedTopicId=null;askChooseImages(long);askImagesMode="general";mockPause=true;$("#askText").value="普通长图"');await run('askJarvis()');
 assert(run('lastStatus').includes('暂停'));assert.equal(asks.length,4);
 await run('askJarvis()');assert.equal(asks[4].image_context.mode,'general');assert.equal(asks[4].image_context.count,1);assert.equal(asks[4].image_history.length,0);
 assert.equal(run('state.conversations.filter(m=>m.role==="user").at(-1).imageBatch.context'),undefined);
 // Ordinary text Q&A remains intact.
 run('selectedTopicId=null;$("#askText").value="普通提问"');await run('askJarvis()');assert.equal(asks[5].image_context,null);
 assert.equal(asks[5].image_history.length,0);
 const html=read('index.html');for(const id of ['askImageInput','askImagePreview','askImagePanel','askImageDetailOriginal','askImgZoom','askImageDetailText','askImageDetailStatus'])assert(html.includes('id="'+id+'"'),id);
 assert(html.indexOf('src="/ask-images.js')<html.indexOf('src="/app.js'));
 console.log('PASS: 40 original images, 41 rejected, eight groups, partial retry only, final retry without OCR, topic archive and note, backup, deletion, pause/resume, long image, general mode, normal text Q&A (mocked UI/provider)');
})().catch(e=>{console.error(e);process.exit(1)});
