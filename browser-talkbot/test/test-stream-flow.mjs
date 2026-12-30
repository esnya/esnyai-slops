import test from 'node:test'
import assert from 'node:assert/strict'
import {SpeechPlan} from '../site/speech-plan.js'
import {warmVoice} from '../site/speech-queue.js'
import {Talker} from '../site/talker.js'
const next=()=>new Promise(r=>setImmediate(r))
const card={name:'A',persona:'',tone:''}
const fresh=decode=>new Talker({streamTurns:true,asr:'vosk',staticCache:true,decode},card,0,[],()=>{})
test('one optional early Japanese break retains the exact text at every token boundary',()=>{
 for(const [text,head] of [
  ['駅前には広場があります。','駅前には'],['空港に到着したら、駅に向かうよ。','空港に'],
  ['カレーは明日だね。','カレーは'],['会議にはお茶も出すよ。','会議には'],['今日にする。'],['2,000円に変更。'],['生ビール、待ってるよ。'],['昨日は、晴れ。']
 ])for(let i=0;i<=text.length;i++){
  const plan=new SpeechPlan(true),parts=[]
  const emit=(s,leading)=>parts.push([s,leading])
  plan.push(text.slice(0,i),emit);plan.push(text.slice(i),emit);plan.flush(emit)
  assert.equal(parts.map(p=>p[0]).join(''),text)
  assert.deepEqual(parts.filter(p=>p[1]),head?[[head,true]]:[])
 }
})
test('warm audio never changes wording, voice or signal ownership',async()=>{
 const jobs=[]
 const api={async speak(s,id){jobs.push([s,id]);return Float32Array.of(jobs.length)}}
 await warmVoice(api,'speaker1')
 assert.equal(jobs.length,1)
 const text=jobs[0][0]
 const a=await api.speak(text,'speaker1');a[0]=0
 assert.equal((await api.speak(text,'speaker1'))[0],1)
 assert.equal((await api.speak(text,'speaker2'))[0],2)
 assert.equal((await api.speak(text+'続き','speaker1'))[0],3)
 await assert.rejects(api.speak(text,'speaker1',AbortSignal.abort()),{name:'AbortError'})
 assert.equal(jobs.length,3)
})
test('no backlog, no replay or divergent cache branch, no sampling while streaming',async()=>{
 const calls=[]
 const bot=fresh(async(b,s,cb)=>{calls.push(b);cb({timings:{predicted_n:0}})})
 const t={}
 bot.cachePrefix(t,'空港');bot.cachePrefix(t,'空港まで');await next()
 bot.cachePrefix(t,'空港');bot.cachePrefix(t,'海に行く');await next()
 bot.cachePrefix(t,'空港までの');await next()
 assert.deepEqual(calls.map(c=>c.messages.at(-1).content),['空港','空港までの'])
 assert.ok(calls.every(c=>!c.max_tokens&&c.n_predict===0))
 assert.deepEqual(bot.dialogue.history,[])
})
test('one hold uses only completed phrases, one final decision uses matching context',async()=>{
 const calls=[]
 const bot=fresh(async(b,s,cb)=>{
  calls.push(b)
  if(b.grammar)cb({choices:[{delta:{content:'0'}}]})
  else cb({timings:{predicted_n:0}})
 })
 bot.ctx={currentTime:1}
 bot.cut=()=>{}
 const controller=new AbortController()
 bot.current={q:'教えて',controller,queue:[{line:'ここまで。',at:-1,end:0},{line:'説明するね。',at:0,end:2,pcm:new Float32Array(48000)},{line:'まだ秘密',at:2,end:3,pcm:new Float32Array(24000)}]}
 bot.hold();bot.hold();await next()
 assert.equal(calls.length,1)
 assert.equal(calls[0].id_slot,2);assert.equal(calls[0].max_tokens,0)
 assert.deepEqual(calls[0].messages.slice(-3,-1),[{role:'user',content:'教えて'},{role:'assistant',content:'ここまで。'}])
 assert.doesNotMatch(calls[0].open_prompt,/説明するね|まだ秘密/)
 const d=bot.dialogue.overlapDraft('なるほど',controller,'なるほど',bot.current.hold.snapshot)
 assert.equal(await d.floor,'LISTEN')
 assert.ok(calls[1].open_prompt.startsWith(calls[0].open_prompt))
 assert.doesNotMatch(calls[1].open_prompt,/説明するね|まだ秘密/)
 assert.equal(calls.length,2);assert.equal(calls[1].messages.at(-1).content,calls[0].messages.at(-1).content+'なるほど')
 assert.deepEqual(bot.dialogue.history,[])
})
