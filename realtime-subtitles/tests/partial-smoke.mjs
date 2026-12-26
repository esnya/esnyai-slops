import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const tick=()=>new Promise(resolve=>setImmediate(resolve))
for(const mode of ['english','hybrid']){
 const source=readFileSync(new URL('../src/'+mode+'/app.mjs',import.meta.url),'utf8')
 const start=source.indexOf('function revision('),end=source.indexOf('async function start(input)',start)
 assert(start>=0&&end>start)
 const el=()=>({textContent:'',replaceChildren(...parts){this.textContent=parts.map(p=>typeof p==='string'?p:p.textContent).join('')}})
 const live={replaceChildren(row){this.row=row}}, history={childElementCount:0}
 const calls=[],events=[]
 const cx=vm.createContext({
  AbortController,performance,queue:[],rows:new Map(),cache:new Map(),active:null,ended:false,current:null,offset:0,
  stamp:()=>performance.timeOrigin+performance.now(),
  document:{createElement(tag){return tag==='article'?{children:[el(),el(),el()],classList:{toggle(){}}}:el()}},
  $:id=>({live,history,lang:{value:'ja'}}[id]),
  translate:(text,lang,signal)=>new Promise(resolve=>calls.push({text,resolve,signal})),
  emit:d=>events.push(d),fail:e=>{throw e},idle:()=>{}
 })
 vm.runInContext(source.slice(start,end)+'\nthis.update=update',cx)
 const data=(text,final=false)=>({id:1,text,final,end:0,voiceAt:1,received:1,began:1,recognized:1})
 cx.update(data('first'))
 cx.update(data('first second'))
 cx.update(data('first second third'))
 assert.equal(calls.length,1)
 assert.equal(calls[0].signal.aborted,false)
 calls[0].resolve('最初');await tick()
 assert.equal(live.row.children[1].textContent,'最初')
 assert.equal(live.row.children[0].textContent,'')
 assert.deepEqual(calls.map(c=>c.text),['first','first second third'])
 cx.update(data('final sentence',true))
 assert.equal(live.row.children[1].textContent,'最初')
 calls[1].resolve('中間');await tick()
 assert.equal(live.row.children[1].textContent,'最初')
 calls[2].resolve('確定文');await tick()
 assert.equal(live.row.children[1].textContent,'確定文')
 assert.equal(events.filter(e=>e.type==='caption'&&e.final).length,1)
 assert.equal(events.filter(e=>e.type==='caption'&&!e.final).length,1)
 assert.equal(cx.rows.size,0)
}
const hybrid=readFileSync(new URL('../src/hybrid/asr.js',import.meta.url),'utf8')
const f=hybrid.match(/function previewDelay\(cost\)\{[^}]+\}/)?.[0]
assert(f)
const delay=vm.runInNewContext(f+';previewDelay')
assert.equal(delay(50),900)
assert.equal(delay(450),1400)
assert.equal(delay(1300),3900)
assert(hybrid.includes('nextPreview=1500'))
console.log('Partial scheduling, coalescing, no starvation, final priority and adaptive cadence PASS')
