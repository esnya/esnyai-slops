// Rebuild the two synth buses from their AudioContext schedule, before monitor gain.
export class Tape {
 constructor(seconds=Infinity){this.clips=[];this.window=seconds*24000}
 start(ctx){this.clips=[];this.ctx=ctx;this.origin=ctx.currentTime}
 add(side,{pcm,at,timing}){
  const clip={side,offset:Math.round((at-this.origin)*24000),pcm,timing:timing??{until:pcm.length}}
  const cutoff=Math.round((this.ctx.currentTime-this.origin)*24000)-this.window
  while(this.clips.length&&this.clips[0].offset+this.clips[0].timing.until<=cutoff)this.clips.shift()
  this.clips.push(clip)
 }
 wav(){return this.capture()?.audio}
 capture(){
  if(!this.clips.length)return
  const end=Math.round((this.ctx.currentTime-this.origin)*24000)
  const last=Math.min(end,this.clips.reduce((x,c)=>Math.max(x,c.offset+c.timing.until),0))
  const base=Math.max(0,last-this.window)
  const n=Math.ceil((last-base)/480)*480
  const buf=new ArrayBuffer(44+n*4),v=new DataView(buf),samples=new Int16Array(buf,44)
  const text=(i,s)=>[...s].forEach((ch,j)=>v.setUint8(i+j,ch.charCodeAt(0)))
  const u=(i,x)=>v.setUint32(i,x,true)
  text(0,'RIFF');u(4,36+n*4);text(8,'WAVEfmt ');u(16,16);u(20,0x20001)
  u(24,24000);u(28,96000);u(32,0x100004);text(36,'data');u(40,n*4)
  for(const {side,offset,pcm,timing:{until}} of this.clips){
   const start=offset-base
   for(let i=Math.max(0,-start);i<until&&start+i<n&&offset+i<last;i++){
    const j=2*(start+i)+side
    samples[j]=Math.min(32767,Math.max(-32767,samples[j]+Math.round(pcm[i]*32767)))
   }
  }
  return {audio:new Blob([buf],{type:'audio/wav'}),originMs:(this.origin+base/24000)*1000,seconds:n/24000}
 }
}
