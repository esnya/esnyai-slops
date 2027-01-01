import {cachedModels,acquireModel,neededModels,missingBytes,sizeText} from './model-download.js'
export const modelNames=['gemma4.gguf','japanese.tar.gz','yomi.gguf','words.tsv','tts.gguf']
const aliases={'chibi-asr-v2-int8.gguf':'asr-v2.gguf','gemma-4-E2B-it-Q4_K_M.gguf':'gemma4.gguf','yomi-int4.gguf':'yomi.gguf','chibi-yomi-int4.gguf':'yomi.gguf','tts-int4.gguf':'tts.gguf','chibi-tts-int4.gguf':'tts.gguf'}

// File objects are retained, not copied, read or sent over the network.
export function partialModels(files){
 const result={}
 for(const file of files){
  const name=aliases[file.name]??file.name
  if(!modelNames.includes(name)&&name!=='asr-v2.gguf')continue
  if(result[name])throw Error('同じ名前のファイルが複数あります：'+name)
  if(!file.size)throw Error('空のファイルです：'+name)
  result[name]=file
 }
 return result
}
export function selectedModels(files,kind='vosk'){
 const result=partialModels(files)
 const missing=neededModels(kind).filter(name=>!result[name])
 if(missing.length)throw Error('不足：'+missing.join('、'))
 return result
}

export function chooseModels(doc,manager,acquire=acquireModel){
 const section=doc.getElementById('model-files')
 const input=doc.getElementById('model-input')
 const start=doc.getElementById('model-start')
 const cancel=doc.getElementById('model-cancel')
 const msg=doc.getElementById('model-message')
 const asr=doc.getElementById('model-asr'),kind=()=>asr?.value||'vosk'
 try{const saved=globalThis.localStorage?.getItem('talkbot.asr');if(asr&&['chibi-v2','vosk'].includes(saved))asr.value=saved}catch{}
 section.hidden=false
 doc.getElementById('model-threads').textContent=globalThis.crossOriginIsolated
  &&navigator.hardwareConcurrency>2?'CPU 並列処理で実行します。'
  :'この環境では並列処理を利用できないため CPU 1 スレッドで実行します。'
 const info=doc.getElementById('cache-info')
 const warn=()=>{if(info)info.textContent='保存領域を利用できません。次回は再取得が必要です。'}
 let cache={},manual={},downloaded={},controller,valid=true
 const models=()=>({...downloaded,...manual})
 const update=()=>{
  const bytes=missingBytes({...cache,...models()},kind())
  start.textContent=bytes?(Object.keys(models()).length?'不足分を取得して開始':'モデルを取得して開始')+'（最大 '+sizeText(bytes)+'）':Object.keys(manual).length?'モデルを読み込む':'保存済みのモデルで開始'
  start.disabled=!valid||!!controller
 }
 input.addEventListener('change',()=>{
  valid=true
  try{
   manual=partialModels(input.files)
   msg.textContent=Object.keys(manual).length+'ファイルを選択済み'
  }catch(e){manual={};valid=false;msg.textContent=e.message}
  update()
 })
 asr?.addEventListener('change',update)
 cancel.addEventListener('click',()=>controller?.abort())
 update()
 const inspect=()=>cachedModels(manager).then(found=>{if(!controller){cache=found;update()}}).catch(()=>{})
 inspect()
 return new Promise(resolve=>{
  start.addEventListener('click',async()=>{
   if(!valid||controller)return
   controller=new AbortController()
   const {signal}=controller
   start.disabled=input.disabled=true;if(asr)asr.disabled=true
   cancel.hidden=false
   let name=''
   try{
    // Obtain the small required files first. The largest file is last.
    for(name of neededModels(kind())){
     if(models()[name])continue
     msg.textContent=name+(cache[name]?' を確認中':' を取得中')
     downloaded[name]=await acquire(name,manager,(n,total)=>{
      msg.textContent=name+(n===null?' を変換中':(cache[name]?' を確認中 ':'　')+Math.min(100,Math.floor(n/total*100))+'%')
     },signal,warn,!!cache[name])
    }
    signal.throwIfAborted()
    section.hidden=true
    resolve(models())
   }catch(e){
    msg.textContent=signal.aborted?'取得を中止しました。':name+'：'+e.message+'。再試行するか手元のファイルを選択してください。'
   }finally{
    controller=undefined
    input.disabled=false;if(asr)asr.disabled=false;cancel.hidden=true
    update()
   }
  })
 })
}
