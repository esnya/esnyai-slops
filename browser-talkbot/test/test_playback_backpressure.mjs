import test from 'node:test'
import assert from 'node:assert/strict'
import {Talker} from '../site/talker.js'
const step=()=>new Promise(resolve=>setImmediate(resolve))
const no=()=>{}
const script='了解。次です。三つ目です。四つ目です。最後です。'
function make(duration=2){
 const rendered=[],playing=[],events=[]
 const api={playbackBackpressure:true,async speak(text){rendered.push(text);return new Float32Array(24000*duration)},async decode(body,signal,cb){cb({choices:[{delta:{content:script}}]})}}
 const bot=new Talker(api,{name:'test',persona:'',tone:'',voice:'mio'},0,[],(k,v)=>events.push([k,v]))
 bot.ctx={currentTime:0,createBuffer:(_,n,sr)=>({duration:n/sr,copyToChannel:no}),createBufferSource:()=>({connect:no,disconnect:no,stop(){this.onended()},start(at){this.at=at;playing.push(this)}})}
 return {bot,rendered,playing,events}
}
test('playback horizon starts two clauses and never renders deferred obsolete clauses after abort',async()=>{
 const {bot,rendered,playing}=make()
 const turn=bot.writeText('話して')
 await step();await step()
 assert.deepEqual(rendered,['了解。','次です。'])
 assert.equal(playing.length,2)
 bot.ctx.currentTime=.1;bot.stop('止め');await turn
 assert.deepEqual(rendered,['了解。','次です。'])
 assert.deepEqual(bot.dialogue.history.map(({q,answer})=>({q,answer})),[{q:'止め',answer:''}])
 assert.equal(bot.sources.size,0)
})
test('short PCM remains immediate while horizon permits and ordered history is unchanged',async()=>{
 const {bot,rendered,playing}=make(.05)
 const turn=bot.writeText('話して');await step();await step()
 assert.equal(rendered.length,5);assert.equal(playing.length,5)
 for(let i=1;i<playing.length;i++)assert.ok(Math.abs(playing[i].at-playing[i-1].at-.05)<1e-8)
 bot.ctx.currentTime=1;for(const src of playing)src.onended();await turn
 assert.equal(bot.dialogue.history[0].answer,script)
})
