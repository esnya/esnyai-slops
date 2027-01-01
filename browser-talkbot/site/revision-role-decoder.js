// Dedicated one-character two-role revision context. No ordinary server
// requests can share this context; it is an experimental candidate.
export function createRoleActor(){
 const queues=[[],[]];let running=false,reservations=0;
 async function pump(){
  if(running)return;
  running=true;
  try{
   while(queues[1].length||(!reservations&&queues[0].length)){
    const t=(queues[1].length?queues[1]:queues[0]).shift();
    try{t.resolve(await t.fn())}catch(e){t.reject(e)}
   }
  }finally{running=false}
 }
 return {
  submit(role,fn){if(role!==0&&role!==1)throw Error('invalid role');return new Promise((resolve,reject)=>{queues[role].push({fn,resolve,reject});void pump()})},
  reserveFloor(){reservations++;let held=true;return()=>{if(held){held=false;reservations--;void pump()}}},
  get reservations(){return reservations}
 }
}
export function createRevisionRoleDecoder(engine,{threads,activeInput,urgentFloor,priority=true,epoch=()=>performance.timeOrigin+performance.now(),record=()=>{},mark=()=>{}}){
 if(typeof engine.revision!=='function')throw Error('dedicated revision WASM required')
 const actor=createRoleActor(),owners=[Promise.resolve(),Promise.resolve()];let activeThreads=threads,budget=threads,lastPrefill=null,lastStep=null,prefillPerToken=null
 async function reset(){
  await Promise.all(owners);await engine.revision({op:'reset',seq:0});await engine.revision({op:'reset',seq:1});
  await engine.revision({op:'threads',count:threads,seq:0});activeThreads=threads
 }
 async function decode(body,signal,onData){
  if(body.id_slot!==0&&body.id_slot!==2)throw Error('unsupported revision role (voice0 / floor2 only)')
  if(typeof body.open_prompt!=='string')throw Error('unsupported non-voice protocol in dedicated revision mode')
  const seq=body.id_slot===2?1:0
  const j={prompt:body.open_prompt,state:!!activeInput(),start:epoch(),slot:body.id_slot,max:body.max_tokens,kind:body.max_tokens===0?'prefill':'decode',ops:[],text:''}
  record(j)
  const abort=()=>{if(!j.end)j.cancel=epoch()};signal?.addEventListener('abort',abort,{once:true})
  let reserved=priority&&seq===1&&body.max_tokens>0&&!!urgentFloor(),releaseReservation=reserved?actor.reserveFloor():()=>{}
  if(reserved)mark('floor-reserve',{slot:body.id_slot})
  function releaseUrgency(){if(reserved){reserved=false;releaseReservation();mark('floor-release',{slot:body.id_slot})}}
  let firstOutput=true
  const data=r=>{
   const text=r.choices?.[0]?.text
   if(text)j.text+=text
   if(r.timings)j.timings=r.timings
   onData(r)
   // Gate only until the real floor symbol. SPEAK continues in a normal
   // shared schedule; LISTEN/YIELD release in finally at their completion.
   if(text&&firstOutput){firstOutput=false;if(seq===1&&text[0]==='1')releaseUrgency()}
  }
  const old=owners[seq];let releaseOwner;owners[seq]=new Promise(r=>releaseOwner=r)
  try{
   await old;signal?.throwIfAborted()
   const {open_prompt,...rest}=body
   async function op(body){
    const queued=epoch();
    return actor.submit(seq,async()=>{
     signal?.throwIfAborted();const start=epoch(),r=await engine.revision({...body,seq});
     const end=epoch();j.ops.push({kind:body.op,queued,start,end,...r})
     if(seq===0&&body.op==='prefill'&&r.evaluated)prefillPerToken=(end-start)/r.evaluated
     if(seq===0&&body.op==='step')lastStep=end-start
     return r
    })
   }
   const desired=budget
   await actor.submit(seq,async()=>{
    signal?.throwIfAborted()
    if(activeThreads!==desired){
     const start=epoch(),r=await engine.revision({op:'threads',seq,count:desired})
     j.ops.push({kind:'threads',start,end:epoch(),...r})
     if(r.threads!==desired||r.threads_batch!==desired)throw Error('thread switch mismatch')
     activeThreads=desired
    }
   })
   let a=epoch(),tokens=await actor.submit(seq,()=>{signal?.throwIfAborted();return engine.tokenize(open_prompt,{addSpecial:true,parseSpecial:true})})
   j.ops.push({kind:'tokenize',start:a,end:epoch(),tokens:tokens.length})
   signal?.throwIfAborted()
   const trim=await op({op:'revise',tokens,sampling:{seed:rest.seed,temperature:rest.temperature,top_p:rest.top_p,repeat_penalty:rest.repeat_penalty,grammar:rest.grammar}})
   let remaining=trim.pending,promptMs=0,evaluated=0
   // The revocable voice prefix has an actual operation boundary, not an
   // artificial ASR chunk. Limit service time to approximately one observed
   // decode step, amortizing the measured dispatch floor over at least eight
   // tokens before adding interrupt points. Final work and cold startup remain batches.
   while(remaining){
    const quantum=rest.max_tokens===0&&activeInput()&&prefillPerToken!==null
     ?Math.max(8,Math.floor((lastStep??100)/prefillPerToken)):remaining
    a=epoch();const r=await op({op:'prefill',limit:Math.min(remaining,quantum)})
    promptMs+=epoch()-a;remaining=r.remaining;evaluated+=r.evaluated
   }
   let count=0,decodeMs=0,reason=rest.max_tokens?'length':'stop';const utf8=new TextDecoder()
   for(let i=0;i<(rest.max_tokens??0);i++){
    a=epoch();const r=await op({op:'step'});decodeMs+=epoch()-a;count++;signal?.throwIfAborted()
    if(r.eos){reason='stop';break}
    const text=utf8.decode(Uint8Array.from(r.bytes),{stream:true});if(text)data({choices:[{text,delta:{content:text}}]})
   }
   const tail=utf8.decode();if(tail)data({choices:[{text:tail,delta:{content:tail}}]})
   data({choices:[{finish_reason:reason}],timings:{cache_n:trim.retained,prompt_n:evaluated,prompt_ms:promptMs,predicted_n:count,predicted_ms:decodeMs}})
  }catch(e){j.error=String(e);j.aborted=!!signal?.aborted;throw e}
  finally{j.end=epoch();
   if(seq===0){
    const prefill=j.ops.filter(o=>o.kind==='prefill')
    if(prefill.length&&!j.aborted)lastPrefill=prefill.reduce((sum,o)=>sum+o.end-o.start,0)
   }
   signal?.removeEventListener('abort',abort);releaseOwner();releaseUrgency()}
 }
 return {decode,reset,setThreads(n){if(!Number.isInteger(n)||n<1||n>threads)throw Error('invalid thread budget');budget=n},admitDraft(ms,failedWindow=0){return lastPrefill!==null&&ms>Math.max(lastPrefill,failedWindow)+(lastStep??0)},estimateVoiceWait(fragments){
   // Estimate only the work whose cost this engine has actually observed.
   if(lastStep===null)return null
   return Math.max(0,fragments)*lastStep
  },finished:()=>Promise.all(owners)}
}
