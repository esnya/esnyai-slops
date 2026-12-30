import test from 'node:test'
import assert from 'node:assert/strict'
import {SpeechPlan} from '../site/speech-plan.js'
import {Flow} from '../site/flow.js'
const noop=()=>{}
const ctl=()=>new AbortController()
test('a complete independent tail travels before punctuation without duplicating text',()=>{
 for(const [stem,tail] of [['旅行','だよ'],['自転車','ですね'],['地図','だよ']]){
  const p=new SpeechPlan(true,true),out=[],release=t=>out.push(t)
  p.push(stem,release);assert.deepEqual(out,[])
  p.push(tail,release);assert.deepEqual(out,[stem+tail])
  p.push('。',release);p.flush(release)
  assert.equal(out.join(''),stem+tail+'。')
 }
})
test('the handoff does not end a number, spelling, or single buffered case particle',()=>{
 for(const [stem,tail]of [['1,200円','だよ'],['卵','と'],['お','はよう'],['写真','を'],['書','き']]){
  const p=new SpeechPlan(true,true),out=[],release=t=>out.push(t)
  p.push(stem,release);p.push(tail,release)
  assert.deepEqual(out,[])
 }
})
test('one open model can read multiple typed sentences then accept a microphone turn',async()=>{
 const requests=[]
 const d=new Flow({streamTurns:true,async decode(b,s,cb){
  requests.push(b)
  for(const content of requests.length===1?['明日は、','休み。','来週は仕事。']:['楽しみ','だね','。'])
   cb({choices:[{delta:{content}}]})
  cb({choices:[{finish_reason:'stop'}]})
 }},{name:'凪',persona:'',tone:''},0,[],noop,noop)
 const heard=[]
 await d.reply('二つ読んで','',ctl().signal,v=>heard.push(v),{voice:true})
 assert.equal(heard.join(''),'明日は、休み。来週は仕事。')
 d.commit('二つ読んで',heard.join(''))
 await d.reply('何をしよう','',ctl().signal,v=>heard.push(v),{voice:true,microphone:true})
 assert.equal(requests.length,2)
 assert.ok(requests.every(r=>r.open_prompt&&r.id_slot===0))
 assert.equal(requests[0].voice_unit,undefined)
 assert.equal(requests[1].voice_unit,true)
 assert.equal(requests[1].messages.at(-2).content,'明日は、休み。来週は仕事。')
 d.close()
})
