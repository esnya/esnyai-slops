import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,cpSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

// Exercise the exact source's init message and local/Pages branches, with
// tiny fake runtime endpoints. No wasm engine or model inference is run.
test('selected Files reach the three engines; local URLs remain supported',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'talkbot-test-'))
 const originalFetch=globalThis.fetch
 try{
  cpSync(fileURLToPath(new URL('../site',import.meta.url)),dir,{recursive:true,
    filter:p=>!['lib','models','turn-model.json','readings.local.json'].includes(p.split(/[\\/]/).at(-1))})
  writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  mkdirSync(join(dir,'lib/chibi/js'),{recursive:true})
  writeFileSync(join(dir,'lib/engine.js'),`
   export class Wllama{
    async loadModel(files,config){globalThis.llmPath=[await files[0].text(),config.n_threads]}
    async loadModelFromUrl(url,config){globalThis.llmPath=[url,config.n_threads]}
    isMultithread(){return globalThis.crossOriginIsolated}
   }
  `)
  writeFileSync(join(dir,'lib/chibi/js/yomi.mjs'),`
   export async function load(model,{words}){return [new TextDecoder().decode(model),words]}
  `)
  writeFileSync(join(dir,'lib/chibi/js/tts.mjs'),`
   export async function load(model,{reader}){return {voices:[new TextDecoder().decode(model),...reader]}}
  `)
  const base=pathToFileURL(dir+'/').href
  let workerId=0
  globalThis.onmessage=null
  globalThis.Worker=class{
   async postMessage(data){
    assert.equal(data.init,true)
    globalThis.postMessage=r=>this.onmessage({data:r})
    await import(base+'voice.js?fixture='+(++workerId))
    await globalThis.onmessage({data:structuredClone(data)})
   }
  }
  globalThis.Vosk={Model:class{
   constructor(url){
    this.handlers={}
    this.url=url
    queueMicrotask(async()=>{
     globalThis.asrPath=url.startsWith('blob:')?await (await originalFetch(url)).text():url
     globalThis.asrUrl=url
     this.handlers.load({result:true})
    })
   }
   on(name,fn){this.handlers[name]=fn}
  }}
  globalThis.fetch=async url=>url.endsWith('readings.json')?new Response('{"names":{},"terms":{}}'):
    new Response(url.split('/').at(-1))
  const {Engine}=await import(base+'engine.js')
  const names=['gemma4.gguf','japanese.tar.gz','yomi.gguf','words.tsv','tts.gguf']
  const files=Object.fromEntries(names.map(name=>[name,new File([name],name)]))
  globalThis.crossOriginIsolated=false
  const pages=await new Engine(8).init(()=>{},files)
  assert.deepEqual(llmPath,['gemma4.gguf',1])
  assert.equal(asrPath,'japanese.tar.gz')
  assert.deepEqual(pages.voices,['tts.gguf','yomi.gguf','words.tsv'])
  const previousUrl=asrUrl
  await assert.rejects(()=>originalFetch(previousUrl)) // no leaked Blob URL
  globalThis.crossOriginIsolated=true
  const local=await new Engine(8).init(()=>{})
  assert.deepEqual(llmPath,[base+'models/gemma4.gguf',8])
  assert.equal(asrPath,base+'models/japanese.tar.gz')
  assert.deepEqual(local.voices,pages.voices)
 }finally{
  globalThis.fetch=originalFetch
  for(const key of ['Worker','Vosk','postMessage','onmessage','crossOriginIsolated','llmPath','asrPath','asrUrl'])delete globalThis[key]
  rmSync(dir,{recursive:true,force:true})
 }
})
