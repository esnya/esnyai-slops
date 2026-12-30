import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Flow} from '../site/flow.js'
const time=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url))).filter(x=>x.function.name==='clock')
const card={name:'一人',tone:'',persona:''}
const signal=()=>new AbortController().signal
const noop=()=>{}
test('semantic slots do not override a speaker’s decoder identity',async()=>{
 const seen=[]
 for(const side of [0,1]){
  const f=new Flow({async decode(body,s,cb,owner){
   seen.push([owner,body.id_slot]);cb({timings:{predicted_n:0}})
  }},card,side,time,noop,noop)
  await f.warm('明日',signal())
  await f.warm('昨日',signal(),'話していた')
  f.close()
 }
 assert.deepEqual(seen,[[0,0],[0,2],[1,1],[1,2]])
})
test('clock-only speech has one callable operation and no scheduled jobs',async()=>{
 const called=[],heard=[]
 const f=new Flow({async decode(body,s,cb){
  assert.match(body.grammar,/clock/)
  assert.doesNotMatch(body.grammar,/timer|search|calculate|reflect/)
  assert.doesNotMatch(body.messages[0].content,/timer\(|reflect\(/)
  cb({choices:[{delta:{content:'clock()'}}]})
 }},card,0,time,(k,v)=>{if(k==='tool')called.push(v.kind)},noop)
 await f.reply('今何時','',signal(),v=>heard.push(v),{microphone:true,allow:true})
 assert.deepEqual(called,['clock'])
 assert.match(heard.join(''),/^\d{1,2}:\d{2}。$/)
 assert.equal(f.jobs.active.size,0)
 f.close()
})
