import {load as speaker,limitPeak} from './lib/chibi/js/tts.mjs'

// Keep a single utterance in the buffer returned by WASM. Join only split lines.
const cancelled=flag=>flag&&Atomics.load(flag,0)!==0
function synthesize(tts,inputs,voice,chunks,flag){
 const index=typeof voice==='number'?voice:tts.voices.indexOf(voice)
 if(index<0||index>=tts.voices.length)throw Error('Unknown voice '+voice)
 for(const {ids,stress} of inputs){
  if(cancelled(flag))return false
  chunks.push(tts.synthesizer.synthesize(ids,stress,index,1,0,1,0,[],[]))
 }
 return !cancelled(flag)
}

function pack(chunks){
 if(!chunks.length)throw Error("chibi-tts reads Japanese sentences only.")
 let audio=chunks[0]
 if(chunks.length>1){
  audio=new Float32Array(chunks.reduce((n,x)=>n+x.length,0))
  let offset=0
  for(const x of chunks){audio.set(x,offset);offset+=x.length}
 }
 limitPeak(audio)
 return audio
}

onmessage=async({data:{port,model}})=>{
 try{
  const response=model||await fetch('./models/tts.gguf')
  if(!model&&!response.ok)throw Error('tts.gguf')
  const tts=await speaker(await response.arrayBuffer(),{reader:{}})
  port.onmessage=({data:{id,inputs,voice,error,flag,cancelled:skipped}})=>{
   try{
    if(skipped||cancelled(flag)){postMessage({id,cancelled:true});return}
    if(error)throw Error(error)
    const chunks=[]
    if(!synthesize(tts,inputs,voice,chunks,flag)){postMessage({id,cancelled:true});return}
    const audio=pack(chunks),sampleRate=tts.sampleRate
    let i=0,j=audio.length
    while(i<j&&Math.abs(audio[i])<.004)i++
    while(j>i&&Math.abs(audio[j-1])<.004)j--
    const pcm=audio.slice(Math.max(0,i-600),j+960)
    postMessage({id,pcm,sampleRate},[pcm.buffer])
   }catch(e){
    postMessage({id,error:String(e)})
   }
  }
  port.postMessage({voices:tts.voices,symbols:tts.synthesizer.symbols(),maxTokens:tts.maxTokens,pitchValues:tts.pitchValues})
 }catch(e){postMessage({error:String(e)})}
}
