import test from 'node:test'
import assert from 'node:assert/strict'
import {Dialogue} from '../site/dialogue.js'
import {Talker} from '../site/talker.js'
import {SpeechPlan} from '../site/speech-plan.js'
import {voiceQuery} from '../site/input.js'
const noop=()=>{}
const card={name:'A',tone:'',persona:''}
test('sealed pauses shape only the model input, including a revisable suffix',()=>{
 const turn={parts:['あの','来週の件です。']}
 assert.equal(voiceQuery(turn,'あの来週の件です。お願い'),'あの、来週の件です。お願い')
 assert.equal(voiceQuery(turn,'来月の話'),'来月の話')
 assert.equal(voiceQuery({parts:['12','345円']},'12345円'),'12345円')
 assert.equal(voiceQuery({parts:['確認、','お願い']},'確認、お願い'),'確認、お願い')
 assert.deepEqual(turn.parts,['あの','来週の件です。'])
 assert.equal(voiceQuery(undefined,'通常の文字入力'),'通常の文字入力')
})
test('draft uses the same formatted prompt, remains keyed to untouched recognition and runs once',async()=>{
 const calls=[],speech=[]
 const d=new Dialogue({streamTurns:true,async decode(b,s,cb){
  calls.push(b);cb({choices:[{delta:{content:'了解。'}}]})
 }},card,0,[],noop,noop)
 const draft=d.draft('はい続けて',new AbortController(),'はい、続けて')
 assert.equal(draft.q,'はい続けて')
 await d.reply('はい、続けて','',new AbortController().signal,t=>speech.push(t),{draft})
 assert.equal(calls.length,1);assert.equal(calls[0].messages.at(-1).content,'はい、続けて')
 assert.deepEqual(speech,['了解。'])
})
test('an interrupted command and correction are distinct messages, never commit unheard text',async()=>{
 const calls=[]
 const bot=new Talker({streamTurns:true,async decode(b,s,cb){
  calls.push(b);cb({choices:[{delta:{content:'午後にね。'}}]})
 }},card,0,[],noop)
 const tx=bot.current={q:'午前の予定を読んで',queue:[{at:0,line:'午前です。',end:Infinity},{at:10,line:'まだ先',end:Infinity}],start:0,
  hold:{spoken:'午前です。',release:noop},controller:new AbortController()}
 bot.ctx={currentTime:0.5}
 await bot.writeText('午後に直して',{turn:{parts:['午後に直して']},overlap:true,silent:true})
 assert.ok(tx.controller.signal.aborted)
 assert.deepEqual(calls[0].messages.slice(1).map(x=>[x.role,x.content]),[
  ['user','午前の予定を読んで'],['user','午後に直して']])
 assert.deepEqual(bot.dialogue.history.map(x=>[x.q,x.answer]),[['午前の予定を読んで',''],['午後に直して','午後にね。']])
 assert.ok(!JSON.stringify(bot.dialogue.messages('次は')).includes('発話中断'))
})
test('resuming a paused thought does not prime its submitted prefix twice',()=>{
 const bot=new Talker({streamTurns:true,asr:'vosk',decode(){assert.fail('duplicate prefill')}},card,0,[],noop)
 bot.ctx={currentTime:1}
 bot.current={q:'新宿',turn:{parts:['新宿']},queue:[],controller:new AbortController()}
 const t=bot.resumeInput()
 bot.cachePrefix(t,'新宿')
 assert.equal(bot.dialogue.history.length,0)
})
test('after a short lead, release one phrase and retain the rest verbatim',()=>{
 const plan=new SpeechPlan(true),out=[],emit=(t,c)=>out.push([t,c])
 for(const t of ['あ、','京都の','駅に','着いたら','、そのまま','出口に向かって。'])plan.push(t,emit)
 plan.flush(emit)
 assert.deepEqual(out,[['あ、',false],['京都の駅に',true],['着いたら、',false],['そのまま出口に向かって。',false]])
})
