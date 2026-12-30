import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Flow} from '../site/flow.js'
const tools=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url)))
const card={name:'凪',tone:'',persona:''}
function fixture(frame){
 const log=[],requests=[]
 const api={streamTurns:true,async decode(body,signal,cb){
  requests.push(body)
  if(body.max_tokens===0)return cb({timings:{predicted_n:0},choices:[]})
  cb({choices:[{delta:{content:frame},finish_reason:'stop'}]})
 }}
 const f=new Flow(api,card,0,tools,(k,v)=>log.push([k,v]),()=>{})
 return {f,log,requests}
}
test('active timer offers cancellation, never a second start; ordinary speech stays available',async()=>{
 const {f,requests}=fixture('「わかった。」')
 try{
  f.jobs.execute({name:'timer',data:{seconds:25}})
  const d=f.draft('問い合わせ',new AbortController())
  await d.adopt(new AbortController().signal,()=>{})
  assert.match(requests[0].grammar,/"cancel_timer\(\)"/)
  assert.doesNotMatch(requests[0].grammar,/"timer\("/)
  assert.match(requests[0].grammar,/「/)
  assert.ok(f.jobs.active.has('timer'))
 }finally{f.close()}
})
test('offered call is rechecked against current job state at transfer',async()=>{
 const {f,log}=fixture('timer(8)')
 try{
  const d=f.draft('もう一件',new AbortController())
  f.jobs.execute({name:'timer',data:{seconds:32}})
  await f.reply('もう一件','',new AbortController().signal,()=>{},{microphone:true,draft:d,allow:true})
  assert.deepEqual(log.map(x=>x[0]),['job','rejected'])
 }finally{f.close()}
})
test('interrupted receipt in history retains the operation and executor result even if inaudible',async()=>{
 const {f}=fixture('timer(53)')
 try{
  await f.reply('予約','',new AbortController().signal,()=>{},{microphone:true,allow:true,onReceipt:r=>f.commit('予約','',r)})
  assert.equal(f.context('何を予約したの').at(-1).content,'何を予約したの')
  const event=f.context('何を予約したの').at(-2)
  assert.equal(event.content,'')
  assert.deepEqual(event.tool_calls[0].function,{name:'timer',arguments:{seconds:53}})
  assert.deepEqual(event.tool_responses,[{name:'timer',response:'53秒のタイマーを開始した'}])
 }finally{f.close()}
})
test('floor demonstrations in the payload branch are actual speech with no placeholder',()=>{
 const {f}=fixture('')
 const messages=f.context('声','聞こえた部分')
 const yes=messages.filter(m=>m.role==='assistant'&&m.content.startsWith('1'))
 assert.ok(yes.length)
 for(const m of yes)assert.match(m.content,/^1[ぁ-ヿ一-龥].+[。？]$/)
 assert.ok(!messages.some(m=>m.content.includes('短い返答')))
 assert.deepEqual(messages,f.context('声','聞こえた部分'))
})


test('pauses stay inside one user turn in the current question and committed history',()=>{
 const {f}=fixture('')
 const q='駅で待とう、時間は何時がいい'
 const user={role:'user',content:q}
 assert.deepEqual(f.context(q).slice(1),[user])
 assert.equal(f.history.length,0)
 f.commit(q,'午後、三時にしよう。')
 assert.deepEqual(f.context('それなら、どの駅？').slice(1),[
  user,{role:'assistant',content:'午後、三時にしよう。'},{role:'user',content:'それなら、どの駅？'}
 ])
 f.close()
})
test('a revised ASR suffix leaves one user message in warm and sealed prompts',async()=>{
 const {f,requests}=fixture('うん。')
 const signal=new AbortController().signal
 await f.warm('明日は、午後',signal)
 const draft=f.draft('明日は、朝にして',new AbortController())
 await draft.adopt(signal,()=>{})
 for(const [i,q]of ['明日は、午後','明日は、朝にして'].entries()){
  assert.deepEqual(requests[i].messages.slice(1),[{role:'user',content:q}])
  assert.equal(requests[i].open_prompt.split('<|turn>user').length-1,1)
 }
 assert.equal(f.history.length,0)
 f.close()
})

test('a solo text turn uses the same constrained clock call without attaching a microphone',async()=>{
 const {Talker}=await import('../site/talker.js')
 const events=[],requests=[]
 const api={streamTurns:true,async decode(body,signal,cb){
  requests.push(body)
  cb({choices:[{delta:{content:requests.length===1?'clock()':'青です。'},finish_reason:'stop'}]})
 }}
 const bot=new Talker(api,card,0,tools.filter(t=>t.function.name==='clock'),(e,v)=>events.push([e,v]))
 bot.ctx={currentTime:0}
 await bot.writeText('今何時ですか？',{silent:true})
 await bot.writeText('時計の絵に合う色は？',{silent:true})
 assert.equal(requests.length,2)
 assert.match(requests[0].grammar,/clock\(\)/)
 assert.deepEqual(events.filter(([k])=>k==='tool').map(([,v])=>v.kind),['clock'])
 assert.match(bot.dialogue.history[0].answer,/^[0-9]+:[0-9]+。$/)
 assert.equal(bot.dialogue.history[1].answer,'青です。')
 bot.dialogue.close()
})
