import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Talker} from '../site/talker.js'
const tools=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url)))
const card={name:'凪',tone:'',persona:''}
const step=()=>new Promise(r=>setImmediate(r))
const noop=()=>{}
function fixture(token){
 const requests=[],audio=[]
 const api={streamTurns:true,asr:'vosk',async decode(b,s,cb){
  requests.push(b)
  cb({choices:[{delta:{content:b.max_tokens?token:''},finish_reason:'stop'}],timings:{predicted_n:b.max_tokens?1:0}})
 },async speak(line){audio.push(line);return new Float32Array(24000)}}
 const bot=new Talker(api,card,0,tools,noop)
 bot.ctx={sampleRate:48000,currentTime:0,createBuffer:()=>({duration:1,copyToChannel:noop}),createBufferSource:()=>({connect:noop,disconnect:noop,start:noop,stop(){this.onended?.()}})}
 bot.input={active:false,waiting:false}
 return {bot,requests,audio}
}
test('no transient action warmup on playback, actual overlap gets its exact receipt once',async()=>{
 const {bot,requests,audio}=fixture('timer(37)')
 const p=bot.writeText('タイマーをお願い',{turn:{parts:[]}})
 try{
  await step();await step()
  assert.equal(requests.length,1)
  assert.equal(audio.length,1)
  assert.ok(bot.dialogue.jobs.active.has('timer'))
  bot.ctx.currentTime=.4
  bot.hold();await step()
  assert.equal(requests.length,2)
  assert.equal(requests[1].max_tokens,0)
  assert.equal(requests[1].id_slot,2)
  assert.equal(requests[1].messages.at(-2).content,'')
  assert.equal(requests[1].messages.at(-2).tool_responses[0].response,'37秒のタイマーを開始した')
  assert.equal(audio.length,1)
 }finally{bot.stop();await p;bot.dialogue.close()}
})
test('regular conversation still prepares overlap context at the first clip',async()=>{
 const {bot,requests}=fixture('昼過ぎだよ。')
 const p=bot.writeText('いつ頃？',{turn:{parts:[]}})
 try{
  await step();await step()
  assert.equal(requests.length,2)
  assert.equal(requests[1].id_slot,2)
  assert.equal(requests[1].max_tokens,0)
  assert.deepEqual(requests[1].messages.at(-2),{role:'assistant',content:''})
 }finally{bot.stop();await p;bot.dialogue.close()}
})

test('at GO only the occupied turn may use cached audio; no synthesis or model wait', async()=>{
 const {bot,audio,requests}=fixture('美術館はどう？')
 const events=[],turn={parts:['雨の日は？']}
 bot.card={...bot.card,voice:'mio',filler:'えっと、'}
 bot.api.staticCache=true
 bot.emit=(k,v)=>events.push([k,v])
 bot.api.sample=(line,id)=>line==='えっと、'&&id==='mio'?Float32Array.of(.6):null
 bot.prefill=Object.assign(new AbortController(),{turn})
 let unblock
 const gate=new Promise(r=>unblock=r),run=bot.api.decode
 bot.api.decode=async(...args)=>{await gate;return run(...args)}
 const task=bot.writeText('雨の日は？',{turn})
 assert.equal(events.filter(([k])=>k==='filler').length,1)
 assert.equal(bot.current.queue[0].at,128/48000)
 assert.equal(bot.current.queue[0].line,'')
 assert.equal(bot.snapshot().answer,'')
 assert.deepEqual(audio,[])
 assert.deepEqual(requests,[])
 unblock();await step();await step()
 assert.equal(requests.length,1)
 assert.equal(bot.current.queue[1].at,bot.current.queue[0].end)
 assert.equal(audio.includes('えっと、'),false)
 bot.stop();await task;bot.dialogue.close()
})
for(const reason of ['idle','other','overlap','silent','unclear','missing','staged']){
 test('no GO sound on '+reason,async()=>{
  const {bot}=fixture('回答。'),turn={parts:['質問']}
  bot.api.staticCache=true
  bot.card={...bot.card,filler:'短音'}
  const events=[]
  bot.emit=k=>events.push(k)
  bot.api.sample=()=>reason==='missing'?null:Float32Array.of(.25)
  if(reason!=='idle')bot.prefill=Object.assign(new AbortController(),{turn:reason==='other'?{}:turn})
  const draft=reason==='staged'?{async adopt(s,consume){consume('回答。');return {text:'回答。'}}}:undefined
  const task=bot.writeText('質問',{turn,draft,[reason]:true})
  await step()
  assert.equal(events.includes('filler'),false)
  bot.stop();await task;bot.dialogue.close()
 })
}
test('revision mode does not cue at a tentative endpoint; actual continuing reply can use the idle output bus',async()=>{
 const {bot}=fixture('')
 const events=[],turn={parts:['将来について']}
 bot.card={...bot.card,voice:'mio',filler:'えっと、'}
 bot.api.staticCache=true
 bot.api.sample=()=>new Float32Array(8000)
 bot.api.estimateVoiceWait=()=>800
 bot.emit=(k,v)=>events.push([k,v])
 let send,finish
 bot.api.decode=async(body,signal,cb)=>{
  send=content=>cb({choices:[{delta:{content}}]})
  await new Promise(r=>finish=r)
  cb({choices:[{finish_reason:'stop'}]})
 }
 const task=bot.writeText('将来について',{turn,tail:480})
 await step()
 assert.ok(send)
 assert.equal(events.some(([k])=>k==='filler'),false)
 send('未来');await step()
 assert.equal(events.some(([k])=>k==='filler'),false)
 send('都市');await step()
 assert.equal(events.filter(([k])=>k==='filler').length,1)
 bot.stop();finish();await task;bot.dialogue.close()
})
