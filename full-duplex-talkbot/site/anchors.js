// Keep a bounded index of short assertions and their linked corrections.
const tidy=s=>s.normalize('NFKC').replace(/[\s「」『』、,。!！]/g,'')
const isQuestion=s=>/[?？]|(?:かな|ですか|ますか|だっけ|だったっけ|だろうか|でしょうか|教えて|どう思う|なのか)[。！]*$/.test(s)
const cleanValue=s=>s.replace(/(?:だよね|なんだよ|なんだ|だよ|です|だね|だったよ|に変更ね|に変更したよ|に変更|に変えたよ|にするね|にしたよ|だぞ|だぜ|なのじゃ|だ|ね)$/,'')
const generic=/^(?:それ|これ|あれ|今|前|私|俺|僕|君|あなた|自分|今日は|今日|明日|実|次|ここ|あそこ|今回|この|わたし|ぼく|おれ|そっち|さっき|ところで|それで|まず)$/
const same=(s,key)=>s.includes(key)||key.split('の').slice(1).some((_,i)=>{
 const name=key.split('の').slice(i+1).join('の')
 return name.length>=3&&s.includes(name)&&!['名前','場所','予定','時間','好き','こと'].includes(name)
})
export class Anchors{
 constructor(){this.items=new Map()}
 put(key,value,quote,who,row){
  const id=who+'|'+key
  const old=this.items.get(id)
  if(old){
   if(old.who==='相手')old.row.outdated=true
   else old.row.oldReply=true
   this.items.delete(id)
  }
  this.items.set(id,{key,value,quote,who,row})
  if(this.items.size>48)this.items.delete(this.items.keys().next().value)
 }
 observe(text,who,row){
  if(isQuestion(text)||text.length>100)return
  const s=tidy(text)
  const correction=s.match(/(.+?)(?:じゃなくて|じゃなく|ではなくて|ではなく|でなくて)(.+)$/)
  if(correction){
   const matches=[...this.items.values()].filter(x=>x.who===who&&correction[1].endsWith(x.value))
   const prior=matches.length===1?matches[0]:matches.find(x=>correction[1].includes(x.key))
   if(prior){
    const value=cleanValue(correction[2])
    if(value)this.put(prior.key,value,prior.key+'は'+value,who,row)
    return
   }
  }
  const split=s.match(/^([^。！？!?]{2,30}?)は(.{1,44})$/)
  if(!split||generic.test(split[1])||/たぶん|多分|かもしれ|かも|たら|なら|だろう|ような|みたい|と思う|っぽい|ください|どうする|らしい/.test(s))return
  const value=cleanValue(split[2])
  if(!value||/^(?:何|誰|いつ|どこ|どう|なに|どれ|なんだ|どんな)/.test(value))return
  const key=split[1]
  const old=[...this.items.values()].filter(x=>x.who===who&&(key.endsWith(x.key)||x.key.endsWith(key)))
  const topic=old.length===1&&Math.min(key.length,old[0].key.length)>=3?old[0].key:key
  this.put(topic,value,text,who,row)
 }
 match(query,speaker){
  const s=tidy(query)
  let best,weight=0
  for(const entry of this.items.values()){
   const {key,who}=entry
   if(speaker&&who!==speaker)continue
   if(!same(s,key))continue
   const n=(s.includes(key)?key.length:1)+(who==='相手'?2:0)
   if(n>=weight){best=entry;weight=n}
  }
  return best
 }
}
export {isQuestion}
