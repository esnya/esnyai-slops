import test from 'node:test'
import assert from 'node:assert/strict'
import {listen} from '../site/input.js'
import {Talker} from '../site/talker.js'
import {SpeechPlan} from '../site/speech-plan.js'

const noop=()=>{}
function trial(fast=false){
 let handler,q='東京へ行く',calls=[],writes=[],staged=[]
 const node={connect:noop,disconnect:noop}
 globalThis.AudioWorkletNode=class{constructor(){this.port={set onmessage(fn){handler=fn}}}connect(){}disconnect(){}}
 const api={streamTurns:true,asr:'vosk',staticCache:true,prefillAtLoad:true,
  listen(cb){return {feed:()=>cb({partial:q}),reset:()=>cb({reset:true}),close:noop}},
  speak:async line=>{staged.push(line);return new Float32Array(16)},
  decode:(body,signal,send)=>new Promise((resolve,reject)=>{
   calls.push({body,signal,reject})
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
   send({choices:[{delta:{content:'東京は晴れ。'}}]})
  })}
 const bot=new Talker(api,{name:'試験',voice:'mio'},0,[],noop)
 Object.assign(bot,{out:node,ctx:{currentTime:0},cachePrefix:noop,writeText:(q,o)=>writes.push([q,o.draft])})
 const io=listen(bot,node,{open:()=>({push:()=>fast?[0,1,0,1]:null,close:noop})})
 const feed=(n,voice=false)=>{for(let i=0;i<n;i++){
  bot.ctx.currentTime+=.02;handler({data:[new Float32Array(320).fill(voice?.1:0),new Float32Array(320)]})
 }}
 feed(8,true)
 return {bot,feed,io,calls,writes,staged,set q(v){q=v},close(){io.close();for(const [,draft]of writes)draft?.controller.abort()}}
}
test('same snapshot transfers one request, with private audio until initiation',()=>{
 const f=trial();f.feed(8);f.q="東京へ行く予定";f.feed(4)
 assert.equal(f.calls.length,1);assert.equal(f.staged.length,1);assert.equal(f.writes.length,0)
 assert.equal(f.bot.sources.size,0);assert.equal(f.bot.dialogue.history.length,0)
 f.feed(12);assert.ok(f.writes[0][1]);assert.equal(f.calls.length,1);assert.equal(f.calls[0].signal.aborted,false);f.close()
})
test('a changed ending invalidates the draft before delivery',()=>{
 const f=trial();f.feed(8);f.q="東京へ行く予定";f.feed(4);f.q='東京へ行くのをやめた';f.feed(12)
 assert.ok(f.calls[0].signal.aborted);assert.deepEqual(f.writes,[['東京へ行くのをやめた',undefined]]);f.close()
})
test('resuming sound revokes the old draft even before new text arrives',()=>{
 const f=trial();f.feed(8);f.q="東京へ行く予定";f.feed(4);f.feed(1,true);assert.ok(f.calls[0].signal.aborted);assert.equal(f.writes.length,0);f.close()
})
test('a fast endpoint never waits to start a private draft',()=>{
 const f=trial(true);f.feed(12);assert.equal(f.calls.length,0);assert.equal(f.writes.length,1);f.close()
})
test('no competition with an existing prefill, job or an unchanged partial',()=>{
 for(const v of ['prefill','job','tail']){
  const f=trial()
  if(v==='prefill')f.bot.prefill={}
  if(v==='job')f.bot.dialogue.jobs.active.set('timer',{})
  f.feed(8);if(v!=="tail")f.q="東京へ行く予定"
  f.feed(16);assert.equal(f.calls.length,0);assert.equal(f.writes.length,1);f.close()
 }
})
test('a failed draft cannot suppress the fallback reply',async()=>{
 const f=trial();f.feed(8);f.q="東京へ行く予定";f.feed(4);f.calls[0].reject(new Error('test'));await new Promise(r=>setImmediate(r))
 f.feed(12);assert.deepEqual(f.writes,[['東京へ行く予定',undefined]]);f.close()
})
test('manual supersession before the endpoint cannot dispatch anything',()=>{
 const f=trial();f.feed(8);f.q="東京へ行く予定";f.feed(4);f.io.supersede();assert.ok(f.calls[0].signal.aborted);assert.equal(f.writes.length,0);f.close()
})
test('refill waits for the next word, with no early cut while buffered',()=>{
 for(const empty of [true,false]){
  const plan=new SpeechPlan(false,true),lines=[],send=s=>lines.push(s)
  plan.push('性質の変化から',send,empty);assert.equal(lines.length,0)
  plan.push('最終',send,empty);assert.equal(lines.length,empty?1:0)
  plan.flush(send);assert.equal(lines.join(''),'性質の変化から最終')
 }
})
test('an unrelated correction with no common prefix cannot become a cached draft',()=>{
 const f=trial();f.feed(8);f.q='旅行はやめる';f.feed(16)
 assert.equal(f.calls.length,0);assert.deepEqual(f.writes,[['旅行はやめる',undefined]]);f.close()
})
