import {Anchors,isQuestion} from './anchors.js'
// All text stays in this Talker. The index holds quotes, not generated summaries.
const bytes=new TextEncoder()
const size=s=>bytes.encode(s).length
const terms=s=>{
 const words=new Set(s.match(/[一-龥ァ-ヴA-Za-z0-9ー]+/g))
 for(let i=0;i<s.length-1;i++)if(/[一-龥ァ-ヴA-Za-z0-9]/.test(s.slice(i,i+2)))words.add(s.slice(i,i+2))
 return words
}
// Do not let generic phrasing or a local pronoun resurrect an old topic.
const retrospective=s=>/前に|この前|さっき|先日|以前|覚えて|思い出|だっけ|先ほど|前回|昔の/.test(s)
const localReference=s=>/(それ|あれ|これ|その|あの|この)(?:を|に|は|で|が|の|から|なら|って|も)|^(?:その|この)/.test(s)
function score(keys,words,freq){
 let n=0
 for(const k of keys)if(words.has(k))n+=(k.length>1?2:1)/Math.sqrt(freq.get(k)||1)
 return n
}
export class Context{
 constructor(){
  this.anchors=new Anchors()
  this.records=[]
  this.recent=[]
  this.freq=new Map()
  this.dropped=0
 }
 remember(q,a,llm,{trust=true}={}){
  const keys=terms(q),reply=terms(a)
  const row={q,a,keys,reply,cost:size(q)+size(a)+24}
  row.trust=trust
  if(trust){
   this.anchors.observe(q,'相手',row)
   this.anchors.observe(a,'自分',row)
  }
  this.records.push(row);this.recent.push(row)
  if(this.recent.length>12){this.recent.splice(0,6);this.dropped+=6}
  for(const k of keys)this.freq.set(k,(this.freq.get(k)||0)+1)
  if(this.records.length>512){
   const old=this.records.shift()
   for(const k of old.keys){
    const n=this.freq.get(k)-1
    if(n)this.freq.set(k,n);else this.freq.delete(k)
   }
  }
  // If tokenization is still pending, UTF-8 bytes give a conservative bound.
  if(llm?.tokenize)llm.tokenize(q+'\n'+a,{parseSpecial:false}).then(t=>row.cost=t.length+24).catch(()=>{})
 }
 // A delivered notification belongs to the recent conversation only.
 // Keep the quote index and the previous speaker's original words intact.
 delivered(text){
  const row=this.recent.at(-1)
  if(!row)return
  row.notice=((row.notice||'')+'\n'+text).slice(-160)
 }
 find(q,explicit=false){
  const self=/あなた|君の|きみの|そっちの|自分で言った|君が|きみが/.test(q)
  const speaker=self?'自分':explicit||/私の|僕の|俺の|わたしの|うちの/.test(q)?'相手':null
  const anchor=this.anchors.match(q,speaker)
  if(anchor){
   if(!explicit&&this.recent.includes(anchor.row)&&anchor.quote===anchor.row.q)return null
   return {text:anchor.quote,who:anchor.who}
  }
  const asked=explicit||retrospective(q)
  if(!asked&&localReference(q))return null
  const keys=terms(q)
  if(!asked){
   // Allow a topic switch to draw from the archive only on a distinctive match.
   for(const key of keys)if(key.length<2||/方法|考え|記録|意味|面白|思う|発見|一番|場所|自分|変化|大事/.test(key))keys.delete(key)
   if(!keys.size)return null
  }
  let best,rank=asked?1.1:3.8
  for(let i=this.records.length-1;i>=0;i--){
   const row=this.records[i]
   if(row.q===q||!row.trust||row.outdated||row.oldReply)continue
   const user=speaker==='自分'||isQuestion(row.q)?0:score(keys,row.keys,this.freq)
   const bot=speaker==='相手'?0:score(keys,row.reply,this.freq)*(self?1:.55)
   const n=Math.max(user,bot)
   if(n>rank){
    best=!explicit&&this.recent.includes(row)?null:{text:user>=bot?row.q:row.a,who:user>=bot?'相手':'自分'}
    rank=n
   }
  }
  return best
 }
 messages(system,q){
  // Keep up to two actors plus the small auxiliary slot within the unified KV budget.
  // Evict in blocks so subsequent turns keep the same prompt prefix.
  const budget=Math.max(0,780-size(q))
  const cost=r=>r.cost+(r.notice?size(r.notice):0)
  let used=this.recent.reduce((sum,r)=>sum+cost(r),0)
  if(used>budget||this.recent.length>10){
   while(this.recent.length&&(used>budget*.62||this.recent.length>6)){
    used-=cost(this.recent.shift())
    this.dropped++
   }
  }
  const memory=this.find(q)
  const factual=memory&&isQuestion(q)&&(retrospective(q)||/どこ|何|いつ|誰|どっち|なに|どれ|どんな色/.test(q))&&!/してみ|どうし|どう思/.test(q)
  const note=memory?'会話記録（'+memory.who+'の発言）「'+memory.text.slice(0,72)+'」\n'+(factual?'記録どおりに答えて。新しい提案は不要。':'')+'今回の発言：':''
  const last=this.recent.at(-1)
  const repeating=last&&last.reply.size>1&&this.recent.slice(-4,-1).some(r=>{
   let common=0
   for(const k of last.reply)if(r.reply.has(k))common++
   return common/Math.max(last.reply.size,r.reply.size)>.68
  })
  const variation=repeating&&!memory&&!isQuestion(q)?'（同じ答えが続いた。相手の話に沿って新しい具体例をひとつ。）':''
  const messages=[{role:'system',content:system}]
  const recent=factual?this.recent.slice(-1):this.recent
  for(const {q,a,notice='',outdated,oldReply} of recent)if(!outdated&&!oldReply)messages.push({role:'user',content:q},{role:'assistant',content:a+notice})
  messages.push({role:'user',content:note+q+variation})
  return messages
 }
}
