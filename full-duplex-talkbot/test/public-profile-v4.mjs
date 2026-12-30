import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {validateProfiles,loadProfiles} from '../site/profiles-v4.js'
const defaults=JSON.parse(await readFile(new URL('../site/cast.json',import.meta.url),'utf8'))
test('edited profile changes current old-core inputs only on reload and preserves cues',()=>{
 const incoming=structuredClone(defaults);incoming['ルルカ'].name='試験';incoming['ルルカ'].filler='ええ';incoming['鉄丸'].filler='';
 const raw={version:1,characters:incoming}
 const parsed=validateProfiles(raw,defaults)
 assert.equal(parsed['ルルカ'].name,'試験');assert.deepEqual(parsed['ルルカ'].openers,['ええ'])
 assert.deepEqual(parsed['鉄丸'].openers,[])
 assert.deepEqual(parsed['ルルカ'].cues,defaults['ルルカ'].cues);assert.equal(parsed['鉄丸'].clarify,defaults['鉄丸'].clarify)
 assert.deepEqual(loadProfiles(defaults,{getItem:()=>JSON.stringify(raw)}),parsed)
 assert.notEqual(defaults['ルルカ'].name,'試験')
 const bad=structuredClone(raw);bad.characters['ルルカ'].customFrames={neutral:'javascript:x'};assert.throws(()=>validateProfiles(bad,defaults))
})
test('published settings controls and loader use local profile adapter; model form retained',async()=>{
 const src=await readFile(new URL('../site/main.js',import.meta.url),'utf8')
 assert.match(src,/const cards=loadProfiles\(defaults\)/);assert.match(src,/avatar\(head,cards\)/)
 const html=await readFile(new URL('../site/index.html',import.meta.url),'utf8')
 for(const id of ['model-files','model-start','model-cancel','characterPrefs','profileCharacter','profile-filler','profile-image','profile-export','profile-import'])assert(html.includes('id="'+id+'"'))
})
