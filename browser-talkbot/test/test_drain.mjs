import test from 'node:test'
import assert from 'node:assert/strict'
import {listen} from '../site/input.js'
const noop=()=>{}
function microphone(){
 let capture,asr
 const generated=[],sent=[],feed=[],reset=[]
 const node={connect:noop,disconnect:noop}
 globalThis.AudioWorkletNode=class{constructor(){this.port={set onmessage(fn){capture=fn}}}connect(){}disconnect(){}}
 const bot={api:{streamTurns:true,asr:'vosk',listen(cb){asr=cb;return {feed:x=>feed.push(x),reset:()=>reset.push(true),end:()=>assert.fail('final requested'),close:noop}}},ctx:{currentTime:0},out:node,dialogue:{warm:noop,draft(){generated.push(true)}},results:[],emit:noop,prime:noop,resumeInput:noop,drain:noop,muted:()=>false,writeText:(q,p)=>sent.push(p)}
 const input=listen(bot,node,{open(){return {push:()=>[0,1,0,1],close:noop}}})
 const frame=x=>{bot.ctx.currentTime+=.02;capture({data:[new Float32Array(320).fill(x),new Float32Array(320)]})}
 for(let i=0;i<8;i++)frame(i<4?.1:0)
 asr({partial:'streamed'});for(let i=0;i<8;i++)frame(0)
 return {generated,sent,asr,input,reset}
}
test('Vosk snapshot speaks with no final and no extra draft',()=>{const f=microphone();assert.equal(f.sent.length,1);assert.equal(f.sent[0].q,'streamed');assert.equal(f.generated.length,0);f.asr({partial:'later'});assert.equal(f.reset.length,1);f.asr({reset:true});assert.equal(f.sent.length,1);f.input.close()})
test('a late recognition failure or hypothesis does not revise committed snapshot',()=>{const f=microphone();f.input.supersede();f.asr({text:'obsolete',result:[{conf:.1}]});f.asr({reset:true});assert.equal(f.sent.length,1);assert.equal(f.sent[0].q,'streamed');f.input.close()})
