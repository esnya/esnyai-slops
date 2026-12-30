import {chooseModels} from './model-files.js'
import {Wllama} from './lib/engine.js'

// Enabled only by an explicit click before model selection. No reload loop.
async function parallelButton(){
 const button=document.getElementById('parallel'),info=document.getElementById('parallel-info')
 const base=new URL('./',location.href),script=new URL('isolation.js',base).href
 const sw=navigator.serviceWorker
 if(!sw||(base.pathname==='/'&&!['127.0.0.1','localhost','[::1]'].includes(location.hostname)))return
 const reg=await sw.getRegistration(base.href)
 const own=reg?.scope===base.href&&reg.active?.scriptURL===script
 if(reg&&!own||crossOriginIsolated&&!own)return
 if(own)button.textContent='このアプリの並列設定を解除して再読み込み'
 info.textContent='このアプリの範囲で Service Worker を利用します。変更後はファイルを選び直してください。'
 button.hidden=false
 button.onclick=async()=>{
  button.disabled=true
  try{
   if(own)await reg.unregister()
   else{
    await sw.register(script,{scope:base.href})
    await sw.ready
   }
   location.reload()
  }catch{
   info.textContent='設定を変更できませんでした。現在の設定で続けられます。'
   button.disabled=false
  }
 }
}
export function selectFiles(){
 parallelButton().catch(()=>{})
 const runtime=new Wllama({default:new URL('./lib/wllama.wasm',import.meta.url).href})
 return chooseModels(document,runtime.modelManager)
}
