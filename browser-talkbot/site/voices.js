import {speechQueue} from './speech-queue.js'
import {speechNumberText} from './speech-number.js'
export function openVoices(files){
 const acoustic=new Worker(new URL('./voice.js',import.meta.url),{type:'module'})
 const reader=new Worker(new URL('./reading.js',import.meta.url),{type:'module'})
 const channel=new MessageChannel(),jobs=new Map()
 let serial=0,closed=false
 const ready=new Promise((resolve,reject)=>{
  for(const worker of [reader,acoustic]){
   worker.onerror=e=>{reject(Error(e.message));for(const job of jobs.values()){job.release?.();job.reject(Error(e.message))}jobs.clear()}
   worker.onmessage=({data:r})=>{
    if(r.ready)return resolve()
    const job=jobs.get(r.id)
    if(!job)return reject(Error(r.error))
    jobs.delete(r.id)
    job.release?.()
    if(r.cancelled){job.reject(new DOMException('Superseded speech','AbortError'));return}
    if(r.error)job.reject(Error(r.error))
    else job.resolve(r.pcm)
   }
  }
  reader.postMessage({port:channel.port1,model:files?.['yomi.gguf'],words:files?.['words.tsv']},[channel.port1])
  acoustic.postMessage({port:channel.port2,model:files?.['tts.gguf']},[channel.port2])
 })
 return {ready,close(){if(closed)return;closed=true;reader.terminate();acoustic.terminate();for(const job of jobs.values()){job.release?.();job.reject(new DOMException('Voice worker closed','AbortError'))}jobs.clear()},speak:speechQueue((text,voice,signal)=>new Promise((resolve,reject)=>{
   if(closed){reject(new DOMException('Voice worker closed','AbortError'));return}
   const id=++serial
   const flag=typeof SharedArrayBuffer==='function'?new Int32Array(new SharedArrayBuffer(4)):null
   const abort=()=>{if(flag)Atomics.store(flag,0,1)}
   if(signal?.aborted)abort()
   signal?.addEventListener('abort',abort,{once:true})
   const release=()=>signal?.removeEventListener('abort',abort)
   jobs.set(id,{resolve,reject,release})
   reader.postMessage({id,text:speechNumberText(text),voice,flag})
  }),2)}
}
