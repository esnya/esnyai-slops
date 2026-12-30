import test from 'node:test'
import assert from 'node:assert/strict'
import {Talker} from '../site/talker.js'
const noop=()=>{}
const tick=()=>new Promise(done=>setImmediate(done))
function prepare(){
 const synthesis=[],output=[],trace=[]
 const api={streamTurns:true,asr:'vosk',playbackBackpressure:true,
  async decode(body,sig,send){
   trace.push(body)
   for(const content of ['「','水と','お茶を','持っていこう。','」'])send({choices:[{delta:{content}}]})
  },
  async speak(text,voice,signal){synthesis.push([text,signal]);return new Float32Array(2400)}}
 const b=new Talker(api,{name:'凪',tone:'',persona:'',voice:'mio'},0,[],noop)
 b.ctx={currentTime:0}
 b.schedule=(pcm,at)=>{output.push(pcm);return {at,end:at+.1,finished:Promise.resolve()}}
 const controller=new AbortController(),draft=b.dialogue.draft('飲み物は',controller)
 b.stage(draft)
 return {b,controller,draft,output,synthesis,trace}
}
test('only the first unit is prepared before adoption; the original render and model are reused',async()=>{
 const {b,draft,output,synthesis,trace}=prepare()
 await tick()
 assert.deepEqual(output,[])
 assert.deepEqual(synthesis.map(([t])=>t),['水とお茶を、'])
 await b.writeText('飲み物は',{turn:{parts:['飲み物は']},draft})
 assert.equal(output.length,2)
 assert.equal(trace.length,1)
 assert.deepEqual(synthesis.map(([t])=>t),['水とお茶を、','持っていこう。'])
 assert.equal(b.dialogue.history[0].answer,'水とお茶を持っていこう。')
})
test('a revised hypothesis releases no prepared audio or history',async()=>{
 const {b,controller,synthesis,output}=prepare()
 controller.abort();await tick()
 assert.equal(synthesis.length,1)
 assert.equal(synthesis[0][1].aborted,true)
 assert.deepEqual(output,[])
 assert.deepEqual(b.dialogue.history,[])
})
