import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Jobs,routeClock,classify} from '../site/jobs.js'
test('actual public route accepts time only; internal voice judgement intact',async()=>{
 const signal=new AbortController().signal
 const engine=answer=>({generate:async(...args)=>args[3](answer)})
 for(const label of 'ACDEFGHIJKL')assert.equal(await routeClock(engine(label),'q',signal),null)
 assert.deepEqual(await routeClock(engine('B'),'q',signal),['時刻',''])
 assert.equal(await routeClock(engine('B'),'q',signal,{q:'q',promise:Promise.resolve('タイマー')}),null)
 assert.equal(await classify(engine('M'),'q',signal,true),'傾聴')
 assert.equal(await classify(engine('N'),'q',signal,true),'確認')
 const logs=[];const j=new Jobs({emit:(...args)=>logs.push(args)})
 for(const k of ['計算','タイマー','さいころ','お題','配色','占い','記憶','比較','結果','取消'])assert.throws(()=>j.call([k,''],'q'),/Unavailable/)
 assert.equal(logs.length,0);assert.match(j.call(['時刻',''],'q'),/^今は/)
 assert.equal(logs.length,1)
 const src=await readFile(new URL('../site/engine.js',import.meta.url),'utf8')
 assert.match(src,/await routeClock\(this\.engine/)
 assert.doesNotMatch(src,/await route\(this\.engine/)
 const main=await readFile(new URL('../site/main.js',import.meta.url),'utf8')
 assert.match(main,/bot\.enableJobs\(\)/)
})
