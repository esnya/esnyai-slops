// Acquire the app's own isolation scope before showing a file picker.
// With no service worker support, retain the server headers or the compatibility path.
async function isolate(){
 const base=new URL('./',location.href),script=new URL('isolation.js',base).href
 const sw=navigator.serviceWorker
 if(!sw||base.pathname==='/'&&!['127.0.0.1','localhost','[::1]'].includes(location.hostname))return
 if(sw.controller)return // Existing pages remain pinned to their version through the conversation.
 const previous=await sw.getRegistration(base.href)
 if(previous&&(previous.scope!==base.href||[previous.active,previous.waiting,previous.installing].some(w=>w&&w.scriptURL!==script)))return
 const key='talkbot:isolating:'+base.pathname
 if(sessionStorage.getItem(key)){sessionStorage.removeItem(key);return}
 document.getElementById('status').textContent='CPU 並列処理を準備しています'
 const reg=await sw.register(script,{scope:base.href,updateViaCache:'none'})
 const worker=reg.installing||reg.waiting||reg.active
 if(!worker)return
 await new Promise(resolve=>{
  function check(){
   if(['activated','redundant'].includes(worker.state)){
    worker.removeEventListener('statechange',check);resolve()
   }
  }
  worker.addEventListener('statechange',check);check()
 })
 if(worker.state!=='activated')return
 sessionStorage.setItem(key,'1')
 location.reload()
 return true
}
if(!await isolate().catch(()=>false)){
 try{sessionStorage.removeItem('talkbot:isolating:'+new URL('./',location.href).pathname)}catch{}
 await import('./main.js')
}
