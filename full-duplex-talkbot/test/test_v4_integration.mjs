import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateProfiles,loadProfiles} from '../site/profiles-v4.js'
import {rasterCast} from '../site/raster-cast-v4.mjs'
import {warmVoice} from '../site/speech-queue.js'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const cards=JSON.parse(read('../site/cast-v4.json')),legacy=JSON.parse(read('../site/cast.json'))
test('exact four production profiles, original measured characters and filler protocol',async()=>{
 assert.deepEqual(Object.keys(cards),['ルルカ','鉄丸','しおり','ひびき'])
 assert.deepEqual(Object.keys(cards),Object.keys(rasterCast))
 for(const n of ['ルルカ','鉄丸'])assert.deepEqual(cards[n],legacy[n])
 const calls=[]
 const api={speak:async(line,voice)=>{calls.push([line,voice]);return Float32Array.of(.5)}}
 await warmVoice(api,...Object.values(cards))
 assert.equal(calls.length,4)
 for(const {filler,voice} of Object.values(cards))assert.ok(api.sample(filler,voice)?.length)
})
test('local profile data validated atomically; v4 export and one filler only',()=>{
 const raw={version:1,characters:structuredClone(cards)}
 raw.characters['しおり'].name='しおり改'
 raw.characters['しおり'].filler=''
 const edited=validateProfiles(raw,cards)
 assert.equal(edited['しおり'].name,'しおり改')
 assert.equal(edited['しおり'].filler,'')
 assert.equal(cards['しおり'].name,'しおり')
 assert.deepEqual(loadProfiles(cards,{getItem:()=>JSON.stringify(raw)}),edited)
 raw.characters['ひびき'].voice='invalid'
 assert.throws(()=>validateProfiles(raw,cards))
 assert.deepEqual(loadProfiles(cards,{getItem:()=>JSON.stringify(raw)}),cards)
})
test('preview settings can import four stable IDs without carrying fake response or extra model state',()=>{
 const aliases=['ruruka','tetsumaru','shiori','hibiki']
 const raw={version:1,characters:Object.fromEntries(Object.values(cards).map((v,i)=>[aliases[i],{...v,filler:undefined,fillers:['試験','不要な第2候補'],reply:'fake'}]))}
 const parsed=validateProfiles(raw,cards)
 for(const card of Object.values(parsed)){assert.equal(card.filler,'試験');assert.ok(!('reply' in card));assert.ok(!('fillers' in card))}
 raw.characters.hibiki.customFrames={neutral:'https://outside.invalid/image.png'}
 assert.throws(()=>validateProfiles(raw,cards))
})
test('actual avatar function emits unchanged observation and preserves neutral base with independent mouth and blink',async t=>{
 const timers=[],events=[]
 const doc={createElement(tag){return {tag,ownerDocument:doc,children:[],style:{},hidden:false,src:'',setAttribute(){},append(...items){this.children.push(...items)}}}}
 const host={ownerDocument:doc,isConnected:true,replaceChildren(...items){this.children=items}}
 await import('../site/avatar-raster-v4.js')
 const renderer=globalThis.TalkbotRaster
 globalThis.window={TalkbotRaster:renderer,dispatchEvent:e=>events.push(e.detail)}
 const old=setTimeout;globalThis.setTimeout=(fn,ms)=>{timers.push([fn,ms]);return timers.length}
 t.after(()=>{globalThis.setTimeout=old;delete globalThis.window})
 const {avatar}=await import('../site/avatar.js')
 const view=avatar(host,cards)
 for(const id of Object.keys(cards)){
  view.person(id);view.event('playing');view.audio(Float32Array.of(.18,.18))
  const images=host.children[0].children[0].children
  assert.equal(images[0].src,rasterCast[id].frames.neutral)
  assert.equal(images[2].hidden,false);assert.equal(images[2].src,rasterCast[id].overlays.speaking)
  assert.equal(events.at(-1).characterId,id);assert.equal(events.at(-1).character,cards[id].name);assert.equal(events.at(-1).phase,'speaking')
  assert.ok(events.at(-1).mouth>0.13)
 }
 timers[0][0]();const images=host.children[0].children[0].children
 assert.equal(images[1].src,rasterCast['ひびき'].overlays.blink)
 assert.equal(images[2].src,rasterCast['ひびき'].overlays.speaking)
 assert.equal(images[1].hidden,false);assert.equal(images[2].hidden,false)
 assert.equal(events.at(-1).blink,true);assert.equal(events.at(-1).phase,'speaking')
 view.reset();assert.equal(events.at(-1).phase,'idle');assert.equal(events.at(-1).mouth,0)
})
test('actual app entry keeps all existing controls, only clock is exposed, and no demo runtime',()=>{
 const html=read('../site/index.html'),main=read('../site/main.js')
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1])
 assert.equal(ids.length,new Set(ids).size)
 for(const m of main.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(m[1]),m[1])
 for(const id of ['solo','duo','mic','msg','stop','send','prefs','log','partial','load','limit','link','sound','addressed','wav','export','clear','castnav','characterPrefs'])assert.ok(ids.includes(id))
 assert.match(html,/src="\.\/main\.js"/)
 assert.match(main,/availableTools\.filter\(t=>t\.function\.name==='clock'\)/)
 assert.doesNotMatch(main,/get\('tools'\)|demoReply|ux-demo/)
 assert.match(main,/warmVoice\(api,\.\.\.Object\.values\(cards\)\)/)
})
