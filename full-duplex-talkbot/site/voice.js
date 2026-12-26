import {load as reader} from './lib/chibi/js/yomi.mjs'
import {load as speaker} from './lib/chibi/js/tts.mjs'
import {compileHints} from './reading.js'
const file=async(files,name,text=false)=>{
 if(files){
  const blob=files[name]
  if(!blob)throw Error(name+' not selected')
  return text?blob.text():blob.arrayBuffer()
 }
 const r=await fetch('./models/'+name)
 if(!r.ok)throw Error(name)
 return text?r.text():r.arrayBuffer()
}
onmessage=async({data})=>{
 if(!data.init)return
 onmessage=null
 try{
  const [model,yomi,words,dictionary]=await Promise.all([
   file(data.files,'tts.gguf'),file(data.files,'yomi.gguf'),file(data.files,'words.tsv',true),fetch('./readings.json').then(r=>r.json())
  ])
  const hints=compileHints(dictionary)
  const tts=await speaker(model,{reader:await reader(yomi,{words})})
  onmessage=({data:{id,line,voice}})=>{
   try{
    const {audio,sampleRate}=tts.speak(hints(line),{voice})
    let i=0,j=audio.length
    while(i<j&&Math.abs(audio[i])<.004)i++
    while(j>i&&Math.abs(audio[j-1])<.004)j--
    const pcm=audio.slice(Math.max(0,i-600),j+960)
    postMessage({id,pcm,sampleRate},[pcm.buffer])
   }catch(e){postMessage({id,error:String(e)})}
  }
  postMessage({ready:true,voices:tts.voices})
 }catch(e){postMessage({error:String(e)})}
}
