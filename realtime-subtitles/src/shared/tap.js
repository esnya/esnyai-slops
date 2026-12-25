class Tap extends AudioWorkletProcessor{
 process([input]){
  if(input.length){
   const frame=new Int16Array(input[0].length)
   for(let i=0;i<frame.length;i++){
    let sum=0
    for(const channel of input)sum+=channel[i]
    frame[i]=Math.max(-32768,Math.min(32767,32768*sum/input.length))
   }
   this.port.postMessage(frame,[frame.buffer])
  }
  return true
 }
}
registerProcessor('tap',Tap)
