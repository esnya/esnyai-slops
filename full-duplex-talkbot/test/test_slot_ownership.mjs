import test from 'node:test'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const path=process.env.TALKBOT_ASSETS?resolve(process.env.TALKBOT_ASSETS,'lib/engine.js'):new URL('../cpu-runtime/lib/engine.js',import.meta.url)
const {Wllama}=await import(typeof path==='string'?pathToFileURL(path):path)
globalThis.location={search:''}
const {ownSlots}=await import('../site/local.js')
const step=()=>new Promise(r=>setImmediate(r))
function pending(){let resolve;const wait=new Promise(r=>resolve=r);return {wait,resolve}}
test('request cancellation reaches the same native request while get_result is pending, once only',async()=>{
 const result=pending(),cancelled=pending(),controller=new AbortController(),calls=[]
 const owner={proxy:{wllamaAction(op,body){calls.push([op,body.req_id]);return result.wait}},cancelRequest(id){calls.push(['cancel',id]);return cancelled.wait}}
 const work=Wllama.prototype.getResponse.call(owner,{abortSignal:controller.signal,onData(){assert.fail('aborted content')}},true,17)
 await step();controller.abort();await step()
 assert.deepEqual(calls,[['get_result',17],['cancel',17]])
 result.resolve({data_json:'[]',has_more:false});cancelled.resolve()
 await assert.rejects(work);assert.deepEqual(calls,[['get_result',17],['cancel',17]])
})
test('normal final result never issues a cancellation',async()=>{
 let called=0
 const owner={proxy:{wllamaAction:async()=>({data_json:'',has_more:false})},cancelRequest(){called++}}
 await Wllama.prototype.getResponse.call(owner,{abortSignal:new AbortController().signal},true,30)
 assert.equal(called,0)
})
test('same slot waits actual old terminal but a separate classifier can run, queued aborted request never starts',async()=>{
 const calls=[],first=pending(),classified=pending()
 const run=ownSlots(async(body)=>{calls.push(body.name);if(body.name==='old')await first.wait;if(body.name==='class')await classified.wait})
 const old=run({id_slot:0,name:'old'},new AbortController().signal)
 const decide=run({id_slot:2,name:'class'},new AbortController().signal)
 const cancelled=new AbortController()
 const discarded=run({id_slot:0,name:'discard'},cancelled.signal)
 const next=run({id_slot:0,name:'next'},new AbortController().signal)
 cancelled.abort();await step();assert.deepEqual(calls,['old','class'])
 first.resolve();await old;await assert.rejects(discarded);await next
 assert.deepEqual(calls,['old','class','next'])
 classified.resolve();await decide
})
