// 48 kHz Web Audio -> 16 kHz mono, 20 ms blocks.
class Capture extends AudioWorkletProcessor {
 constructor(){super();this.x=new Float32Array(320);this.n=this.i=this.sum=this.silence=0;this.signal=false}
 process(inputs,outputs){
  const audio=inputs[0][0]
  for(let i=0;i<outputs[0][0].length;i++){
   this.sum+=audio?.[i]||0
   if(++this.n===3){
    if(this.sum!==0)this.signal=true
    this.x[this.i++]=this.sum/3
    this.sum=this.n=0
    if(this.i===320){
     // Thin only digital silence after the VAD tail. Keep a tick for delayed finals.
     if(this.signal)this.silence=0
     else this.silence++
     if(this.silence<=50||this.silence%10===0)this.port.postMessage(this.x)
     this.signal=false;this.i=0
    }
   }
  }
  return true
 }
}
registerProcessor('capture',Capture)
