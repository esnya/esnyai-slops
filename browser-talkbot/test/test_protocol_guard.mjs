import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {SpeechContent,Dialogue,InvalidSpeechProtocol} from '../site/dialogue.js'
import {Talker} from '../site/talker.js'
const tools=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url)))
const card=Object.values(JSON.parse(readFileSync(new URL('../site/cast.json',import.meta.url))))[0]
const signal=new AbortController().signal
const delta=content=>({choices:[{delta:{content}}]})
test('normal Japanese punctuation streams immediately, without waiting through a complete phrase',()=>{
 let out=[]; const c=new SpeechContent(tools,x=>out.push(x),()=>assert.fail('normal'))
 c.push('明日');assert.deepEqual(out,['明日']);c.push('は午後に。');c.finish();assert.equal(out.join(''),'明日は午後に。')
})
test('a split ordinary English word, such as reflection, is not an action or blocked',()=>{
 let out=[];const c=new SpeechContent(tools,x=>out.push(x),()=>assert.fail('normal text'))
 c.push('re');assert.equal(out.length,0);c.push('flect');assert.equal(out.length,0);c.push('ion.');c.finish();assert.equal(out.join(''),'reflection.')
})
test('model-native malformed reflect envelope blocked before speech and aborts once',()=>{
 let out=[],fails=0;const c=new SpeechContent(tools,x=>out.push(x),()=>fails++)
 for(const x of ['reflect','{','question',':','<|"|>','海。','<tool_call|>'])c.push(x)
 assert.equal(fails,1);assert.equal(out.length,0);assert.throws(()=>c.finish(),InvalidSpeechProtocol)
})
test('reserved control syntax detected across token boundaries, legitimate preceding text retained',()=>{
 let out=[],fails=0;const c=new SpeechContent(tools,x=>out.push(x),()=>fails++)
 c.push('こんにちは。<|');c.push('tool_');c.push('call>');c.push('余計な内容。')
 assert.equal(out.join(''),'こんにちは。');assert.equal(fails,1);assert.throws(()=>c.finish(),InvalidSpeechProtocol)
})
test('genuine structured tool calls remain sole tool-dispatch owner, no raw text executed',async()=>{
 let events=[],observedAbort=false,consumed=[]
 const d=new Dialogue({protocolGuard:true,async decode(_,abort,cb){
  cb(delta('reflect'));cb(delta('{'));observedAbort=abort.aborted
  cb({choices:[{delta:{tool_calls:[{id:'x',function:{name:'reflect',arguments:'{"question":"x"}'}}]}}]})
 }},card,0,tools,(k,v)=>events.push({k,v}),()=>{})
 await assert.rejects(d.reply('質問','',signal,x=>consumed.push(x)),InvalidSpeechProtocol)
 assert.equal(observedAbort,true);assert.equal(consumed.length,0);assert.ok(!events.some(e=>e.k==='tool'));assert.equal(d.jobs.active.size,0)
})
test('rejected protocol turn preserves the committed user input once, no TTS or raw history',async()=>{
 let events=[],spoken=0
 const bot=new Talker({protocolGuard:true,async decode(_,abort,cb){cb(delta('reflect'));cb(delta('{'));cb(delta('question:<|"|>秘密。'))},speak:async()=>{spoken++;return new Float32Array(240)}},card,0,tools,(k,v)=>events.push([k,v]))
 bot.ctx={currentTime:1};await bot.writeText('後で考えてください')
 assert.equal(spoken,0);assert.equal(bot.busy,false);assert.equal(bot.dialogue.history.length,1);assert.equal(bot.dialogue.history[0].q,'後で考えてください');assert.equal(bot.dialogue.history[0].answer,'');assert.equal(events.filter(e=>e[0]==='turnError').length,1)
})

test('backends without the browser protocol capability keep their existing signal contract',async()=>{
 let out='';const d=new Dialogue({async decode(_,s,cb){assert.equal(s,signal);cb(delta('こんにちは。'))}},card,0,tools,()=>{},()=>{})
 await d.reply('質問','',signal,x=>out+=x);assert.equal(out,'こんにちは。')
})
