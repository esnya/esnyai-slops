import {openVoices} from './voices.js'

// A slot remains owned until its native request has finished or actually
// cancelled. Different semantic slots remain parallel. Never submit a
// second request into the old turn's still-occupied slot.
export function ownSlots(run){
 const owners=new Map()
 return async (body,signal,onData)=>{
  const slot=body.id_slot
  const previous=owners.get(slot)
  let release
  const owned=new Promise(r=>release=r)
  owners.set(slot,owned)
  try{
   if(previous)await previous
   signal?.throwIfAborted()
   await run(body,signal,onData)
  }finally{
   release()
   if(owners.get(slot)===owned)owners.delete(slot)
  }
 }
}

// Warm one recognizer on prerecorded artificial speech, not the microphone.
// Only this recognizer reuses the compiled online computations. No transcript
// or partial is exposed; the ordinary final/reset path starts the next segment.
async function warmRecognition(model){
 const rec=new model.KaldiRecognizer(16000);rec.setWords(true)
 let waiting
 const receive=e=>{const done=waiting;waiting=null;done?.(e.detail.result)}
 rec.addEventListener('result',receive);rec.addEventListener('partialresult',receive)
 const send=data=>new Promise(resolve=>{waiting=resolve;data?rec.acceptWaveformFloat(data,16000):rec.retrieveFinalResult()})
 let timer
 try{
  const response=await fetch(new URL('./asr-warm.pcm',import.meta.url));if(!response.ok)throw Error('asr warm')
  const pcm=Float32Array.from(new Int16Array(await response.arrayBuffer()),x=>x/32768)
  await Promise.race([(async()=>{for(let i=0;i<pcm.length;i+=1280)await send(pcm.slice(i,i+1280));await send(null)})(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('asr warm timed out')),10000)})])
  return rec
 }catch{rec.remove();return null}finally{clearTimeout(timer);rec.removeEventListener('result',receive);rec.removeEventListener('partialresult',receive)}
}

// Vosk-browser has no separate Reset method. FinalResult closes a stream
// while retaining the warmed Kaldi graph. It runs after response initiation. Its text is
// discarded inside the adapter; it cannot trigger, change or delay a reply.
export function reuseRecognizer(rec,receive){
 let closing=false,disposed=false
 const onResult=m=>{
  if(disposed)return
  if(closing){closing=false;receive({reset:true})}
  else receive(m.result)
 }
 rec.setWords(true)
 rec.on('partialresult',onResult)
 rec.on('result',onResult)
 return {
  feed:data=>rec.acceptWaveformFloat(data,16000),
  reset(){closing=true;rec.retrieveFinalResult()},
  close(){disposed=true;rec.remove()}
 }
}

// Only provision the recognizers in use. A freshly created recognizer
// can spend the whole first short utterance compiling its online graph.
// Preparation happens at attachment, never at an endpoint.
export function recognizers(model,warm=warmRecognition){
 const ready=[]
 let pending
 return {
  async prepare(count){
   while(ready.length<count){
    pending??=warm(model).then(rec=>{
     ready.push(rec??new model.KaldiRecognizer(16000))
    }).finally(()=>{pending=null})
    await pending
   }
  },
  listen(receive){
   return reuseRecognizer(ready.shift()??new model.KaldiRecognizer(16000),receive)
  }
 }
}

// JSPI asks for small ranges from the main thread. Serve them straight
// from our immutable loopback model; don't copy 3.4 GB into a fresh OPFS.
export async function loadLocal(engine,url,opts){
 if(!WebAssembly.Suspending)return engine.loadModelFromUrl(url,opts)
 const info=await fetch(url,{method:'HEAD',cache:'no-store'})
 const size=Number(info.headers.get('content-length'))
 if(!info.ok||!size||info.headers.get('accept-ranges')!=='bytes')throw Error('local model unavailable')
 let progress=0
 const file={size,name:'gemma4.gguf',slice(from,to){
  const stop=Math.min(size,to??size)
  return {async arrayBuffer(){
   if(stop<=from)return new ArrayBuffer(0)
   const r=await fetch(url,{cache:'no-store',headers:{Range:'bytes='+from+'-'+(stop-1)}})
   if(r.status!==206||r.headers.get('content-range')!=='bytes '+from+'-'+(stop-1)+'/'+size)throw Error('model range mismatch')
   const bytes=await r.arrayBuffer()
   if(bytes.byteLength!==stop-from)throw Error('short model read')
   progress=Math.max(progress,stop)
   opts.progressCallback({loaded:progress,total:size})
   return bytes
  }}
 }}
 return engine.loadModel([file],opts)
}


// One WASM worker and four logical slots per model. A split test divides
// the existing thread budget. Model weights and KV memory are independent.
async function decoder(threads,progress,files){
 const {Wllama}=await import('./lib/engine.js')
 const engine=new Wllama({default:new URL('./lib/wllama.wasm',import.meta.url).href})
 const config={
   prefill_assistant:true,n_gpu_layers:0,n_threads:threads,n_parallel:4,n_ctx:4096,n_batch:128,n_cache_reuse:16,swa_full:true,cache_idle_slots:false,
   progressCallback:({loaded,total})=>progress(loaded/total)
  }
 if(files)await engine.loadModel([files["gemma4.gguf"]],config)
 else await loadLocal(engine,new URL("./models/gemma4.gguf",import.meta.url).href,config)
 return ownSlots((body,signal,onData)=>{
   if(body.open_prompt===undefined){
    const {open_prompt,...chat}=body
    return engine.createChatCompletion({...chat,stream:true,abortSignal:signal,onData})
   }
   const {open_prompt,voice_unit,messages,chat_template_kwargs,reasoning_format,add_generation_prompt,...rest}=body
   return engine.createCompletion({...rest,prompt:open_prompt,stream:true,abortSignal:signal,onData:r=>{
    const v=r.choices?.[0]
    if(v)v.delta={content:v.text??''}
    onData(r)
   }})
  })
}

export async function open(threads,progress,workers=1,files,patched=true){
 if(![1,2].includes(workers)||threads%workers)throw Error('invalid decoder allocation')
 const voices=openVoices(files)
 const asrPromise=(async()=>{
  await import('./lib/vosk.js')
  const source=files?URL.createObjectURL(files['japanese.tar.gz']):new URL('./models/japanese.tar.gz',import.meta.url).href
  let model
  try{
   model=await new Promise((resolve,reject)=>{
    const m=new Vosk.Model(source,-1)
    m.on('load',r=>r.result?resolve(m):reject(Error('Vosk load failed')))
    m.on('error',r=>reject(Error(r.error||'Vosk load failed')))
   })
  }finally{if(files)URL.revokeObjectURL(source)}
  const pool=recognizers(model,files?async()=>null:undefined)
  await pool.prepare(1)
  return pool
 })()
 const fractions=Array(workers).fill(0)
 const [asr,models]=await Promise.all([asrPromise,Promise.all(fractions.map((_,i)=>
  decoder(threads/workers,x=>{fractions[i]=x;progress(fractions.reduce((sum,n)=>sum+n,0)/workers)},files)
 )),voices.ready])
 return {
  streamTurns:true,asr:'vosk',prefillAtLoad:true,playbackBackpressure:true,staticCache:patched,protocolGuard:true,
  prepareInputs:asr.prepare,listen:asr.listen,speak:voices.speak,
  workers,threads,prefixBatch:5,
  decode(body,signal,onData,side=body.id_slot===1?1:0){
   return models[side%workers](body,signal,onData)
  }
 }
}
