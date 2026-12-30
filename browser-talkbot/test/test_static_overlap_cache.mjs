import test from 'node:test'
import assert from 'node:assert/strict'
import {Dialogue} from '../site/dialogue.js'
const card={name:'test',persona:'',tone:''},signal=new AbortController().signal
const no=()=>{}
test('static overlap preparation evaluates exact classification prefix, samples no output, dispatches no tool',async()=>{
 const calls=[],events=[];const backend={staticCache:true,async decode(body,signal,cb){calls.push(body);if(body.max_tokens===1)cb({choices:[{delta:{content:'2'}}]})}}
 const d=new Dialogue(backend,card,0,[],(k,v)=>events.push([k,v]),no)
 await d.primeOverlap(signal)
 assert.equal(calls[0].id_slot,2);assert.equal(calls[0].max_tokens,0);assert.equal(calls[0].n_predict,0);assert.equal(calls[0].add_generation_prompt,false);assert.equal(calls[0].tools,undefined)
 assert.equal(await d.overlap('止め',signal,'明日の予定'), 'YIELD')
 assert.deepEqual(calls[0].messages[0],calls[1].messages[0]);assert.ok(calls[1].messages[1].content.startsWith(calls[0].messages[1].content));assert.equal(calls[1].id_slot,2);assert.equal(calls[1].max_tokens,1);assert.deepEqual(events,[]);assert.deepEqual(d.history,[])
})
test('native prime retains established contract and local patched runtime warms one actual generation token',async()=>{
 for(const local of [false,true]){let body;const d=new Dialogue({staticCache:local,async decode(b){body=b}},card,0,[],no,no);await d.prime(signal);assert.equal(body.max_tokens,1);assert.equal(body.n_predict,local?undefined:0)}
})
