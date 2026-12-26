export const modelNames=['gemma4.gguf','japanese.tar.gz','yomi.gguf','words.tsv','tts.gguf']

// File objects are retained, not copied, read or sent over the network.
export function selectedModels(files){
 const result={}
 for(const file of files){
  if(!modelNames.includes(file.name))continue
  if(result[file.name])throw Error('同じ名前のファイルが複数あります：'+file.name)
  if(!file.size)throw Error('空のファイルです：'+file.name)
  result[file.name]=file
 }
 const missing=modelNames.filter(name=>!result[name])
 if(missing.length)throw Error('不足：'+missing.join('、'))
 return result
}

export function chooseModels(doc){
 const section=doc.getElementById('model-files')
 const input=doc.getElementById('model-input')
 const start=doc.getElementById('model-start')
 const msg=doc.getElementById('model-message')
 section.hidden=false
 doc.getElementById('model-threads').textContent=globalThis.crossOriginIsolated
  ?'CPUで実行します。'
  :'PagesではCPU 1スレッドになります。速度を重視する場合はローカル版を使ってください。'
 let models
 input.addEventListener('change',()=>{
  models=undefined
  try {models=selectedModels(input.files);msg.textContent='5ファイルを選択済み'}
  catch(e){msg.textContent=e.message}
  start.disabled=!models
 })
 return new Promise(resolve=>{
  start.addEventListener('click',()=>{
   if(!models)return
   section.hidden=true;resolve(models)
  },{once:true})
 })
}
