import test from 'node:test'
import assert from 'node:assert/strict'
import {SpeechPlan} from '../site/speech-plan.js'

test('an enumeration can stream the first item; partial kana greetings, units and literals remain whole',()=>{
 for(const [s,expected] of [
  ['焼き芋と牛乳です。','焼き芋と'],['お弁当と飲み物。','お弁当と'],
  ['むぎ茶を買うよ。','むぎ茶を'],['おはようございます。'],['こんにちは。'],
  ['午後にね。'],['ありがとうございます。'],['1,000円と500円。'],['今日は、晴れだね。']
 ]){
  for(let n=1;n<=s.length;n++){
   const parts=[],plan=new SpeechPlan(true)
   const emit=(t,c)=>parts.push([t,c])
   for(let i=0;i<s.length;i+=n)plan.push(s.slice(i,i+n),emit)
   plan.flush(emit)
   assert.equal(parts.map(([t])=>t).join(''),s)
   assert.deepEqual(parts.filter(([,c])=>c).map(([t])=>t),expected?[expected]:[],s+' / '+n)
  }
 }
})
test('a real pending lexical release is already known before the next word',()=>{
 const units=[],plan=new SpeechPlan(true,true),emit=t=>units.push(t)
 plan.push('雨',emit);assert.equal(plan.awaitingWord(),false)
 plan.push('が',emit);assert.equal(plan.awaitingWord(),true)
 plan.push('降',emit);assert.deepEqual(units,['雨が'])
 assert.equal(plan.awaitingWord(),false)
})
