import test from 'node:test'
import assert from 'node:assert/strict'
import {display} from '../site/display.js'
import {warmVoice} from '../site/speech-queue.js'
import {recognizers,reuseRecognizer} from '../site/local.js'
import {Flow} from '../site/flow.js'
const tick=()=>new Promise(r=>setImmediate(r))
test('waiting or broken portrait cannot stall producers; only the latest audio is delivered',async t=>{
 const frames=[],seen=[]
 globalThis.requestAnimationFrame=fn=>frames.push(fn)
 t.after(()=>delete globalThis.requestAnimationFrame)
 let start
 const view=display(null,()=>new Promise(resolve=>start=resolve))
 view.person('test')
 for(let i=0;i<100;i++)view.audio(i)
 await tick()
 assert.equal(frames.length,0)
 start({avatar:()=>({person:n=>seen.push(n),audio:s=>{seen.push(s);throw Error('render')}})})
 await tick();assert.equal(frames.length,1)
 frames.shift()()
 assert.deepEqual(seen,['test',99])
 view.audio(101);assert.equal(frames.length,0)
})
test('warm samples are per voice; normal speech does not await a warm asset',async()=>{
 const a={speak:async(s,id)=>s==='えっと、'?Float32Array.of(id):Float32Array.of(3)}
 const task=warmVoice(a,1,2)
 assert.equal((await a.speak('本文',1))[0],3)
 await task
 assert.equal((await a.speak('えっと、',2))[0],2)
 assert.equal((await a.speak('えっと、',1))[0],1)
})
test('post-GO Vosk reset discards late text and retains a usable decoder',()=>{
 const events={},seen=[]
 const rec=reuseRecognizer({on:(key,cb)=>events[key]=cb,setWords(){},acceptWaveformFloat(){},
 retrieveFinalResult(){events.result({result:{text:'OLD'}})},remove(){}},r=>seen.push(r))
 rec.reset();rec.feed([0])
 events.partialresult({result:{partial:'NEW'}})
 rec.close();events.result({result:{text:'OLD'}})
 assert.deepEqual(seen,[{reset:true},{partial:'NEW'}])
})
test('the microphone prefix and sealed suffix both use the selected persona',()=>{
 const flow=new Flow({},{name:'名前',tone:'口調',persona:'人物設定'},0,[],()=>{},()=>{})
 assert.ok(flow.system.content.startsWith(flow.character))
 assert.ok(flow.voiceSystem.content.startsWith(flow.character))
 for(const q of ['','続き'])assert.match(flow.context(q)[0].content,/名前。人物設定口調/)
 flow.close()
})

test('text in a live voice session and microphone keep one system prefix',()=>{
 const flow=new Flow({},{name:'A',tone:'話し方',persona:'設定'},0,[],()=>{},()=>{})
 assert.deepEqual(flow.context('質問',undefined,true),flow.context('質問'))
 flow.close()
})

test('concurrent attachment warms only the missing input, each mic owns its stream',async()=>{
 const seen=[]
 const pool=recognizers({},async()=>{
  const events={};seen.push(events)
  return {on:(k,f)=>events[k]=f,setWords(){},remove(){}}
 })
 await pool.prepare(1)
 await Promise.all([pool.prepare(2),pool.prepare(2)])
 assert.equal(seen.length,2)
 const reports=[]
 const a=pool.listen(v=>reports.push('a'+v.text)),b=pool.listen(v=>reports.push('b'+v.text))
 seen[1].result({result:{text:'2'}})
 seen[0].result({result:{text:'1'}})
 assert.deepEqual(reports,['b2','a1'])
 a.close();b.close()
 await pool.prepare(1)
 assert.equal(seen.length,3)
})

test('last KV edit may prepare exact generation suffix without sampling, action, or history',async()=>{
 const requests=[]
 const f=new Flow({async decode(body,s,cb){
  requests.push(body)
  const token=body.max_tokens?'答え。':''
  cb({choices:[{delta:{content:token},finish_reason:'stop'}],timings:{predicted_n:token?1:0}})
 }},{name:'A',tone:'',persona:''},0,[],()=>{},()=>{})
 const controller=new AbortController()
 await f.warm('聞きたい',controller.signal,undefined,true)
 assert.equal(requests.length,1)
 assert.equal(requests[0].n_predict,0)
 assert.equal(requests[0].max_tokens,0)
 assert.equal(f.history.length,0)
 assert.equal(f.jobs.active.size,0)
 const draft=f.draft('聞きたい',controller)
 await draft.adopt(new AbortController().signal,()=>{})
 assert.equal(requests[1].open_prompt,requests[0].open_prompt)
 assert.equal(requests[1].id_slot,requests[0].id_slot)
 await f.warm('聞きたいこと',controller.signal)
 assert.ok(requests[2].open_prompt.endsWith('聞きたいこと'))
 f.close()
})
