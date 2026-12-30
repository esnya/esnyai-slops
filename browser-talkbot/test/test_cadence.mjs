import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Flow} from '../site/flow.js'
import {openPrompt} from '../site/prompt.js'
const tools=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url)))
const card={name:'凪',tone:'',persona:''}
function create(){
 const requests=[]
 const f=new Flow({streamTurns:true,async decode(b,s,cb){
  requests.push(b)
  cb({choices:[{delta:{content:b.max_tokens?'0':''},finish_reason:'stop'}],timings:{predicted_n:0}})
 }},card,0,tools,()=>{},()=>{})
 return {f,requests}
}
test('an unheard clause gets a role boundary only while evaluating an overlap',()=>{
 const {f}=create()
 const live={q:'そのことを教えて',answer:''}
 const actual=f.context('いつ？',live)
 assert.deepEqual(actual.slice(-3),[{role:'user',content:live.q},{role:'assistant',content:''},{role:'user',content:'いつ？'}])
 assert.deepEqual(f.history,[])
 assert.deepEqual(f.context('いつ？').map(m=>m.role),['system','user'])
 f.close()
})
test('played partial content stays in one assistant turn and new words only in the last user turn',()=>{
 const {f}=create()
 const live={q:'詳しく話して',answer:'先週は、'}
 const p=f.context('',live),m=f.context('それで？',live)
 assert.deepEqual(m.slice(-2),[{role:'assistant',content:'先週は、'},{role:'user',content:'それで？'}])
 assert.ok(openPrompt(m,true).startsWith(openPrompt(p,false)))
 f.close()
})
test('a running job gets the live context without unrelated dialogue examples',async()=>{
 const {f,requests}=create()
 try{
  const live={q:'今の相談',answer:''}
  const m=f.context('続きは？',live)
  f.jobs.execute({name:'timer',data:{seconds:35}})
  assert.deepEqual(f.context('続きは？',live),[m[0],...m.slice(-3)])
  await f.warm('続き',new AbortController().signal,live)
  const d=f.overlapDraft('続きは？',new AbortController(),'続きは？',live)
  assert.equal(await d.floor,'LISTEN')
  assert.ok(requests[1].open_prompt.startsWith(requests[0].open_prompt))
  assert.doesNotMatch(requests[1].grammar,/"timer\("/)
  assert.match(requests[1].grammar,/"cancel_timer\(\)"/)
  assert.equal(f.jobs.active.size,1)
 }finally{f.close()}
})
