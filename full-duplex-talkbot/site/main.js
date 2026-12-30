import {classify} from './jobs.js'
import {Engine,Talker,now} from './engine.js'
import {Tape} from './tape.js'
let tape=new Tape()
import {avatar} from './avatar.js'
import {chooseModels} from './model-files.js'
import {loadProfiles,installProfileEditor} from './profiles-v4.js'
const $=id=>document.getElementById(id)
const requested=Number(new URLSearchParams(location.search).get('threads'))
const threads=[4,6,8].includes(requested)?requested:(navigator.hardwareConcurrency>=12?8:4)
const pages=document.body.dataset.modelSource==='files'
const engine=new Engine(threads)
if(!pages&&new URLSearchParams(location.search).get('decision')!=='baseline'){
 try{
  const response=await fetch(new URL('./turn-model.json',import.meta.url))
  if(!response.ok)throw Error('turn-model.json '+response.status)
  const model=await response.json()
  if(!model.source?.license)throw Error('Missing turn model attribution')
  engine.turnModel=model
 }
 catch(e){console.warn('Optional decision model unavailable. Using baseline.',e)}
}
const defaults=await (await fetch('./cast.json')).json()
const cards=loadProfiles(defaults)
let ready=false,pair=false,running=false,epoch=0,turns=0,limit=20,ctx,mic,group=[],stream,watchdog,wire,sessionReady
const names=['ルルカ','鉄丸'],log=$('log'),start=now()
const report=window.report={events:[],ready:false}
function record(id,event,value){
 report.events.push([Math.round(now()-start),id,event,value])
 if(report.events.length>1000)report.events.shift()
}
function status(s){$('status').textContent=s}
function controls(){
 const speaking=group.some(a=>a.bot.busy)
 $('mic').hidden=pair
 $('mic').disabled=!ready
 $('mic').setAttribute('aria-pressed',String(!!mic))
 $('send').disabled=!ready||running||(!pair&&!$('msg').value.trim())
 $('stop').hidden=!running&&!speaking
 $('link').disabled=$('limit').disabled=running
 $('sound').disabled=running||speaking
 $('addressed').disabled=pair||!!mic
 $('msg').disabled=running
 $('msg').placeholder=pair?'最初のひとこと':'メッセージ'
 $('send').title=pair?'対話を開始':'送信'
 $('send').setAttribute('aria-label',$('send').title)
}
function bubble(name,text,right){
 const item=document.createElement('div'),p=document.createElement('p')
 if(right)item.className='right'
 if(name){const by=document.createElement('b');by.textContent=name;item.append(by)}
 p.textContent=text;item.append(p);log.append(item)
 if(log.children.length>120)log.firstChild.remove()
 log.scrollTop=log.scrollHeight
 return p
}
function stopMic(){
 stream?.getTracks().forEach(t=>t.stop());stream=null
 mic?.disconnect();mic=null
}
function reset(clear=true){
 epoch++;clearTimeout(watchdog);stopMic();running=false;turns=0;sessionReady=null
 for(const a of group)a.bot.unlisten()
 for(const a of group){a.bot.dispose();a.monitor.disconnect();a.view.reset();a.el.classList.remove('live')}
 group=[];$('partial').textContent=''
 if(clear){delete report.limit;delete report.turns;tape=new Tape();$('wav').hidden=true;log.replaceChildren();report.events.length=0}
 if(ready)status('待機中')
 controls()
}
function fail(e){
 console.error(e);reset(false);status('エラー　'+String(e).slice(0,140))
 report.error=String(e);$('load').hidden=true
}
function show(){
 reset()
 $('solo').setAttribute('aria-pressed',String(!pair));$('duo').setAttribute('aria-pressed',String(pair))
 for(let i=0;i<2;i++){
  const a=actors[i];a.el.hidden=i===1&&!pair
  a.select.value=names[i];a.view.person(names[i])
  for(const opt of a.select.options)opt.disabled=pair&&opt.value===names[1-i]
 }
}
const actors=[0,1].map(i=>{
 const el=document.createElement('div'),head=document.createElement('div'),select=document.createElement('select')
 el.className='actor';head.className='portrait'
 select.setAttribute('aria-label','話者'+(i+1))
 for(const name of Object.keys(cards))select.add(new Option(cards[name].name,name))
 select.onchange=()=>{names[i]=select.value;show()}
 el.append(head,select);$('people').append(el)
 return {el,view:avatar(head,cards),select}
})
function mode(value){
 if(pair===value)return
 pair=value
 if(names[0]===names[1])names[1]=Object.keys(cards).find(n=>n!==names[0])
 show()
}
function event(a,i,k,v,gen){
 if(gen!==epoch)return
 const {view,el,bot}=a
 if(k==='clip'||k==='cue')startMeter()
 if(k==='clip'){if(running){tape.add(i,v);$('wav').hidden=false}return}
 if(k==='error'){fail(v);return}
 if(k==='cue')view.event('expression',v.face)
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
 if(k==='heard'&&!pair)bubble('',v.q,true)
 if(k==='begin'){
  clearTimeout(watchdog);a.line=null;status(bot.card.name+' が考え中');view.event('endpoint')
 }
 if(k==='play'){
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
    const check=()=>{
     if(gen!==epoch||!running||peer.busy)return
     if(peer.active||peer.waiting){watchdog=setTimeout(check,1500);return}
     if(limit){reset(false);status('聞き取り待ちで終了');return}
     record(peer.card.name,'resume')
     peer.writeText('（進行指示）間が空いたので、先ほどの話から具体的な質問を一つ。',{resume:true})
    }
    watchdog=setTimeout(check,9000)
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
  for(let i=0;i<(pair?2:1);i++){
   const a=actors[i]
   const bot=a.bot=new Talker(engine,cards[names[i]],i,(k,v)=>event(a,i,k,v,gen))
   bot.muted=()=>!$('sound').checked
   if(!pair){bot.enableJobs();bot.warm().catch(e=>event(a,i,'error',String(e),gen))}
   const gain=ctx.createGain();gain.gain.value=$('sound').checked?1:0;gain.connect(ctx.destination)
   a.monitor=gain;bot.attach(ctx,gain);group.push(a)
  }
  if(pair&&wire==='pcm'){
   for(let i=0;i<2;i++)group[i].bot.listenFrom(group[1-i].bot.out,460)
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
 const q=$('msg').value.trim()||(pair?'明日ふたりで出かけるなら、どこへ行こうか？':'')
 if(!q)return
 try{
  const gen=epoch
  wire=$('link').value
  if(pair){running=true;limit=Number($('limit').value);turns=0;report.limit=limit||'unlimited';report.turns=0;record('system','wire',wire)}
  controls()
  await setup()
  if(gen!==epoch)return
  if(pair){tape=new Tape(limit?Infinity:300);tape.start(ctx);$('wav').textContent=limit?'音声保存':'直近5分を保存';$('wav').hidden=true}
  $('msg').value='';bubble(pair?'お題':'',q,true)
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
  const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}})
  if(gen!==epoch){s.getTracks().forEach(t=>t.stop());return}
  stream=s;mic=ctx.createMediaStreamSource(s)
  group[0].bot.group=$('addressed').checked
  group[0].bot.listenFrom(mic,360,true,()=>!$('sound').checked);status('聞き取り中');controls()
 }catch(e){status('マイクを利用できません');stopMic();controls()}
}
const wave=new Float32Array(512)
let animating=false
function startMeter(){
 if(!animating){animating=true;requestAnimationFrame(animate)}
}
function animate(){
 animating=false
 for(const a of group){
  if(a.bot.sources.size){
   a.bot.meter.getFloatTimeDomainData(wave)
   a.tail=8
  }else if(a.tail>0){a.tail--;wave.fill(0)}
  else continue
  a.view.audio(wave)
  startMeter()
 }
}
installProfileEditor(defaults,cards)
window.addEventListener('pagehide',()=>reset(false))
show()
try{
 let models
 if(pages){
  $('load').hidden=true
  $('people').hidden=$('compose').hidden=true
  status('モデルの選択待ち')
  models=await chooseModels(document,engine.llm.modelManager)
  $('people').hidden=$('compose').hidden=false
  $('load').hidden=false
  status('読み込み中')
 }
 const info=await engine.init(n=>{if(Number.isFinite(n)){$('load').value=n;status(n<100?'読み込み中　'+n+'%':'準備中')}},models)
 status('準備中')
 const base=new Talker(engine,cards[names[0]],0,()=>{})
 base.enableJobs()
 await Promise.all([base.warm(),engine.generate(base.messages('こんにちは'),0,new AbortController().signal,()=>{},1)])
 await classify(engine,'こんにちは',new AbortController().signal,true)
 Object.assign(report,info,{turnSource:engine.turnModel?.source,decision:engine.turnModel?'mixed':'baseline',threads,ready:true,readyMs:Math.round(now()-start)})
 $('info').textContent='Gemma 4 E2B　/　CPU　/　'+(info.multithread?threads+' threads':'1 thread')
 ready=true;$('load').hidden=true;status('待機中');controls()
}catch(e){
 fail(e)
 if(pages)status($('status').textContent+'。ファイルを選び直すには再読み込みしてください。')
}
