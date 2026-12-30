import test from 'node:test'
import assert from 'node:assert/strict'
import {Recognition} from '../site/input.js'
import {Talker} from '../site/talker.js'
import {Dialogue} from '../site/dialogue.js'
const step=()=>new Promise(r=>setImmediate(r))
const card={name:'test',persona:'',tone:'',voice:'mio'}
test('a pending real encoder feed, not a fast final or small PCM feed qualifies',()=>{
 let output
 const api={listen(receive){output=receive;return {feed(){},end(){},close(){}}}}
 const r=new Recognition(api,()=>{},()=>{},()=>{}),turn={parts:[],words:[]}
 const frame=new Float32Array(320)
 r.push(turn,[frame,frame,frame,frame]);assert.equal(r.inflight.encoderDue,false)
 output({partial:'途中',stableTokenIds:[1,2],nextWindowSamples:100})
 r.push(turn,[frame,frame,frame,frame]);assert.equal(r.inflight.encoderDue,true)
 r.finish(turn);assert.equal(r.inflight.encoderDue,true)
 output({partial:'途中です',stableTokenIds:[1,2,3],nextWindowSamples:4000})
 assert.equal(r.inflight.end,true);assert.notEqual(r.inflight.encoderDue,true)
 r.close()
})
test('GO has no additional endpoint prefill barrier',()=>assert.equal(Talker.prototype.prefillAtEndpoint,undefined))
test('prefill must report zero samples; any model output fails qualification',async()=>{
 const d=new Dialogue({decode:async(b,s,c)=>c({choices:[{delta:{content:'wrong'}}],timings:{predicted_n:1}})},card,0,[],()=>{},()=>{})
 await assert.rejects(d.prefillStable('途中',new AbortController().signal),/uncertified/)
 assert.equal(d.history.length,0)
})
