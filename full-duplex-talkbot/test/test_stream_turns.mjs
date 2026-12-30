import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {listen} from '../site/input.js'
import {Dialogue,InvalidSpeechProtocol} from '../site/dialogue.js'

const tools=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url)))
const card={name:'凪',tone:'',persona:''},noop=()=>{}
const signal=new AbortController().signal
const drain=()=>new Promise(r=>setImmediate(r))
function fixture({busy=false,fast=false,delay=false,group=false}={}){
 const events=[],requests=[],ends=[],actions=[],queue=[],drafts=[],prefix=[],responses=[]
 let output,handler
 globalThis.AudioWorkletNode=class{
  constructor(){this.port={set onmessage(fn){handler=fn}}}
  connect(){} disconnect(){}
 }
 const api={streamTurns:true,asr:'moonshine',listen(cb){output=cb;return {
  feed(pcm){queue.push(pcm.length);cb({partial:responses.length?responses.shift():ends[0]||''})},
  reset(){ends.shift();const reply=()=>cb({reset:true});if(delay)requests.push(reply);else queueMicrotask(reply)},end(){assert.fail('final requested')},
  close:noop
 }}}
 const node={connect:noop,disconnect:noop}
 const bot={api,group,card,ctx:{currentTime:0},out:node,busy,replyStarted:busy,
  current:busy?{queue:[{at:0,line:'再生中。'},{at:12,line:'未再生。'}]}:null,
  dialogue:{jobs:{active:new Map()},overlap:async(q,s,spoken)=>{actions.push({q,s,spoken});return 'LISTEN'},
   draft:(q,controller)=>{const d={q,controller,adopt:noop};drafts.push(d);return d}},
  cachePrefix:(t,q)=>{prefix.push(q);t.prefilled=true},
  results:[],muted:()=>false,prime:noop,resumeInput:noop,drain:noop,
  hold(){this.current.hold={spoken:this.current.queue[0].line};return this.current},
  settle:()=>events.push(['resume']),emit:(...x)=>events.push(x),
  writeText:(q,opt)=>events.push(['write',q,opt.draft]),stop:()=>events.push(['stop'])}
 const input=listen(bot,node,{open:()=>({push:()=>fast?[0,1,0,1]:[1,0,1,0],close:noop})})
 const feed=(n,sound=false)=>{for(let i=0;i<n;i++){bot.ctx.currentTime+=.02;handler({data:[new Float32Array(320).fill(sound?.1:0),new Float32Array(320)]})}}
 return {feed,input,events,requests,ends,actions,queue,drafts,prefix,responses,writes:()=>events.filter(e=>e[0]==='write')}
}
test('slow VAP does not draft or output before transfer',async()=>{
 const f=fixture();f.ends.push('hello')
 f.feed(10,true);f.feed(12);await drain()
 assert.equal(f.drafts.length,0);assert.equal(f.writes().length,0)
 f.feed(12);await drain()
 assert.deepEqual(f.writes().map(e=>e[1]),['hello']);assert.equal(f.input.waiting,false)
})
test('continuation before GO only uses latest revisable streaming hypothesis',async()=>{
 const f=fixture();f.ends.push('first');f.feed(9,true);f.feed(16);await drain();assert.equal(f.writes().length,0)
 f.ends[0]='first continuation';f.feed(10,true);f.feed(24);await drain()
 assert.deepEqual(f.writes().map(e=>e[1]),['firstcontinuation']);assert.equal(f.drafts.length,0)
})
test('late reset ACK is not a GO barrier',async()=>{
 const f=fixture({delay:true});f.ends.push('first');f.feed(12,true);f.feed(24)
 assert.equal(f.requests.length,1);assert.deepEqual(f.writes().map(e=>e[1]),['first']);f.requests.shift()();await drain();assert.equal(f.writes().length,1)
})
test('a single overlap decision resumes exactly once with only heard context',async()=>{
 const f=fixture({busy:true});f.ends.push('ack');f.feed(15,true);f.feed(12);await drain();assert.equal(f.actions.length,0)
 f.feed(12);await drain();assert.equal(f.actions.length,1);assert.equal(f.actions[0].spoken,'再生中。');assert.equal(f.events.filter(e=>e[0]==='resume').length,1);assert.equal(f.writes().length,0)
})
test('supersession and closing abandon an incomplete streaming turn',async()=>{
 for(const op of ['supersede','close']){const f=fixture();f.ends.push('pending');f.feed(12,true);f.feed(12);await drain();f.input[op]();assert.equal(f.writes().length,0);assert.equal(f.drafts.length,0)}
})
test('strictly extending decoder revisions prime once, ACK repeats do not',async()=>{
 const f=fixture();f.responses.push('春','春','秋','秋の','秋の日')
 f.feed(6,true);assert.deepEqual(f.prefix,[])
 f.feed(8,true);assert.deepEqual(f.prefix,['秋'])
})
test('addressed mode does not stage other people or take their floor',async()=>{
 const f=fixture({group:true,busy:true});f.ends.push('別の人');f.feed(12,true);f.feed(24);await drain()
 assert.equal(f.actions.length+f.drafts.length+f.writes().length,0)
})
test('a draft buffers deltas once, no tool dispatch or history before adoption',async()=>{
 const seen=[],calls=[]
 const d=new Dialogue({streamTurns:true,async decode(body,s,cb){
  calls.push(body)
  for(const content of ['はい','。'])cb({choices:[{delta:{content}}]})
 }},card,0,tools,noop,noop)
 const draft=d.draft('依頼',new AbortController());await drain()
 assert.deepEqual(seen,[]);assert.deepEqual(d.history,[])
 await d.reply('依頼','',signal,x=>seen.push(x),{draft})
 assert.deepEqual(seen,['はい','。']);assert.equal(calls.length,1)
})
test('timer receipt remains native structured data, dispatch occurs only on acceptance',async()=>{
 const events=[];let receipt
 const d=new Dialogue({streamTurns:true,protocolGuard:true,async decode(b,s,cb){
  if(!b.tools)return
  cb({choices:[{delta:{tool_calls:[{id:'a',function:{name:'timer',arguments:'{"seconds":60}'}}]}}]})
 }},card,0,tools,(...e)=>events.push(e),noop)
 try{
  const draft=d.draft('依頼',new AbortController());await drain()
  assert.equal(d.jobs.active.size,0)
  await d.reply('依頼','',signal,noop,{draft,onReceipt:r=>receipt=r})
  d.commit('依頼','開始した',receipt)
  assert.deepEqual(d.messages('次').map(m=>m.role),['system','user','assistant','tool','assistant','user'])
  assert.equal(events.filter(e=>e[0]==='tool').length,1);assert.equal(d.jobs.active.size,1)
 }finally{d.close()}
})
test('a bare tool identifier is neither pronounced nor run',async()=>{
 const heard=[]
 const d=new Dialogue({streamTurns:true,protocolGuard:true,async decode(b,s,cb){
  for(const content of ['cancel','_timer'])cb({choices:[{delta:{content}}]})
 }},card,0,tools,noop,noop)
 await assert.rejects(d.reply('依頼','',signal,t=>heard.push(t)),InvalidSpeechProtocol)
 assert.deepEqual(heard,[])
})
