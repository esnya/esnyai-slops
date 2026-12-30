import test from 'node:test'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {readFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
const config=new URL('./.assets',import.meta.url)
const path=resolve(process.env.TALKBOT_ASSETS||(existsSync(config)?readFileSync(config,'utf8').trim():'assets'),'lib/engine.js')
const Wllama=existsSync(path)?(await import(pathToFileURL(path))).Wllama:null
const integration=Wllama?test:test.skip
globalThis.location={search:''}
const {ownSlots}=await import('../site/local.js')
const step=()=>new Promise(r=>setImmediate(r))
function pending(){let resolve;const wait=new Promise(r=>resolve=r);return {wait,resolve}}
integration('request cancellation reaches the same native request while get_result is pending, once only',async()=>{
 const result=pending(),cancelled=pending(),controller=new AbortController(),calls=[]
 const owner={proxy:{wllamaAction(op,body){calls.push([op,body.req_id]);return result.wait}},cancelRequest(id){calls.push(['cancel',id]);return cancelled.wait}}
 const work=Wllama.prototype.getResponse.call(owner,{abortSignal:controller.signal,onData(){assert.fail('aborted content')}},true,17)
 await step();controller.abort();await step()
 assert.deepEqual(calls,[['get_result',17],['cancel',17]])
 result.resolve({data_json:'[]',has_more:false});cancelled.resolve()
 await assert.rejects(work);assert.deepEqual(calls,[['get_result',17],['cancel',17]])
})
integration('normal final result never issues a cancellation',async()=>{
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
