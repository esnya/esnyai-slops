import {openPrompt} from './prompt.js'
import {Jobs,toolsFor,parseCall} from './functions.js'

const msg=(role,content)=>({role,content})
const overlapSystem='相手があなたの発話中に声を出した。0: 相槌、聞き取り不能なごく短い音。1: 質問、訂正、新しい発言。2: 発話をやめるよう求めた。数字だけ出力。'
const overlapPrior='直前の自分：'
// Fixed, cached contrastive exchanges teach the model which participant
// keeps the floor. None are matched against input or stored in chat history.
const floorContext=[
 msg("user","直前の自分：あの映画の結末はね、\n相手：あ、それ以上は聞きたくない"),
 msg("assistant","2"),
 msg("user","直前の自分：あの映画の結末はね、\n相手：あ、私が聞きたいのは原作の方"),
 msg("assistant","1"),
 msg("user","直前の自分：坂の上にお店ができたよ。\n相手：へえ、そうなんですね"),
 msg("assistant","0"),
 msg("user","直前の自分：坂の上にお店ができたよ。\n相手：へえ、どんなお店"),
 msg("assistant","1"),
 msg("user","直前の自分：青と白を混ぜると、\n相手：一旦止めてください"),
 msg("assistant","2"),
 msg("user","直前の自分：青と白を混ぜると、\n相手：ああ、たしかに"),
 msg("assistant","0"),
]
const instruction='友達と音声で話している。相手に答える短い台詞だけを一、二文。括弧で演技指示や情景描写を書かない。聞き違いもあるので不明な所は断定しない。作業を頼まれたら先に関数を呼び、結果が返る前に実行済みと言わない。結果の数字は算用数字のまま正確に伝える。'
// A spoken exchange is heard once. Keep the current utterance distinct
// from the transcript (especially a preceding stop with no spoken reply).
const spoken='前置きや復唱を省き、答えから話す。聞き返されたら直前に自分が話した答えを言い直す。'
const bytes=new TextEncoder()
const length=s=>bytes.encode(s).length
// The native chat parser is the only owner of structured tool calls.
// If the model emits reserved control syntax as ordinary content, fail closed;
// never interpret the string as an action and never pass it to speech.
const controlMarkers=['<|tool_call>','<tool_call|>','<|"|>','<|channel>','<channel|>','<|turn>','<turn|>','<|tool_response>','<tool_response|>']
export class InvalidSpeechProtocol extends Error{
 constructor(){super('有効な会話応答を生成できませんでした。');this.name='InvalidSpeechProtocol'}
}
export class SpeechContent{
 constructor(tools,emit,fail){
  this.prefixes=(tools||[]).flatMap(t=>[t.function.name+'{','call:'+t.function.name+'{'])
  Object.assign(this,{emit,fail,pending:'',start:true,invalid:false})
 }
 reject(){this.pending='';this.invalid=true;this.fail()}
 push(chunk){
  if(this.invalid||!chunk)return
  this.pending+=chunk
  if(this.start){
   const s=this.pending.trimStart()
   if(this.prefixes.some(p=>s.startsWith(p))){this.reject();return}
   if(!s||this.prefixes.some(p=>p.startsWith(s)))return
   this.start=false
  }
  let stop=this.pending.length
  for(const marker of controlMarkers){const i=this.pending.indexOf(marker);if(i>=0)stop=Math.min(stop,i)}
  if(stop<this.pending.length){
   if(stop)this.emit(this.pending.slice(0,stop))
   this.reject();return
  }
  // Hold only the longest suffix that could be a split native marker.
  let keep=0
  for(const m of controlMarkers)for(let n=1;n<m.length&&n<=this.pending.length;n++)
   if(this.pending.endsWith(m.slice(0,n)))keep=Math.max(keep,n)
  const cut=this.pending.length-keep
  if(cut)this.emit(this.pending.slice(0,cut))
  this.pending=this.pending.slice(cut)
 }
 finish(){
  if(this.invalid)throw new InvalidSpeechProtocol()
  // A truncated reserved delimiter cannot be a valid output.
  if(this.pending.length>=2&&controlMarkers.some(m=>m.startsWith(this.pending)))throw new InvalidSpeechProtocol()
  if(this.pending.trim()&&this.prefixes.includes(this.pending.trim()+'{'))throw new InvalidSpeechProtocol()
  if(this.pending)this.emit(this.pending)
  this.pending=''
 }
}


// Keep complete exchanges, evicting the oldest as a unit. Partial hypotheses
// never edit the durable history. Budget excludes the tools and reply reserve.
export class Dialogue {
 constructor(backend,card,side,tools,emit,notify){
  this.backend=backend
  this.side=side
  this.emit=emit
  this.history=[]
  this.character='あなたは'+card.name+'。'+(card.persona||'')+(card.tone||'')
  this.system=msg('system',this.character+'\n'+instruction)
  this.voiceSystem=msg('system',this.character+'\n'+spoken+instruction)
  this.tools=toolsFor(tools,backend.search)
  this.jobs=new Jobs(emit,notify)
 }
 commit(q,answer,receipt){
  if(!q&&!answer)return
  const entry={q,answer,cost:length(q)+length(answer)+16}
  if(receipt){entry.receipt=receipt;entry.cost+=length(JSON.stringify(receipt))}
  this.history.push(entry)
  let total=0
  for(let i=this.history.length-1;i>=0;i--){
   total+=this.history[i].cost
   if(total>2600&&i<this.history.length-1){this.history.splice(0,i+1);break}
  }
 }
 // One chronological source for chat, speech, prefill and interruption.
 // Receipts are external events, never inferred from generated words.
 turns(pending,scope=this.history){
  const turns=pending?[...scope,pending]:scope
  const out=[]
  for(const {q,answer,receipt} of turns){
   if(q)out.push(msg('user',q))
   if(receipt)out.push(...receipt)
   if(answer)out.push(msg('assistant',answer))
  }
  return out
 }
 voiceMessages(q,interrupted){
  const out=[this.voiceSystem]
  let context=''
  const line=s=>s.replace(/[\r\n\u2028\u2029]+/gu,' ')
  const say=(role,text)=>{if(text)context+=role+'：'+line(text)+'\n'}
  const current=text=>{
   out.push(msg('user',context?'これまでの会話：\n'+context+'今の発言：'+text:text))
   context=''
  }
  for(const {q,answer,receipt} of this.history){
   // Keep the authentic native receipt and its roles intact across turns.
   if(receipt){
    current(q);out.push(...receipt)
    if(answer)out.push(msg('assistant',answer))
   }else{
    say('相手',q);say('自分',answer||'（発話中断）')
   }
  }
  if(interrupted){current(interrupted.q);out.push(msg('assistant',interrupted.line+'（発話中断）'))}
  current(q)
  return out
 }
 messages(q,lead='',interrupted){
  const messages=[this.system]
  const add=(role,content)=>{
   if(!content)return
   if(messages.at(-1).role===role)messages.at(-1).content+='\n'+content
   else messages.push(msg(role,content))
  }
  for(const m of this.turns()){
   if(m.tool_calls||m.role==='tool')messages.push(m)
   else add(m.role,m.content)
  }
  // A cut before the first completed clause has no durable transcript.
  // Reuse the active model prefix with a separate assistant turn, so the
  // original instruction cannot merge into the user's correction.
  if(interrupted){
   add('user',interrupted.q)
   add('assistant',interrupted.line+'（発話中断）')
  }
  if(q)add('user',q)
  else if(messages.at(-1).role!=='user')messages.push(msg('user',''))
  if(lead)add('assistant',lead)
  return messages
 }
 async generate(messages,signal,consume,{slot=this.side,tools,toolChoice='auto',limit=96,grammar,prefill=false,open=false,unit=false,boundary=false,assistantPrefix=''}={}){
  const request={messages,id_slot:slot,cache_prompt:true,max_tokens:limit,temperature:grammar?0:.35,top_p:.9,
   seed:17,repeat_penalty:messages[0]===this.voiceSystem?1:1.08,chat_template_kwargs:{enable_thinking:false},reasoning_format:'none'}
  if(tools?.length)Object.assign(request,{tools,tool_choice:toolChoice})
  if(prefill)Object.assign(request,{max_tokens:0,n_predict:0,add_generation_prompt:false})
  else if(limit===0){request.max_tokens=1;request.n_predict=0}
  if(grammar)request.grammar=grammar
  if(unit)request.voice_unit=true
  if(assistantPrefix&&(!open||prefill||boundary||tools?.length))throw new InvalidSpeechProtocol()
  if(open)request.open_prompt=openPrompt(messages,!prefill||boundary)+assistantPrefix
  const calls=[]
  let text='',reason,timings
  const emit=token=>{text+=token;consume(token)}
  const invalid=this.backend.protocolGuard?new AbortController():null
  const content=invalid?new SpeechContent(tools,emit,()=>invalid.abort(new InvalidSpeechProtocol())):null
  try{
   await this.backend.decode(request,invalid?AbortSignal.any([signal,invalid.signal]):signal,r=>{
    if(signal.aborted||invalid?.signal.aborted)return
    const choice=r.choices?.[0],delta=choice?.delta
    if(r.timings)timings=r.timings
    if(choice?.finish_reason)reason=choice.finish_reason
    if(delta?.tool_calls)calls.push(...delta.tool_calls)
    if(delta?.content&&!calls.length){if(content)content.push(delta.content);else emit(delta.content)}
   },this.side)
  }catch(e){
   signal.throwIfAborted()
   if(content?.invalid)throw new InvalidSpeechProtocol()
   throw e
  }
  signal.throwIfAborted()
  if(content?.invalid)throw new InvalidSpeechProtocol()
  if(!calls.length)content?.finish()
  return {calls,text,reason,timings}
 }
 prime(signal,q='',voice=this.backend.streamTurns){
  // The native endpoint always samples once, even with n_predict=0.
  // Bound the warmup explicitly. No call is dispatched and no text escapes.
  return this.generate(voice?this.voiceMessages(q):this.messages(q),signal,()=>{},{tools:this.tools,limit:this.backend.staticCache?1:0})
 }
 floorMessages(evidence){
  const messages=[msg('system',overlapSystem)]
  // When there is a real job to act on, keep the original action policy.
  if(this.backend.streamTurns&&!this.jobs.active.size)messages.push(...floorContext)
  return [...messages,msg('user',overlapPrior+evidence)]
 }
 async primeOverlap(signal,spoken){
  const context=spoken===undefined?'':spoken+'\n相手：'
  const r=await this.generate(this.floorMessages(context),signal,()=>{},{slot:2,limit:0,prefill:true})
  if(r.text||r.calls.length||spoken!==undefined&&r.timings?.predicted_n!==0)throw Error('uncertified overlap prefill')
  return r.timings
 }
 async prefillStable(q,signal){
  const result=await this.generate(this.backend.streamTurns?this.voiceMessages(q):this.messages(q),signal,()=>{},{tools:this.tools,limit:0,prefill:true})
  if(result.text||result.calls.length||result.timings?.predicted_n!==0)throw Error('uncertified partial prefill')
  return result.timings
 }
 async overlap(q,signal,spoken){
  const last=spoken??this.history.at(-1)?.answer??''
  const m=this.floorMessages(last+'\n相手：'+q)
  const action=text=>text==='0'?'LISTEN':text==='2'?'YIELD':'SPEAK'
  // One constrained digit is the complete semantic decision. Do not put
  // trailing backend statistics/slot cleanup on the conversational path.
  let accept
  const first=new Promise(resolve=>accept=resolve)
  const drain=this.generate(m,signal,token=>{
   if(/^[0-2]$/.test(token))accept(action(token))
  },{slot:2,limit:1,grammar:'root ::= [0-2]'}).then(r=>action(r.text))
  const result=await Promise.race([drain,first])
  signal.throwIfAborted()
  return result
 }
 async background(name,data,signal){
  if(name==='search')return JSON.stringify(await this.backend.search(data.query,signal)).slice(0,620)
  const m=[msg('system','会話中に依頼された検討。要点と理由を短くまとめる。'),msg('user',data.question)]
  return (await this.generate(m,signal,()=>{},{slot:3,limit:128})).text
 }
 // A sealed ASR segment can reach us before VAP releases the floor.
 // Only the first model request runs here. No UI, speech or tool dispatch.
 draft(q,controller,query=q){
  const pending=[]
  let sink=t=>pending.push(t)
  const run=this.generate(this.voiceMessages(query),controller.signal,t=>sink(t),{tools:this.tools})
  run.catch(()=>{}) // an abandoned draft can reject before adoption
  return {q,controller,adopt(signal,consume){
   const cancel=()=>controller.abort()
   signal.addEventListener('abort',cancel,{once:true})
   sink=consume
   for(const t of pending)consume(t)
   pending.length=0
   return run.finally(()=>signal.removeEventListener('abort',cancel))
  }}
 }
 async reply(q,lead,signal,consume,{allow=true,draft,interrupted,onReceipt,voice=false}={}){
  const messages=voice?this.voiceMessages(q,interrupted):this.messages(q,lead,interrupted)
  // Keep the cached prompt stable across ASR revisions. Permission is
  // checked at the only dispatch point, before any side effect.
  const tools=this.tools
  const {calls,text,reason}=await (draft?draft.adopt(signal,consume):this.generate(messages,signal,consume,{tools}))
  if(!calls.length)return
  if(!allow&&text)return
  let parsed,result
  try{
   if(!allow)throw Error('未確定の依頼')
   if(reason==='length')throw Error('引数が途中で切れました')
   parsed=parseCall(calls,tools)
   signal.throwIfAborted()
   result=this.jobs.execute(parsed,(...args)=>this.background(...args))
   this.emit('tool',{kind:parsed.name,arg:parsed.data})
  }catch(error){
   signal.throwIfAborted()
   this.emit('rejected',String(error))
  }
  if(lead)messages.pop()
  if(!parsed){
   messages.at(-1).content+='\n（実行できなかった。必要な点だけ聞き返す）'
  }else{
   messages.push({...msg('assistant',lead+text),tool_calls:[parsed.call]},
    {...msg('tool',result??'引数が無効。処理は実行されなかった'),tool_call_id:parsed.call.id,name:parsed.name})
  }
  // Preserve the native tool id, arguments and result. A spoken claim
  // must never stand in for a job receipt on the following turn.
  if(this.backend.streamTurns&&result&&['timer','cancel_timer'].includes(parsed?.name)){
   onReceipt?.([{...messages.at(-2),content:''},messages.at(-1)])
   // The local job already returns a short Japanese sentence. Speak its
   // actual status without decoding a second paraphrase of the receipt.
   if(voice){consume(result+'。');return}
  }
  if(parsed?.name==='calculate'&&result){
   // The character may finish the sentence, but cannot reformat the value.
   messages.push(msg('assistant',result))
   consume(result)
  }
  // Preserve the template's tool definitions for KV reuse. The result
  // turn is speech only. There is no second dispatch.
  const keepTools=this.backend.streamTurns&&['timer','cancel_timer'].includes(parsed?.name)
  await this.generate(messages,signal,consume,keepTools?{tools,toolChoice:'none'}:{})
 }
 close(){this.jobs.close()}
}
