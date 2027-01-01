// Independent replay artifact builder. No microphone, model, playback or public upload.
// All times are based on the saved WAV's actual sample zero and the original event clock pairs.
import template from './replay-template.mjs'
import {rasterCast} from './raster-cast-v4.mjs'

const RATE=24000, FRAME=480, AUDIBLE=328
const finite=x=>typeof x==='number'&&Number.isFinite(x)
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const str=(x,f='')=>typeof x==='string'?x:f
const safeJSON=x=>JSON.stringify(x).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')
function b64(bytes){
 const p=[];for(let i=0;i<bytes.length;i+=0x8000)p.push(String.fromCharCode(...bytes.subarray(i,i+0x8000)))
 return btoa(p.join(''))
}
const ascii=(d,i,n)=>String.fromCharCode(...new Uint8Array(d.buffer,d.byteOffset+i,n))
function wave(buffer){
 const d=new DataView(buffer)
 if(d.byteLength<44||ascii(d,0,4)!=='RIFF'||ascii(d,8,4)!=='WAVE')throw Error('Replay requires the Tape PCM WAV')
 let fmt=null,chunk=null
 for(let i=12;i+8<=d.byteLength;){
  const key=ascii(d,i,4),n=d.getUint32(i+4,true),at=i+8
  if(at+n>d.byteLength)throw Error('Truncated Tape WAV')
  if(key==='fmt '&&n>=16)fmt={format:d.getUint16(at,true),channels:d.getUint16(at+2,true),rate:d.getUint32(at+4,true),bits:d.getUint16(at+14,true)}
  if(key==='data')chunk={at,n}
  i=at+n+(n&1)
 }
 if(!fmt||!chunk||fmt.format!==1||fmt.channels!==2||fmt.rate!==RATE||fmt.bits!==16||chunk.n%4)throw Error('Expected 24 kHz 2ch PCM16 Tape WAV')
 const frames=chunk.n/4
 if(!frames)throw Error('Tape WAV contains no samples')
 let pcm
 if(new Uint8Array(new Uint16Array([1]).buffer)[0]===1&&chunk.at%2===0)pcm=new Int16Array(buffer,chunk.at,chunk.n/2)
 else {pcm=new Int16Array(chunk.n/2);for(let i=0;i<pcm.length;i++)pcm[i]=d.getInt16(chunk.at+i*2,true)}
 const amp=new Uint8Array(Math.ceil(frames/FRAME)*2),active=[0,0];let overlap=0
 for(let s=0;s<frames;s+=FRAME){
  const e=Math.min(frames,s+FRAME);let a=0,b=0
  for(let j=s;j<e;j++){
   const l=pcm[2*j],r=pcm[2*j+1],al=Math.abs(l)>=AUDIBLE,ar=Math.abs(r)>=AUDIBLE
   a+=l*l;b+=r*r;active[0]+=al;active[1]+=ar;overlap+=al&&ar
  }
  const i=2*Math.floor(s/FRAME);amp[i]=Math.min(255,Math.floor(Math.sqrt(a/(e-s))/32768*700));amp[i+1]=Math.min(255,Math.floor(Math.sqrt(b/(e-s))/32768*700))
 }
 function bounds(side,a,b){
  const lo=clamp(Math.ceil(a*RATE/1000),0,frames),hi=clamp(Math.ceil(b*RATE/1000),lo,frames);let first=-1,last=-1
  for(let i=lo;i<hi;i++)if(Math.abs(pcm[i*2+side])>=AUDIBLE){if(first<0)first=i;last=i}
  return first<0?[null,null]:[first*1000/RATE,(last+1)*1000/RATE]
 }
 function previous(side,t){
  for(let i=Math.min(frames-1,Math.floor(t*RATE/1000)-1);i>=0;i--)if(Math.abs(pcm[2*i+side])>=AUDIBLE)return (i+1)*1000/RATE
  return null
 }
 return {frames,dur:frames*1000/RATE,amp,active,overlap,bounds,previous}
}

function clockMapper(events,origin){
 const samples=events.filter(e=>finite(e?.t)&&finite(e?.audio)).map(e=>({wall:e.t,audio:e.audio*1000-origin})).sort((a,b)=>a.wall-b.wall)
 const anchors=samples.filter((v,i)=>!i||v.wall!==samples[i-1].wall)
 function map(t){
  if(!finite(t)||!anchors.length)return {ms:null,quality:'時刻対応なし'}
  let l=0,r=anchors.length;while(l<r){const m=(l+r)>>1;if(anchors[m].wall<t)l=m+1;else r=m}
  if(l<anchors.length&&anchors[l].wall===t)return {ms:anchors[l].audio,quality:'実時刻対応'}
  if(l>0&&l<anchors.length){
   const a=anchors[l-1],b=anchors[l],gap=b.wall-a.wall
   // If the AudioContext was stopped the paired anchors can be flat; never assume wall=audio.
   if(b.audio<a.audio-.5)return {ms:null,quality:'音声時計の不連続'}
   return {ms:a.audio+(t-a.wall)*(b.audio-a.audio)/gap,quality:gap>1000?'長間隔の補間':'時刻対補間'}
  }
  const a=anchors[l?anchors.length-1:0];return {ms:a.audio+t-a.wall,quality:'記録外推定'}
 }
 return {map,anchors}
}

const avatarAlias={ruruka:'ルルカ',tetsumaru:'鉄丸',shiori:'しおり',hibiki:'ひびき'}
function selectedCast(episode,names){
 const c={},ids=[],roles=[],notes=[]
 const validFrame=x=>typeof x==='string'&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(x)&&x.length<=2000000
 for(let i=0;i<2;i++){
  const raw=str(episode.avatarIds?.[i]),id=Object.hasOwn(avatarAlias,raw)?avatarAlias[raw]:raw
  const base=Object.hasOwn(rasterCast,id)?rasterCast[id]:null,key='speaker'+i
  const frames=episode.customFrames?.[i]??episode.customFrames?.[raw]??episode.customFrames?.[id]
  const hasFrames=['neutral','speaking','happy','thoughtful'].every(z=>validFrame(frames?.[z]))
  if(base){
   c[key]={...base,name:names[i]}
   if(hasFrames&&base.masks)c[key].customFrames=Object.fromEntries(['neutral','speaking','happy','thoughtful'].map(z=>[z,frames[z]]))
   else if(frames)notes.push(names[i]+'：カスタム画像を再現できないため既定画像')
   roles.push([str(episode.avatarRoles?.[i]??episode.roles?.[i]),hasFrames?'記録時のカスタム画像':'既定ラスタ画像'].filter(Boolean).join(' ・ '))
  }else{
   // Neutral placeholder, not another identified character.
   const svg='<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400"><rect width="400" height="400" fill="#fff8eb"/><circle cx="200" cy="145" r="67" fill="#9b9aaa"/><path d="M74 380v-85a126 126 0 01252 0v85" fill="#9b9aaa"/></svg>'
   c[key]={name:names[i],frames:{neutral:hasFrames?frames.neutral:'data:image/svg+xml;base64,'+b64(new TextEncoder().encode(svg))},overlays:{}}
   roles.push(hasFrames?'未識別アバター・静止画像':'未識別アバター')
   notes.push(names[i]+'：画像またはアバター識別子未収録、静止代替')
  }
  ids.push(key)
 }
 return {cast:c,ids,roles,notes}
}

function prepare(episode,decoded){
 const {dur,amp,active,overlap,bounds,previous}=decoded
 const origin=episode.originMs
 if(!finite(origin))throw Error('Replay originMs must be the AudioContext time of WAV sample zero in milliseconds')
 const names=[str(episode.names?.[0],'話者1'),str(episode.names?.[1],'話者2')]
 const events=Array.isArray(episode.events)?episode.events:[],jobs=Array.isArray(episode.jobs)?episode.jobs:[]
 const notes=['波形・有音区間・口の振幅は合成PCMから再構成。実録音・マイク未収録。']
 const tOf=e=>finite(e?.audio)?e.audio*1000-origin:null
 const side=e=>e?.actor===0||e?.actor===1?e.actor:null
 const inWindow=t=>t!=null&&t>=0&&t<=dur
 const floor=[],holds=[],partials=[[[0,'']],[[0,'']]],turns=[],clips=[],open=[null,null],pending=[null,null],lastASR=[null,null],metricRows=[],stages=[]
 const {map,anchors}=clockMapper(events,origin)
 let missingUntil=0,missingCue=0,missingClock=0
 function close(i,e,done=false){
  const r=open[i];if(!r)return
  const end=tOf(e)
  r.done=done;r.end=Math.max(end??r.t,r.parts.length?Math.max(...r.parts.map(p=>p[1])):r.t)
  r.a=done?str(e?.value?.answer,r.parts.map(p=>p[2]).join('')):r.parts.map(p=>p[2]).join('')
  r.from=r.parts.length?Math.min(...r.parts.map(p=>p[0])):null
  r.to=r.parts.length?Math.max(...r.parts.map(p=>p[1])):null
  r.t=clamp(r.t,0,dur);r.end=clamp(r.end,0,dur)
  if(r.parts.length||r.rawStart>=0&&r.rawStart<=dur){
   if(r.d!=null){
    const f=floor[r.d]
    if(r.from!=null){
     f.output=r.from
     // Gap is measured at actual reconstructed onset, not merely from the last sample before a decision.
     const onsetLast=previous(1-i,r.from),otherAtOnset=bounds(1-i,r.from,r.from+1000/RATE)[0]
     f.gap=f.overlap||otherAtOnset!=null||onsetLast==null?null:r.from-onsetLast
     const body=r.ownClips.find(c=>c.kind!=='filler'&&c.audible!=null)
     const bodyLast=body?previous(1-i,body.audible):null
     f.body=f.overlap||!body||bodyLast==null||bounds(1-i,body.audible,body.audible+1000/RATE)[0]!=null?null:body.audible-bodyLast
     f.filler=r.ownClips.find(c=>c.kind==='filler'&&c.audible!=null)?.text||''
     r.gap=f.gap
    }
   }
   delete r.ownClips;turns.push(r)
  }
  open[i]=null
 }
 function begin(i,e,d=null,orphan=false){
  const t=tOf(e)??0
  open[i]={t,rawStart:t,i,q:orphan?'':str(e?.value),d,a:'',end:t,done:false,chunks:0,gap:null,from:null,to:null,parts:[],ownClips:[],orphan}
 }
 for(let k=0;k<events.length;k++){
  const e=events[k],i=side(e),t=tOf(e)
  if(i==null||t==null)continue
  if(e.kind==='partial'){
   const text=str(e.value)
   if(t<0)partials[i][0]=[0,text]
   else if(inWindow(t))partials[i].push([t,text])
  }else if(e.kind==='asr-response'){lastASR[i]=t}
  else if(e.kind==='decision'){
   pending[i]=null
   const v=e.value||{}
   if(inWindow(t)&&['SPEAK','LISTEN','YIELD'].includes(v.action)){
    const f={t,i,a:v.action,q:str(v.q),overlap:!!v.overlap,output:null,gap:null,body:null,filler:'',semantic:null,lastASR:lastASR[i]}
    pending[i]=v.action==='SPEAK'?floor.length:null;floor.push(f)
   }
  }else if(e.kind==='hold'){
   if(inWindow(t))holds.push({t,i,start:!!e.value})
  }else if(e.kind==='begin'){
   close(i,e,false);begin(i,e,pending[i]);pending[i]=null
  }else if(e.kind==='clip'&&finite(e.at)&&finite(e.samples)){
   const n=Math.max(0,Math.floor(e.samples))
   const until=finite(e.until)?clamp(Math.floor(e.until),0,n):n
   if(!finite(e.until))missingUntil++
   const a=e.at*1000-origin,b=a+until*1000/RATE
   if(b<=0||a>=dur||until===0)continue
   // The following play/filler notification comes from the same actor and clip. Never match across another clip or transaction.
   let cue=null
   for(let z=k+1;z<events.length;z++){
    const f=events[z];if(side(f)!==i)continue
    if(['clip','begin','done','stop'].includes(f.kind))break
    if(f.kind==='play'||f.kind==='filler'){cue=f;break}
   }
   const [on,off]=bounds(i,Math.max(0,a),Math.min(dur,b))
   const text=str(cue?.value?.plain)
   if(on!=null&&!cue)missingCue++
   const clip={clipEvent:t,at:Math.max(0,a),until:Math.min(dur,b),scheduledAt:a,scheduledEnd:b,side:i,kind:cue?.kind||'unlabelled',text,audible:on,lastAudible:off,samples:n,playedSamples:until,cutKnown:finite(e.until)}
   clips.push(clip)
   if(!open[i]&&on!=null)begin(i,e,null,true)
   const r=open[i]
   if(r){
    r.ownClips.push(clip)
    if(clip.kind==='play')r.chunks++
    if(on!=null)r.parts.push([on,off,text||'（音声に対応する字幕未記録）'])
   }
  }else if(e.kind==='done'||e.kind==='stop'){close(i,e,e.kind==='done')}
 }
 for(let i=0;i<2;i++)close(i,null,false)
 for(const p of partials)p.sort((a,b)=>a[0]-b[0])
 holds.sort((a,b)=>a.t-b.t);turns.sort((a,b)=>a.t-b.t)
 for(let n=0;n<floor.length;n++){
  const f=floor[n],last=f.overlap?null:previous(1-f.i,f.t)
  metricRows.push({n:n+1,speaker:names[f.i],decision:f.t,turn:last==null?null:f.t-last,lastASR:last==null||f.lastASR==null?null:f.lastASR-last,first:f.gap,body:f.body,semantic:null,asr:f.q,action:f.a})
  stages.push({n:n+1,end:last,decision:f.t,firstSound:f.output,filler:f.filler})
 }
 const tokens=[]
 for(let n=0;n<jobs.length;n++){
  const j=jobs[n]||{},i=side(j)??names.indexOf(j.name)
  if(i!==0&&i!==1)continue
  const a=map(j.start),b=map(j.end),ops=Array.isArray(j.ops)?j.ops:[],dec=new TextDecoder(),steps=[],counts={};let lcp=null
  for(const o of ops){
   const kind=str(o?.kind,'unknown');counts[kind]=(counts[kind]||0)+1
   if(kind==='revise'&&finite(o.retained))lcp=o.retained
   if(kind==='step'){
    const z=map(o.end);const bytes=Array.isArray(o.bytes)?Uint8Array.from(o.bytes):new Uint8Array()
    steps.push([z.ms,o.token??null,dec.decode(bytes,{stream:true}),z.quality])
   }
  }
  if(a.ms==null)missingClock++
  const exact=[...(str(j.prompt).matchAll(/<\|turn>user\n([\s\S]*?)<turn\|>/g))];const q=exact.length?exact.at(-1)[1]:''
  tokens.push({id:n,i,slot:j.slot??null,kind:str(j.kind),t:a.ms,end:b.ms,clock:a.quality,wallStart:j.start??null,wallEnd:j.end??null,q,lcp,steps,text:str(j.text),cancelled:!!(j.aborted||j.cancelled),opSummary:Object.entries(counts).map(([k,v])=>k+':'+v).join(' / ')})
 }
 tokens.sort((a,b)=>(a.t??Infinity)-(b.t??Infinity))
 if(missingUntil)notes.push(missingUntil+' clipの停止sample未記録：PCM有音範囲を併用')
 if(missingCue)notes.push(missingCue+' clipの対応字幕未記録')
 if(missingClock)notes.push(missingClock+' jobの対応時計未記録')
 if(!anchors.length)notes.push('wallとAudioContextの対応点なし：LLM時刻空欄')
 if(finite(episode.seconds)&&Math.abs(episode.seconds*1000-dur)>20)notes.push('指定秒数とWAV実長が異なるためWAVを採用')
 const {cast,ids,roles,notes:avatarNotes}=selectedCast(episode,names);notes.push(...avatarNotes)
 const model=episode.modelInfo&&typeof episode.modelInfo==='object'?episode.modelInfo:{}
 const modelLabel=[str(model.asr)&&'ASR '+model.asr,str(model.engine)||str(model.model),finite(model.threads)&&model.threads+' threads',finite(model.temperature)&&'温度 '+model.temperature,finite(model.seed)&&'seed '+model.seed].filter(Boolean).join('　/　')
 const gaps=floor.map(f=>f.gap).filter(finite).sort((a,b)=>a-b)
 const median=gaps.length?(gaps[(gaps.length-1)>>1]+gaps[gaps.length>>1])/2:null
 const ep={id:'-session',title:'実セッション',topic:str(episode.topic,'会話記録'),names,avatarIds:ids,avatarRoles:roles,modelLabel,notices:notes,mime:'audio/wav',wave:b64(amp),stats:{seconds:dur/1000,turns:turns.filter(x=>x.done).length,started:turns.length,speakerSeconds:active.map(x=>x/RATE),simultaneousMs:overlap*1000/RATE,gaps:gaps.length,medianMs:median,maxMs:gaps.length?gaps.at(-1):null,decision:Object.fromEntries(['SPEAK','LISTEN','YIELD'].map(k=>[k,floor.filter(f=>f.a===k).length])),errors:[]},turns,floor,holds,partials,tokens,source:{originMs:origin,format:'24 kHz stereo scheduled PCM16 reconstruction, not physical capture',names,avatarIds:episode.avatarIds??[],modelInfo:model,eventSchema:'event audio absolute seconds / wall t absolute milliseconds',unlinkedJobs:true,events,jobs,providedTurns:episode.turns??null}}
 const timeline={clock:'ms from reconstructed PCM sample 0; jobs are mapped from wall via observed event pairs',durationMs:dur,meta:{modelInfo:model,originMs:origin,anchors,threshold:AUDIBLE,physicalRecording:false},rows:metricRows,turns:metricRows,clips}
 return {ep,timeline,stage:{clock:'PCM sample 0',stages,rebuilds:[]},cast}
}

export async function buildReplay({audio,episode}){
 if(!(audio instanceof Blob)||!episode||typeof episode!=='object')throw new TypeError('Replay audio Blob and episode required')
 const b=await audio.arrayBuffer(),decoded=wave(b),{ep,timeline,stage,cast}=prepare(episode,decoded)
 ep.audio=b64(new Uint8Array(b))
 const payloads={
  '@@REPLAY_EPISODES@@':[ep],
  '@@REPLAY_AVATAR@@':{schema:['ms','side','expression','phase','mouth','blink'],names:ep.names,events:[]},
  '@@REPLAY_TIMELINES@@':[timeline],
  '@@REPLAY_STAGES@@':[stage],
  '@@REPLAY_CAST@@':cast
 }
 // One-pass replacement means malicious user-authored strings resembling markers cannot trigger a second substitution.
 const html=template.replace(/@@REPLAY_(?:EPISODES|AVATAR|TIMELINES|STAGES|CAST)@@/g,key=>safeJSON(payloads[key]))
 return new Blob([html],{type:'text/html'})
}
