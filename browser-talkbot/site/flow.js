import {Dialogue,InvalidSpeechProtocol} from './dialogue.js'
import {parseCall} from './functions.js'

// Closed output alphabet for one turn. Only the spoken branches have an
// incremental speech sink. The call branch has no access to that sink.
const speech=String.raw`"「" [^「」<\\\r\n。！？!?]+ [。！？!?]? "」"`
// The first Japanese token itself can start the voice. A lower-case
// ASCII call name remains disjoint until the record has been validated.
const plain=String.raw`[ぁ-ヿ一-龥々Ａ-ＺA-Z0-9０-９] [^「」<\\\r\n。！？!?]* ([。！？!?] [^「」<\\\r\n。！？!?]+)? [。！？!?]?`
const reading=String.raw`[ぁ-ヿ一-龥々Ａ-ＺA-Z0-9０-９] [^「」<\\\r\n]*`
const tools={
 timer:'"timer(" [1-9] [0-9]* ")"',
 cancel_timer:'"cancel_timer()"',
 clock:'"clock()"',
 calculate:'"calculate(" [0-9+*/(). -]+ ")"',
 reflect:String.raw`"reflect(" [^()\r\n]+ ")"`,
 search:String.raw`"search(" [^()\r\n]+ ")"`
}
const msg=(role,content)=>({role,content})
// A single cached transcript uses the same speaker boundaries as live
// playback. The last assistant in each example owns the control token.
const floorInstruction='相手があなたの発話中に声を出した。0: 相槌、聞き取り不能なごく短い音。1: 質問、訂正、新しい発言。2: 発話をやめるよう求めた。最初に数字を出力。1なら続けて具体的な答え。'
const interruptions=[
 ["また今度、絵の話を聞かせて。", "作品のことなら、", "へえ、そうなんですね", "0"],
 ["来週の展示会に行きたいな。", "展示の見どころは、", "あ、それ以上は聞きたくない", "2"],
 ["展示会について知りたい。", "展示の見どころは、", "いくらかかるの？", "1どの展示会か教えて。"],
 ["出発は夕方だよ。", "準備するものは、", "いつ出るんだっけ", "1夕方だよ。"],
 ["これを説明して。", "青と白を混ぜると、", "一旦止めてください", "2"],
 ["絵のこと聞かせて。", "青と白を混ぜると、", "ああ、たしかに", "0"]
].flatMap(row=>row.map((content,i)=>msg(i%2?'assistant':'user',content)))
export class Flow extends Dialogue {
 constructor(backend,card,...rest){
  super(backend,card,...rest)
  this.filler=card.filler
  this.role=this.character+
   '声での会話。最新の発言を優先し、言い直しは最後の意図に従う。相手が知りたい具体的な答えから話し始めて、自然な一文で伝える。前置きや復唱は省く。聞き返されたら前の答えを言い直す。情報が足りなければ確認する。'+
   (this.tools.length===1&&this.tools[0].function.name==='clock'? '現在時刻を聞かれたらclock()を呼ぶ。結果は自動で読み上げる。':
   '操作の依頼は台詞を言わずに関数を呼ぶ。結果は自動で読み上げる。タイマーを開始するにはtimer(秒数)、取り消すにはcancel_timer()。計算はcalculate(式)、時刻はclock()、熟考はreflect(問い)。'+
   (backend.search?'検索はsearch(問い)。':''))
 }
 // Each offered operation has one schema, including its availability.
 // Never offer a second start while the single timer is running.
 available(){
  return this.tools.filter(({function:{name}})=>tools[name]&&
    !(name==='timer'&&this.jobs.active.has('timer')))
 }
 voiceMessages(q){
  return [this.voiceSystem,...this.turns(),msg('user',q)]
 }
 context(q,playing){
  const overlap=playing!==undefined
  const pending=typeof playing==='object'?playing:undefined
  let messages
  if(overlap){
   messages=[msg('system',floorInstruction+this.role+'最後の発話だけを判定。不明な事実を補わない。')]
   if(!this.jobs.active.size)messages.push(...interruptions)
  }else messages=[msg('system',this.role+
   '最初の一息で結論を言う。提案なら名前から、手順なら動作から。相手が撤回した条件は使わない。例「運動するなら？」→「水泳かな、膝に優しいよ。」')]
  // A pause within one recognized utterance is punctuation, not a new chat turn.
  // When listening for overlap, keep the live exchange and the
  // immediately preceding pair. Do not replay a chain of old commands
  // into the floor decision. The full conversation is retained.
  const scope=overlap?this.history.slice(-1):this.history
  for(const m of this.turns(pending,scope)){
   if(m.tool_calls){
    const f=m.tool_calls[0].function
    messages.push({...m,tool_calls:[{function:{name:f.name,arguments:JSON.parse(f.arguments)}}]})
   }else if(m.role==='tool'){
    messages.at(-1).tool_responses=[{name:m.name,response:m.content}]
   }else if(messages.at(-1).tool_responses)messages.at(-1).content=m.content
   else messages.push(m)
  }
  if(overlap){
   // The other voice started while the assistant owned the floor. If
   // no clause has played through, preserve its role without inventing
   // words. The empty boundary is not persisted as a reply.
   if(messages.at(-1).role==='user')messages.push(msg('assistant',''))
   messages.push(msg('user',q))
  }
  else messages.push(msg('user',q))
  return messages
 }
 prime(signal,q='',voice=this.backend.streamTurns){
  if(this.backend.staticCache===false)return
  if(!voice)return super.prime(signal,q,voice)
  return this.warm(q,signal)
 }
 async warm(q,signal,playing,boundary=false){
  const slot=playing===undefined?this.side:2
  const r=await this.generate(this.context(q,playing),signal,()=>{},{slot,limit:0,prefill:true,open:true,boundary})
  if(r.text||r.calls.length||r.timings?.predicted_n!==0)throw Error('invalid prefill')
  return r.timings
 }
 prefillStable(q,signal){return this.warm(q,signal)}
 primeOverlap(signal,line=''){return this.warm('',signal,line)}
 // A sealed draft is disposable until input.js transfers the floor.
 // The first symbol chooses the owner of playback, including on overlap.
 draft(q,controller,query=q,playing,allow=true,read=false){
  const overlap=playing!==undefined
  const alternatives=[read?reading:plain,speech,...(allow?this.available().map(t=>tools[t.function.name]):[])]
  const payload=alternatives.join(' | ')
  const grammar='root ::= '+(overlap?'"0" | "2" | "1" ('+payload+')':payload)
  let first,mode,header=overlap,buffer=''
  const ready=new Promise(resolve=>first=resolve)
  let stage
  let send=t=>{buffer+=t;stage?.(t)}
  const run=this.generate(this.context(query,playing),controller.signal,t=>{
   if(header){
    header=false
    first(t[0]==='0'?'LISTEN':t[0]==='2'?'YIELD':'SPEAK')
    if(t[0]!=='1'){mode=t[0];return}
    t=t.slice(1)
    if(!t)return
   }
   if(!mode){
    mode=t[0]==='「'?'「':/^[a-z]/u.test(t)?'call':'plain'
    if(mode!=='plain')t=t.slice(1)
   }
   if(mode==='plain')send(t)
   if(mode==='「'&&t)send(t.endsWith('」')?t.slice(0,-1):t)
  },{grammar,open:true,slot:overlap?2:this.side,unit:!read}).then(r=>{
   if(!mode||r.calls.length)throw new InvalidSpeechProtocol()
   if(overlap)r.text=r.text.slice(1)
   return r
  })
  run.catch(()=>{})
  const floor=overlap?Promise.race([ready,run.then(()=>ready)]):undefined
  floor?.catch(()=>{})
  return {q,query,allow,floor,controller,run,
   stage(fn){stage=fn;if(buffer)stage(buffer)},
   async adopt(signal,consume){
   const abort=()=>controller.abort()
   signal.addEventListener('abort',abort,{once:true})
   try{
    if(buffer===null)throw new InvalidSpeechProtocol()
    controller.signal.throwIfAborted()
    signal.throwIfAborted()
    send=consume
    const pending=buffer
    buffer=null
    if(pending)send(pending,!!stage)
    stage=null
    return await run
   }finally{signal.removeEventListener('abort',abort)}
  }}
 }
 overlapDraft(...args){return this.draft(...args)}
 // An already audible, selected interjection is part of this assistant
 // message, not a prior user instruction or another TTS unit. Caller must
 // own the floor and have selected the speech-only branch before playback.
 // No current live policy calls this opt-in research continuation yet.
 async continueSpoken(q,heard,signal,consume){
  if(!heard||heard!==this.filler)throw new InvalidSpeechProtocol()
  const r=await this.generate(this.context(q),signal,consume,{open:true,slot:this.side,grammar:'root ::= '+plain,assistantPrefix:heard,unit:true})
  if(r.calls.length)throw new InvalidSpeechProtocol()
  return r
 }
 async reply(q,lead,signal,consume,opts={}){
  if(!(opts.microphone||opts.voice)||opts.interrupted&&!opts.draft)return super.reply(q,lead,signal,consume,opts)
  const tx=opts.draft??this.draft(q,new AbortController(),q,undefined,opts.allow,!opts.microphone)
  const {text,reason}=await tx.adopt(signal,consume)
  signal.throwIfAborted()
  if(!/^[a-z]/u.test(text))return
  // Only a complete, single constrained record can reach Jobs. No
  // recognition of actions in spoken text and no second model request.
  let parsed,result
  try{
   const record=/^([a-z_]+)\(([^\r\n]*)\)$/u.exec(text)
   if(!opts.allow||!record||reason==='length')throw new InvalidSpeechProtocol()
   const [,name,value]=record
   const param=this.tools.find(t=>t.function.name===name)?.function.parameters.required[0]
   const data=param?{[param]:name==='timer'?Number(value):value}:{}
   if(!tools[name]||(!param&&value)||(name==='timer'&&!/^[1-9][0-9]*$/.test(value)))throw new InvalidSpeechProtocol()
   const call={id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(data)}}
   parsed=parseCall([call],this.available())
   result=this.jobs.execute(parsed,(...args)=>this.background(...args))
  }catch(e){
   this.emit('rejected',String(e))
   consume('実行できなかった。')
   return
  }
  this.emit('tool',{kind:parsed.name,arg:parsed.data})
  opts.onReceipt?.([{...msg('assistant',''),tool_calls:[parsed.call]},
   {...msg('tool',result),tool_call_id:parsed.call.id,name:parsed.name}])
  consume(result+'。')
 }
}
