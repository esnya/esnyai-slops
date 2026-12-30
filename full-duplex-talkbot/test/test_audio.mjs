import {Tape} from '../site/tape.js'
import {speechQueue} from '../site/speech-queue.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Talker} from '../site/talker.js'
import {Recognition,decide,listen,endpointFrames} from '../site/input.js'
import {SpeechPlan} from '../site/speech-plan.js'

const load=name=>JSON.parse(readFileSync(new URL('../site/'+name+'.json',import.meta.url)))
const cards=load('cast')
const step=()=>new Promise(resolve=>setImmediate(resolve))
const noop=()=>{}
function audio(){
 const events=[],playing=[]
 const api={
  async speak(){return new Float32Array(2400)},
  async decode(request,signal,cb){cb({choices:[{delta:{content:'今日は晴れ。明日は雨。'}}]})}
 }
 const bot=new Talker(api,cards.凪,0,load('tools'),(k,v)=>events.push([k,v]))
 bot.ctx={
  currentTime:0,
  createBuffer:(_,n,sr)=>({duration:n/sr,copyToChannel:noop}),
  createBufferSource:()=>({connect:noop,disconnect:noop,stop(){this.onended()},start(at){this.at=at;playing.push(this)}})
 }
 return {bot,events,playing}
}

test('after a short interruption only the unplayed samples resume, no duplicate message',async()=>{
 const {bot,events,playing}=audio()
 const p=bot.writeText('天気は？')
 await step()
 assert.equal(playing.length,2)
 bot.ctx.currentTime=.062
 const tx=bot.hold()
 await step()
 assert.equal(bot.dialogue.history.length,0)
 assert.equal(tx.hold.rest[0].pcm.length,1200)
 assert.equal(tx.hold.rest[1].pcm.length,2400)
 bot.ctx.currentTime=.5
 assert.equal(tx.hold.spoken,'今日は晴れ。') // unplayed second scheduled clause is not context
 bot.settle(tx,true)
 assert.equal(playing.length,4)
 assert.equal(playing[2].buffer.duration,.05)
 assert.equal(playing[3].at,playing[2].at+.05)
 bot.ctx.currentTime=.9
 playing[2].onended();playing[3].onended()
 await p
 assert.equal(bot.dialogue.history.length,1)
 assert.equal(bot.dialogue.history[0].answer,'今日は晴れ。明日は雨。')
 assert.equal(events.filter(([k])=>k==='done').length,1)
})
test('a correction during a hold commits only the completed phrase',async()=>{
 const {bot,playing}=audio()
 const p=bot.writeText('天気は？')
 await step()
 bot.ctx.currentTime=.163
 playing[0].onended()
 const tx=bot.hold()
 bot.settle(tx,false)
 await p
 assert.equal(bot.dialogue.history[0].answer,'今日は晴れ。')
 assert.equal(playing.length,2)
})
test('a full sentence is not thrown away because onset overlapped the end of an answer',()=>{
 const r=decide({words:[],overlap:true,p:[.05,.95,.05,.95],spoken:56,parts:['今年の文化祭の出し物を']})
 assert.equal(r.action,'SPEAK')
 assert.equal(r.q,'今年の文化祭の出し物を')
})
test('barge-in before speech joins audio without retaining an imaginary response',async()=>{
 const {bot,playing}=audio()
 const turn={parts:['海に'],words:[]}
 const p=bot.writeText('海に',{turn})
 await step()
 assert.equal(bot.resumeInput(),turn)
 await p
 assert.equal(bot.dialogue.history.length,0)
 assert.equal(playing.length,2)
 assert.equal(bot.sources.size,0)
})
test('continuous capture drops only obsolete pre-GO backlog, not the next fresh turn',async t=>{
 let receive,capture
 const net={connect:noop,disconnect:noop},replies=[],pending=[]
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 t.after(()=>delete globalThis.AudioWorkletNode)
 const bot={ctx:{currentTime:0},out:net,emit:noop,prime:noop,drain:noop,resumeInput:noop,muted:()=>false,
 api:{listen(f){receive=f;return {feed(){pending.push({partial:'fresh'})},reset(){pending.push({reset:true})},end(){assert.fail('final requested')},close:noop}}},writeText:q=>replies.push(q)}
 const io=listen(bot,net,{open:()=>({push:()=>null,close:noop})})
 const push=(value,n,drain=false)=>{for(let i=0;i<n;i++){bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]});if(drain)while(pending.length)receive(pending.shift())}}
 push(.1,12);push(0,25);assert.deepEqual(replies,[])
 while(pending.length)receive(pending.shift());assert.deepEqual(replies,[])
 push(.1,12,true);push(0,25,true);assert.deepEqual(replies,['fresh']);assert.equal(io.waiting,false);io.close()
})
test('ASR uncertainty is metadata, not rewritten speech',()=>{
 const q='私が店長';const plan=decide({overlap:true,spoken:12,words:[{word:'私が',conf:.9},{word:'店長',conf:.2}],parts:[q]})
 assert.equal(plan.q,q);assert.ok(plan.unclear);assert.ok(!('safe' in plan))
})

test('uncertain input gets a conversational answer without a forced opening or job',async()=>{
 const {bot,events,playing}=audio()
 let n=0
 bot.api.decode=async(body,s,cb)=>{
  const last=body.messages.at(-1)
  assert.equal(last.role,'user')
  assert.match(last.content,/店長/)
  const delta=n++?{content:'どのお店？'}:{tool_calls:[{id:'x',function:{name:'timer',arguments:'{"seconds":30}'}}]}
  cb({choices:[{delta}]})
 }
 const p=bot.writeText('店長',{unclear:true,turn:{lead:'さてと、'}})
 await step()
 assert.equal(playing.length,1)
 playing[0].onended()
 await p
 assert.equal(events.some(([k])=>k==='tool'||k==='job'),false)
 assert.equal(bot.dialogue.history[0].answer,'どのお店？')
})
test('one synthesis error reports once and releases the speaking turn',async()=>{
 const {bot,events}=audio()
 bot.api.speak=async()=>{throw Error('bad reading')}
 await bot.writeText('天気は？')
 assert.equal(events.filter(([k])=>k==='turnError').length,1)
 assert.equal(bot.busy,false)
 assert.equal(bot.dialogue.history.length,0)
})
test('a completed job is offered to the main character with the latest turn, never read verbatim',async()=>{
 const {bot}=audio()
 let m
 bot.muted=()=>true
 bot.api.decode=async(body,s,send)=>{m=body.messages;send({choices:[{delta:{content:'山が良さそう。'}}]})}
 bot.current={controller:new AbortController(),queue:[]}
 bot.dialogue.jobs.execute({name:'reflect',data:{question:'海と山'}},async()=> '背景の資料')
 await step()
 assert.equal(m,undefined)
 bot.dialogue.commit('海はやめるね','わかった')
 bot.current=null;bot.drain()
 await step()
 assert.equal(m.at(-3).content,'海はやめるね')
 assert.match(m.at(-1).content,/背景の資料/)
 assert.equal(bot.dialogue.history.at(-1).answer,'山が良さそう。')
})


test('turn-end timing follows VAP, not spelling',()=>{
 assert.equal(endpointFrames([.9,.1,.7,.3]),24)
 assert.equal(endpointFrames([.1,.9,.1,.9]),12)
 assert.equal(endpointFrames(null),24)
 assert.equal(endpointFrames([.5,.5,.5,.5]),24)
 assert.equal(endpointFrames([.43,.57,.30,.70]),24)
})

test('the speech plan never splits an unpunctuated word or emits punctuation alone',()=>{
 const plan=new SpeechPlan(),out=[];const emit=x=>out.push(x)
 plan.push('古道具',emit);plan.push('屋の前だね。',emit);plan.push('次はどこへ',emit);plan.push('行こう？最後',emit);plan.flush(emit)
 assert.deepEqual(out,['古道具屋の前だね。','次はどこへ行こう？','最後'])
})




test('a projected continuation uses the standard final endpoint, no extra lexical deadline',()=>{
 let capture,receive,end=0
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 const net={connect:noop,disconnect:noop},replies=[],pending=[]
 const bot={ctx:{currentTime:0},out:net,emit:noop,prime:noop,cancelCue:noop,drain:noop,resumeInput:noop,muted:()=>false,
  api:{listen(f){receive=f;return {feed(){pending.push({partial:end?'商品の話':'店の工夫や'})},reset(){end++;pending.push({reset:true})},end(){assert.fail('GO requested ASR final')},close:noop}}},
  writeText:q=>replies.push(q)}
 const io=listen(bot,net,{open:()=>({push:()=>[.9,.1,.8,.2],close:noop})})
 try{
  const push=(value,n)=>{for(let i=0;i<n;i++){
   bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]})
   while(pending.length)receive(pending.shift())
  }}
  push(.1,20);push(0,20);assert.deepEqual(replies,[])
  push(.1,20);push(0,30);assert.deepEqual(replies,['店の工夫や'])
 }finally{io.close();delete globalThis.AudioWorkletNode}
})




test('overlap semantic decision is cancelled and rejoined when speech restarts',async()=>{
 let capture,receive,end=0,signals=[],chosen=[]
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 const net={connect:noop,disconnect:noop},replies=[],pending=[]
 const bot={busy:true,speaking:true,get replyStarted(){return this.speaking},ctx:{currentTime:0},out:net,emit:noop,prime:noop,cancelCue:noop,drain:noop,resumeInput:noop,muted:()=>false,hold:()=>({}),settle:noop,stop:noop,
  dialogue:{overlap(q,signal){signals.push(signal);return new Promise(resolve=>chosen.push(resolve))}},
  api:{listen(f){receive=f;return {feed(){pending.push({partial:end?'そういう意味じゃない':'あ'})},reset(){end++;pending.push({reset:true})},end(){assert.fail('GO requested ASR final')},close:noop}}},writeText:q=>replies.push(q)}
 const io=listen(bot,net,{open:()=>({push:()=>null,close:noop})})
 try{
  const push=(value,n)=>{for(let i=0;i<n;i++){bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]});while(pending.length)receive(pending.shift())}}
  push(.1,12);push(0,25);assert.equal(signals.length,1)
  push(.1,18);assert.ok(signals[0].aborted);chosen[0]('LISTEN');push(0,25);assert.equal(signals.length,2)
  chosen[1]('SPEAK');await step();assert.deepEqual(replies,['あそういう意味じゃない'])
 }finally{io.close();delete globalThis.AudioWorkletNode}
})

test('a first comma phrase plays immediately, later synthesis starts before playback ends',async()=>{
 const {bot,playing}=audio();let next,second,requests=[]
 bot.api.decode=async(body,s,cb)=>{cb({choices:[{delta:{content:'古道具屋だね、'}}]});await new Promise(r=>next=r);cb({choices:[{delta:{content:'面白そう。'}}]})}
 bot.api.speak=async(text)=>{requests.push(text);return text==='面白そう。'?new Promise(r=>second=r):new Float32Array(2400)}
 const p=bot.writeText('何のお店？');await step();assert.equal(playing.length,1);assert.equal(playing[0].at,.012)
 bot.ctx.currentTime=.04;next();await step();assert.deepEqual(requests,['古道具屋だね、','面白そう。']);assert.equal(playing.length,1)
 bot.ctx.currentTime=.065;second(new Float32Array(2400));await step();assert.equal(playing.length,2);assert.equal(playing[1].at,playing[0].at+.1)
 playing[0].onended();playing[1].onended();await p
})

test('interrupting a reply never synthesizes its queued obsolete phrases',async()=>{
 const running=[],started=[]
 const speak=speechQueue((text)=>{started.push(text);return new Promise(r=>running.push(r))})
 const old=new AbortController()
 const stale=['first','obsolete 2','obsolete 3'].map(q=>speak(q,'mio',old.signal).catch(e=>e.name))
 await step()
 assert.deepEqual(started,['first'])
 old.abort()
 assert.deepEqual(await Promise.all(stale),['AbortError','AbortError','AbortError'])
 const next=speak('new','mio')
 running.shift()(new Float32Array(1))
 await step()
 assert.deepEqual(started,['first','new'])
 running.shift()(new Float32Array(2))
 assert.equal((await next).length,2)
})

test('native two acoustic slots keep true running work bounded when a turn is cancelled',async()=>{
 const started=[],finish=[]
 const speak=speechQueue(text=>{started.push(text);return new Promise(r=>finish.push(r))},2)
 const previous=new AbortController()
 const requests=['a','b','stale'].map(x=>speak(x,'mio',previous.signal).catch(e=>e.name))
 await step();assert.deepEqual(started,['a','b'])
 previous.abort();assert.deepEqual(await Promise.all(requests),['AbortError','AbortError','AbortError'])
 const next=speak('new','mio')
 await step();assert.equal(started.length,2)
 finish.shift()('a');await step();assert.deepEqual(started,['a','b','new'])
 finish.shift()('b');finish.shift()('new');assert.equal(await next,'new')
})
test('Talker stop passes cancellation to the actual speech queue',async()=>{
 const {bot}=audio(),starts=[],finish=[]
 bot.api.speak=speechQueue(text=>{starts.push(text);return new Promise(r=>finish.push(r))})
 bot.api.decode=async(body,signal,send)=>{
  send({choices:[{delta:{content:body.messages.at(-1).content==='new'?'New answer.':'Old one。Old two。Old three。'}}]})
 }
 const old=bot.writeText('old');await step()
 assert.deepEqual(starts,['Old one。'])
 bot.stop();await old
 const next=bot.writeText('new');await step()
 finish.shift()(new Float32Array(2400));await step()
 assert.deepEqual(starts,['Old one。','New answer.'])
 finish.shift()(new Float32Array(2400));await step()
 const entry=bot.current.queue[0];entry.src.onended();await next
 assert.equal(bot.dialogue.history[0].answer,'New answer.')
})
test('the replay clips samples at the stop request even if ended is delayed',async()=>{
 const {bot,playing}=audio()
 const tape=new Tape();tape.start(bot.ctx)
 bot.emit=(name,data)=>{if(name==='clip')tape.add(0,data)}
 bot.api.speak=async()=>new Float32Array(2400).fill(.5)
 const task=bot.writeText('test');await step()
 // Browser callback may be delayed by decoding. Use the actual requested cutoff.
 for(const src of playing)src.stop=function(at){this.stoppedAt=at}
 bot.ctx.currentTime=.062;bot.stop()
 assert.equal(playing[0].stoppedAt,.062)
 assert.equal(playing[1].stoppedAt,.062)
 bot.ctx.currentTime=.2
 const wav=await tape.wav().arrayBuffer(),samples=new Int16Array(wav,44)
 const nonzero=[...samples].filter(x=>x!==0)
 assert.equal(nonzero.length,1200)
 for(const src of playing)src.onended()
 await task
})
test('a failed synthesis is a recoverable turn, not lost dialogue',async()=>{
 const {bot,events,playing}=audio()
 bot.dialogue.commit('prior','previous')
 bot.api.speak=async()=>{throw Error('not readable')}
 await bot.writeText('first')
 assert.equal(events.filter(([k])=>k==='turnError').length,1)
 assert.equal(bot.dialogue.history.length,1)
 assert.equal(bot.busy,false)
 bot.api.speak=async()=>new Float32Array(2400)
 const next=bot.writeText('second');await step()
 playing[0].onended();playing[1].onended()
 await next
 assert.equal(bot.dialogue.history.length,2)
 assert.equal(bot.dialogue.history[1].q,'second')
})
test('a busy but silent model does not invoke the acoustic overlap LLM',()=>{
 let capture,receive
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 const net={connect:noop,disconnect:noop},pending=[],replies=[]
 const bot={busy:true,speaking:false,get replyStarted(){return this.speaking},ctx:{currentTime:0},out:net,emit:noop,prime:noop,cancelCue:noop,drain:noop,resumeInput:noop,muted:()=>false,
  dialogue:{overlap(){assert.fail('silent inference cannot be acoustic overlap')}},
  api:{listen(f){receive=f;return {feed(){pending.push({partial:'new turn'})},reset(){pending.push({reset:true})},end(){assert.fail('GO requested ASR final')},close:noop}}},writeText:(q,plan)=>replies.push([q,plan.overlap])}
 const io=listen(bot,net,{open:()=>({push:()=>null,close:noop})})
 try{
  const push=(value,n)=>{for(let i=0;i<n;i++){bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]});while(pending.length)receive(pending.shift())}}
  push(.1,12);push(0,25)
  assert.deepEqual(replies,[['newturn',false]])
 }finally{io.close();delete globalThis.AudioWorkletNode}
})

test('overlap that ended before recognition final is a normal user turn',()=>{
 let capture,receive
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 const net={connect:noop,disconnect:noop},pending=[],replies=[]
 const bot={busy:true,speaking:true,get replyStarted(){return this.speaking},ctx:{currentTime:0},out:net,emit:noop,prime:noop,cancelCue:noop,drain:noop,resumeInput:noop,muted:()=>false,
  dialogue:{overlap(){assert.fail('speaker already gave up the floor')}},
  api:{listen(f){receive=f;return {feed(){pending.push({partial:'my turn'})},reset(){pending.push({reset:true})},end(){assert.fail('GO requested ASR final')},close:noop}}},writeText:(q,plan)=>replies.push([q,plan.overlap])}
 const io=listen(bot,net,{open:()=>({push:()=>null,close:noop})})
 try{
  const push=(value,n)=>{for(let i=0;i<n;i++){bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]});while(pending.length)receive(pending.shift())}}
  push(.1,12);bot.busy=false;bot.speaking=false;push(0,25)
  assert.deepEqual(replies,[['myturn',true]])
 }finally{io.close();delete globalThis.AudioWorkletNode}
})

test('acoustic overlap is scheduled playback only, not queued future speech',async()=>{
 const {bot,playing}=audio();const p=bot.writeText('test');await step()
 assert.equal(bot.busy,true);assert.equal(bot.speaking,false)
 bot.ctx.currentTime=.062;assert.equal(bot.speaking,true)
 bot.ctx.currentTime=.3;assert.equal(bot.speaking,false)
 playing[0].onended();playing[1].onended();await p
})
test('a long recognised utterance does not trigger a separately generated fixed backchannel',()=>{
 let capture,receive
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 const net={connect:noop,disconnect:noop},pending=[],replies=[]
 let spoken=0
 const bot={busy:false,speaking:false,get replyStarted(){return this.speaking},ctx:{currentTime:0},out:net,emit:noop,prime:noop,drain:noop,resumeInput:noop,muted:()=>false,react(){assert.fail('fixed cue requested')},
  api:{listen(f){receive=f;return {feed(){spoken++;pending.push({partial:'ここまでが発話です'})},reset(){pending.push({reset:true})},close:noop}}},writeText:q=>replies.push(q)}
 const io=listen(bot,net,{open:()=>({push:()=>null,close:noop})})
 try{
  for(let i=0;i<90;i++){bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(.1),new Float32Array(320)]});while(pending.length)receive(pending.shift())}
  assert.deepEqual(replies,[])
  for(let i=0;i<25;i++){bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320),new Float32Array(320)]});while(pending.length)receive(pending.shift())}
  assert.deepEqual(replies,['ここまでが発話です'])
 }finally{io.close();delete globalThis.AudioWorkletNode}
})

test('an overlap decision failure keeps the conversation and delivers recognized speech as a normal turn',async()=>{
 let capture,receive,ends=0,calls=0
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 const net={connect:noop,disconnect:noop},pending=[],events=[],replies=[],settles=[]
 const bot={busy:true,speaking:true,get replyStarted(){return this.speaking},ctx:{currentTime:0},out:net,emit:(...e)=>events.push(e),prime:noop,drain:noop,resumeInput:noop,muted:()=>false,
  hold:()=>({hold:true}),settle:(tx,resume)=>settles.push(Boolean(resume)),stop:noop,
  dialogue:{async overlap(){if(++calls===1)throw Error('temporary decision failure');return 'SPEAK'}},
  api:{listen(f){receive=f;return {feed(){pending.push({partial:ends?'次の話':'訂正です'})},reset(){ends++;pending.push({reset:true})},end(){assert.fail('GO requested ASR final')},close:noop}}},
  writeText:q=>replies.push(q)}
 const io=listen(bot,net,{open:()=>({push:()=>null,close:noop})})
 try{
  const push=(value,n)=>{for(let i=0;i<n;i++){bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]});while(pending.length)receive(pending.shift())}}
  push(.1,40);push(0,25);await step()
  assert.deepEqual(replies,['訂正です'])
  assert.deepEqual(settles,[]) // writeText owns stop for SPEAK; no second cancellation
  assert.equal(io.waiting,false)
  assert.equal(events.filter(([k])=>k==='warning').length,1)
  assert.equal(events.filter(([k])=>k==='error').length,0)
  push(.1,12);push(0,25);await step()
  assert.deepEqual(replies,['訂正です','次の話'])
  assert.equal(calls,2)
 }finally{io.close();delete globalThis.AudioWorkletNode}
})
test('recognizer backlog stays under native WebSocket frame limit and preserves all PCM/end order',t=>{
 let receive
 const sent=[],done=[]
 const api={listen(f){receive=f;return {feed(x){sent.push([...x])},end(){sent.push('end')},close(){}}}}
 const rec=new Recognition(api,()=>{},turn=>done.push(turn),e=>assert.fail(String(e)))
 const a={parts:[],words:[]},b={parts:[],words:[]}
 const expected=[]
 for(const [turn,count,start] of [[a,274,0],[b,103,274]]){
  for(let i=0;i<count;i++){const pcm=new Float32Array(320).fill(start+i);expected.push(...pcm);rec.push(turn,[pcm])}
  rec.finish(turn)
 }
 for(let i=0;i<sent.length;i++)receive(sent[i]==='end'?{text:'終端'}:{partial:''})
 assert.deepEqual(done,[a,b])
 assert.equal(sent.filter(x=>x==='end').length,2)
 assert.ok(sent.filter(Array.isArray).every(x=>x.length*2<=32000))
 assert.deepEqual(sent.filter(Array.isArray).flat(),expected)
 assert.equal(sent.slice(0,sent.indexOf('end')).flat().length,274*320)
 rec.close()
})

test('addressed-only mode ignores unaddressed overlapping speech before LLM or cancellation',async()=>{
 let capture,receive,ends=0,calls=0,stops=0,resumes=0
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 const net={connect:noop,disconnect:noop},pending=[],events=[],replies=[]
 const bot={group:true,card:{name:'凪',calls:['なぎ','ナギ']},busy:true,speaking:true,get replyStarted(){return this.speaking},ctx:{currentTime:0},out:net,emit:(...e)=>events.push(e),prime:noop,drain:noop,resumeInput(){resumes++},muted:()=>false,
  hold(){assert.fail('addressed-only should not preempt without address')},settle:noop,stop(){stops++},
  dialogue:{async overlap(){calls++;return 'YIELD'}},
  api:{listen(f){receive=f;return {feed(){pending.push({partial:ends?'ナギ話を止めてください':'止め'})},reset(){ends++;pending.push({reset:true})},end(){assert.fail('GO requested ASR final')},close:noop}}},writeText:q=>replies.push(q)}
 const io=listen(bot,net,{open:()=>({push:()=>null,close:noop})})
 try{
  const push=(value,n)=>{for(let i=0;i<n;i++){bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]});while(pending.length)receive(pending.shift())}}
  push(.1,40);push(0,25);await step()
  assert.equal(calls,0);assert.equal(stops,0);assert.equal(resumes,0)
  assert.equal(events.filter(([k])=>k==='decision').at(-1)[1].action,'LISTEN')
  push(.1,40);push(0,25);await step()
  assert.equal(calls,1);assert.equal(stops,1);assert.equal(resumes,0)
  assert.equal(events.filter(([k])=>k==='decision').at(-1)[1].action,'YIELD')
  assert.deepEqual(replies,[])
 }finally{io.close();delete globalThis.AudioWorkletNode}
})

// Numeric grouping must survive any streaming token boundary; ordinary
// punctuation and the prompt TTS onset still behave as before.
test('numeric comma streaming preserves grouped number and ordinary pauses',()=>{
 const examples=[
  ['1,234\u5186\u3002',['1,234\u5186\u3002']],
  ['12,345,678\u5186\u3002',['12,345,678\u5186\u3002']],
  ['\uff11\uff0c\uff12\uff13\uff14\u5186\u3002',['\uff11\uff0c\uff12\uff13\uff14\u5186\u3002']],
  ['1, 2\u3002',['1,',' 2\u3002']],
  ['1,2,3\u3002',['1,','2,','3\u3002']],
  ['\u305d\u3046\u3001\u0031\u002c\u0032\u0033\u0034\u5186\u3002',['\u305d\u3046\u3001','1,234\u5186\u3002']],
 ]
 for(const [text,want] of examples){
  for(let i=0;i<=text.length;i++){
   const plan=new SpeechPlan(),out=[];const release=x=>out.push(x)
   plan.push(text.slice(0,i),release);plan.push(text.slice(i),release);plan.flush(release)
   assert.deepEqual(out,want,JSON.stringify({text,i}))
  }
  const plan=new SpeechPlan(),out=[];for(const char of text)plan.push(char,x=>out.push(x))
  plan.flush(x=>out.push(x));assert.deepEqual(out,want)
 }
 const plan=new SpeechPlan(),out=[];plan.push('OK,',x=>out.push(x));assert.deepEqual(out,['OK,'])
 plan.push('1,',x=>out.push(x));assert.deepEqual(out,['OK,']);plan.flush(x=>out.push(x));assert.deepEqual(out,['OK,','1,'])
})

// Spoken cardinal conversion is deliberately narrower than general text
// normalization. The stream and recorded dialogue retain the exact digits.
test('large cardinals normalize only the speech representation',async()=>{
 const {speechNumberText:n}=await import('../site/speech-number.js')
 const full='イチオク、ニセンサンビャクヨンジュウゴマン、ロクセンナナヒャクハチジュウキュウ'
 assert.equal(n('123,456,789円。'),full+'円。')
 assert.equal(n('123456789円。'),full+'円。')
 assert.equal(n('１２３，４５６，７８９円。'),full+'円。')
 assert.equal(n('123,456,789です。'),full+'です。')
 assert.equal(n('−123,456,789円。'),'マイナス'+full+'円。')
 assert.equal(n('+123456789円。'),'プラス'+full+'円。')
 assert.equal(n('300,680,800円。'),'サンオク、ロクジュウハチマン、ハッピャク円。')
 assert.equal(n('100,010,001円。'),'イチオク、イチマン、イチ円。')
 for(const s of ['1,234円。','2026年12月28日。','品番12345678。','https://example.com/123456789円','001234567円','123,456,789.12円','1,234,567,890,123円','123,456,789人。','123,456,789回。','AB123456789円','1-123,456,789円','普通の日本語、今日も晴れ。'])assert.equal(n(s),s)
 const {bot,playing}=audio(),spoken=[]
 const original='答えは123,456,789円。'
 bot.api.speak=async(text)=>{spoken.push(text);return new Float32Array(2400)}
 bot.api.decode=async(body,signal,send)=>{for(const char of original)send({choices:[{delta:{content:char}}]})}
 const task=bot.writeText('合計は？');await step()
 assert.deepEqual(spoken,[original]);assert.equal(playing.length,1)
 playing[0].onended();await task
 assert.equal(bot.dialogue.history[0].answer,original)

})

// Use the real Talker/Recognition/listen pipeline with controlled delivery
// order, not a mocked writeText: replay late native ASR and overlap events.
function supersessionReplay(){
 const {bot,events,playing}=audio();const net={connect:noop,disconnect:noop}
 let capture,receive,ends=0;const pending=[]
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 bot.out=net;bot.api.speak=async()=>new Float32Array(48000)
 bot.api.listen=f=>{receive=f;return {feed(){pending.push({partial:ends?'fresh voice':'old voice'})},reset(){ends++;pending.push({reset:true})},end(){assert.fail('GO requested ASR final')},close:noop}}
 const send=(value,n,holdFinal=false)=>{for(let i=0;i<n;i++){
  bot.ctx.currentTime+=.02;capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]})
  while(pending.length&&!holdFinal)receive(pending.shift())
 }}
 const setup=()=>{bot.listen(net,{open:()=>({push:()=>null,close:noop})});return bot.input}
 const finish=()=>{const tx=bot.current;if(tx){bot.ctx.currentTime=tx.queue.at(-1)?.end||bot.ctx.currentTime;for(const entry of tx.queue)entry.src.onended()}}
 const close=()=>{bot.unlisten();bot.stop();delete globalThis.AudioWorkletNode}
 return {bot,events,playing,pending,send,setup,finish,close,ackOne:()=>receive(pending.shift()),flush:()=>{while(pending.length)receive(pending.shift())}}
}

test('explicit text supersedes an already running acoustic overlap classifier',async()=>{
 const r=supersessionReplay(),{bot}=r;let release,signal
 const old=bot.writeText('old reply');await step();bot.ctx.currentTime=.05;r.setup()
 bot.dialogue.overlap=(q,s)=>{signal=s;return new Promise(done=>release=done)}
 let next
 try{
  r.send(.1,12);r.send(0,25);assert.equal(typeof release,'function')
  next=bot.writeText('explicit new text');await step()
  release('YIELD');await step()
  assert.equal(bot.current?.q,'explicit new text','old audio decision cancelled a newer explicit user reply')
  assert.equal(signal.aborted,true)
  assert.equal(r.events.filter(([k])=>k==='heard').length,0)
 }finally{r.close();await old;await next}
})

test('late ASR streaming response cannot replace newer explicit text; next fresh voice is accepted',async()=>{
 const r=supersessionReplay(),{bot}=r;let calls=0
 const old=bot.writeText('old reply');await step();bot.ctx.currentTime=.05;r.setup()
 bot.dialogue.overlap=async()=>{calls++;return 'SPEAK'}
 let next
 try{
  r.send(.1,12,true);r.send(0,25,true);assert.equal(r.pending[0].partial,'old voice')
  next=bot.writeText('explicit new text');await step();r.flush();await step()
  assert.equal(bot.current?.q,'explicit new text','old ASR final overwrote newer explicit user reply')
  assert.equal(calls,0);assert.equal(bot.input.waiting,false)
  r.finish();await next
  r.send(.1,12);r.send(0,25);await step()
  assert.equal(bot.current?.q,'freshvoice');assert.equal(r.events.filter(([k])=>k==='heard').length,1)
 }finally{r.close();await old;await next}
})

test('an explicit text boundary resets obsolete capture without waiting',async()=>{
 const r=supersessionReplay(),{bot}=r;const io=r.setup()
 let next
 try{
  r.send(.1,10);assert.equal(io.active,true)
  next=bot.writeText('explicit while recording');await step()
  assert.equal(io.active,false);assert.equal(io.waiting,false)
  assert.equal(r.pending[0].reset,true)
  r.flush();await step()
  assert.equal(io.waiting,false);assert.equal(bot.current?.q,'explicit while recording')
  assert.equal(r.events.filter(([k])=>k==='heard').length,0)
  r.finish();await next
  r.send(0,20);r.send(.1,12);r.send(0,25);await step()
  assert.equal(bot.current?.q,'freshvoice')
 }finally{r.close();await next}
})


test('the same acknowledged speech in an internal TTS gap still belongs to the running reply',async()=>{
 const {bot,events}=audio()
 let capture,receive
 globalThis.AudioWorkletNode=class{constructor(){capture=this;this.port={}}connect(){}disconnect(){}}
 const net={connect:noop,disconnect:noop},pending=[],actions=[],messages=[]
 bot.out=net
 bot.current={queue:[{line:'already said',at:0,end:.1}],start:0,controller:new AbortController()}
 bot.ctx.currentTime=.2
 bot.api.listen=f=>{receive=f;return {feed(){pending.push({partial:'うん'})},reset(){pending.push({reset:true})},end(){assert.fail('GO requested ASR final')},close:noop}}
 bot.dialogue.overlap=async(q)=>{actions.push(q);return 'LISTEN'}
 bot.writeText=(q)=>messages.push(q)
 bot.resumeInput=noop;bot.prime=noop
 const io=listen(bot,net,{open:()=>({push:()=>null,close:noop})})
 try{
  assert.equal(bot.speaking,false)
  for(const [value,count] of [[.1,12],[0,25]])for(let i=0;i<count;i++){
   bot.ctx.currentTime+=.02
   capture.port.onmessage({data:[new Float32Array(320).fill(value),new Float32Array(320)]})
   while(pending.length)receive(pending.shift())
  }
  await step();assert.deepEqual(actions,['うん']);assert.deepEqual(messages,[])
 }finally{io.close();delete globalThis.AudioWorkletNode}
})

test('interrupting an internal TTS gap holds a later synthesized clause without a new state machine',async()=>{
 const {bot,playing}=audio();let next
 bot.api.decode=async(body,s,cb)=>{cb({choices:[{delta:{content:'先の文。'}}]});await new Promise(r=>next=r);cb({choices:[{delta:{content:'後の文。'}}]})}
 const p=bot.writeText('話して');await step()
 assert.equal(playing.length,1)
 bot.ctx.currentTime=.2;playing[0].onended()
 assert.equal(bot.speaking,false)
 const tx=bot.hold()
 assert.ok(tx.hold)
 next();await step()
 assert.equal(playing.length,1)
 bot.settle(tx,true);await step()
 assert.equal(playing.length,2)
 bot.ctx.currentTime=.5;playing[1].onended();await p
 assert.equal(bot.dialogue.history[0].answer,'先の文。後の文。')
})
