const epoch=()=>performance.timeOrigin+performance.now()
function workerFor(model,trace){
 const worker=new Worker(new URL('./chibi-asr-worker.js',import.meta.url),{type:'module'}),pending=new Map()
 let serial=0,closed=false
 function close(error=new DOMException('Recognizer closed','AbortError')){
  if(closed)return;closed=true;worker.terminate();for(const x of pending.values())x.reject(error);pending.clear()
 }
 worker.onerror=e=>close(Error(e.message))
 worker.onmessage=({data:r})=>{const task=pending.get(r.id);if(!task)return;pending.delete(r.id);r.error?task.reject(Error(r.error)):task.resolve(r)}
 const ask=(kind,pcm)=>new Promise((resolve,reject)=>{
  if(closed){reject(new DOMException('Recognizer closed','AbortError'));return}
  const id=++serial;pending.set(id,{resolve,reject});const copy=pcm?.slice()
  worker.postMessage({kind,id,pcm:copy,...(kind==='init'?{model}:{})},copy?[copy.buffer]:[])
 })
 const ready=ask('init').then(r=>{trace?.('asr-runtime',r.result);return r.result},e=>{close(e);throw e})
 return {ready,close,listen(receive,fail){
  let disposed=false
  const send=(kind,pcm)=>{const sent=epoch();if(kind==='feed')trace?.('asr-feed',{samples:pcm.length,t:sent});void ready.then(()=>ask(kind,pcm)).then(r=>{if(!disposed){trace?.('asr-response',{...r.result,sent,start:r.start,end:r.end});receive(r.result)}},e=>{if(!disposed)fail?.(e)})}
  return {feed:pcm=>send('feed',pcm),reset:()=>send('reset'),end:()=>send('end'),close(){disposed=true;close()}}
 }}
}
export function openChibi(model,trace){
 if(!model?.size)throw Error('Chibi ASR v2 model unavailable')
 const ready=[],all=new Set();let preparing=null,closed=false
 function make(){if(closed)throw Error('Recognizer pool closed');const x=workerFor(model,trace);all.add(x);return x}
 return {async prepare(count){
  while(ready.length<count){preparing??=(async()=>{const x=make();try{await x.ready;ready.push(x)}catch(e){x.close();all.delete(x);throw e}})().finally(()=>{preparing=null});await preparing}
 },listen(receive,fail){const x=ready.shift()??make(),r=x.listen(receive,fail);return {...r,close(){r.close();all.delete(x)}}},close(){closed=true;for(const x of all)x.close();all.clear();ready.length=0}}
}
