import test from 'node:test'
import assert from 'node:assert/strict'
import {listen} from '../site/input.js'
const noop=()=>{},tick=()=>new Promise(r=>setImmediate(r))
function fixture(action='LISTEN',overlap=false){
 let handler,receive,finals=[],writes=[],events=[],hints=[]
 globalThis.AudioWorkletNode=class{constructor(){this.port={set onmessage(f){handler=f}}}connect(){}disconnect(){}}
 const node={connect:noop,disconnect:noop}
 const bot={ctx:{currentTime:0},out:node,api:{asr:'latent',streamTurns:true,staticCache:true,listen(cb){receive=cb;return{feed(){cb({partial:''})},end(){finals.push(text=>cb({text}))},reset(){cb({reset:true})},close:noop}}},
  dialogue:{warm:noop,overlap:async()=>action},prime:noop,resumeInput:noop,muted:()=>false,cachePrefix:(t,q)=>hints.push(q),drain:noop,busy:overlap,replyStarted:overlap,hold(){return this.current},current:overlap?{queue:[{at:0,line:'playing'}]}:null,settle:()=>events.push(['resume']),stop:()=>events.push(['stop']),emit:(...e)=>events.push(e),writeText:q=>writes.push(q)}
 const io=listen(bot,node,{open:()=>({push:()=>[1,1,1,1],close:noop})})
 return {io,writes,events,hints,finals,update:q=>receive({update:true,partial:q}),feed(n,sound){for(let j=0;j<n;j++){bot.ctx.currentTime+=.02;handler({data:[new Float32Array(320).fill(sound?.1:0),new Float32Array(320)]})}}}
}
test('asynchronous attention offers real revisions before floor; final text replaces partial once',async()=>{
 const f=fixture();f.feed(12,true);f.update('world');f.update('world highest')
 assert.deepEqual(f.hints,['world','world highest']);assert.equal(f.writes.length,0)
 f.feed(12,false);assert.equal(f.finals.length,1);assert.equal(f.writes.length,0)
 f.finals.shift()('Mount Everest?');await tick();assert.deepEqual(f.writes,['MountEverest?']);f.io.close()
})
test('resumed input while final drains joins latest turn, never interposes stale reply',async()=>{
 const f=fixture();f.feed(12,true);f.feed(12,false);f.feed(12,true);f.feed(12,false)
 f.finals.shift()('world');assert.deepEqual(f.writes,[])
 f.finals.shift()('highest mountain?');await tick();assert.deepEqual(f.writes,['worldhighestmountain?']);f.io.close()
})
test('manual supersession ignores delayed acoustic final',async()=>{
 const f=fixture();f.feed(12,true);f.feed(12,false);f.io.supersede();f.finals.shift()('stale');await tick();assert.deepEqual(f.writes,[]);f.io.close()
})
for(const action of ['LISTEN','YIELD','SPEAK'])test('overlap '+action+' uses the existing semantic floor decision',async()=>{
 const f=fixture(action,true);f.feed(18,true);f.feed(12,false);f.finals.shift()('overlap');await tick()
 assert.equal(f.writes.length,action==='SPEAK'?1:0);assert.equal(f.events.filter(e=>e[0]==='stop').length,action==='YIELD'?1:0);f.io.close()
})
