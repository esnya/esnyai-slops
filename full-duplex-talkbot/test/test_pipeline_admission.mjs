import test from 'node:test'
import assert from 'node:assert/strict'
import {Talker} from '../site/talker.js'
import {Dialogue} from '../site/dialogue.js'
const step=()=>new Promise(r=>setImmediate(r))
const card={name:'test',persona:'',tone:'',voice:'mio'}
function make(){
 let emitToken,finish
 const rendered=[],playing=[]
 const api={playbackBackpressure:true,async speak(text){rendered.push(text);return new Float32Array(2400)},
  decode(body,signal,cb){emitToken=t=>cb({choices:[{delta:{content:t}}]});return new Promise(r=>finish=r)}}
 const bot=new Talker(api,card,0,[],()=>{})
 bot.ctx={currentTime:0,createBuffer:(_,n,sr)=>({duration:n/sr,copyToChannel(){}}),createBufferSource:()=>({connect(){},disconnect(){},stop(){this.onended?.()},start(at){this.at=at;playing.push(this)}})}
 return {bot,rendered,playing,token:t=>emitToken(t),finish:()=>finish()}
}
test('overlap decision blocks new synthesis but keeps audible schedule; YIELD never resurrects it',async()=>{
 const f=make(),work=f.bot.writeText('質問')
 await step();f.token('最初。');await step()
 assert.deepEqual(f.rendered,['最初。']);assert.equal(f.playing.length,1)
 const decision=new AbortController(),release=f.bot.deferSpeech(decision.signal)
 f.token('後ろ。');f.finish();await step()
 assert.deepEqual(f.rendered,['最初。']);assert.equal(f.playing.length,1)
 f.bot.stop('止めて');release();await work
 assert.deepEqual(f.rendered,['最初。']);assert.equal(f.bot.sources.size,0)
})
test('LISTEN releases the same deferred clause once and keeps complete ordered history',async()=>{
 const f=make(),work=f.bot.writeText('質問')
 await step();f.token('最初。');await step()
 const decision=new AbortController(),release=f.bot.deferSpeech(decision.signal)
 f.token('後ろ。');f.finish();await step();assert.equal(f.rendered.length,1)
 release();await step();assert.deepEqual(f.rendered,['最初。','後ろ。'])
 f.bot.ctx.currentTime=3;for(const src of f.playing)src.onended();await work
 assert.equal(f.bot.dialogue.history[0].answer,'最初。後ろ。')
})
test('cancelled superseded hypothesis releases blocked synthesis without a new classifier',async()=>{
 const f=make(),work=f.bot.writeText('質問');await step();f.token('最初。');await step()
 const decision=new AbortController(),release=f.bot.deferSpeech(decision.signal)
 f.token('後ろ。');f.finish();await step();decision.abort();await step()
 assert.deepEqual(f.rendered,['最初。','後ろ。']);release()
 f.bot.ctx.currentTime=3;for(const src of f.playing)src.onended();await work
})
test('constrained digit is the only semantic result and does not await trailing stream housekeeping',async()=>{
 let callback,finish,count=0
 const backend={decode(body,signal,consume){count++;callback=consume;return new Promise(r=>finish=r)}}
 const a=new Dialogue(backend,card,0,[],()=>{},()=>{})
 const signal=new AbortController();const result=a.overlap('止めて',signal.signal,'途中')
 await step();callback({choices:[{delta:{content:'2'}}]})
 assert.equal(await result,'YIELD');assert.equal(count,1);finish()
})
