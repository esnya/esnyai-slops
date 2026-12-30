import {finished,shorter,reader as frontend} from './lib/chibi/js/frontend.js'
import {load} from './lib/chibi/js/yomi.mjs'

// The acoustic worker supplies its exact symbol table. Only ids and stress cross the port.
function prepare(reader,{symbols,pitchValues,maxTokens},text,flag){
 const out=[]
 function read(text){
  if(cancelled(flag))return
  const layer=JSON.parse(reader.read_layer1(text.normalize('NFKC').trim()))
  if(layer.too_long){for(const part of shorter(text))read(part);return}
  const input=symbols.fromLayer1(layer.symbols,layer.pitch,pitchValues)
  if(!input)return
  if(input.ids.length>maxTokens-12){
   for(const part of shorter(text))read(part)
  }else out.push({ids:input.ids,stress:input.stress})
 }
 read(finished(text.replace(/\s+/gu,' ').trim()))
 return out
}

const cancelled=flag=>flag&&Atomics.load(flag,0)!==0
const file=async name=>{
 const r=await fetch('./models/'+name)
 if(!r.ok)throw Error(name)
 return name.endsWith('.tsv')?r.text():r.arrayBuffer()
}
onmessage=async({data:{port,model,words}})=>{
 try{
  const format=new Promise(resolve=>{port.onmessage=({data})=>resolve(data)})
  const [reader,config]=await Promise.all([
   Promise.all([model?model.arrayBuffer():file('yomi.gguf'),words?words.text():file('words.tsv')]).then(([model,words])=>load(model,{words})),format])
  config.symbols=frontend(config.symbols)
  onmessage=({data:{text,...job}})=>{
   try{
    if(cancelled(job.flag)){port.postMessage({id:job.id,cancelled:true});return}
    const inputs=prepare(reader,config,text,job.flag)
    if(cancelled(job.flag)){port.postMessage({id:job.id,cancelled:true});return}
    port.postMessage({...job,inputs})
   }
   catch(e){port.postMessage({...job,error:String(e)})}
  }
  postMessage({ready:true,voices:config.voices})
 }catch(e){postMessage({error:String(e)})}
}
