import {decide} from './decision.js'
// A single, cancellable judgement while the person is still speaking.
export const cueGain=.60
const labels=['','傾聴','理解','驚き','共感','賛同']
const faces=['neutral','neutral','thoughtful','surprised','concerned','happy']
export {endPause} from './decision.js'
export async function react(bot,text){
 if(!bot.jobs||bot.busy||bot.muted()||bot.cued||performance.now()-bot.lastLead<8500||text.length<7)return
 bot.cued=true
 const task=bot.cueTask=new AbortController()
 const still=()=>!task.signal.aborted&&bot.active&&!bot.busy&&!bot.muted()
 try{
  const prior=bot.memory?.recent.at(-1)?.a?.slice(-24)||''
  const context=bot.card?bot.card.name+'（'+bot.card.role+'）。直前の自分の発言：'+prior+'。':''
  const s=await bot.jobs.think(context+'友人の話の途中。静かな相槌を数字一つで選ぶ。0無言、1傾聴、2理解、3驚き、4共感、5賛同、6質問なので返答時にフィラー。発言：'+text.slice(-42),task.signal,1,{temperature:0,grammar:'root ::= [0-6]'})
  if(!still())return
  const n=Number(s.normalize('NFKC').match(/[0-6]/)?.[0])
  if(!Number.isFinite(n))return
  const plan=decide({phase:'cue',label:n})
  bot.reaction=plan.label
  if(plan.action!=='BACKCHANNEL')return
  const choices=bot.card.cues[labels[n]],line=choices[bot.leadIndex++%choices.length]
  const {pcm,sampleRate}=await bot.engine.render(line,bot.card.voice,true)
  if(!still())return
  const ctx=bot.context,src=ctx.createBufferSource(),gain=ctx.createGain()
  gain.gain.value=cueGain
  const b=ctx.createBuffer(1,pcm.length,sampleRate);b.copyToChannel(pcm,0)
  src.buffer=b;src.connect(gain);gain.connect(bot.out)
  bot.sources.add(src)
  src.onended=()=>{bot.sources.delete(src);src.disconnect();gain.disconnect()}
  const at=ctx.currentTime
  bot.lastLead=performance.now();src.start(at)
  bot.emit('clip',{pcm,at,source:src,level:cueGain})
  bot.nod={line,at:bot.lastLead}
  bot.emit('cue',{line,face:faces[n],kind:labels[n]})
 }catch(e){if(still())bot.emit('cueError',String(e))}
}
