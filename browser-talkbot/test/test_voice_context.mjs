import test from 'node:test'
import assert from 'node:assert/strict'
import {Dialogue} from '../site/dialogue.js'
import {Talker} from '../site/talker.js'
import {readFileSync} from 'node:fs'
const tools=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url)))
const card={name:'A',persona:'',tone:''},noop=()=>{}
const ctl=()=>new AbortController()
test('an actual timer status is spoken once, without a second completion, and remains cancellable',async()=>{
 const calls=[],heard=[],events=[]
 const d=new Dialogue({streamTurns:true,protocolGuard:true,async decode(body,signal,cb){
  calls.push(body)
  const f=calls.length===1?{name:'timer',arguments:'{"seconds":12}'}:{name:'cancel_timer',arguments:'{}'}
  cb({choices:[{delta:{tool_calls:[{id:'id'+calls.length,function:f}]}}]})
 }},card,0,tools,(...e)=>events.push(e),noop)
 try{
  let receipt
  const reply=async(q,draft)=>d.reply(q,'',ctl().signal,t=>heard.push(t),{voice:true,draft,onReceipt:r=>receipt=r})
  const draft=d.draft('始める',ctl())
  await new Promise(r=>setImmediate(r))
  assert.equal(d.jobs.active.size,0)
  await reply('始める',draft)
  assert.ok(d.jobs.active.has('timer'))
  d.commit('始める',heard[0],receipt)
  assert.equal(heard[0],receipt[1].content+'。')
  await reply('取り消す')
  assert.equal(d.jobs.active.size,0)
  assert.deepEqual(events.filter(([k])=>k==='job').map(e=>e[1].state),['running','cancelled'])
  assert.equal(heard[1],receipt[1].content+'。')
  assert.equal(calls.length,2)
  assert.ok(calls[1].messages.some(m=>m.role==='tool'&&m.tool_call_id==='id1'))
 }finally{d.close()}
})
test('the same voice request is used for stable cache, draft and ordinary reply',async()=>{
 const calls=[]
 const d=new Dialogue({streamTurns:true,async decode(b,s,cb){
  calls.push(b);cb({timings:{predicted_n:0}})
 }},card,0,tools,noop,noop)
 d.commit('駅から歩くよ','交差点で右へ。')
 d.commit('そこで止めて','')
 await d.prefillStable('どう',ctl().signal)
 const draft=d.draft('どうする',ctl())
 await d.reply('どうする','',ctl().signal,noop,{voice:true,draft})
 await d.reply('どうする','',ctl().signal,noop,{voice:true})
 assert.equal(calls.length,3)
 assert.deepEqual(calls[1],calls[2])
 assert.deepEqual(calls[0].messages.slice(0,-1),calls[1].messages.slice(0,-1))
 assert.ok(calls[1].messages.at(-1).content.startsWith(calls[0].messages.at(-1).content))
 assert.ok(calls[1].messages.at(-1).content.endsWith('今の発言：どうする'))
 assert.equal(d.history.length,2)
 assert.equal(d.history.at(-1).answer,'')
})
test('a tentative operation never starts when the speaker continues or retracts',async()=>{
 const d=new Dialogue({streamTurns:true,async decode(b,s,cb){
  cb({choices:[{delta:{tool_calls:[{id:'pending',function:{name:'timer',arguments:'{"seconds":8}'}}]}}]})
 }},card,0,tools,noop,noop)
 try{
  const draft=d.draft('開始',ctl())
  await new Promise(r=>setImmediate(r))
  draft.controller.abort()
  assert.equal(d.jobs.active.size,0);assert.equal(d.history.length,0)
 }finally{d.close()}
})
