import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Dialogue} from '../site/dialogue.js'
import {Talker} from '../site/talker.js'
const cards=JSON.parse(readFileSync(new URL('../site/cast.json',import.meta.url)))
const tools=JSON.parse(readFileSync(new URL('../site/tools.json',import.meta.url)))
const card=Object.values(cards)[0]
test('settled YIELD retains recognized input for next ordinary reply, without speaking',()=>{
 let calls=0
 const bot=new Talker({decode:async()=>{calls++}},card,0,tools,()=>{})
 bot.ctx={currentTime:1}
 bot.dialogue.commit('予約は午前？','午後の予定です。')
 bot.stop('いや、午前でお願いします。')
 assert.equal(calls,0)
 const m=bot.dialogue.messages('あと時間は10時。')
 assert.deepEqual(m.slice(1).map(x=>x.role),['user','assistant','user'])
 assert.equal(m.at(-1).content,'いや、午前でお願いします。\nあと時間は10時。')
 assert.equal(bot.dialogue.history.at(-1).answer,'')
 bot.stop()
 assert.equal(bot.dialogue.history.length,2)
})
test('ordinary explicit stop remains silent; subsequent request is separate from completed response',()=>{
 const d=new Dialogue({},card,0,tools,()=>{},()=>{})
 d.commit('少し待って。','')
 d.commit('今戻りました。','')
 assert.equal(d.messages('続きをお願い。').at(-1).content,'少し待って。\n今戻りました。\n続きをお願い。')
 d.commit('続きをお願い。','ここから再開します。')
 const m=d.messages('ありがとうございます。')
 assert.deepEqual(m.slice(1).map(x=>x.role),['user','assistant','user'])
})
