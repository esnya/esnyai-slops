import test from 'node:test'
import assert from 'node:assert/strict'
import {Recognition,cacheablePrefix} from '../site/input.js'
import {Talker} from '../site/talker.js'
test('ACKs are not evidence, Unicode revisions never split a code point',()=>{
 assert.equal(cacheablePrefix('月曜','月曜'),'')
 assert.equal(cacheablePrefix('月曜に','火曜も'),'')
 assert.equal(cacheablePrefix('明日私が','明日私と'),'明日私')
 assert.equal(cacheablePrefix('店で🍞','店で🍵'),'店で')
 assert.equal(cacheablePrefix('先に','先に','先に'),'先に')
 assert.equal(cacheablePrefix('','別の場所','先に'),'')
})
test('a Moonshine completion is a prefix hint, never appended again to the final',()=>{
 let send,final
 const hints=[],noop=()=>{}
 const a=new Recognition({listen(cb){send=cb;return{feed:noop,end:noop,close:noop}}},(t,q,n,fixed)=>hints.push([q,fixed]),t=>final=t.parts.join(''),noop)
 const t={parts:['先に'],words:[]}
 a.push(t,Array(4).fill(new Float32Array(320)))
 send({partial:'行く 次',confirmed:'行く'})
 assert.deepEqual(hints,[['先に行く次','先に行く']])
 assert.equal(final,undefined)
 a.finish(t);send({text:'行くよ'})
 assert.equal(final,'先に行くよ')
})
test('browser Vosk prefix evaluation samples nothing and dispatches no job',async()=>{
 const calls=[],events=[]
 const t=new Talker({asr:'vosk',streamTurns:true,staticCache:true,async decode(body,signal,cb){
   calls.push(body);cb({timings:{predicted_n:0}})
 }},{name:'A',persona:'',tone:''},0,[],k=>events.push(k))
 const turn={}
 t.cachePrefix(turn,'最初',undefined,'revision');t.cachePrefix(turn,'最初の',undefined,'revision')
 await new Promise(r=>setImmediate(r))
 assert.equal(calls.length,1)
 assert.equal(calls[0].max_tokens,0);assert.equal(calls[0].n_predict,0)
 assert.deepEqual(events,['prefixBegin','prefixDone'])
 assert.equal(t.dialogue.jobs.active.size,0);assert.equal(t.dialogue.history.length,0)
})

test('a busy browser prefill coalesces pending input and never queues behind an endpoint',async()=>{
 const calls=[],finish=[]
 const t=new Talker({asr:'vosk',streamTurns:true,staticCache:true,prefixBatch:5,
  decode(body,signal,cb){calls.push(body);return new Promise(ok=>finish.push(()=>{cb({timings:{predicted_n:0}});ok()}))}
 },{name:'A',persona:'',tone:''},0,[],()=>{})
 const tick=()=>new Promise(r=>setImmediate(r)),turn={parts:[]}
 const hint=(q,e='revision')=>t.cachePrefix(turn,q,undefined,e)
 hint('明日');hint('明日の');hint('明日の予定');hint('明日の予定を確認')
 assert.equal(calls.length,1)
 finish.shift()();await tick()
 assert.equal(calls.length,2)
 assert.ok(calls[1].open_prompt.endsWith('明日の予定を確認'))
 finish.shift()();await tick()
 hint('明日の予定を確認し')
 assert.equal(calls.length,2)
 hint('明日の予定を確認したい','boundary')
 assert.equal(calls.length,3)
 assert.ok(calls[2].open_prompt.endsWith('<|turn>model\n'))
 hint('明日の予定を確認したいんだけど')
 turn.released=true
 finish.shift()();await tick()
 assert.equal(calls.length,3)
 assert.equal(t.dialogue.history.length,0)
 assert.equal(t.prefill,null)
})
