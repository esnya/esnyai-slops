// The acoustic worker is finite. Keep unsynthesized text in JS, so aborting
// a turn can discard its queued work instead of monopolizing the CPU.
export function speechQueue(render,capacity=1){
 const pending=[]
 let active=0
 function drain(){
  while(active<capacity&&pending.length){
   const job=pending.shift()
   if(job.signal?.aborted)continue
   active++
   Promise.resolve().then(()=>{job.signal?.throwIfAborted();return render(job.text,job.voice,job.signal)})
    .then(job.resolve,job.reject).finally(()=>{active--;job.release();drain()})
  }
 }
 return (text,voice,signal)=>new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason);return}
  const abort=()=>{reject(signal.reason);signal.removeEventListener('abort',abort)}
  const release=()=>signal?.removeEventListener('abort',abort)
  signal?.addEventListener('abort',abort,{once:true})
  pending.push({text,voice,signal,resolve,reject,release})
  drain()
 })
}

// No promise before response initiation. Missing, failed or still warming samples are
// simply unavailable. A line belongs to exactly one configured voice.
export async function warmVoice(api,...cards){
 const render=api.speak,samples=new Map()
 api.sample=(text,voice)=>samples.get(voice)?.get(text)
 api.speak=(line,id,signal)=>{
  const sample=api.sample(line,id)
  if(!sample)return render(line,id,signal)
  return signal?.aborted?Promise.reject(signal.reason):Promise.resolve(sample.slice())
 }
 for(const card of cards){
  const {voice,filler}=typeof card==='object'?card:{voice:card,filler:'えっと、'}
  if(!filler||api.sample(filler,voice))continue
  if(!samples.has(voice))samples.set(voice,new Map())
  try{
   const pcm=await render(filler,voice)
   if(pcm.length)samples.get(voice).set(filler,pcm)
  }catch{/* Optional speech must not prevent conversation. */}
 }
}
