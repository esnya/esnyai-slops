// Rebuild the two synth buses from their AudioContext schedule, before monitor gain.
export class Tape {
 constructor(seconds=Infinity){this.clips=[];this.window=seconds*24000}
 start(ctx){this.clips=[];this.ctx=ctx;this.origin=ctx.currentTime}
 add(side,{pcm,at,source,level=1,envelope}){
  const clip={side,at,level,envelope,offset:Math.round((at-this.origin)*24000),pcm,until:pcm.length}
  const cutoff=Math.round((this.ctx.currentTime-this.origin)*24000)-this.window
  while(this.clips.length&&this.clips[0].offset+this.clips[0].until<=cutoff)this.clips.shift()
  this.clips.push(clip)
  source.addEventListener('ended',()=>{
   clip.until=Math.min(clip.until,Math.max(0,Math.round((this.ctx.currentTime-at)*24000)))
  })
 }
 wav(){
  if(!this.clips.length)return
  const end=Math.round((this.ctx.currentTime-this.origin)*24000)
  const last=Math.min(end,this.clips.reduce((x,c)=>Math.max(x,c.offset+c.until),0))
  const base=Math.max(0,last-this.window)
  const n=Math.ceil((last-base)/480)*480
  const buf=new ArrayBuffer(44+n*4),v=new DataView(buf),samples=new Int16Array(buf,44)
  const text=(i,s)=>[...s].forEach((ch,j)=>v.setUint8(i+j,ch.charCodeAt(0)))
  const u=(i,x)=>v.setUint32(i,x,true)
  text(0,'RIFF');u(4,36+n*4);text(8,'WAVEfmt ');u(16,16);u(20,0x20001)
  u(24,24000);u(28,96000);u(32,0x100004);text(36,'data');u(40,n*4)
  for(const {side,at,level,envelope,offset,pcm,until} of this.clips){
   const start=offset-base
   const fade=envelope?.at==null?Infinity:(envelope.at-at)*24000
   for(let i=Math.max(0,-start);i<until&&start+i<n&&offset+i<last;i++){
    const gain=i<fade?level:envelope.target+(level-envelope.target)*Math.exp((fade-i)/(24000*envelope.tau))
    const j=2*(start+i)+side
    samples[j]=Math.min(32767,Math.max(-32767,samples[j]+Math.round(pcm[i]*gain*32767)))
   }
  }
  return new Blob([buf],{type:'audio/wav'})
 }
}
