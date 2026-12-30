export class Projection {
 constructor(){
  this.streams=new Map()
  this.seq=0
  const worker=this.worker=new Worker(new URL('./vap-worker.js',import.meta.url),{type:'module'})
  this.ready=new Promise((resolve,reject)=>{
   worker.onerror=e=>{
    this.error=Error(e.message||'VAP worker failed')
    reject(this.error)
    for(const stream of [...this.streams.values()])stream.fail(this.error)
   }
   worker.onmessage=({data})=>{
    if(data.ready){resolve();return}
    const stream=this.streams.get(data.id)
    if(!stream)return
    if(data.error){stream.fail(Error(data.error));return}
    stream.pending--
    stream.latest=data
   }
  })
 }
 open(fail){
  if(this.error)throw this.error
  const {worker,streams}=this
  const state={fail,pending:0}
  let id=++this.seq,frame=0,packet=new Float32Array(2560)
  streams.set(id,state)
  const close=()=>{streams.delete(id);worker.postMessage({id})}
  const current=()=>{
   const last=state.latest
   return !state.gap&&last&&frame-last.frame<=8&&performance.now()-last.at<=160?last.p:null
  }
  return {
   close,
   // In a two-bot loop the same stereo prediction covers both listeners.
   mirror:onError=>{
    const first=state.fail
    state.fail=e=>{first(e);onError(e)}
    return {close(){state.fail=first},push(){
     const p=current()
     return p?[p[1],p[0],p[3],p[2]]:null
    }}
   },
   push:(mic,ref)=>{
    const i=frame%4*320
    packet.set(mic,i)
    packet.set(ref,1280+i)
    const at=performance.now()
    if(++frame%4===0){
     // Bound the mailbox even if the main thread delivers a burst of old audio.
     if(state.pending>=4){
      state.latest=null
      state.gap=true
     }else{
      if(state.gap){
       if(state.pending)return null
       close()
       id=++this.seq
       streams.set(id,state)
       state.gap=false
      }
      state.pending++
      worker.postMessage({id,frame,at,audio:packet},[packet.buffer])
      packet=new Float32Array(2560)
     }
    }
    return current()
   }
  }
 }
}
