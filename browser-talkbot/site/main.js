import {Talker} from './talker.js'
import {warmVoice} from './speech-queue.js'
import {Flow} from './flow.js'
import {Dialogue} from './dialogue.js'
import {Projection} from './vap.js'
const native=false
const now=()=>performance.now()
import {Tape} from './tape.js'
import {asrFile,acquireModel} from './model-download.js'
let tape=new Tape()
// Animation is a lossy observer. Never run avatar code on an audio event,
// and never await its module, rendering or a failed display.
import {display} from './display.js'
import {loadProfiles,installProfileEditor} from './profiles-v4.js'
const $=id=>document.getElementById(id)
const requested=Number(new URLSearchParams(location.search).get('threads'))
const cores=navigator.hardwareConcurrency||4
const pages=document.body.dataset.modelSource==='files'
const threads=globalThis.crossOriginIsolated?Math.min(Math.max(1,cores-1),[4,6,8].includes(requested)?requested:cores>=12?8:4):1
const params=new URLSearchParams(location.search)
const workers=threads>1&&params.get('workers')==='2'?2:1
const [defaults,availableTools]=await Promise.all(['cast-v4','tools'].map(name=>fetch('./'+name+'.json').then(r=>r.json())))
const cards=loadProfiles(defaults)
const tools=availableTools.filter(t=>t.function.name==='clock')
// The public build never serves converted VAP weights. Null predictions
// use the existing acoustic fallback for both sides of a PCM connection.
const acoustic={push:()=>null,close(){},mirror(){return this}}
const projection=pages?{open:()=>acoustic}:new Projection()
const rememberASR=kind=>{try{globalThis.localStorage?.setItem('talkbot.asr',kind)}catch{}}
let api,secondary,engineOpen,modelFiles,asrKind='chibi-v2',primaryLegacy=false,patchEnabled=false,replaySession
let ready=false,pair=false,running=false,epoch=0,turns=0,limit=20,ctx,mic,group=[],stream,wire,sessionReady,switching=false,exporting=false
const names=['ルルカ','鉄丸'],log=$('log'),start=now()
const report=window.report={events:[],ready:false}
function record(id,event,value){
 report.events.push([Math.round(now()-start),id,event,value])
 if(report.events.length>1000)report.events.shift()
}
const absolute=()=>performance.timeOrigin+performance.now()
function replayEvent(i,kind,value){
 const s=replaySession;if(!s||!ctx||s.generation!==epoch)return
 const e={actor:i,name:s.names[i]??'',kind,t:absolute(),audio:ctx.currentTime}
 if(kind==='clip')Object.assign(e,{at:value.at,samples:value.pcm.length,timing:value.timing})
 else e.value=value
 s.events.push(e)
 if(Number.isFinite(tape.window)&&s.events.length%128===0){
  const cutoff=ctx.currentTime-tape.window/24000;s.events=s.events.filter(v=>v.audio>=cutoff)
  const threshold=absolute()-tape.window/24;s.jobs=s.jobs.filter(v=>!v.end||v.end>=threshold)
 }
}
function startReplay(topic='',window=300){
 tape=new Tape(window);tape.start(ctx)
 const chosen=pair?[...names]:[names[0],'ユーザー'];replaySession={generation:epoch,names:chosen,avatarIds:chosen,topic,events:[],jobs:[],customFrames:chosen.map(n=>cards[n]?.customFrames??null),modelInfo:{asr:asrKind,engine:primaryLegacy?'Gemma4 E2B 互換モード':'Gemma4 E2B 連続推論',threads:pair&&!primaryLegacy?Math.max(1,Math.floor(threads/2)):threads,temperature:0,seed:17,audio:'scheduled synthesizer PCM; user microphone not recorded',llmTrace:!primaryLegacy}}
 $('wav').hidden=$('replay').hidden=true
}
function liveJob(i,j){const s=replaySession;if(!s||s.generation!==epoch)return;j.actor=i;j.name=s.names[i]??'';s.jobs.push(j)}
async function makeEngine(i,n,legacy){
 const research={asrKind,asrTrace:(k,v)=>replayEvent(i,k,v)}
 if(!legacy)research.revisionRoles={priority:true,continuousDraft:true,unitCostAdmission:true,unitCostSilence:true,runtime:{engine:'./lib/revision/engine.js',wasm:'./lib/revision/wllama.wasm'},record:j=>liveJob(i,j),mark:(k,v)=>replayEvent(i,k,v)}
 return engineOpen(n,x=>{$('load').value=Math.round(100*x)},legacy?workers:1,modelFiles,patchEnabled,research)
}
async function disposeSecondary(){if(secondary){const old=secondary;secondary=null;await old.close()}}
async function ensureEngines(legacy){
 if(api&&legacy!==primaryLegacy){await disposeSecondary();await api.close();api=null}
 if(!api){primaryLegacy=legacy;api=await makeEngine(0,threads,legacy)}
 if(!legacy&&pair&&wire==='pcm'){
  const half=Math.max(1,Math.floor(threads/2));api.setThreads(half)
  if(!secondary){status('AI同士の並列モデルを準備中');secondary=await makeEngine(1,half,false)}
 }else{await disposeSecondary();if(!legacy)api.setThreads(threads)}
}
function status(s){$('status').textContent=s}
function controls(){
 const speaking=group.some(a=>a.bot.busy)
 $('mic').hidden=pair
 $('mic').disabled=!ready||switching
 $('mic').setAttribute('aria-pressed',String(!!mic))
 $('send').disabled=!ready||switching||running||!$('msg').value.trim()
 $('stop').hidden=!running&&!speaking
 $('link').disabled=running||pair&&group.length>0
 $('limit').disabled=running
 $('sound').disabled=running||speaking
 $('addressed').disabled=pair||!!mic
 $('msg').disabled=running
 $('solo').disabled=$('duo').disabled=switching||running||speaking||!!mic
 $('asr-choice').disabled=!ready||switching||running||speaking||!!mic
 $('replay').disabled=exporting||switching||running||speaking
 for(const a of actors)a.select.disabled=running||speaking||!!mic
 for(const b of $('castnav').querySelectorAll('button'))b.disabled=running||speaking||!!mic
 $('msg').placeholder=pair?'最初のひとこと':'メッセージ'
 $('send').title=pair?'対話を開始':'送信'
 $('send').setAttribute('aria-label',$('send').title)
}
function bubble(name,text,right){
 const item=document.createElement('div'),p=document.createElement('p')
 if(right)item.className='right'
 if(name){const by=document.createElement('b');by.textContent=name;item.append(by)}
 p.textContent=text;item.append(p);log.append(item)
 // Displayed transcript is retained until an explicit reset.
 log.scrollTop=log.scrollHeight
 return p
}
function stopMic(){
 stream?.getTracks().forEach(t=>t.stop());stream=null
 mic?.disconnect();mic=null
}
function reset(clear=true){
 epoch++;running=false;turns=0;sessionReady=null
 // Each capture may still be connected to the other actor's output.
 for(const a of group)a.bot.unlisten()
 for(const a of group){a.bot.dispose();a.monitor.disconnect();a.view.reset();a.el.classList.remove('live')}
 stopMic()
 group=[];$('partial').textContent=''
 if(clear){delete report.error;delete report.limit;delete report.turns;tape=new Tape();replaySession=null;$('wav').hidden=$('replay').hidden=true;log.replaceChildren();report.events.length=0}
 if(ready)status('待機中')
 controls()
}
function fail(e){
 report.error=String(e)
 console.error(e);reset(false);status('エラー　'+String(e).slice(0,140))
 $('load').hidden=true
}
function show(clear=false){
 const prior=log.children.length
 reset(clear)
 if(prior&&!clear){
  const divider=document.createElement('div')
  divider.className='session-divider';divider.setAttribute('role','separator');divider.textContent='新しい会話（以前の会話は表示のみ）';log.append(divider)
 }
 $('solo').setAttribute('aria-pressed',String(!pair));$('duo').setAttribute('aria-pressed',String(pair))
 for(let i=0;i<2;i++){
  const a=actors[i];a.el.hidden=i===1&&!pair
  a.select.value=names[i];a.view.person(names[i]);a.role.textContent=cards[names[i]].role
  for(const opt of a.select.options)opt.disabled=pair&&opt.value===names[1-i]
 }
 for(const b of $('castnav').querySelectorAll('button'))b.setAttribute('aria-pressed',String(names.includes(b.dataset.character)&& (pair||names[0]===b.dataset.character)))
 controls()
}
const actors=[0,1].map(i=>{
 const el=document.createElement('div'),head=document.createElement('div'),select=document.createElement('select'),role=document.createElement('span')
 el.className='actor';head.className='portrait';role.className='role'
 select.setAttribute('aria-label','話者'+(i+1))
 for(const name of Object.keys(cards))select.add(new Option(cards[name].name,name))
 select.onchange=()=>{if(names[i]!==select.value){names[i]=select.value;show()}}
 el.append(head,select,role);$('people').append(el)
 return {el,view:display(head,undefined,cards),select,role,wave:new Float32Array(512)}
})
// The cast cards and ordinary actor selectors control the same live state.
for(const [key,card] of Object.entries(cards)){
 const b=document.createElement('button'),img=document.createElement('img'),detail=document.createElement('span'),label=document.createElement('strong'),role=document.createElement('small')
 b.type='button';b.className='castcard';b.dataset.character=key;label.textContent=card.name;role.textContent=card.role;img.alt='';img.hidden=true;img.decoding='async';detail.append(label,role);b.append(img,detail)
 b.onclick=()=>{if(key!==names[0]){if(key===names[1])names[1]=names[0];names[0]=key;show()}}
 $('castnav').append(b)
}
// Visual assets load independently of model boot and audio decisions.
import('./raster-cast-v4.mjs').then(({rasterCast})=>{
 for(const b of $('castnav').querySelectorAll('button')){
  const card=cards[b.dataset.character],src=card.customFrames?.neutral||rasterCast[b.dataset.character]?.frames.neutral
  if(src){const img=b.querySelector('img');img.src=src;img.hidden=false}
 }
}).catch(()=>{})
installProfileEditor(defaults,cards)
function mode(value){
 if(pair===value)return
 pair=value
 if(names[0]===names[1])names[1]=Object.keys(cards).find(n=>n!==names[0])
 show()
}
function event(a,i,k,v,gen){
 if(gen!==epoch)return
 const {view,el,bot}=a
 replayEvent(i,k,v)
 if(k==='clip')startMeter()
 if(k==='clip'){if(replaySession?.generation===epoch){tape.add(i,v);$('wav').hidden=$('replay').hidden=false}return}
 if(k==='error'){fail(v);return}
 if(k==='turnError'){
  record(bot.card.name,k,v)
  // An individual failed reply must not throw away the conversation or recording.
  if(running)reset(false)
  status('応答エラー　'+String(v).slice(0,100))
  controls();return
 }
 if(k==='partial'){$('partial').textContent=v;return}
 if(k==='text'){
  if(!a.line)a.line=bubble(bot.card.name,'',i===1)
  a.line.textContent=v;log.scrollTop=log.scrollHeight
  if(/[！!]/.test(v))view.event('expression','happy')
  return
 }
 record(bot.card.name,k,v)
 if(bot.busy&&(k==='onset'||k==='empty'))return
 if(k==='onset'){status('聞き取り中');view.event('onset')}
 if(k==='heard'&&!pair){bubble('',v.q,true);if(replaySession&&!replaySession.topic)replaySession.topic=v.q}
 if(k==='begin'){
  a.line=null;status(bot.card.name+' が考え中');view.event('endpoint')
 }
 if(k==='play'||k==='filler'){
  el.classList.add('live');view.event('playing')
  status(bot.card.name+' が発話中')
 }
 if(k==='done'||k==='stop'||k==='empty'){
  el.classList.remove('live');view.reset();status(mic?'聞き取り中':'待機中')
  if(k==='done'&&running){
   report.turns=++turns
   if(limit&&turns>=limit){reset(false);status('対話終了');return}
   const peer=group[1-i].bot
   if(wire==='text'){
    queueMicrotask(()=>{if(gen===epoch&&running)peer.writeText(v.answer,{silent:!$('sound').checked})})
   }else{
    status('聞き取り中')
   }
  }
 }
 controls()
}
async function setup(){
 if(sessionReady)return sessionReady
 const gen=epoch
 sessionReady=(async()=>{
  if(!ctx){
   ctx=new AudioContext({sampleRate:48000})
   await ctx.resume()
   await ctx.audioWorklet.addModule('./capture.js')
  }else await ctx.resume()
  if(gen!==epoch)return
  // The dedicated two-sequence backend is for normal voice interaction;
  // the pre-existing text-wire/address-only modes retain their original
  // general chat protocol. Never put those requests into a voice-only actor.
  const legacy=!pages||!patchEnabled||pair&&wire==='text'||!pair&&$('addressed').checked
  await ensureEngines(legacy)
  if(gen!==epoch)return
  if(pair&&wire==='pcm'){
   status('音声入力を準備中')
   if(legacy)await api.prepareInputs(2)
   else await Promise.all([api.prepareInputs(1),secondary.prepareInputs(1)])
   if(gen!==epoch)return
  }
  for(let i=0;i<(pair?2:1);i++){
   const a=actors[i]
   const backend=legacy?api:i===0?api:secondary
   const bot=a.bot=new Talker(backend,cards[names[i]],legacy?i:0,tools,(k,v)=>event(a,i,k,v,gen),pair&&wire==='pcm')
   bot.paired=pair&&wire==='text'
   bot.muted=()=>!$('sound').checked&&(!pair||wire==='text')
   const gain=ctx.createGain();gain.gain.value=$('sound').checked?1:0;gain.connect(ctx.destination)
   a.monitor=gain;bot.attach(ctx,gain);group.push(a)
  }
  if(!legacy)await Promise.all(group.map(async a=>{const signal=new AbortController().signal;await a.bot.dialogue.warm('',signal);await a.bot.dialogue.warm('',signal,'')}))
  if(gen!==epoch)return
  if(pair&&wire==='pcm'){
   const [a,b]=group.map(x=>x.bot)
   // No transcript or model state crosses the wire. A gap caused by
   // synthesis starvation is not an acoustic pause by the speaker.
   if(a.duet){
    a.sourceState=()=>b.outputState()
    b.sourceState=()=>a.outputState()
   }
   a.listen(b.out,projection)
   b.listen(a.out,projection,a.input.vap)
  }
 })()
 return sessionReady
}
$('solo').onclick=()=>mode(false)
$('duo').onclick=()=>mode(true)
$('options').onclick=()=>$('prefs').showModal()
$('sound').onchange=()=>{for(const a of group)a.monitor.gain.value=$('sound').checked?1:0}
$('clear').onclick=()=>{reset();$('prefs').close()}
$('wav').onclick=()=>{
 const audio=tape.wav()
 if(!audio)return
 const link=document.createElement('a')
 link.href=URL.createObjectURL(audio);link.download='talkbot.wav';link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),1500)
}
$('replay').onclick=async()=>{
 const s=replaySession,capture=tape.capture();if(!s||!capture||exporting)return
 exporting=true;controls()
 try{
  const {buildReplay}=await import('./replay.js')
  const {audio,seconds,originMs}=capture
  const events=s.events.map(e=>{if(e.kind!=='clip')return e;const {timing,...clip}=e;return {...clip,until:timing?.until??clip.samples}})
  const blob=await buildReplay({audio,episode:{names:s.names,avatarIds:s.avatarIds,customFrames:s.customFrames,topic:s.topic,seconds,originMs,events,turns:[],jobs:s.jobs,modelInfo:s.modelInfo}})
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='talkbot-replay.html';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500)
 }catch(e){status('リプレイ保存エラー　'+String(e).slice(0,100))}finally{exporting=false;controls()}
}
$('asr-choice').onchange=async()=>{
 const next=$('asr-choice').value;if(next===asrKind||switching)return
 switching=true;reset(false);controls();const msg=$('asr-status');msg.textContent='音声認識モデルを準備中…'
 try{
  await disposeSecondary()
  if(modelFiles){const name=asrFile(next);if(!modelFiles[name])modelFiles[name]=await acquireModel(name,null,(n,total)=>{msg.textContent=n===null?'モデル変換中…':`音声認識モデル ${Math.floor(n/total*100)}%`},undefined,()=>{})}
  await api.switchASR(next,modelFiles);asrKind=next;rememberASR(next);report.asr=next;msg.textContent='音声認識モデル：'+next;status('待機中')
 }catch(e){$('asr-choice').value=asrKind;msg.textContent='変更できませんでした。以前のモデルを維持：'+String(e.message??e).slice(0,100)}
 finally{switching=false;controls()}
}
$('export').onclick=()=>{
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
 link.download='talkbot-session.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500)
}
$('stop').onclick=()=>{if(pair)reset(false);else group[0]?.bot.stop();controls()}
$('msg').oninput=controls
$('msg').onkeydown=e=>{if(e.isComposing&&e.key==='Enter')e.stopPropagation()}
$('compose').onsubmit=async e=>{
 e.preventDefault()
 if(!ready||running)return
 const q=$('msg').value.trim()
 if(!q)return
 try{
  const gen=epoch
  wire=$('link').value
  if(pair){running=true;limit=Number($('limit').value);turns=0;report.limit=limit||'unlimited';report.turns=0;record('system','wire',wire)}
  controls()
  await setup()
  if(gen!==epoch)return
  if(pair)startReplay(q,limit?Infinity:300)
  else if(!replaySession||replaySession.generation!==epoch)startReplay(q)
  $('msg').value='';bubble('',q,true)
  group[0].bot.writeText(q,{silent:!$('sound').checked&&(!pair||wire==='text')})
  if(!pair)$('msg').focus()
 }catch(err){fail(err)}
}
$('mic').onclick=async()=>{
 if(pair)return
 if(mic){group[0].bot.unlisten();stopMic();status('待機中');controls();return}
 const gen=epoch
 $('mic').disabled=true
 try{
  await setup()
  if(gen!==epoch)return
  await api.prepareInputs(1)
  if(gen!==epoch)return
  const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}})
  if(gen!==epoch){s.getTracks().forEach(t=>t.stop());return}
  stream=s;mic=ctx.createMediaStreamSource(s)
  if(!replaySession||replaySession.generation!==epoch)startReplay()
  group[0].bot.group=$('addressed').checked
  group[0].bot.listen(mic,projection);group[0].bot.prime();status('聞き取り中');controls()
 }catch(e){status('マイクを利用できません');stopMic();controls()}
}
let animating=false
function startMeter(){
 if(!animating){animating=true;requestAnimationFrame(animate)}
}
function animate(){
 animating=false
 for(const a of group){
  if(a.bot.sources.size){
   a.bot.meter.getFloatTimeDomainData(a.wave)
   a.tail=8
  }else if(a.tail>0){a.tail--;a.wave.fill(0)}
  else continue
  a.view.audio(a.wave)
  startMeter()
 }
}
window.addEventListener('pagehide',()=>reset(false))
show()
try{
 const {open}=await import('./local.js');engineOpen=open
 modelFiles=pages?await (await import('./page-loader.js')).selectFiles():undefined
 asrKind=document.getElementById('model-asr')?.value??'vosk';$('asr-choice').value=asrKind
 const patched=patchEnabled=document.body.dataset.runtime!=='stock'
 const loading=now()
 primaryLegacy=!pages||!patched
 ;[api]=await Promise.all([makeEngine(0,threads,primaryLegacy),projection.ready])
 Object.assign(report,{patched,projection:!pages,loadMs:Math.round(now()-loading)})
 // Warm the browser model once before accepting input: a cold completion
 // competes with streaming recognition and can block the actual response.
 if(api.prefillAtLoad){
  if(api.streamTurns)warmVoice(api,...Object.values(cards)).catch(e=>record('system','voiceCache',String(e)))
  const warm=new (api.streamTurns?Flow:Dialogue)(api,cards[names[0]],0,tools,()=>{},()=>{})
  try{const signal=new AbortController().signal;await warm.prime(signal);if(api.staticCache)await warm.primeOverlap(signal).catch(e=>record('system','overlapCache',String(e)))}finally{warm.close()}
 }
 Object.assign(report,{workers,threads,tools:tools.map(t=>t.function.name),native,asr:api.asr,revision:!primaryLegacy,ready:true,readyMs:Math.round(now()-start)})
 if(pages)rememberASR(asrKind)
 $('info').textContent='Gemma 4 E2B　/　CPU　/　WASM '+threads
 ready=true;$('load').hidden=true;status('待機中');controls()
}catch(e){fail(e)}
