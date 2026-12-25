export function listenerAck(text){
 return /^(?:うん(?:うん)?|ええ|はいはい|なるほど|そうだね|へえ|そっか)$/.test(text.replace(/[、。ー\s]/g,''))
}
export function requestPause(text){
 return /^(?:ちょっと)?(?:待って|まって|止めて|やめて|ストップ)(?:ください)?$/.test(text.replace(/[、。\s]/g,''))
}

// Time budget from the last voiced frame, including endpoint detection and ASR.
export function turnBudget(text){
 return /(?:ですか|ますか|でしょうか|ください|教えて|どう思う|何時|何時でした|[？?])$/.test(text)?0:680
}
export function overlapAck(text){
 return listenerAck(text)||/^(?:ん+|うん(?:うん)+|ああ|おお?|へ|ほう|そうそう(?:そう)?|はい|え)$/.test(text.replace(/[、。ー\s]/g,''))
}

export function shouldInterrupt(speech,partial){
 // Give an uncertain overlap at most 200 ms more to resolve.
 if(requestPause(partial))return true
 return speech>=(partial?(overlapAck(partial)?55:35):45)
}

export const endPause=(s,ms)=>/(ですか|ますか|でしょうか|でした|ました|だよね|なんだよ|ください|教えて|どう思う|しようかな)$/.test(s)?Math.min(ms,260):ms
// Only voiced 20 ms frames. Keep a separate snapshot for the recognizer's final.
export function acousticFrame(x,rms){
 let z=0
 for(let i=1;i<x.length;i++)if((x[i]<0)!==(x[i-1]<0))z++
 return [rms??Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length),z]
}
export function features(q,ms,frames){
 const n=frames.length
 const energy=frames.map(([r])=>Math.log(Math.max(.012,r)))
 const mean=a=>a.reduce((s,x)=>s+x,0)/Math.max(1,a.length)
 const avg=mean(energy)
 const tail=mean(energy.slice(-6))
 const z=frames.map(([,v])=>v/320)
 return [Math.log1p(n),n*20/ms,Math.log1p(q.length),Math.min(12,1000*q.length/ms),
  +overlapAck(q),+/(?:で|けど|が|から|て|は|を|に|し|って|えー|あの|なんか)$/.test(q),
  +/(?:です|ます|よ|だ|ね|た|かな|か|よね)[ーぇ]*$/.test(q),
  tail-avg,Math.sqrt(mean(energy.map(x=>(x-avg)**2))),mean(z),mean(z.slice(-6))-mean(z)]
}
export function probability(weights,x){
 let score=weights[0]
 for(let i=1;i<weights.length;i++)score+=weights[i]*x[i-1]
 return 1/(1+Math.exp(-score))
}
export function decide(event,model){
 const {q='',overlap,ms,frames}=event
 switch(event.phase){
 case 'live':
  if(overlap)return {action:shouldInterrupt(event.speech,q)?'YIELD':'CONTINUE'}
  return {action:event.quiet===6?'PREPARE':'LISTEN'}
 case 'final':{
  if(overlap&&requestPause(q))return {action:'YIELD'}
  if(!q)return {action:overlap?'CONTINUE':'LISTEN'}
  if(overlap&&overlapAck(q))return {action:'CONTINUE'}
  let budget=overlap?0:turnBudget(q)
  if(model&&frames?.length&&ms>0){
   const x=features(q,ms,frames)
   if(overlap&&model.take&&!/^(?:いいえ|いや|違う|やだ|だめ|ダメ|待って|ちょっと|違います)/.test(q)){
    if(probability(model.take,x)<.15)return {action:'CONTINUE'}
   }
   if(budget&&model.more){
    const p=probability(model.more,x)
    budget=p<.3?480:p>.65?800:680
   }
  }
  return {action:budget?'PREPARE':'SPEAK',budget}
 }
 case 'reply':
  if(!event.clock){
   const intent=semantic(q,event.confidence,event.weakest??1,event.overlap,event.label)
   if(intent==='LISTEN'||(intent==='REPAIR'&&!event.repair))return {action:intent}
  }
  return {action:'SPEAK',filler:event.reaction!==0&&(event.reaction===6||q.length>=9)}
 case 'cue':{
  const n=event.label
  return {action:n===6?'PREPARE':n>=1&&n<=5?'BACKCHANNEL':'LISTEN',label:n}
 }
 default:throw Error('Unknown decision phase')
 }
}

export function hearing(words){
 const weak=words.filter(w=>w.conf<.55&&/[一-龥ァ-ヴ0-9A-Za-z]/.test(w.word))
 return {
  confidence:words.length?words.reduce((sum,w)=>sum+w.conf,0)/words.length:1,
  weakest:Math.min(1,...weak.map(w=>w.conf)),
  safe:weak.length?words.map(w=>weak.includes(w)?'…':w.word).join(''):''
 }
}
export const addressed=(card,q)=>[card.name,...(card.calls||[])].some(name=>name&&q.includes(name))
export function semantic(q,confidence,weakest,overlap,label){
 if(/聞き取れ|聞き逃|聞こえな|言い直|もう一度|もう一回/.test(q))return 'SPEAK'
 if(/^(?:ただいま|こんにちは|こんばんは|おはよう(?:ございます)?)$/.test(q))return 'SPEAK'
 if(!overlap&&q.length>=4&&(confidence<.58||weakest<.28))return 'REPAIR'
 if(clearSpeech(q,confidence,overlap))return 'SPEAK'
 if(label==='傾聴')return 'LISTEN'
 if(label==='確認'&&!overlap&&q.length>=4&&(confidence<.90||weakest<.4))return 'REPAIR'
 return 'SPEAK'
}

export function clearSpeech(q,confidence,overlap){
 return !overlap&&confidence>=.7&&q.length>=6&&!/待って|静かに|話さな|言わない|声を出さ|しゃべらな|やめて|おやすみ|さようなら|失礼します|また明日|なんだっけ/.test(q)
}
