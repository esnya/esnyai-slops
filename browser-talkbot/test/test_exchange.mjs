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
 let state="playing";const bot={api,duet:true,sourceState:()=>state,group,card,ctx:{currentTime:0},out:node,busy,replyStarted:busy,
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
 return {source:v=>state=v,feed,input,events,requests,ends,actions,queue,drafts,prefix,responses,writes:()=>events.filter(e=>e[0]==='write')}
}

import {Talker} from '../site/talker.js'
import {Flow} from '../site/flow.js'
test('an underrun is never the silence before the next clause',async()=>{
 const f=fixture({fast:true});f.ends.push('風が吹いた')
 f.feed(10,true);f.source('starved');f.feed(44)
 f.source('playing');f.feed(1);await drain()
 assert.equal(f.drafts.length,0);assert.equal(f.writes().length,0)
 f.feed(12,true);f.source('idle');f.feed(1);await drain()
 assert.equal(f.drafts.length,0);assert.equal(f.writes().length,0)
 f.feed(11);await drain()
 assert.equal(f.writes().length,1)
 assert.equal(f.writes()[0][1],'風が吹いた')
})
test('a natural acoustic pause within playing audio still uses VAP',async()=>{
 const f=fixture({fast:true});f.ends.push('本当？')
 f.feed(15,true);f.source('playing');f.feed(12);await drain()
 assert.equal(f.writes().length,1)
})

test('both ends run the same single-speaker flow, with distinct histories and slots',()=>{
 const api={streamTurns:true,asr:'vosk'}
 const a=new Talker(api,card,0,tools,noop),b=new Talker(api,card,1,tools,noop,true)
 assert.ok(a.dialogue instanceof Flow&&b.dialogue instanceof Flow)
 assert.equal(a.dialogue.side,0);assert.equal(b.dialogue.side,1)
 a.dialogue.commit('聞いた','話した')
 assert.equal(b.dialogue.history.length,0)
 assert.equal(a.dialogue.role,b.dialogue.role)
 a.dialogue.close();b.dialogue.close()
})
