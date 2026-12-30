import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Dialogue} from '../site/dialogue.js'
import {Talker} from '../site/talker.js'
import {Jobs,calculate,toolsFor,parseCall} from '../site/functions.js'
import {Recognition,decide} from '../site/input.js'
const data=name=>JSON.parse(readFileSync(new URL('../site/'+name+'.json',import.meta.url)))
const tools=data('tools'),cast=data('cast')
const no=()=>{}
const signal=new AbortController().signal
const call=(name,args='{}')=>({id:'request',index:0,function:{name,arguments:args}})
const create=api=>new Dialogue(api,cast.鉄丸,0,tools,no,no)
test('the initial prompt reaches only the first participant, with the usual capabilities',()=>{
 const make=side=>new Dialogue({},cast[side?'ルルカ':'鉄丸'],side,tools,no,no)
 const a=make(0),b=make(1)
 a.commit('夜の商店街','古道具屋だ')
 assert.ok(!a.system.content.includes('夜の商店街'))
 assert.ok(!JSON.stringify(b.messages('え？')).includes('夜の商店街'))
 assert.equal(b.messages('え？').length,2)
 assert.deepEqual(b.tools,a.tools)
 assert.deepEqual(a.tools,tools)
 assert.ok(!toolsFor(tools,false).some(t=>t.function.name==='search'))
 assert.equal(toolsFor(tools,true).at(-1).function.name,'search')
})
test('ordinary dialogue needs one main decode and no action classification',async()=>{
 for(const q of ['さあ','今日の運勢は大吉だよ','もう一回行ってほしいな']){
  const requests=[],out=[]
  const d=create({decode:async(body,s,cb)=>{
   requests.push(body)
   cb({choices:[{delta:{content:'そうだね。'}}]})
  }})
  await d.reply(q,'',signal,x=>out.push(x))
  assert.equal(requests.length,1)
  assert.equal(requests[0].messages.at(-1).content,q)
  assert.equal(requests[0].grammar,undefined)
  assert.equal(requests[0].tool_choice,'auto')
  assert.deepEqual(out,['そうだね。'])
 }
})
test('text or incomplete structured calls cannot run a tool',async()=>{
 for(const [delta,reason] of [[{content:'timer(30)'},'stop'],[{tool_calls:[call('timer','{"seconds":30}')]},'length']]){
  let ran=false,n=0
  const d=create({decode:async(body,s,cb)=>{if(!n++)cb({choices:[{delta,finish_reason:reason}]})}})
  d.jobs.execute=()=>{ran=true}
  await d.reply('試験','',signal,no)
  assert.equal(ran,false)
 }
})
test('tool deltas are assembled before dispatch, arguments are never speech',async()=>{
 let n=0,calls=0,spoken=''
 const d=create({decode:async(body,s,cb)=>{
  if(!n++){
   cb({choices:[{delta:{tool_calls:[call('calculate','{"expr')]}}]})
   cb({choices:[{delta:{tool_calls:[{index:0,function:{arguments:'ession":"123*456"}'}}]},finish_reason:'tool_calls'}]})
  }else{
   assert.equal(body.tools,undefined)
   assert.equal(body.messages.at(-2).role,'tool')
   assert.equal(body.messages.at(-1).role,'assistant')
   assert.match(body.messages.at(-1).content,/56088/)
   cb({choices:[{delta:{content:'だぜ。'}}]})
  }
 }})
 const execute=d.jobs.execute.bind(d.jobs)
 d.jobs.execute=(...args)=>{calls++;return execute(...args)}
 await d.reply('計算して','',signal,t=>spoken+=t)
 assert.equal(calls,1)
 assert.equal(spoken,'56088だぜ。')
})
test('disabled operations and malformed parameters stay disabled',()=>{
 for(const c of [call('fortune'),call('timer','{"seconds":-2}'),call('timer','{"seconds":"三"}'),call('cancel_timer','{"unknown":0}')])
  assert.throws(()=>parseCall([c],tools))
 assert.equal(calculate('１２３×４５６'),56088)
 assert.equal(calculate('(-10+3)*4/2'),-14)
 for(const bad of ['a()','1/0','1 1','2+'])assert.throws(()=>calculate(bad))
})
test('tool results wake the owner exactly once, cancelled jobs never wake',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const done=[],j=new Jobs(no,item=>done.push(item))
 j.execute({name:'timer',data:{seconds:2}})
 t.mock.timers.tick(2000)
 j.execute({name:'timer',data:{seconds:1}})
 j.close()
 t.mock.timers.tick(2000)
 assert.equal(done.length,1)
})
test('ASR backpressure coalesces PCM and keeps distinct endpoint acknowledgements',()=>{
 const writes=[],results=[]
 let ack
 const r=new Recognition({listen:f=>{ack=f;return {feed:x=>writes.push(x.length),end:()=>writes.push('end'),close:no}}},no,t=>results.push(t.parts.join('')),no)
 for(let j=0;j<2;j++){
  const turn={parts:[],words:[]}
  for(let i=0;i<6;i++)r.push(turn,[new Float32Array(320)])
  r.finish(turn)
 }
 assert.deepEqual(writes,[1280]) // at most one 80 ms batch in flight, regardless of delay
 for(const text of ['古','道','具','明','日'])ack({text})
 assert.deepEqual(writes,[1280,640,'end',1920,'end'])
 assert.deepEqual(results,['古道具','明日'])
})
test('overlap and free-floor use raw ASR; semantic decision is a single model token',async()=>{
 for(const q of ['うん','待って','いいな','了解','そうかい','か']){
  const r=decide({parts:[q],words:[{word:q,conf:.31}],overlap:true,spoken:12})
  assert.equal(r.q,q);assert.equal(r.unclear,true);assert.equal(r.action,'SPEAK')
 }
 const requests=[];let answer='0';const d=create({decode:async(body,s,cb)=>{requests.push(body);cb({choices:[{delta:{content:answer}}]})}})
 assert.equal(await d.overlap('うん',signal),'LISTEN');answer='2';assert.equal(await d.overlap('待って',signal),'YIELD');answer='1';assert.equal(await d.overlap('違う',signal),'SPEAK')
 assert.equal(requests.length,3);assert.ok(requests.every(r=>r.max_tokens===1&&r.grammar==='root ::= [0-2]'))
})
test('long exchanges evict whole turns and keep the character and newest question',()=>{
 const d=create({})
 for(let i=0;i<150;i++)d.commit('質問'+i,'回答'+i)
 const m=d.messages('今回')
 assert.equal(m[0].role,'system')
 assert.equal(m.at(-2).content,'回答149')
 assert.equal(m.at(-1).content,'今回')
 assert.ok(m.length<302)
 for(let i=1;i<m.length;i++)assert.equal(m[i].role,i%2?'user':'assistant')
})
test('late audio from an interrupted generation is never played or remembered',async()=>{
 let release
 const wait=new Promise(r=>release=r)
 const d=new Talker({decode:async(b,s,cb)=>cb({choices:[{delta:{content:'それは面白い。'}}]}),speak:()=>wait},cast.凪,0,tools,no)
 d.ctx={currentTime:0}
 d.schedule=()=>assert.fail('late playback')
 const p=d.writeText('見て')
 await new Promise(r=>setImmediate(r))
 d.stop()
 release(new Float32Array(128))
 await p
 assert.equal(d.dialogue.history.length,0)
})
