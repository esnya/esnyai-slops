import {zipToVosk} from './vosk-archive.js'

const hf=(repo,rev,name)=>'https://huggingface.co/'+repo+'/resolve/'+rev+'/'+name
// Public models fetched by the user, not included in Pages. Gemma 4 is Apache-2.0.
export const modelSources={
 'japanese.tar.gz':{
  // Official ZIP has no CORS; this mirror matches size and the entire 64 KiB
  // ZIP tail, including the central-directory file/CRC metadata.
  url:hf('rhasspy/vosk-models','8e5f85a35b402c35022b5af62c101dd6a06d0219','ja/vosk-model-small-ja-0.22.zip'),
  bytes:49704573,sha:'efa092d280153a77615e9e0c7d7283e93e600de3d19d3bec686c57ef19d52eac'
 },
 'asr-v2.gguf':{url:hf('simulacra-inc/chibi-asr-v2','b5cf8b5720f7027f63cd4c2f6a670cb41dd10be0','chibi-runtime/chibi-asr-v2-int8.gguf'),
  bytes:29267456,sha:'bb75d87423529301c7d666af5e356277a72989445db98236bfdeea42967bbca6'},
 'yomi.gguf':{url:hf('simulacra-inc/chibi-yomi','d76d99c3c193db5bdd3086cb1723e80fb70749fd','chibi-runtime/chibi-yomi-int4.gguf'),
  bytes:6764960,sha:'a3257c28c7c8666c9918bcd59e9865098d94382af58bb515198816bade85a873'},
 'words.tsv':{url:hf('simulacra-inc/chibi-yomi','d76d99c3c193db5bdd3086cb1723e80fb70749fd','words.tsv'),
  bytes:193974,sha:'81fe65501b38d1428b8b23b721163d4cd80a2add9789f30fa1b66f799c0e5c3e'},
 'tts.gguf':{url:hf('simulacra-inc/chibi-tts','f1d97065f3bd87586e2af41aef24e9acc8569c95','chibi-runtime/chibi-tts-int4.gguf'),
  bytes:3100096,sha:'1679d028b8a70e3fe5838b1b96be94ec3f97dd375dfd7122b038b9cdd1004fe2'},
 'gemma4.gguf':{url:hf('unsloth/gemma-4-E2B-it-GGUF','0314792d7f1f7e229411f620751375812bb9faf2','gemma-4-E2B-it-Q4_K_M.gguf'),
  bytes:3106738272,sha:'740185b21d22ceb83a11c3aa62ad5842ef32c70f6096d756bbee85a1e4ec34b8'}
}
export function asrFile(kind){if(kind==='chibi-v2')return 'asr-v2.gguf';if(kind==='vosk')return 'japanese.tar.gz';throw Error('unknown ASR model')}
export const neededModels=(kind='vosk')=>[asrFile(kind),'yomi.gguf','words.tsv','tts.gguf','gemma4.gguf']
export const missingBytes=(models,kind='vosk')=>neededModels(kind).reduce((n,name)=>n+(models[name]?0:modelSources[name].bytes),0)
export const sizeText=n=>n>=1e9?(n/1e9).toFixed(2)+' GB':(n/1e6).toFixed(1)+' MB'

async function verify(response,spec,progress,signal){
 if(response.status!==200||!response.body)throw Error('HTTP '+response.status)
 const reader=response.body.getReader(),bytes=new Uint8Array(spec.bytes)
 let offset=0
 try{
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   if(offset+value.length>bytes.length)throw Error('ファイルサイズ不一致')
   bytes.set(value,offset);offset+=value.length
   progress(offset,spec.bytes)
  }
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 if(offset!==spec.bytes)throw Error('ファイルサイズ不一致')
 signal?.throwIfAborted()
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
 if(sha!==spec.sha)throw Error('SHA-256不一致')
 return bytes
}

const cacheName='talkbot-small-v1'
export async function checkedSmall(spec,progress,signal,warn=()=>{}){
 const cache=await globalThis.caches?.open(cacheName).catch(()=>null)
 const cached=await cache?.match(spec.url).catch(()=>null)
 if(cached){
  try{return await verify(cached,spec,progress,signal)}
  catch(e){signal?.throwIfAborted();await cache.delete(spec.url).catch(()=>{})}
 }
 const response=await fetch(spec.url,{credentials:'omit',cache:'no-store',signal})
 const bytes=await verify(response,spec,progress,signal)
 if(cache)await cache.put(spec.url,new Response(bytes)).catch(warn)
 else warn()
 return bytes
}
export async function cachedModels(manager){
 const found={}
 const cache=await globalThis.caches?.open(cacheName).catch(()=>null)
 const urls=new Set((await cache?.keys().catch(()=>[])||[]).map(r=>r.url))
 for(const [name,spec] of Object.entries(modelSources))if(urls.has(spec.url))found[name]=true
 if(await savedGemma(manager,modelSources['gemma4.gguf']))found['gemma4.gguf']=true
 return found
}
async function savedGemma(manager,spec){
 const list=await manager?.getModels?.().catch(()=>[])
 return list?.find(m=>m.url===spec.url&&m.size===spec.bytes&&m.files.length===1&&m.files[0].metadata?.sha256===spec.sha)
}

// Wllama 4.1.0 streams large downloads into its origin's own model cache
// (resume / reuse). Never create an ArrayBuffer for the entire 3.1 GB GGUF.
export async function acquireGemma(manager,spec,progress,signal,cacheOnly=false){
 const saved=await savedGemma(manager,spec)
 if(saved){
  const [file]=await saved.open()
  signal?.throwIfAborted()
  if(file?.size===spec.bytes){progress(spec.bytes,spec.bytes);return file}
 }
 if(cacheOnly)throw Error('保存済みモデルを開けません。取得容量を確認してください')
 const r=await fetch(spec.url.replace('/resolve/','/raw/'),{credentials:'omit',signal})
 if(!r.ok)throw Error('Gemmaメタデータ HTTP '+r.status)
 const pointer=await r.text()
 if(!pointer.split(/\r?\n/).includes('oid sha256:'+spec.sha)||!pointer.split(/\r?\n/).includes('size '+spec.bytes))
  throw Error('Gemmaの配布元メタデータ不一致')
 const model=await manager.getModelOrDownload({url:spec.url},{
  signal,connections:1,progressCallback:({loaded})=>progress(loaded,spec.bytes)
 })
 if(model.size!==spec.bytes||model.files.length!==1||model.files[0].metadata.sha256!==spec.sha)
  throw Error('Gemmaのキャッシュサイズ・メタデータ不一致')
 const [file]=await model.open()
 if(file.size!==spec.bytes)throw Error('Gemmaのファイルサイズ不一致')
 return file
}

export async function acquireModel(name,manager,progress,signal,warn,cacheOnly){
 const spec=modelSources[name]
 if(name==='gemma4.gguf')return acquireGemma(manager,spec,progress,signal,cacheOnly)
 const bytes=await checkedSmall(spec,progress,signal,warn)
 signal?.throwIfAborted()
 if(name==='japanese.tar.gz'){
  progress(null,spec.bytes)
  return zipToVosk(bytes,signal)
 }
 return new File([bytes],name)
}
