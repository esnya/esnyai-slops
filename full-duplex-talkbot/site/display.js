export function display(host,load=()=>import('./avatar.js'),cards){
 let view,frame,failed=false
 const queue=new Map()
 const schedule=()=>{
  if(!view||frame||failed)return
  frame=requestAnimationFrame(()=>{
   frame=0
   try{for(const [key,args] of queue.values())view[key](...args)}
   catch{failed=true;view=null}
   finally{queue.clear()}
  })
 }
 const push=key=>(...args)=>{
  if(failed)return
  if(key==='reset'||key==='person'){
   const person=queue.get('person');queue.clear()
   if(person)queue.set('person',person)
  }
  const id=key==='event'?args[0]:key
  queue.delete(id);queue.set(id,[key,args]);schedule()
 }
 Promise.resolve().then(load).then(({avatar})=>{
  view=avatar(host,cards);schedule()
 }).catch(()=>{failed=true;queue.clear()})
 return {event:push('event'),audio:push('audio'),person:push('person'),reset:push('reset')}
}
