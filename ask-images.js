// v5.9 question image batches. Drafts are kept in memory; only opted-in text is saved.
const ASK_IMAGE_LIMIT=40, ASK_IMAGE_BATCH=5, ASK_IMAGE_BODY=3150000, ASK_IMAGE_CONTEXT_LIMIT=180000;
let askImagesDraft=[],askImagesMode='chat',askArchiveDraft=false,askImageConsent=false,askImageRunning=false,askStopRequested=false,askImageDetailId=null,askThumbRunning=false;
const askBatchHasImages=()=>askImagesDraft.length>0;
function askImageReady(x){return Boolean(typeof x.editedText==='string'&&x.editedText.trim()||x.expectedParts&&x.results.size===x.expectedParts)}
function askImageCompleteCount(){return askImagesDraft.filter(x=>askImageReady(x)).length}
function askClearBatch(){
 for(const x of askImagesDraft)URL.revokeObjectURL(x.url);
 askImagesDraft=[];askImagesMode='chat';askArchiveDraft=false;askImageConsent=false;askImageDetailId=null;askStopRequested=false;renderAskImages();
}
function askChooseImages(files){
 if(askBusy)return;
 const list=Array.from(files||[]);if(!list.length)return;
 if(list.length+askImagesDraft.length>ASK_IMAGE_LIMIT){setStatus('#askStatus','每次最多40张，当前还能添加 '+(ASK_IMAGE_LIMIT-askImagesDraft.length)+' 张。请重新选择。','error');return}
 if(list.some(f=>!f.type.startsWith('image/')&&!/\.(heic|heif|png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name))){setStatus('#askStatus','请选择图片文件。','error');return}
 for(const f of list)askImagesDraft.push({key:uid(),file:f,url:URL.createObjectURL(f),results:new Map(),expectedParts:0,error:'',editedText:null,thumb:null,thumbTried:false});
 askImageConsent=false;renderAskImages();askPrepareThumbs();setStatus('#askStatus','已添加 '+askImagesDraft.length+' 张。可继续添加、调整顺序或发送。');
}
function askRemoveImage(key){
 if(askBusy)return;
 const n=askImagesDraft.findIndex(x=>x.key===key);if(n<0)return;
 URL.revokeObjectURL(askImagesDraft[n].url);askImagesDraft.splice(n,1);closeAskPanel(false);renderAskImages();setStatus('#askStatus','当前 '+askImagesDraft.length+' 张图片。');
}
function askMoveImage(key,dir){
 if(askBusy)return;
 const n=askImagesDraft.findIndex(x=>x.key===key),to=n+dir;if(n<0||to<0||to>=askImagesDraft.length)return;
 [askImagesDraft[n],askImagesDraft[to]]=[askImagesDraft[to],askImagesDraft[n]];renderAskImages();askPopulateDetail();
}
function askModeChange(mode){
 if(askBusy||mode===askImagesMode)return;
 if(askImagesDraft.some(x=>x.results.size||x.editedText)&&!confirm('切换识图类型会清除已有识别结果，图片仍保留。继续吗？')){renderAskImages();return}
 askImagesMode=mode;for(const x of askImagesDraft){x.results.clear();x.expectedParts=0;x.error='';x.editedText=null}
 renderAskImages();
}
function renderAskImages(){
 const box=$('#askImagePreview');if(!box)return;
 box.classList.toggle('hidden',!askImagesDraft.length);
 if(!askImagesDraft.length){box.innerHTML='';return}
 const count=askImageCompleteCount(),oldScroll=box.querySelector('.ask-img-strip')?.scrollLeft||0;
 box.innerHTML=`<div class="ask-img-head"><strong>图片 ${askImagesDraft.length}/40</strong><span>${count?count+' 张已识别':'按下方顺序处理'}</span><button type="button" class="ask-img-link" id="askImagesProcess" ${askBusy?'disabled':''}>${count===askImagesDraft.length?'已就绪':askImagesDraft.some(x=>x.error)?'重试失败项':'先识别'}</button>${askImageRunning?`<button type="button" class="ask-img-link" id="askImagesStop" ${askStopRequested?'disabled':''}>${askStopRequested?'暂停中':'暂停'}</button>`:''}</div>
 <div class="ask-img-strip" aria-label="已选图片，点击查看或调整顺序">${askImagesDraft.map((x,i)=>`<button class="ask-img-thumb ${x.error?'failed':''}" type="button" data-ask-img="${escapeHTML(x.key)}" aria-label="第 ${i+1} 张，${escapeHTML(x.file.name)}，${x.error?'识别失败':askImageReady(x)?'已识别':'待识别'}" ${askBusy?'disabled':''}>${x.thumb?`<img src="${escapeHTML(x.thumb)}" alt="">`:`<span class="ask-img-placeholder" aria-hidden="true">▧</span>`}<span class="ask-img-index">${i+1}</span><span class="ask-img-mark">${x.error?'!':askImageReady(x)?'✓':'·'}</span></button>`).join('')}</div>
 <div class="ask-img-options"><select id="askImagesMode" aria-label="图片类型" ${askBusy?'disabled':''}><option value="chat" ${askImagesMode==='chat'?'selected':''}>聊天截图</option><option value="general" ${askImagesMode==='general'?'selected':''}>普通图片</option></select><label><input type="checkbox" id="askImagesArchive" ${askArchiveDraft?'checked':''} ${askBusy?'disabled':''}> 保存识别文字供本话题追问</label></div>
 <div class="ask-img-privacy">发送或先识别时，图片会上传至你配置的 AI 服务。原图不写入本机历史；勾选后保存转录文字，问答本身仍会留在历史。</div>`;
 box.querySelector('.ask-img-strip').scrollLeft=oldScroll;
 box.querySelectorAll('[data-ask-img]').forEach(b=>b.onclick=()=>{askImageDetailId=b.dataset.askImg;askPopulateDetail();openAskPanel('Image',b)});
 $('#askImagesMode').onchange=e=>askModeChange(e.target.value);$('#askImagesArchive').onchange=e=>{askArchiveDraft=e.target.checked};
 $('#askImagesProcess').disabled=askBusy||count===askImagesDraft.length;
 $('#askImagesProcess').onclick=askRecognizeOnly;
 if($('#askImagesStop'))$('#askImagesStop').onclick=()=>{askStopRequested=true;renderAskImages();setStatus('#askStatus','当前批次结束后暂停，已识别内容会保留。')};
}
// Small, local thumbnails avoid decoding forty full-resolution screenshots in the composer.
async function askPrepareThumbs(){
 if(askThumbRunning||askBusy)return;askThumbRunning=true;let n=0;
 try{while(!askBusy){
  const x=askImagesDraft.find(x=>!x.thumbTried);if(!x)break;x.thumbTried=true;
  try{const img=await askLoadOriginal(x);const c=document.createElement('canvas');const scale=Math.min(1,140/img.naturalWidth,150/img.naturalHeight);c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));const ct=c.getContext('2d');ct.fillStyle='#fff';ct.fillRect(0,0,c.width,c.height);ct.drawImage(img,0,0,c.width,c.height);x.thumb=c.toDataURL('image/jpeg',.75);c.width=c.height=1;img.src='';}catch{}
  if(++n%5===0&&!askBusy)renderAskImages();
 }}finally{askThumbRunning=false;if(!askBusy)renderAskImages()}
}
function askPopulateDetail(){
 const x=askImagesDraft.find(x=>x.key===askImageDetailId);if(!x)return;
 const i=askImagesDraft.indexOf(x);$('#askImageDetailTitle').textContent='图片 '+(i+1)+' / '+askImagesDraft.length;
 $('#askImageDetailOriginal').src=x.url;$('#askImageDetailOriginal').classList.remove('expanded');$('#askImgZoom').textContent='放大原图';$('#askImgZoom').onclick=()=>{const expanded=$('#askImageDetailOriginal').classList.toggle('expanded');$('#askImgZoom').textContent=expanded?'收起原图':'放大原图'};$('#askImageDetailName').textContent=x.file.name+(x.error?' · '+x.error:'');
 $('#askImageDetailText').value=askFullText(x);$('#askImageDetailText').placeholder='先识别后可以在这里核对、纠正文字；也可自行填写完整内容。';
 $('#askImageDetailNote').textContent=askImageReady(x)?'请核对原图。修改后将使用你校正的文字。':x.results.size?'已保留部分片段。若手动确认，须补齐本图完整文本。':'待识别。需要时可手动填写完整文本。';
 $('#askImgPrevious').disabled=i===0;$('#askImgNext').disabled=i===askImagesDraft.length-1;
 $('#askImgPrevious').onclick=()=>askMoveImage(x.key,-1);$('#askImgNext').onclick=()=>askMoveImage(x.key,1);
 $('#askImgRemove').onclick=()=>askRemoveImage(x.key);
 $('#askImgSaveText').onclick=()=>{const t=$('#askImageDetailText').value.trim();if(!t){setStatus('#askImageDetailStatus','请填写完整识别文本。','error');return}if(t.length>ASK_IMAGE_CONTEXT_LIMIT){setStatus('#askImageDetailStatus','文字过长，请拆分。','error');return}x.editedText=t;x.error='';closeAskPanel(false);renderAskImages();setStatus('#askStatus','已使用你核对的图片文字。','success')};
 setStatus('#askImageDetailStatus','');
}
// Exact substantial overlap only. Keep uncertain repetitions rather than dropping evidence.
function askOverlapLines(a,b,minLines=3,minChars=60){
 const left=String(a||'').split('\n').map(s=>s.trim()).filter(Boolean),right=String(b||'').split('\n').map(s=>s.trim()).filter(Boolean);
 for(let n=Math.min(left.length,right.length,60);n>=minLines;n--){
  const l=left.slice(-n),r=right.slice(0,n);
  if(l.join('').length>=minChars&&l.every((s,i)=>s===r[i]))return n;
 }return 0;
}
function askFullText(x){
 if(typeof x.editedText==='string')return x.editedText;
 let text='';for(const [,p] of [...x.results.entries()].sort((a,b)=>a[0]-b[0])){
  const n=askOverlapLines(text,p.text,2,35),lines=p.text.split('\n').map(s=>s.trim()).filter(Boolean);
  text+=(text?'\n':'')+lines.slice(n).join('\n')
 }return text.trim();
}
function askImageContext(){
 if(!askImagesDraft.length)return null;
 if(askImageCompleteCount()!==askImagesDraft.length)throw Error('仍有未识别的图片，请重试，或手动核对/移除后再发送。');
 const items=askImagesDraft.map((x,i)=>({number:i+1,text:askFullText(x),uncertainty:typeof x.editedText==='string'?'用户已手动核对':([...x.results.values()].map(p=>p.uncertainty).filter(Boolean).join('；')).slice(0,3000),overlap_with_previous:0}));
 if(askImagesMode==='chat')for(let i=1;i<items.length;i++)items[i].overlap_with_previous=askOverlapLines(items[i-1].text,items[i].text);
 const context={kind:'image_batch',mode:askImagesMode,count:items.length,items};
 if(JSON.stringify(context).length>ASK_IMAGE_CONTEXT_LIMIT)throw Error('本批转录文字超过容量，已保留识别内容。请拆成较小的多次提问，勿丢失原图。');
 return context;
}
function askCropPlan(w,h){
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w*h>90000000)throw Error('图片过大或无法读取，请在相册拆分后重新选择');
 // Retain readable width and split unusually tall screenshots, with 14% overlap.
 const regular=h/w<=2.8,scale=Math.min(1,1280/w,regular?2800/h:1),width=Math.max(1,Math.round(w*scale));
 const sliceHeight=regular?h:Math.max(1,Math.floor(1900/scale)),step=Math.max(1,Math.floor(sliceHeight*.86)),parts=[];
 if(h<=sliceHeight)parts.push({y:0,height:h,width,targetHeight:Math.round(h*scale)});
 else{for(let y=0;y<h; y+=step){const height=Math.min(sliceHeight,h-y);parts.push({y,height,width,targetHeight:Math.max(1,Math.round(height*scale))});if(y+height>=h)break;}}
 if(parts.length>48)throw Error('单张长截图太长，请拆成几张后再添加');
 return parts;
}
async function askLoadOriginal(x){
 return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('图片无法打开，请转换为 PNG/JPG 或重新截图'));img.src=x.url});
}
function askEncodeCrop(img,p){
 const canvas=document.createElement('canvas');canvas.width=p.width;canvas.height=p.targetHeight;
 try{const ct=canvas.getContext('2d');if(!ct)throw Error('无法处理图片');ct.fillStyle='#fff';ct.fillRect(0,0,canvas.width,canvas.height);ct.drawImage(img,0,p.y,img.naturalWidth,p.height,0,0,canvas.width,canvas.height);
 let data=canvas.toDataURL('image/jpeg',.9);for(const q of [.78,.65,.52]){if(data.length<2900000)break;data=canvas.toDataURL('image/jpeg',q)}if(!data.startsWith('data:image/jpeg;')||data.length>2900000)throw Error('单个图片片段过大，请拆分或缩小');return data;
 }finally{canvas.width=canvas.height=1}
}
function askAllowUpload(){
 if(!askImagesDraft.some(x=>!askImageReady(x))||askImageConsent)return true;
 askImageConsent=confirm('即将将本次选择的图片分批上传到你配置的 AI 模型。请确认有权使用这些聊天截图。建议遮挡无关的隐私信息。继续吗？');return askImageConsent;
}
async function askProcessImages(){
 if(!askImagesDraft.length||askImageCompleteCount()===askImagesDraft.length)return;
 if(!askAllowUpload())throw Error('已取消上传，图片仍保留。');
 askImageRunning=true;askStopRequested=false;let queue=[],processedBatches=0;
 const maxBatch=askImagesDraft.some(x=>!askImageReady(x)&&x.error)?1:ASK_IMAGE_BATCH;
 for(const x of askImagesDraft)if(!askImageReady(x))x.error='';
 const paint=(extra='')=>{renderAskImages();setStatus('#askStatus','已识别 '+askImageCompleteCount()+'/'+askImagesDraft.length+' 张'+(extra?' · '+extra:''))};
 const flush=async()=>{
  if(!queue.length)return;
  const group=queue;queue=[];processedBatches++;paint('正在识别第 '+processedBatches+' 批（'+group.length+' 个片段）');
  let results;
  try{
   const r=await api('/api/ask-images',{mode:askImagesMode,images:group.map(g=>({id:g.id,image:g.image}))});results=Array.isArray(r.results)?r.results:[];
  }catch(e){for(const g of group)g.item.error=e.message||'批次识别失败';paint();return}
  for(const g of group){
   const matches=results.filter(p=>p?.id===g.id);const r=matches.length===1?matches[0]:null;
   if(r?.ok&&typeof r.text==='string'&&r.text.trim())g.item.results.set(g.part,{text:r.text,uncertainty:r.uncertainty||''});
   else g.item.error=r?.error||'识别未返回完整文字';
   if(askImageReady(g.item))g.item.error='';
  }paint();
 };
 try{
  paint('准备图片');
  for(let i=0;i<askImagesDraft.length&&!askStopRequested;i++){
   const item=askImagesDraft[i];if(askImageReady(item))continue;
   try{
    const img=await askLoadOriginal(item),plan=askCropPlan(img.naturalWidth,img.naturalHeight);item.expectedParts=plan.length;
    for(let p=0;p<plan.length&&!askStopRequested;p++){
     if(item.results.has(p))continue;
     const image=askEncodeCrop(img,plan[p]),id=(i+1)+'-'+(p+1);
     if(queue.length&&(queue.length>=maxBatch||JSON.stringify({mode:askImagesMode,images:[...queue.map(g=>({id:g.id,image:g.image})),{id,image}]}).length>ASK_IMAGE_BODY))await flush();
     if(askStopRequested)break;
     queue.push({item,part:p,id,image});
     if(queue.length===maxBatch)await flush();
    }
    img.src='';
   }catch(e){item.error=e.message||'读取图片失败'}
  }
  if(!askStopRequested)await flush();
  if(askStopRequested)throw Error('已暂停。已完成的图片和片段会保留，继续发送或先识别即可重试。');
  const missing=askImagesDraft.filter(x=>!askImageReady(x));
  if(missing.length)throw Error('还有 '+missing.length+' 张未完整识别（标记 !）。可点开查看原因，重试失败项、校对文字或移除，不会自动忽略。');
 }finally{askImageRunning=false;askStopRequested=false;renderAskImages()}
}
async function askRecognizeOnly(){
 if(askBusy||!askBatchHasImages())return;
 askBusy=true;updateAskControls();
 try{await askProcessImages();setStatus('#askStatus','全部识别完成。点击任一图片可核对文字，然后发送分析。','success')}
 catch(e){setStatus('#askStatus',e.message,'error')}
 finally{askBusy=false;updateAskControls()}
}
// Archived text stays associated with the exact topic and is never included in another topic's context.
function askPriorImageContext(messages,current){
 let remaining=ASK_IMAGE_CONTEXT_LIMIT-JSON.stringify(current||null).length-1000;
 const included=[],omitted=[];
 for(const m of [...messages].reverse()){
  const b=m.imageBatch;if(m.role!=='user'||!b?.context)continue;
  const x={createdAt:m.createdAt,context:b.context,confirmed_note:b.confirmedNote||''};
  const len=JSON.stringify(x).length+20;if(len<=remaining){included.unshift(x);remaining-=len}else {omitted.push(m.createdAt);if(x.confirmed_note){const note={createdAt:m.createdAt,context:null,confirmed_note:x.confirmed_note,transcript_omitted:true};const size=JSON.stringify(note).length+20;if(size<=remaining){included.unshift(note);remaining-=size}}}
 }
 return {included,omitted};
}
function askArchiveHTML(m){
 const b=m.imageBatch;if(!b)return '';
 const count=Number(b.count)||0,context=b.context;
 if(!context)return `<div class="ask-archive-caption">已分析 ${count} 张图片 · ${b.removed?'识别文字已删除':'未保存识别文字'}</div>`;
 return `<div class="ask-archive-caption">已分析 ${count} 张图片 · 本话题资料</div><details class="ask-transcript"><summary>查看识别文字（${count} 张）</summary>${(context.items||[]).map(x=>`<section><strong>图片 ${Number(x.number)}</strong><p>${escapeHTML(x.text)}</p>${x.overlap_with_previous?`<small>与上一张有 ${Number(x.overlap_with_previous)} 行可能重叠，原文已保留</small>`:''}${x.uncertainty?`<small>${escapeHTML(x.uncertainty)}</small>`:''}</section>`).join('')}</details>${b.confirmedNote?`<div class="ask-confirmed-note"><strong>已确认背景</strong><p>${escapeHTML(b.confirmedNote)}</p></div>`:''}<div class="ask-archive-tools"><button type="button" data-ask-note="${escapeHTML(m.id)}">${b.confirmedNote?'编辑已确认背景':'确认长期背景'}</button><button type="button" data-ask-delete="${escapeHTML(m.id)}">删除识别文字</button></div>`;
}
async function askUpdateArchive(id,action){
 if(askBusy)return;
 const m=state.conversations.find(m=>m.id===id&&topicIdForMessage(m)===currentTopic()?.id);if(!m?.imageBatch?.context)return;
 const b={...m.imageBatch};
 if(action==='delete'){
  if(!confirm('删除本次识别文字和已确认背景？之前的问答及旧备份/恢复点仍可能含相关信息。'))return;
  delete b.context;delete b.confirmedNote;delete b.suggestedNote;b.removed=true;
 }else{
  const t=prompt('核对并填写你确认的事实或背景（仅供当前话题未来问答，发送给配置的 AI；留空可清除已确认背景）。',b.confirmedNote||b.suggestedNote||'');
  if(t===null)return;
  if(t.length>1500){setStatus('#askStatus','已确认背景限1500字，请精简。','error');return}
  b.confirmedNote=t.trim();
 }
 try{const updated={...m,imageBatch:b};await dbPut('conversations',updated);Object.assign(m,updated);$('#askThread').dataset.signature='';renderAsk();scheduleLocalSnapshot();setStatus('#askStatus',action==='delete'?'本次识别文字和背景已删除。':'已保存你确认的背景，仅当前话题使用。','success')}
 catch(e){setStatus('#askStatus','保存失败：'+e.message,'error')}
}
