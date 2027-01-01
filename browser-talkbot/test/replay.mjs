import test from 'node:test'
import assert from 'node:assert/strict'
import {buildReplay} from '../site/replay.js'

function wav(frames,clips=[]){
 const b=new ArrayBuffer(44+frames*4),d=new DataView(b),pcm=new Int16Array(b,44)
 function str(i,s){for(let k=0;k<s.length;k++)d.setUint8(i+k,s.charCodeAt(k))}
 const u=(i,x)=>d.setUint32(i,x,true)
 str(0,'RIFF');u(4,b.byteLength-8);str(8,'WAVEfmt ');u(16,16);u(20,0x20001);u(24,24000);u(28,96000);u(32,0x100004);str(36,'data');u(40,frames*4)
 for(const [side,a,e]of clips)for(let i=a;i<e;i++)pcm[2*i+side]=i%2?2000:-2000
 return new Blob([b],{type:'audio/wav'})
}
function payload(html,key='episodes'){
 const match=html.match(new RegExp('const '+key+'=([\\s\\S]*?)'+(key==='episodes'?', \\$=id=>':'[;]')))
 assert.ok(match, key)
 return JSON.parse(match[1])
}
const ev=(actor,kind,ms,rest={})=>({actor,kind,t:700000+ms,audio:100+ms/1000,...rest})
const events=[ev(0,'partial',0,{value:'入力 <script>alert(1)</script>'}),ev(0,'begin',10,{value:'開始'}),ev(0,'clip',30,{at:100.1,samples:24000,until:12000}),ev(0,'play',30,{value:{plain:'前半の試験'}}),ev(0,'done',600,{value:{answer:'全部'}}),ev(1,'decision',700,{value:{action:'SPEAK',q:'聞いた',overlap:false}}),ev(1,'begin',710,{value:'返事'}),ev(1,'clip',730,{at:100.9,samples:12000,until:12000}),ev(1,'play',730,{value:{plain:'返事の試験'}}),ev(1,'done',1400,{value:{answer:'返事完了'}})]
const jobs=[{actor:0,slot:0,kind:'reply',start:700010,end:700030,ops:[{kind:'revise',start:700011,end:700012,retained:3},{kind:'step',start:700012,end:700015,token:31,bytes:[0xe9]},{kind:'step',start:700015,end:700020,token:32,bytes:[0x9b,0xa8]}],text:'雨'},{actor:1,slot:1,kind:'draft',start:700650,end:700680,ops:[{kind:'prefill',start:700650,end:700680,evaluated:4}],aborted:true,text:''}]

test('Replay exports actual Tape sample origin, cut scheduled PCM, subtitles, whole jobs, and safe payload',async()=>{
 const audio=wav(48000,[[0,2400,14400],[1,21600,33600]])
 const html=await(await buildReplay({audio,episode:{names:['ルルカ','鉄丸'],avatarIds:['ruruka','tetsumaru'],topic:'試験',seconds:2,events,jobs,originMs:100000,modelInfo:{engine:'fixture'}}})).text()
 assert.ok(!html.includes('<script>alert(1)</script>'))
 const [ep]=payload(html)
 assert.equal(ep.stats.seconds,2)
 assert.equal(ep.source.events.length,events.length)
 assert.equal(ep.source.jobs.length,2)
 assert.equal(ep.tokens.length,2)
 assert.equal(ep.tokens[0].steps.map(z=>z[2]).join(''),'雨')
 assert.equal(ep.tokens[0].lcp,3)
 assert.equal(ep.tokens[1].cancelled,true)
 assert.ok(Math.abs(ep.turns[0].parts[0][0]-100)<.05)
 assert.ok(Math.abs(ep.turns[0].parts[0][1]-600)<.05)
 assert.equal(ep.turns[0].parts[0][2],'前半の試験')
 assert.ok(Math.abs(ep.floor[0].gap-300)<.05)
 assert.equal(ep.avatarIds.length,2)
 assert.equal(ep.source.format.includes('not physical capture'),true)
 const pcm=Buffer.from(ep.audio,'base64')
 assert.deepEqual(pcm,Buffer.from(await audio.arrayBuffer()))
})

test('window origin, unknown avatar, missing clocks and unlabelled clip stay honest',async()=>{
 const audio=wav(24000,[[0,0,4800]])
 const events=[ev(0,'partial',-250,{value:'前窓'}),ev(0,'clip',-100,{at:99.9,samples:7200,until:7200})]
 const html=await(await buildReplay({audio,episode:{names:['U','V'],avatarIds:['__proto__','shiori'],seconds:1,events,jobs:[],originMs:100000}})).text()
 const [ep]=payload(html)
 assert.equal(ep.partials[0][0][1],'前窓')
 assert.equal(ep.turns[0].parts[0][0],0)
 assert.equal(ep.turns[0].parts[0][2],'（音声に対応する字幕未記録）')
 assert.ok(ep.notices.some(x=>x.includes('静止代替')))
 assert.ok(ep.avatarRoles[0].includes('未識別'))
})

test('reject wrong WAV and missing sample origin',async()=>{
 await assert.rejects(()=>buildReplay({audio:new Blob(['not a wav']),episode:{originMs:0}}))
 await assert.rejects(()=>buildReplay({audio:wav(100),episode:{}}),/originMs/)
})
