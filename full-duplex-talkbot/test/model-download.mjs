import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {deflateRawSync,gunzipSync} from 'node:zlib'
import {acquireGemma,checkedSmall,missingBytes,modelSources} from '../site/model-download.js'
import {chooseModels,modelNames} from '../site/model-files.js'
import {zipToVosk} from '../site/vosk-archive.js'

const fixtureName='vosk-model-small-ja-0.22'
const fileList=['am/final.mdl','conf/mfcc.conf','conf/model.conf','graph/Gr.fst','graph/HCLr.fst','graph/phones/word_boundary.int']
function zipFixture(names=fileList){
 const local=[],directory=[]
 let offset=0
 for(const file of names){
  const name=Buffer.from(fixtureName+'/'+file),payload=Buffer.from('data:'+file)
  const data=deflateRawSync(payload),head=Buffer.alloc(30),central=Buffer.alloc(46)
  head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(8,8)
  head.writeUInt32LE(data.length,18);head.writeUInt32LE(payload.length,22);head.writeUInt16LE(name.length,26)
  central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6)
  central.writeUInt16LE(8,10);central.writeUInt32LE(data.length,20);central.writeUInt32LE(payload.length,24)
  central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42)
  local.push(head,name,data);directory.push(central,name);offset+=head.length+name.length+data.length
 }
 const dir=Buffer.concat(directory),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(names.length,8);end.writeUInt16LE(names.length,10)
 end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16)
 return Buffer.concat([...local,dir,end])
}
test('Vosk ZIP -> gzip tar with root and all required file bytes',async()=>{
 const tar=gunzipSync(new Uint8Array(await (await zipToVosk(zipFixture())).arrayBuffer()))
 let p=0
 const got=[]
 while(tar[p]){
  const h=tar.subarray(p,p+512)
  const name=h.subarray(0,100).toString().split('\0')[0]
  const length=parseInt(h.subarray(124,136).toString(),8)
  const checksum=parseInt(h.subarray(148,156).toString(),8)
  const checked=Buffer.from(h);checked.fill(32,148,156)
  assert.equal(checked.reduce((a,b)=>a+b,0),checksum)
  assert.equal(h.subarray(257,262).toString(),'ustar')
  assert.equal(tar.subarray(p+512,p+512+length).toString(),'data:'+name.slice(fixtureName.length+1))
  got.push(name);p+=512+Math.ceil(length/512)*512
 }
 assert.deepEqual(got,fileList.map(n=>fixtureName+'/'+n))
 assert.equal(tar.length-p,1024)
 await assert.rejects(()=>zipToVosk(zipFixture(fileList.slice(1))),/ZIP/)
 await assert.rejects(()=>zipToVosk(zipFixture([...fileList,'../evil'])),/ZIP/)
 await assert.rejects(()=>zipToVosk(Buffer.from('bad')),/ZIP/)
})
test('small files checked by size and content SHA-256',async()=>{
 const old=globalThis.fetch
 const bytes=Buffer.from('sample')
 const spec={url:'https://example.invalid/data',bytes:bytes.length,sha:createHash('sha256').update(bytes).digest('hex')}
 try{
  globalThis.fetch=async()=>new Response(bytes)
  assert.deepEqual(await checkedSmall(spec,()=>{}),new Uint8Array(bytes))
  await assert.rejects(()=>checkedSmall({...spec,bytes:3},()=>{}),/サイズ/)
  await assert.rejects(()=>checkedSmall({...spec,sha:'0'.repeat(64)},()=>{}),/SHA/)
 }finally{globalThis.fetch=old}
})
test('Gemma fixed pointer, disk-cache path and exact file without whole-buffer read',async()=>{
 const old=globalThis.fetch,spec=modelSources['gemma4.gguf']
 const calls=[]
 const file={size:spec.bytes,arrayBuffer(){throw Error('must not copy model')}}
 const model={size:spec.bytes,files:[{metadata:{sha256:spec.sha}}],open:async()=>[file]}
 const manager={getModelOrDownload:async({url},opts)=>{calls.push([url,opts.connections]);opts.progressCallback({loaded:spec.bytes});return model}}
 const progress=[]
 try{
  globalThis.fetch=async url=>{
   assert.equal(url,spec.url.replace('/resolve/','/raw/'))
   return new Response('version https://git-lfs.github.com/spec/v1\noid sha256:'+spec.sha+'\nsize '+spec.bytes+'\n')
  }
  assert.equal(await acquireGemma(manager,spec,(...p)=>progress.push(p)),file)
  assert.deepEqual(calls,[[spec.url,1]])
  assert.deepEqual(progress,[[spec.bytes,spec.bytes]])
  model.size=1
  await assert.rejects(()=>acquireGemma(manager,spec,()=>{}),/キャッシュ/)
  globalThis.fetch=async()=>new Response('wrong')
  await assert.rejects(()=>acquireGemma(manager,spec,()=>{}),/配布元/)
 }finally{globalThis.fetch=old}
})

function fakeDOM(){
 const els={}
 for(const name of ['model-files','model-input','model-start','model-cancel','model-message','model-threads']){
  els[name]=new class{
   handlers={}
   hidden=true
   files=[]
   addEventListener(name,func){this.handlers[name]=func}
   trigger(name){return this.handlers[name]()}
  }
 }
 return {els,getElementById:name=>els[name]}
}
test('one explicit click fills missing only, no automatic network and manual fallback',async()=>{
 const d=fakeDOM(),{els}=d,downloads=[]
 const selection=chooseModels(d,{},async name=>{downloads.push(name);return new File(['obtained'],name)})
 assert.equal(downloads.length,0)
 assert.match(els['model-start'].textContent,/3\.17 GB/)
 const manual=new File(['own'],'gemma4.gguf')
 els['model-input'].files=[manual];els['model-input'].trigger('change')
 assert.equal(missingBytes({'gemma4.gguf':manual}),59763603)
 await els['model-start'].trigger('click')
 const models=await selection
 assert.equal(models['gemma4.gguf'],manual)
 assert.deepEqual(downloads,['japanese.tar.gz','yomi.gguf','words.tsv','tts.gguf'])
 assert.equal(els['model-files'].hidden,true)
 assert.equal(modelNames.every(n=>models[n]),true)
})
test('cancel stops download, retains manual route and permits explicit retry',async()=>{
 const d=fakeDOM(),{els}=d
 let count=0
 const selection=chooseModels(d,{},async(name,manager,progress,signal)=>{
  if(++count===1)await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
  return new File(['fixture'],name)
 })
 const first=els['model-start'].trigger('click')
 els['model-cancel'].trigger('click')
 await first
 assert.match(els['model-message'].textContent,/中止/)
 assert.equal(els['model-files'].hidden,false)
 els['model-input'].files=modelNames.map(n=>new File(['own'],n));els['model-input'].trigger('change')
 await els['model-start'].trigger('click')
 await selection
 assert.equal(count,1)
})
