import test from 'node:test'
import assert from 'node:assert/strict'
import {decide,turnBudget,shouldInterrupt} from '../site/decision.js'
import {compileHints} from '../site/reading.js'
import {calculate} from '../site/jobs.js'
import {AudioFeed} from '../site/recognition.js'
test('baseline final question, pause and overlapping acknowledgement',()=>{
 assert.deepEqual(decide({phase:'final',q:'今何時ですか',overlap:false}),{action:'SPEAK',budget:0})
 assert.equal(decide({phase:'final',q:'うん',overlap:true}).action,'CONTINUE')
 assert.equal(decide({phase:'final',q:'待って',overlap:true}).action,'YIELD')
 assert.equal(decide({phase:'final',q:'明日のこと',overlap:false}).budget,680)
})
test('baseline live preparation and interruption',()=>{
 assert.equal(decide({phase:'live',quiet:6,overlap:false}).action,'PREPARE')
 assert.equal(shouldInterrupt(1,'ストップ'),true)
 assert.equal(shouldInterrupt(40,'うん'),false)
 assert.equal(shouldInterrupt(40,'違う'),true)
})
test('public dictionary empty, no private reading data',()=>{
 assert.equal(compileHints({names:{},terms:{}})('日本語のテスト'),'日本語のテスト')
 assert.equal(compileHints({names:{},terms:{CPU:'シーピーユー'}})('CPU CPUS'),'シーピーユー CPUS')
})
test('local arithmetic and recognition request order',()=>{
 assert.equal(calculate('2+3'),'5だよ。')
 const requests=[]; const feed=new AudioFeed({acceptWaveformFloat:(pcm,rate)=>requests.push(['push',pcm.length,rate]),retrieveFinalResult:()=>requests.push(['finish'])})
 feed.push(new Float32Array(320));feed.finish();assert.deepEqual(requests,[['push',320,16000],['finish']])
 assert.equal(feed.ack(),false);assert.equal(feed.ack(),true)
})
