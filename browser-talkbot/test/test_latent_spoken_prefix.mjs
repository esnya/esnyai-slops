import test from 'node:test'
import assert from 'node:assert/strict'
import {Flow} from '../site/flow.js'
test('spoken interjection goes into current assistant prefix, never into emitted continuation or user prompt',async()=>{
 const calls=[],heard=[],f=new Flow({streamTurns:true,protocolGuard:true,async decode(b,s,cb){
  calls.push(b);cb({choices:[{delta:{content:'Everest.'}}]})
 }},{name:'Test',filler:'ふむ、'},0,[],()=>{},()=>{})
 await f.continueSpoken('highest mountain?', 'ふむ、',new AbortController().signal,s=>heard.push(s))
 assert.equal(calls[0].open_prompt.endsWith('<|turn>model\nふむ、'),true)
 assert.equal(calls[0].open_prompt.includes('highest mountain?<turn|>'),true)
 assert.equal(calls[0].cache_prompt,true);assert.deepEqual(heard,['Everest.']);assert.equal(f.history.length,0)
 await assert.rejects(f.continueSpoken('highest mountain?','different',new AbortController().signal,()=>{}))
 assert.equal(calls.length,1);f.close()
})
