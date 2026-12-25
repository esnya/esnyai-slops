// Kaldi-style 16 kHz, 25 ms, 10 ms shift, Povey window, 80 mel filters.
const W=Float64Array.from({length:400},(_,i)=>(.5-.5*Math.cos(2*Math.PI*i/399))**.85)
const R=new Float64Array(512),I=new Float64Array(512),P=new Float64Array(256)
const bit=Array.from({length:512},(_,i)=>parseInt(i.toString(2).padStart(9,'0').split('').reverse().join(''),2))
const mel=f=>Math.log(1+f/700),freq=Array.from(P,(_,k)=>(mel(k*16000/512)-mel(20))*81/(mel(8000)-mel(20)))
const filters=Array.from({length:80},(_,i)=>freq.map((v,k)=>[k,1-Math.abs(v-i-1)]).filter(x=>x[1]>0))
function fbank(x,pos){
 let sum=0;for(let i=0;i<400;i++)sum+=x[pos+i]
 const mean=sum/400
 R.fill(0);I.fill(0)
 for(let i=0;i<400;i++)R[bit[i]]=W[i]*((x[pos+i]-mean)-.97*(x[pos+Math.max(i-1,0)]-mean))
 for(let n=2;n<=512;n*=2){
  const c=Math.cos(-2*Math.PI/n),s=Math.sin(-2*Math.PI/n)
  for(let i=0;i<512;i+=n){
   let a=1,b=0
   for(let j=i;j<i+n/2;j++){
    let k=j+n/2,tr=a*R[k]-b*I[k],ti=a*I[k]+b*R[k]
    R[k]=R[j]-tr;I[k]=I[j]-ti;R[j]+=tr;I[j]+=ti
    const t=a*c-b*s;b=b*c+a*s;a=t
   }
  }
 }
 for(let k=0;k<256;k++)P[k]=R[k]*R[k]+I[k]*I[k]
 return Float32Array.from(filters,filter=>{let energy=0;for(const [k,w] of filter)energy+=P[k]*w;return Math.log(Math.max(1.1920929e-7,energy))})
}

let enc,dec,join,tokens,state,pred,history,frames,audio,at,voice,begin,ack,id,prev,first,received,began,voiceAt
const stamp=()=>performance.timeOrigin+performance.now()
async function init(data){
 ort.env.wasm.numThreads=1;ort.env.wasm.simd=true
 ort.env.wasm.wasmPaths={mjs:data.mjs,wasm:data.wasm}
 const open=bytes=>ort.InferenceSession.create(bytes,{executionProviders:['wasm']})
 tokens=data.tokens.trim().split('\n').map(x=>x.split(' ')[0])
 enc=await open(data.enc);dec=await open(data.dec);join=await open(data.join)
 console.log(JSON.stringify([enc.inputMetadata.slice(0,3),dec.inputMetadata,join.inputMetadata,enc.outputNames.slice(0,3)]))
}
const tensor=(a,dims)=>new ort.Tensor('float32',a,dims)
async function predict(){
 const ids=BigInt64Array.from(history.slice(-2),BigInt)
 pred=(await dec.run({[dec.inputNames[0]]:new ort.Tensor('int64',ids,[1,2])}))[dec.outputNames[0]]
}
async function reset(){
 frames=Array(96).fill(new Float32Array(80).fill(-15.942385));audio=new Float32Array(2000);at=0;first=null;prev='';history=[-1,0]
 state=enc.inputMetadata.slice(1).map(m=>{
  const shape=m.shape.map(v=>typeof v==='number'?v:1),n=shape.reduce((a,b)=>a*b,1)
  return new ort.Tensor(m.type,m.type==='int64'?new BigInt64Array(n):new Float32Array(n),shape)
 })
 await predict()
}
async function chunk(){
 const input=new Float32Array(39*80)
 for(let k=0;k<39;k++)input.set(frames[k],k*80)
 frames.splice(0,32)
 const inputs={[enc.inputNames[0]]:tensor(input,[1,39,80])}
 state.forEach((s,i)=>inputs[enc.inputNames[i+1]]=s)
 const result=await enc.run(inputs)
 state=enc.outputNames.slice(1).map(k=>result[k])
 const out=result[enc.outputNames[0]],N=out.dims.at(-1)
 for(let i=0;i<out.data.length;i+=N){
  const feed={[join.inputNames[0]]:tensor(out.data.subarray(i,i+N),[1,N]),[join.inputNames[1]]:pred}
  const values=(await join.run(feed))[join.outputNames[0]].data
  let best=0;for(let k=1;k<values.length;k++)if(values[k]>values[best])best=k
  if(best!==0&&best!==2){history.push(best);await predict()}
 }
}
function emit(final){
 let text=history.slice(2).map(i=>tokens[i]).join('').replaceAll('▁',' ').trim().toLowerCase().replace(/(^.|\bi\b)/g,s=>s.toUpperCase())
 if(!text||(!final&&text===prev))return
 prev=text;postMessage({id,text,final,end:voice,start:first,voiceAt,received,began,recognized:stamp(),audioMs:begin})
 if(final)id++
}
async function flush(){
 if(first!=null){
  const count=Math.ceil((frames.length+50)/32)
  for(let i=0;i<count;i++){
   while(frames.length<39)frames.push(new Float32Array(80).fill(-15.942385))
   await chunk()
  }
  emit(true)
 }
 await reset()
}
async function handle(data){
 if(data.type==='load'){await init(data);postMessage('ready');return}
 if(data==='start'){begin=voice=ack=0;id=1;await reset();return}
 if(data==='end'){received=began=stamp();await flush();postMessage('done');return}
 const {pcm,times}=data
 for(let p=0;p<pcm.length;p+=128){
  received=times?.[p/128]??data.received;began=stamp()
  const end=Math.min(p+128,pcm.length)
  for(let j=p;j<end;j++){
   audio[at++]=pcm[j]/32768
   if(Math.abs(pcm[j])>600){voiceAt=received;voice=begin+(end-p)/16;first??=begin}
  }
  begin+=(end-p)/16;ack+=(end-p)/16
  if(at>=400){frames.push(fbank(audio,0));audio.copyWithin(0,160,at);at-=160}
  if(ack>=256){postMessage({ack});ack=0}
  if(first==null){if(frames.length>96)frames.shift();continue}
  if(frames.length>=39){await chunk();emit(false)}
  if(begin-voice>=520||begin-first>=15500||(begin-first>7200&&begin-voice>=210))await flush()
 }
}
let chain=Promise.resolve()
onmessage=({data})=>{chain=chain.then(()=>handle(data)).catch(e=>postMessage({error:String(e).slice(0,380)}))}
