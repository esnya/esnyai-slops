import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Flow} from '../site/flow.js'
const tools=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url)))
function make(...outputs){
 const log=[],requests=[],receipts=[],out=[]
 const f=new Flow({streamTurns:true,protocolGuard:true,async decode(body,s,callback){
  requests.push(body)
  const [tokens,finish_reason='stop']=outputs.shift()
  for(const content of tokens)callback({choices:[{delta:{content}}]})
  callback({choices:[{finish_reason}]})
 }},{name:'凪',persona:'',tone:''},0,tools,(...e)=>log.push(e),()=>{})
 const reply=(draft,allow=true)=>f.reply('現在の入力','',new AbortController().signal,x=>out.push(x),{microphone:true,draft,allow,onReceipt:r=>receipts.push(r)})
 return {f,log,requests,receipts,out,reply}
}
test('overlap transfers the original stream, without replaying a command inside speech',async()=>{
 const {f,reply,requests,log,out}=make([['1','「タイマーの例は','timer(72)','です。」']])
 const d=f.draft('例',new AbortController(),'例','時刻')
 assert.equal(await d.floor,'SPEAK')
 assert.deepEqual(out,[])
 await reply(d)
 assert.equal(requests.length,1);assert.equal(requests[0].id_slot,2)
 assert.equal(out.join(''),'タイマーの例はtimer(72)です。')
 assert.deepEqual(log,[])
})
test('withdrawn draft has no job, no audible prefix and no transcript',async()=>{
 const {f,reply,log,out}=make([['timer(24)']])
 const c=new AbortController()
 const d=f.draft('仮',c)
 await Promise.resolve();c.abort()
 await assert.rejects(reply(d))
 assert.deepEqual([log,out,f.history],[[],[],[]])
})
test('overlap first symbol requires no second decoding for continue or stop',async()=>{
 for(const [symbol,action] of [['0','LISTEN'],['2','YIELD']]){
  const {f,log,out,requests}=make([[symbol]])
  const d=f.draft('相手',new AbortController(),'相手','再生中')
  assert.equal(await d.floor,action)
  assert.deepEqual([log,out,requests.length],[[],[],1])
 }
})
test('one operation, one job transition, actual receipt, no completion model',async()=>{
 const {f,reply,requests,receipts,log,out}=make([['tim','er(4','2)']],[['cancel_timer()']])
 try{
  const d=f.draft('依頼',new AbortController())
  await Promise.resolve()
  assert.equal(f.jobs.active.size,0)
  await reply(d)
  assert.equal(f.jobs.active.size,1)
  await reply()
  assert.equal(f.jobs.active.size,0)
  assert.deepEqual(log.filter(x=>x[0]==='job').map(x=>x[1].state),['running','cancelled'])
  assert.deepEqual(out,receipts.map(([c,r])=>{assert.equal(c.tool_calls[0].id,r.tool_call_id);return r.content+'。'}))
  assert.equal(requests.length,2);assert.equal(receipts.length,2)
 }finally{f.close()}
})
test('no job on low confidence, malformed, multiple or truncated output',async()=>{
 for(const [v,reason,allow] of [['timer(42)','stop',false],['timer(-1)'],['timer(7)\ntimer(8)'],['timer(12)','length'],['timer(42']]){
  const {f,reply,log,receipts}=make([[v],reason])
  try{
   await reply(undefined,allow)
   assert.equal(f.jobs.active.size,0);assert.equal(receipts.length,0)
   assert.deepEqual(log.map(x=>x[0]),['rejected'])
  }finally{f.close()}
 }
})

test('adoption consumes a sealed operation once even before result delivery',async()=>{
 const {f,log,reply,requests}=make([['1timer(49)']])
 try{
  const d=f.draft('依頼',new AbortController(),'依頼','直前の発話')
  assert.equal(await d.floor,'SPEAK')
  const results=await Promise.allSettled([reply(d),reply(d)])
  assert.deepEqual(results.map(x=>x.status),['fulfilled','rejected'])
  assert.equal(log.filter(x=>x[0]==='tool').length,1)
  assert.equal(requests.length,1)
 }finally{f.close()}
})
