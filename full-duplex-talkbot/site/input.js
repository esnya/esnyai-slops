// The audio clock is shared by the two runtimes. Each recognizer response
// matches exactly one feed or end, even when Vosk itself ends a segment.
export class Recognition {
 constructor(api,partial,final,fail){
  this.pending=[];this.inflight=null;this.batch=api.asr==='moonshine'?2:batch
  this.rec=api.listen(result=>{
   if(!this.rec||!this.inflight)return
   const {turn,end,seal}=this.inflight;this.inflight=null
   this.nextWindowSamples=result.nextWindowSamples
   if(turn.released){this.flush();return}
   if(result.text)turn.parts.push(result.text.replaceAll(' ',''))
   if(result.result)turn.words.push(...result.result)
   if(end){
    turn.finalStable=(turn.finalStable||0)+(result.stableTokenIds?.length||0)
    if(seal)seal.ready();else final(turn)
   }else{
    const fixed=turn.parts.join('')
    const text=fixed+(result.partial||'').replaceAll(' ','')
    const confirmed=result.confirmed?fixed+result.confirmed.replaceAll(' ',''):result.text?fixed:''
    partial(turn,text,(turn.finalStable||0)+(result.stableTokenIds?.length||0),confirmed)
   }
   this.flush()
  },fail)
 }
 push(turn,frames){
  const last=this.pending.at(-1)
  if(last&&!last.end&&last.turn===turn)last.frames.push(...frames)
  else this.pending.push({turn,frames:[...frames]})
  this.flush()
 }
 flush(){
  if(this.inflight||!this.pending.length||!this.rec)return
  // The audio capture stays at 20 ms. Batch recognizer IPC at the same 80 ms
  // cadence as VAP; a queued end immediately flushes the final remainder.
  const next=this.pending[0]
  if(!next.end&&next.frames.length<this.batch&&this.pending.length===1)return
  const req=this.inflight=this.pending.shift()
  if(req.end){if(req.reset)this.rec.reset();else this.rec.end();return}
  // A slow recognizer must not turn a long accumulated utterance into an
  // oversized WebSocket frame. Feed at most one second; preserve order and
  // keep the final marker behind every remaining PCM frame.
  const frames=req.frames.splice(0,50)
  if(req.frames.length)this.pending.unshift(req)
  const pcm=frames.length===1?frames[0]:new Float32Array(frames.length*320)
  if(frames.length>1)frames.forEach((f,i)=>pcm.set(f,i*320))
  req.encoderDue=Number.isFinite(this.nextWindowSamples)&&this.nextWindowSamples>0&&pcm.length>=this.nextWindowSamples
  this.rec.feed(pcm)
 }
 finish(turn,seal){this.pending.push({turn,end:true,seal});this.flush()}
 // Response initiation owns the available text. Obsolete queued PCM must not compete with reply generation.
 // The in-flight request completes normally, then reset the recognizer before the next turn.
 release(turn){
  turn.released=true
  this.pending=this.pending.filter(req=>req.turn!==turn)
  if(!(this.inflight?.turn===turn&&this.inflight.end))this.pending.push({turn,end:true,reset:true})
  this.flush()
 }
 close(){this.rec.close();this.rec=null;this.pending=[];this.inflight=null}
}

// The VAP projection sets the silence interval. Never infer Japanese syntax
// from hand-written spelling lists or replace the words returned by ASR.
// End quickly only when both predicted intervals transfer the turn.
// An ambiguous or stale prediction is not evidence that a pause ends speech.
const earliest=12,batch=4
export function endpointFrames(p){return p&&p[1]>.85&&p[3]>.85 ? earliest : 24}
// ASR supplies sealed segments plus a revisable suffix. Keep the words
// and the observed pause between segments in the model's input. The UI,
// confidence calculation and the floor decision still see the raw transcript.
export function voiceQuery(turn,q){
 const parts=turn?.parts
 if(!parts?.length)return q
 const fixed=parts.join('')
 if(!q.startsWith(fixed))return q
 return [...parts,q.slice(fixed.length)].filter(Boolean).reduce((s,p)=>
  s&&!/[、。！？?!,]$/u.test(s)&&!/^([、。！？?!,]|[0-9０-９])/u.test(p)?s+'、'+p:s+p,'')
}
export function decide(turn){
 const q=turn.parts.join(''), words=turn.words
 const confidence=words.length&&!turn.unscored?words.reduce((n,w)=>n+w.conf,0)/words.length:null
 return {action:q?'SPEAK':'LISTEN',q,confidence,unclear:confidence!==null&&confidence<.58,overlap:turn.overlap}
}

// A decoder may repair its suffix or replace a whole hypothesis. Repeated
// delivery of the same hypothesis is not a fresh vote. This is a KV hint,
// never authorization to speak, dispatch a tool, or write durable history.
export function cacheablePrefix(before,text,confirmed=''){
 if(confirmed&&text.startsWith(confirmed))return confirmed
 if(!before||before===text)return ''
 let i=0
 while(i<text.length&&text[i]===before[i])i++
 if(i&&i<text.length&&/[\uD800-\uDBFF]/.test(text[i-1]))i--
 return text.slice(0,i)
}
export function listen(bot,input,projection,peer){
 const error=e=>bot.emit('error',String(e))
 const vap=peer?peer.mirror(error):projection.open(error)
 // getUserMedia uses the browser's built-in AEC. Pair input is already direct.
 const capture=new AudioWorkletNode(bot.ctx,'capture',{numberOfInputs:2,outputChannelCount:[1]})
 const pre=[]
 let active,held,voiced=0,quiet=0,closed=false,generation=0
 const time=()=>bot.ctx.currentTime*1000
 const streaming=bot.api.streamTurns&&!bot.paired&&!bot.group
 const spoken=()=>bot.dialogue.context?bot.snapshot():bot.current?.hold?.spoken??bot.current?.queue.filter(e=>e.at<=bot.ctx.currentTime).at(-1)?.line
 function discard(turn){
  if(turn?.preview?.adopt&&!bot.dialogue.warm)turn.prefilled=turn.preview.q
  turn?.preview?.controller.abort()
  if(turn)turn.preview=null
 }
 async function deliver(){
  if(closed||!held||active||voiced||held.decision)return
  const turn=held,plan=decide(turn)
  let releaseSpeech
  try{
  // In addressed-only mode, an unaddressed utterance is not a request to
  // this actor. Resolve that existing deterministic rule before semantics.
  const addressed=!bot.group||[bot.card.name,...bot.card.calls||[]].some(n=>plan.q.includes(n))
  if(!addressed)plan.action='LISTEN'
  const cached=turn.preview
  if(cached&&(cached.q!==plan.q||cached.query!==undefined&&(cached.query!==voiceQuery(turn,plan.q)||cached.allow===plan.unclear)||!addressed||!!cached.floor!==!!(turn.overlap&&bot.busy)))discard(turn)
  if(turn.overlap&&(bot.busy||turn.atOverlap)&&plan.q&&addressed){
   // Interpret short/ambiguous overlapping speech with the existing LLM,
   // not a hardcoded phrase list. A resumed input cancels the hypothesis.
   const controller=turn.decision=turn.preview?.controller??new AbortController()
   releaseSpeech=bot.deferSpeech?.(controller.signal)
   if(streaming&&!turn.preview&&bot.dialogue.overlapDraft)
    turn.preview=bot.dialogue.overlapDraft(plan.q,controller,voiceQuery(turn,plan.q),spoken()??(bot.dialogue.context?'':turn.atOverlap??''),!plan.unclear)
   try{plan.action=await (turn.preview?.floor??bot.dialogue.overlap(plan.q,controller.signal,spoken()??turn.atOverlap))}
   catch(e){
    if(controller.signal.aborted||closed||held!==turn)return
    // Classification is optional; keep the recognized input and use the
    // ordinary reply path instead of losing the entire dialogue.
    turn.preview=null
    bot.emit('warning',String(e))
   }
   if(controller.signal.aborted||closed||held!==turn)return
   if(voiced){turn.decision=null;return}
  }
  held=null
  bot.emit('decision',plan)
  // One owner per outcome: LISTEN resumes held playback, YIELD stops it,
  // SPEAK goes through writeText which alone supersedes the current reply.
  if(plan.action==='LISTEN'&&turn.held)bot.settle(turn.held,true)
  if(plan.action==='YIELD')bot.stop(plan.q)
  if(plan.action==='SPEAK'){
   plan.tail=Math.round(time()-turn.last)
   bot.emit('heard',plan)
   const draft=turn.preview?.adopt?turn.preview:undefined
   turn.preview=null
   bot.writeText(plan.q,{...plan,turn,draft,silent:bot.muted()})
  }else bot.emit('empty')
  bot.drain()
  }finally{releaseSpeech?.()}
 }
 function join(prior,next){
  discard(prior);prior.decision?.abort()
  if(prior.held)next.held=prior.held
  if(prior.atOverlap){next.atOverlap=prior.atOverlap;next.overlap=true}
  next.spoken+=prior.spoken
  next.parts.unshift(...prior.parts)
  next.words.unshift(...prior.words)
  next.unscored ||= prior.unscored
  next.finalStable=(next.finalStable||0)+(prior.finalStable||0)
  next.prefilled ||= prior.prefilled
  // A joined prefix must include the previous finalized segment, never
  // rewrite an earlier snapshot as if it had always contained that segment.
  next.prefixSnapshot=null
  bot.emit('joined')
  if(streaming&&!next.overlap&&!next.prefilled&&next.parts.length)
   bot.cachePrefix(next,next.parts.join(''),undefined,'segment')
 }
 const rec=new Recognition(bot.api,(turn,q,stable,confirmed)=>{
  if(turn!==active)return
  if(streaming&&q&&q!==turn.partial&&!turn.preview&&(!turn.overlap||turn.held)){
   // Pure KV edits can be undone. Never sample a classifier on a partial.
   const prefix=bot.api.asr==='moonshine'&&bot.dialogue.warm?q:cacheablePrefix(turn.partial,q,confirmed)
   if(prefix&&(bot.dialogue.warm||!turn.prefilled)){
    // Reuse a scheduled KV edit in the acoustic pause. Include the latest
    // suffix and reply boundary, without a new request or a sampled token.
    // Response initiation still owns its own snapshot if the next partial repairs the tail.
    const boundary=quiet>=earliest&&!turn.overlap&&bot.api.staticCache
    bot.cachePrefix(turn,boundary?q:prefix,stable,boundary?'boundary':confirmed===q?'confirmed':'revision')
   }
  }
  if(turn.partial===q)return
  if(streaming&&turn.overlap&&bot.busy&&!turn.held&&q!==turn.parts.join(''))
   turn.held=bot.hold()
  turn.partial=q
  bot.emit('partial',q)

 },()=>{},error)
 function go(turn){
  // Snapshot only completed streaming results at response initiation. A later ASR end,
  // correction or drain response cannot amend this logical conversation turn.
  const fixed=turn.parts.join('')
  const q=turn.partial&&turn.partial.startsWith(fixed)?turn.partial:fixed
  const suffix=q.slice(fixed.length)
  if(suffix){turn.parts.push(suffix);turn.unscored=true}
  bot.emit('asrSnapshot',{q,pending:rec.inflight?.turn===turn||rec.pending.some(x=>x.turn===turn)})
  bot.emit('partial','')
  if(held)join(held,turn)
  held=turn
  // No ASR response or reset acknowledgement on the speaking path.
  void deliver()
  rec.release(turn)
 }
 const accept=(mic,ref)=>{
  const p=vap.push(mic,ref)
  let power=0
  for(const x of mic)power+=x*x
  const sound=power>mic.length*.012**2
  if(sound){voiced++;quiet=0}
  else{voiced=0;quiet++}
  if(!active){
   pre.push(mic.slice())
   if(pre.length>15)pre.shift()
   if(held&&!sound)void deliver()
   if(voiced<4)return
   // An addressed-only listener cannot cancel a pending reply on unrecognized bystander onset.
   const prior=bot.group?null:bot.resumeInput()
   bot.prime()
   active={generation,parts:[],words:[],overlap:!!bot.replyStarted,spoken:voiced,last:time(),partial:''}
   if(streaming&&active.overlap)active.atOverlap=spoken()
   if(prior)join(prior,active)
   if(held){join(held,active);held=null}
   bot.emit('onset')
   if(streaming&&(bot.api.asr==='vosk'||bot.dialogue.warm)&&!active.overlap&&!active.parts.length){
    if(bot.dialogue.history?.length)bot.cachePrefix(active,'',undefined,'history')
   }
   rec.push(active,pre)
   pre.length=0
   return
  }
  // Keep the streaming recognizer alive until the turn detector signals the end of speech.
  const t=active
  // A gap in an attached PCM producer is not a pause in its voice.
  if(bot.sourceState?.()==='starved')quiet=0
  rec.push(t,[mic])
  if(sound){
   active.last=time()
   active.overlap ||= !!bot.replyStarted
   const n=++active.spoken
   if(active.overlap&&bot.busy&&!bot.group&&!active.held&&
      (p?p[0]>.5&&(n>=15||streaming&&p[2]>.5):n>=30))active.held=bot.hold()
  }
  if(streaming&&bot.api.asr==='vosk'&&!sound){
   pre.push(mic.slice())
   if(pre.length>15)pre.shift()
  }else if(sound)pre.length=0
  // Keep receiving ASR frames in an underrun. Real pauses inside
  // scheduled audio still have the ordinary VAP path, as do holds.
  if(quiet>=endpointFrames(p)){
   bot.emit('endpoint')
   const turn=active
   active=null
   go(turn)
  }
 }
 capture.port.onmessage=({data})=>accept(...data)
 input.connect(capture,0,0);bot.out.connect(capture,0,1);capture.connect(bot.ctx.destination)
 return {vap,get active(){return !!active},get waiting(){return !!held},
  // An explicit text input supersedes older microphone hypotheses, not
  // the recognizer or any new samples. Finish the previous PCM segment in
  // order, and reset the former recognizer stream without using its delayed result.
  supersede(){
   generation++
   discard(held);discard(active);held?.decision?.abort();held=null
   pre.length=0;voiced=quiet=0
   if(active){
    const turn=active;active=null
    rec.release(turn)
   }
   bot.emit('partial','')
  },
  close(){
   closed=true;discard(active);discard(held);held?.decision?.abort()
   if(bot.current?.hold)bot.settle(bot.current,true)
   capture.port.onmessage=null
   input.disconnect(capture);bot.out.disconnect(capture);capture.disconnect()
   vap.close();rec.close()
  }}
}
