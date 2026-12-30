import {AudioFeed} from './recognition.js'
import {decide,acousticFrame,endPause,hearing,addressed,semantic,clearSpeech} from './decision.js'
import {Context} from './context.js'
import {react,cueGain} from './listener.js'
import {Jobs,routeClock,classify,ideaPrompt,stillNeeded} from './jobs.js'
import {Wllama} from './lib/engine.js'
const url=p=>new URL(p,import.meta.url).href
export const now=()=>performance.now()
const elapsed=t=>Math.round(now()-t)

export class Engine {
 constructor(threads=4){
  this.threads=threads
  this.llm=new Wllama({default:url('lib/wllama.wasm')})
  this.pending=new Map()
  this.seq=0
  this.voices=new Map()
  this.queue=new Map()
 }
 async init(progress,models){
  const start=now()
  const speech=new Promise((resolve,reject)=>{
   const w=this.worker=new Worker(url('voice.js'),{type:'module'})
   w.onerror=e=>{const err=Error(e.message);reject(err);for(const p of this.pending.values())p.reject(err);this.pending.clear()}
   w.onmessage=({data:r})=>{
    if(r.ready){resolve(r.voices);return}
    const p=this.pending.get(r.id)
    if(!p){if(r.error)reject(Error(r.error));return}
    this.pending.delete(r.id)
    if(r.error)p.reject(Error(r.error));else p.resolve(r)
   }
   // File objects are structured-cloned into the speech worker without reading
   // or copying the full model on the main thread.
   w.postMessage({init:true,files:models?{
    'tts.gguf':models['tts.gguf'],'yomi.gguf':models['yomi.gguf'],'words.tsv':models['words.tsv']
   }:null})
  })
  const asrUrl=models?URL.createObjectURL(models['japanese.tar.gz']):url('models/japanese.tar.gz')
  // Vosk.createModel in 0.0.8 only waits for the "load" event; a failed
  // archive emits "error" instead. Observe both so bad files cannot hang init.
  this.asrReady=new Promise((resolve,reject)=>{
   const model=new Vosk.Model(asrUrl,-1)
   model.on('load',r=>r.result?resolve(model):reject(Error('Vosk model load failed')))
   model.on('error',r=>reject(Error(r.error||'Vosk model load failed')))
  }).then(model=>this.asr=model).finally(()=>{if(models)URL.revokeObjectURL(asrUrl)})
  const config={
   prefill_assistant:true,n_gpu_layers:0,n_threads:globalThis.crossOriginIsolated?this.threads:1,n_parallel:3,n_ctx:2048,n_batch:128,swa_full:true,
   progressCallback:({loaded,total})=>progress(Math.round(loaded/total*100))
  }
  const llm=models?this.llm.loadModel([models['gemma4.gguf']],config):this.llm.loadModelFromUrl(url('models/gemma4.gguf'),config)
  const [voices]=await Promise.all([speech,llm,this.asrReady])
  return {voices,loadMs:elapsed(start),multithread:this.llm.isMultithread()}
 }
 render(line,voice,keep=false){
  const key=voice+' '+line
  if(this.voices.has(key))return this.voices.get(key)
  const id=++this.seq
  const audio=new Promise((resolve,reject)=>{
   this.pending.set(id,{resolve,reject})
   this.worker.postMessage({id,line,voice})
  })
  if(keep||line.length<=24){
   if(this.voices.size>=64)this.voices.delete(this.voices.keys().next().value)
   this.voices.set(key,audio)
   audio.catch(()=>this.voices.delete(key))
  }
  return audio
 }
 // Keep the model weights shared. Each client keeps its own conversation.
 async generate(messages,slot,signal,token,limit=88,options={}){
  const run=async()=>{
   if(signal.aborted)return
   // wllama 4.1's async iterator is a consumer on top of a detached producer.
   // Its onData path awaits cancellation in getResponse's finally block.
   const stop=Symbol('stop')
   const params={messages,id_slot:slot,cache_prompt:true,max_tokens:limit,
    temperature:.35,top_p:.9,repeat_penalty:1.08,seed:17,
    chat_template_kwargs:{enable_thinking:false},reasoning_format:'none',...options,abortSignal:signal}
   try{
    if(limit===1){
     const response=await this.llm.createChatCompletion({...params,stream:false})
     const text=response.choices?.[0]?.message?.content
     if(text&&!signal.aborted)token(text)
     return
    }
    await this.llm.createChatCompletion({...params,stream:true,
     onData(chunk){
      const text=chunk.choices[0]?.delta?.content
      if(signal.aborted||(text&&token(text)===false))throw stop
     }
    })
   }catch(e){
    if(e!==stop&&!(signal.aborted&&e?.name==='AbortError'))throw e
   }
  }
  const next=(this.queue.get(slot)||Promise.resolve()).then(run)
  this.queue.set(slot,next.catch(()=>{}))
  return next
 }
}

// A useful first breath while the rest of the sentence is still decoding.
export function breathBefore(buf,ch){
 if(buf.length<7||buf.length>22)return false
 return /[一-龥ァ-ヴー](?:を|が|に|で|から|まで|には|では)$/.test(buf)&&/[一-龥ァ-ヴ]/.test(ch)
     || /(?:さん|ちゃん|くん|[ァ-ヴー])って$/.test(buf)&&/[一-龥ァ-ヴどな言]/.test(ch)
}

export function restatement(q,previous,openers=[]){
 if(!previous||!/^(?:えっ?|ごめん(?:なさい)?|悪い|すみません)?(?:ちょっと)?(?:よく)?(?:聞こえなかった|聞き取れなかった)?(?:もう一度|もう一回|もっかい)(?:頼む(?:ぜ|よ)?|頼める|お願い(?:します)?|言って(?:くれる|ください|ほしい(?:のじゃ)?)?|聞かせて)?$/.test(q.replace(/[、。！？!?,\s]/g,'')))return ''
 const prefix=openers.find(p=>previous.startsWith(p)&&previous.length>p.length)
 return prefix?previous.slice(prefix.length):previous
}

export function phraseEnd(buf,first,afterShort=false){
 if(/[。！？!?\n]$/.test(buf)||buf.length>=32||buf.length>=5&&/[、，,]$/.test(buf))return true
 if(first&&buf.length>=5&&buf.length<=12){
  return /(?:というのは|ならば|ならね|だけど|なんて|けれど|として|だったら|について|それなら|の中で|そうだな|ところが|けれども|[一-龥ァ-ヴー]は|[一-龥ァ-ヴー]{2}って)$/.test(buf)
 }
 return afterShort&&buf.length>=7&&buf.length<=14&&/(?:ものは|ことは|ならば|としては|ためには|それでも|だけど|については|ときには|ところで)$/.test(buf)
}

export function prompt(card){
 return 'あなたは'+card.name+'。'+card.persona+card.tone+'親しい友達と雑談中。相手の話を受け、自分の言葉で短く一、二文。名前やト書きは書かない。音声だけの会話。今の質問にまず短く答える。話題が変わったら前の話と結びつけない。復唱や前置きは省く。'
}

// The only interfaces between two Talkers are writeText() or listenFrom() and their outputs.
export class Talker {
 constructor(engine,card,slot,emit){
  Object.assign(this,{engine,card,slot,emit})
  this.memory=new Context()
  this.sources=new Set()
  this.epoch=0
  this.leadIndex=0
  this.lastLead=-Infinity
  this.voiceTurns=0;this.lastCheck=-Infinity;this.repairUntil=0
  this.context=null
 }
 enableJobs(){this.jobs=new Jobs(this)}
 messages(q){
  return this.memory.messages(prompt(this.card),q)
 }
 warm(){
  return Promise.all([...this.card.openers,this.card.clarify].map(line=>this.engine.render(line,this.card.voice,true)))
 }
 attach(ctx,destination){
  this.context=ctx
  this.out=ctx.createGain()
  this.out.connect(destination)
  this.meter=ctx.createAnalyser()
  this.meter.fftSize=512
  this.out.connect(this.meter)
 }
 dropPreview(){
  this.preview?.controller.abort()
  this.preview=null
 }
 preclassify(q){
  if(!this.jobs||this.busy||this.preview?.q===q||q.length<3||(this.group&&!addressed(this.card,q)))return
  this.dropPreview()
  const controller=new AbortController()
  const promise=classify(this.engine,q,controller.signal,true).catch(()=>null)
  this.preview={q,controller,promise}
 }
 unlisten(){
  this.cancelHeld?.()
  this.cancelHeld=null
  this.preparing=null
  this.dropPreview()
  if(this.capture){
   try{this.input.disconnect(this.capture)}catch(e){if(e.name!=='InvalidAccessError')throw e}
   this.capture.port.onmessage=null
   this.capture.disconnect()
   this.recog.remove()
   this.capture=this.recog=null
  }
  this.active=false;this.waiting=false;this.cueTask?.abort()
  if(this.jobs)queueMicrotask(()=>this.jobs.drain())
 }
 listenFrom(input,endMs=360,human=false,isSilent=()=>false){
  this.human=human
  this.unlisten()
  this.input=input
  const node=this.capture=new AudioWorkletNode(this.context,'capture',{outputChannelCount:[1]})
  const asr=this.recog=new this.engine.asr.KaldiRecognizer(16000)
  asr.setWords(true)
  const feed=new AudioFeed(asr)
  const model=human?this.engine.turnModel:null
  let acoustic=[],snapshot=null
  let held=null,carry=null,onset=0
  let overlap=false,endpointOverlap=false,speech=0
  let voiced=0,quiet=0,frames=0,last=0,endpointLast=0,partial='',pre=[],awaiting=false,segments=[],words=[]
  this.cancelHeld=()=>{
   clearTimeout(this.turnTimer)
   if(held)this.waiting=false
   held=carry=null
  }
  const deliver=()=>{
   if(!held||this.recog!==asr)return
   // At the deadline, only a voiced run already in progress can still join.
   if(!this.active&&voiced&&held.budget&&onset<=held.at+held.budget&&!held.confirming){
    held.confirming=true
    this.waiting=true
    this.turnTimer=setTimeout(deliver,80)
    return
   }
   const {q,confidence,weakest,safe,overlap,at}=held
   held=null
   this.waiting=false
   const meta={tail:elapsed(at),confidence}
   this.emit('heard',{q,...meta})
   this.writeText(q,{...meta,overlap,weakest,safe,silent:isSilent()})
  }
  const resume=()=>{
   if(!held||onset-held.at>held.budget)return
   clearTimeout(this.turnTimer)
   carry=held
   held=null
   this.waiting=false
   this.dropPreview()
   this.emit('joined')
  }
  asr.on('partialresult',({result})=>{
   if(this.recog!==asr)return
   feed.ack()
   if(!this.active||awaiting)return
   const s=result.partial.replaceAll(' ','')
   if(!this.group&&overlap&&this.busy&&decide({phase:'live',overlap,speech,q:s}).action==='YIELD')this.stop()
   if(s!==partial){partial=s;this.emit('partial',s);if(human&&!this.group&&frames>=65)react(this,s)}
  })
  asr.on('result',({result})=>{
   if(this.recog!==asr)return
   if(result.text)segments.push(result.text.replaceAll(' ',''))
   words.push(...(result.result||[]))
   // Vosk also emits results mid-sentence. Only a VAD endpoint hands over the floor.
   if(!feed.ack())return
   awaiting=this.waiting=false
   let q=segments.join('')
   segments=[]
   let {confidence,weakest,safe}=hearing(words)
   words=[]
   partial='';this.emit('partial','')
   if(carry){
    safe=(carry.safe||carry.q)+(safe||q)
    weakest=Math.min(carry.weakest,weakest)
    q=carry.q+q
    confidence=Math.min(carry.confidence,confidence)
    carry=null
   }
   const ignore=human&&this.group&&!addressed(this.card,q)
   const plan=ignore?{action:'LISTEN'}:decide({phase:'final',overlap:endpointOverlap,q,...snapshot},human?model:null)
   snapshot=null
   if(human)this.emit('decision',plan)
   if(['YIELD','CONTINUE','LISTEN'].includes(plan.action)){
    if(plan.action==='YIELD'&&this.busy)this.stop()
    this.dropPreview()
    this.emit('empty')
    this.jobs?.drain()
    return
   }
   const budget=human?plan.budget:0
   held={q,confidence,weakest,safe,overlap:endpointOverlap,at:endpointLast,budget}
   if(budget&&this.active)resume()
   if(!held)return
   const delay=budget-elapsed(endpointLast)
   if(delay<=0||this.active){deliver();return}
   this.waiting=true
   if(weakest<.55||confidence<.58)this.dropPreview()
   else this.preclassify(q)
   this.turnTimer=setTimeout(deliver,delay)
  })
  node.port.onmessage=({data:x})=>{
   if(this.recog!==asr)return
   const power=x.reduce((sum,v)=>sum+v*v,0)/x.length
   const sound=power>.012**2
   if(sound){if(!awaiting)this.dropPreview();voiced++;last=now();quiet=0}else{voiced=0;quiet++}
   if(!this.active){
    pre.push(x);if(pre.length>15)pre.shift()
    if(voiced===1)onset=last
    if(!sound&&held?.confirming){clearTimeout(this.turnTimer);deliver()}
    if(voiced<4)return
    this.dropPreview();this.active=true;this.jobs?.interrupt();this.cued=false;this.reaction=null;this.nod=null;frames=0;this.emit('onset')
    resume()
    // Speech resumed after endpoint commitment, but before any output or tool.
    // Cancel the old decode and preserve its input just like an earlier JOIN.
    const prior=this.preparing
    if(human&&prior&&this.context.currentTime<(prior.bodyAt??Infinity)){
     // A scheduled sentence can still be withdrawn. An audible opener
     // fades into a quiet acknowledgement while the person continues.
     const cue=prior.cue
     const audible=cue&&cue.at<=this.context.currentTime&&this.context.currentTime<cue.end
     if(audible){
      const at=this.context.currentTime,tau=.012
      cue.gain.gain.setTargetAtTime(cueGain,at,tau)
      Object.assign(cue.envelope,{at,tau,target:cueGain})
     }
     this.stop(audible?cue.src:null)
     if(prior.idea)this.jobs.out.unshift(prior.idea)
     else{carry=prior;this.emit('joined')}
    }
    overlap=human&&this.busy
    speech=voiced
    if(model)acoustic=pre.slice(-voiced).map(frame=>acousticFrame(frame))
    feed.push(...pre)
    pre=[]
   }else{
    feed.push(x)
    frames++
    if(sound){
     speech++
     if(model)acoustic.push(acousticFrame(x,Math.sqrt(power)))
    }
    if((sound&&this.busy)||(!sound&&human&&!awaiting&&quiet===6)){
     const {action}=decide({phase:'live',overlap,q:partial,speech,quiet})
     if(!this.group&&sound&&this.busy&&(overlap?action==='YIELD':speech>=35))this.stop()
     if(action==='PREPARE'){this.cueTask?.abort();this.preclassify(segments.join('')+partial)}
    }
    if(!awaiting&&(quiet*20>=(human?endPause(partial,endMs):endMs)||frames>=900)){
     if(model)snapshot={frames:acoustic,ms:(frames+4-quiet)*20}
     this.active=false;voiced=0;this.emit('endpoint')
     this.cueTask?.abort();endpointLast=last;endpointOverlap=overlap;awaiting=this.waiting=true;feed.finish()
    }
   }
  }
  input.connect(node)
  node.connect(this.context.destination)
 }
 stop(keep=null){
  this.cancelHeld?.()
  this.dropPreview()
  this.preparing=null
  this.commitInterrupted?.()
  this.commitInterrupted=null
  ++this.epoch
  this.controller?.abort()
  this.busy=false
  for(const src of this.sources)if(src!==keep){
   src.stop()
   this.sources.delete(src)
  }
  this.emit('stop')
  if(this.jobs)queueMicrotask(()=>this.jobs.drain())
 }
 dispose(){
  this.jobs?.dispose();this.stop();this.unlisten();this.out?.disconnect();this.meter?.disconnect()
 }
 async writeText(q,{tail,confidence=1,weakest=1,safe='',overlap=false,silent=false,notice=false,resume=false,idea=null}={}){
  if(!q.trim())return
  if(tail===undefined&&!notice)this.cancelHeld?.()
  this.jobs?.interrupt();this.cueTask?.abort()
  if(this.busy)this.stop()
  const epoch=++this.epoch,controller=this.controller=new AbortController()
  const live=()=>this.epoch===epoch
  const start=now(),metrics={tail,confidence}
  const masked=this.human&&tail!==undefined&&safe.includes('…')
  const heard=masked?safe:q
  let preview=tail!==undefined&&this.preview?.q===q?this.preview:null
  if(!preview)this.dropPreview()
  else metrics.prefetched=true
  const ctx=this.context
  this.busy=true
  this.preparing=this.human&&tail!==undefined&&!silent&&!notice&&!this.group&&!overlap
   ?{q,safe,confidence,weakest}:idea&&!silent?{idea}:null
  this.emit('begin',q)
  // A queued buffer, or an onended fired by stop(), does not prove playback.
  const scheduled=[]
  let prefix=''
  this.commitInterrupted=()=>{
   if(notice||resume||silent||this.repair)return
   const played=scheduled.filter(x=>x.end<=ctx.currentTime)
   if(played.some(x=>!x.opening)){
    this.memory.remember(heard,(lead?'':prefix)+played.map(x=>x.plain).join(''),this.engine.llm,{trust:false})
   }
  }
  let sentences=0,answer='',buf='',chain=Promise.resolve(),next=0,finished=Promise.resolve(),part=0,lead=''
  const enqueue=(line,opening=false)=>{
   const plain=line.replace(/[「」*#\p{Extended_Pictographic}\uFE0F]/gu,'').trim()
   if(!plain||!/[\p{L}\p{N}]/u.test(plain))return
   if(!opening){metrics.phrase??=elapsed(start);part++}
   if(silent)return
   const synth=this.engine.render(plain,this.card.voice,opening)
   chain=chain.then(async()=>{
    const {pcm:clip,sampleRate}=await synth
    if(!live()||!clip.length)return
    if(!opening)metrics.pcm??=elapsed(start)
    const b=ctx.createBuffer(1,clip.length,sampleRate)
    b.copyToChannel(clip,0)
    const src=ctx.createBufferSource()
    const gain=opening&&this.preparing?ctx.createGain():null
    gain?.connect(this.out)
    src.buffer=b;src.connect(gain||this.out);this.sources.add(src)
    finished=new Promise(resolve=>src.onended=()=>{this.sources.delete(src);src.disconnect();gain?.disconnect();resolve()})
    const at=Math.max(ctx.currentTime+.012,next)
    next=at+b.duration
    scheduled.push({plain,opening,end:next})
    const latency=elapsed(start)+Math.round((at-ctx.currentTime)*1000)
    metrics.audio??=latency
    if(!opening)metrics.body??=latency
    const envelope=gain?{}:null
    if(this.preparing){
     if(opening)this.preparing.cue={src,gain,at,end:next,envelope}
     else this.preparing.bodyAt??=at
    }
    src.start(at)
    this.emit('clip',{pcm:clip,at,source:src,envelope})
    this.emit('play',{plain,opening,latency})
   })
   chain.catch(()=>{})
  }
  try{
   const clock=/^(?:今|いま)(?:は)?(?:何時|なんじ)(?:ですか|でした|なの|かな)?[？?。]*$/.test(q)
   const voice=this.human&&tail!==undefined&&!notice
   if(voice)this.voiceTurns++
   const last=this.memory.recent.at(-1)
   const rewrite=!notice&&!resume&&restatement(q,last?.notice?.trim()||last?.a,this.card.openers)
   const cooldown=voice?(this.voiceTurns-this.lastCheck<=2||now()<this.repairUntil):this.repair
   const uncertain=voice&&q.length>=4&&(confidence<.58||weakest<.28)
   let label
   if(voice&&!rewrite&&this.jobs&&!clock&&!uncertain&&!masked&&!clearSpeech(q,confidence,overlap)){
    const candidate=preview
    label=await candidate?.promise
    if(candidate&&candidate===this.preview)this.preview=null
    if(!live())return
    label??=await classify(this.engine,q,controller.signal,true)
    if(!live())return
    preview={q,promise:Promise.resolve(label||'雑談')}
   }
   const plan=notice?{action:'SPEAK'}:decide({phase:'reply',q,clock,confidence,weakest,overlap,label,repair:cooldown,reaction:this.reaction})
   if(plan.action==='LISTEN'){
    this.busy=false;this.emit('empty');this.jobs?.drain();return
   }
   const doubtful=uncertain||(voice&&semantic(q,confidence,weakest,overlap,label)==='REPAIR')
   if(notice&&!idea){answer=q;this.emit('text',answer);enqueue(answer)}else if(clock||plan.action==='REPAIR'){
    this.repair=!clock
    if(voice&&this.repair){this.lastCheck=this.voiceTurns;this.repairUntil=now()+30000}
    const d=new Date()
    answer=clock?'今は'+d.getHours()+'時'+d.getMinutes()+'分だよ。':this.card.clarify
    this.emit('text',answer);enqueue(answer)
   }else{
    this.repair=false
    const hint=idea||rewrite||doubtful||masked?'':this.jobs?.hint(q)||''
    if(voice&&!rewrite&&!silent&&!this.active&&!doubtful&&!overlap&&!this.group){
     if(this.nod&&now()-this.nod.at<1700){
      prefix=this.nod.line.replace(/[、。]+$/,'')+'、'
     }else if(plan.filler&&this.card.openers?.length&&now()-this.lastLead>15000){
      prefix=lead=this.card.openers[this.leadIndex++%this.card.openers.length]
      this.lastLead=now()
      enqueue(lead,true);this.emit('text',lead)
     }
    }
    let action=!idea&&this.jobs&&!rewrite&&!doubtful&&!masked?await routeClock(this.engine,q,controller.signal,preview):null
    if(!live())return
    if(this.jobs)metrics.decision=elapsed(start)
    const lastJob=this.jobs?.list?.at(-1)
    let thought
    if(action?.[0]==='結果'&&lastJob?.kind==='比較'&&lastJob.state==='done'){
     thought=this.jobs.takeIdea(lastJob)||lastJob
     action=null
    }else if(!action&&!notice&&!rewrite&&!doubtful&&!masked&&!resume){
     thought=this.jobs?.takeIdea?.()
     if(thought&&!await stillNeeded(this.engine,thought,q,controller.signal)){
      if(!live())return
      this.emit('ideaSkipped',thought.id);thought=null
     }
    }
    if(idea&&!await stillNeeded(this.engine,idea,last?.q,controller.signal)){
     if(!live())return
     this.preparing=null;this.busy=false;this.emit('ideaSkipped',idea.id);this.emit('empty');return
    }
    if(!live())return
    let afterShort=false
    const stream=s=>{
     metrics.first??=elapsed(start)
     for(const ch of s){
      if(answer.length>100)return false
      if(!part&&breathBefore(buf,ch)){enqueue(buf);buf=''}
      answer+=ch;buf+=ch
      if(/[。！？!?]/.test(ch))sentences++
      if(phraseEnd(buf,!part,afterShort)){
       afterShort=buf.length<=8&&/[。！？!?、]/.test(ch)
       enqueue(buf);buf=''
       if(/[。！？!?]/.test(ch)&&(rewrite||idea||sentences>=2||answer.length>=26)){
        this.emit('text',lead+answer)
        return false
       }
      }
     }
     this.emit('text',lead+answer)
    }
    const input=doubtful||masked?'（聞き違いの可能性。確かな部分だけで話を続ける）'+heard:q
    if(!action){
     const messages=this.messages(idea?'':input)
     if(rewrite&&messages.at(-2)?.role!=='assistant')messages.splice(-1,0,{role:'assistant',content:rewrite})
     if(rewrite)messages.at(-1).content='直前のあなたの台詞を、事実や特徴はそのままに、聞きやすい短い一文に言い換えて。新しい情報は禁止。'
     else if(idea)messages.at(-1).content=ideaPrompt(idea,true)
     else messages.at(-1).content+=hint+(thought?ideaPrompt(thought):'')
     if(prefix)messages.push({role:'assistant',content:prefix})
     await this.engine.generate(messages,this.slot,controller.signal,stream)
    }
    if(!live())return
    if(action){
     this.preparing=null
     metrics.tool=action[0];answer=buf=this.jobs.call(action,q);this.emit('text',lead+answer)
    }
    enqueue(buf)
   }
   await chain
   if(!live())return
   answer=answer.trim()
   if(!answer)throw Error('返答を生成できませんでした')
   if(!silent&&!part)throw Error('読み上げる文字がありません')
   await finished
   if(!live())return
   if(notice)this.memory.delivered(answer)
   if(!this.repair&&!notice&&!resume&&!doubtful){
    if(!rewrite&&!metrics.tool&&!clock&&!masked&&confidence>=.75)this.jobs?.remember(q)
    this.memory.remember(heard,prefix+answer,this.engine.llm,{trust:!metrics.tool&&!masked&&confidence>=.75})
   }
   this.preparing=null
   this.busy=false
   if(!notice&&!clock&&!metrics.tool&&!masked&&!doubtful&&!this.repair&&!resume&&confidence>=.75)this.jobs?.settled()
   this.emit('done',{answer:lead+answer,metrics})
   this.jobs?.drain()
  }catch(e){
   if(live()){this.stop();this.emit('error',String(e))}
  }finally{
   if(live()){this.preparing=null;this.commitInterrupted=null}
   if(preview===this.preview)this.dropPreview()
  }
 }
}
