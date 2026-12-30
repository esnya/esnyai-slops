// 48 kHz Web Audio -> 16 kHz mono, 20 ms blocks.
class Capture extends AudioWorkletProcessor {
 constructor(){
  super()
  this.mic=new Float32Array(320)
  this.ref=new Float32Array(320)
  this.n=this.i=this.sum=this.echo=0
 }
 process(inputs,outputs){
  const audio=inputs[0][0],ref=inputs[1][0]
  for(let i=0;i<outputs[0][0].length;i++){
   this.sum+=audio?.[i]||0
   this.echo+=ref?.[i]||0
   if(++this.n===3){
    this.mic[this.i]=this.sum/3
    this.ref[this.i++]=this.echo/3
    this.sum=this.echo=this.n=0
    if(this.i===320){
     this.port.postMessage([this.mic,this.ref])
     this.i=0
    }
   }
  }
  return true
 }
}
registerProcessor('capture',Capture)
