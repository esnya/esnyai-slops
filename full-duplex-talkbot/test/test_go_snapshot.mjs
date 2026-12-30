import test from 'node:test'
import assert from 'node:assert/strict'
import {listen,Recognition} from '../site/input.js'
const noop=()=>{}, step=()=>new Promise(r=>setImmediate(r))
function fixture({overlap=false,action='LISTEN'}={}){
 let handler,cb,latest='',delay=false,requests=[],writes=[],events=[],resets=0,ends=0
 globalThis.AudioWorkletNode=class{constructor(){this.port={set onmessage(fn){handler=fn}}}connect(){}disconnect(){}}
 const node={connect:noop,disconnect:noop},bot={ctx:{currentTime:0},out:node,api:{streamTurns:true,asr:'moonshine',listen(f){cb=f;return {feed(){if(delay)requests.push(()=>cb({partial:'LATE'}));else cb({partial:latest})},end(){ends++},reset(){resets++;requests.push(()=>cb({reset:true}))},close:noop}}},busy:overlap,replyStarted:overlap,current:overlap?{queue:[{at:0,line:'spoken'}]}:null,dialogue:{overlap:async()=>action},muted:()=>false,prime:noop,resumeInput:noop,cachePrefix:noop,drain:noop,emit:(...v)=>events.push(v),writeText:(q,p)=>writes.push({q,p}),hold(){return this.current},settle:()=>events.push(['resume']),stop:()=>events.push(['stop'])}
 const io=listen(bot,node,{open:()=>({push:()=>[0,1,0,1],close:noop})})
 function feed(n,sound=false){for(let i=0;i<n;i++){bot.ctx.currentTime+=.02;handler({data:[new Float32Array(320).fill(sound?.1:0),new Float32Array(320)]})}}
 return {feed,io,events,writes,requests,set text(v){latest=v},set delay(v){delay=v},get resets(){return resets},get ends(){return ends}}
}
test('GO immediately uses streaming snapshot even with unreturned feed; no final or retry',()=>{const f=fixture();f.text='heard';f.feed(12,true);f.delay=true;f.feed(12);assert.equal(f.writes.length,1);assert.equal(f.writes[0].q,'heard');assert.equal(f.resets,0);f.requests.shift()();assert.equal(f.resets,1);f.requests.shift()();assert.equal(f.writes.length,1);assert.equal(f.ends,0);f.io.close()})
test('empty at GO is not retroactively spoken by delayed ASR',()=>{const f=fixture();f.delay=true;f.feed(12,true);f.feed(12);assert.equal(f.writes.length,0);f.requests.shift()();f.requests.shift()();assert.equal(f.writes.length,0);assert.equal(f.ends,0);f.io.close()})
test('continued speech before GO uses latest partial only once',()=>{const f=fixture();f.text='first';f.feed(12,true);f.feed(8);assert.equal(f.writes.length,0);f.text='first new';f.feed(12,true);f.feed(12);assert.deepEqual(f.writes.map(r=>r.q),['firstnew']);f.requests.shift()();f.io.close()})
for(const action of ['LISTEN','YIELD','SPEAK']) test('overlap '+action+' shares GO snapshot, no final',async()=>{const f=fixture({overlap:true,action});f.text='interruption';f.feed(18,true);f.feed(12);await step();assert.equal(f.writes.length,action==='SPEAK'?1:0);assert.equal(f.events.filter(x=>x[0]==='stop').length,action==='YIELD'?1:0);assert.equal(f.ends,0);f.requests.shift()();f.io.close()})
test('manual supersession discards pending acoustic result',()=>{const f=fixture();f.delay=true;f.feed(12,true);f.io.supersede();f.requests.shift()();f.requests.shift()();assert.equal(f.writes.length,0);assert.equal(f.ends,0);f.io.close()})
