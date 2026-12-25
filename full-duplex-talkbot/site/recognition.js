// vosk-browser 0.0.8 replies once to each accept and retrieve, in order.
// An accept can itself return a result, even after retrieve has been queued.
export class AudioFeed {
 constructor(recognizer){
  this.r=recognizer
  this.sent=this.received=this.final=0
  this.pending=[]
 }
 push(...frames){
  this.pending.push(...frames)
  if(this.sent-this.received<2||this.pending.length>=8)this.flush()
 }
 flush(){
  const frames=this.pending
  if(!frames.length)return
  let pcm=frames[0]
  if(frames.length>1){
   pcm=new Float32Array(frames.length*pcm.length)
   for(let i=0;i<frames.length;i++)pcm.set(frames[i],i*frames[i].length)
  }
  frames.length=0
  this.sent++
  this.r.acceptWaveformFloat(pcm,16000)
 }
 finish(){
  this.flush()
  this.final=++this.sent
  this.r.retrieveFinalResult()
 }
 ack(){
  const final=++this.received===this.final
  if(this.sent-this.received<2)this.flush()
  return final
 }
}
export {listenerAck,requestPause,turnBudget,overlapAck,shouldInterrupt} from './decision.js'
