import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {checkedSmall,acquireGemma,modelSources,cachedModels} from '../site/model-download.js'

function memory(t){
 const fetch=globalThis.fetch,caches=globalThis.caches
 const data=new Map(),cache={
  match:async url=>data.get(url)?.clone(),
  put:async(url,r)=>data.set(url,r),
  delete:async url=>data.delete(url),
  keys:async()=>[...data.keys()].map(url=>({url}))
 }
 globalThis.caches={open:async()=>cache}
 t.after(()=>{globalThis.fetch=fetch;globalThis.caches=caches})
 return {data,cache}
}
const payload=Buffer.from('abc')
const spec={url:modelSources['words.tsv'].url,bytes:3,sha:createHash('sha256').update(payload).digest('hex')}
test('reuse a verified voice asset and repair a same-length corruption once',async t=>{
 const {data}=memory(t)
 let calls=0
 globalThis.fetch=async()=>{calls++;return new Response(payload)}
 const load=()=>checkedSmall(spec,()=>{})
 await load();await load()
 assert.equal(calls,1)
 assert.equal((await cachedModels({}))['words.tsv'],true)
 data.set(spec.url,new Response('bad'))
 assert.deepEqual(await load(),new Uint8Array(payload))
 await load();assert.equal(calls,2)
 await checkedSmall({...spec,url:spec.url+'?v=2'},()=>{})
 assert.equal(calls,3)
})
test('a denied cache write still allows the current session',async t=>{
 const {cache}=memory(t);let warned=false
 cache.put=async()=>{throw new Error('quota')}
 globalThis.fetch=async()=>new Response(payload)
 assert.deepEqual(await checkedSmall(spec,()=>{},undefined,()=>{warned=true}),new Uint8Array(payload))
 assert.ok(warned)
})
test('cancelled verification keeps the original copy',async t=>{
 const {data}=memory(t)
 data.set(spec.url,new Response(payload))
 globalThis.fetch=async()=>assert.fail('unexpected download')
 await assert.rejects(checkedSmall(spec,()=>{},AbortSignal.abort()),{name:'AbortError'})
 assert.ok(data.has(spec.url))
})
test('OPFS hit never needs the remote pointer, eviction needs a new choice',async t=>{
 memory(t)
 globalThis.fetch=async()=>assert.fail('unexpected download')
 const g=modelSources['gemma4.gguf'],file={size:g.bytes}
 const model={url:g.url,size:g.bytes,files:[{metadata:{sha256:g.sha}}],open:async()=>[file]}
 const manager={getModels:async()=>[model]}
 assert.equal(await acquireGemma(manager,g,()=>{},undefined,true),file)
 model.files[0].metadata.sha256='wrong revision'
 await assert.rejects(acquireGemma(manager,g,()=>{},undefined,true),/取得容量/)
})
