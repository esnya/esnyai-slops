const stamp=()=>performance.timeOrigin+performance.now()
let enc,dec,opts,vocab,mode,ack,elapsed,buffer,used,first,voice,id,voiceAt,began,received,last
const win=Float32Array.from({length:400},(_,i)=>.5-.5*Math.cos(i*Math.PI/200))
const cos=new Float32Array(201*400),sin=cos.slice()
for(let k=0;k<=200;k++)for(let j=0;j<400;j++){
 const x=Math.PI*k*j/200;cos[k*400+j]=Math.cos(x)*win[j];sin[k*400+j]=Math.sin(x)*win[j]
}
const mmax=15+Math.log(8)*27/Math.log(6.4)
const bounds=Array.from({length:82},(_,i)=>{let m=mmax*i/81;return m<15?m*200/3:1000*Math.exp((m-15)*Math.log(6.4)/27)})
const filters=bounds.slice(0,80).map((a,i)=>{
 const b=bounds[i+1],c=bounds[i+2],v=[]
 for(let k=0;k<=200;k++){const f=k*40,w=Math.min((f-a)/(b-a),(c-f)/(c-b))*2/(c-a);if(w>0)v.push([k,w])}
 return v
})
function mel(x){
 let m=new Float32Array(80*3000).fill(-10),peak=-10,frame=new Float32Array(400),p=new Float64Array(201)
 for(let t=0;t<Math.min(3000,Math.ceil((x.length+200)/160));t++){
  for(let j=0;j<400;j++)frame[j]=x[Math.abs(160*t+j-200)]||0
  for(let k=0;k<=200;k++){
   let re=0,im=0
   for(let j=0,u=k*400;j<400;j++,u++){re+=frame[j]*cos[u];im+=frame[j]*sin[u]}
   p[k]=re*re+im*im
  }
  for(let b=0;b<80;b++){
   let v=0;for(const [k,w] of filters[b])v+=p[k]*w
   let z=Math.log10(Math.max(v,1e-10));m[b*3000+t]=z;if(z>peak)peak=z
  }
 }
 for(let i=0;i<m.length;i++)m[i]=(Math.max(peak-8,m[i])+4)/4
 return new ort.Tensor('float32',m,[1,80,3000])
}
async function load(d){
 self.jp=d.jp;self.pair=d.mode==='pair';if(self.pair)d.mode='auto';self.split=d.mode==='split';mode=self.split?'auto':d.mode;ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths={mjs:d.mjs,wasm:d.wasm}
 enc=await ort.InferenceSession.create(d.enc);dec=await ort.InferenceSession.create(d.dec)
 opts=d.opts;vocab=[]
 const map=new Map();let n=256
 for(let k=0;k<256;k++)map.set(String.fromCharCode(k>=33&&k<=126||k>=161&&k<=172||k>=174?k:n++),k)
 for(const [token,i] of Object.entries(d.vocab))vocab[i]=[...token].map(c=>map.get(c))
 console.log(JSON.stringify(dec.inputMetadata.slice(0,5)))
}
async function decode(x){
 const hidden=(await enc.run({input_features:mel(x)}))[enc.outputNames[0]]
 let cache=null,ids=[50258],output=[],lang
 for(let i=0;i<84;i++){
  const feed={input_ids:new ort.Tensor('int64',BigInt64Array.from(ids,BigInt),[1,ids.length]),encoder_hidden_states:hidden,use_cache_branch:new ort.Tensor('bool',Uint8Array.of(cache?1:0),[1])}
  for(const k of dec.inputNames)if(k.startsWith('past_key_values.'))feed[k]=cache?.[k]||new ort.Tensor('float32',new Float32Array(0),[1,6,0,64])
  const res=await dec.run(feed),l=res.logits.data.subarray(-res.logits.dims.at(-1))
  cache??={}
  for(const k in res)if(k.startsWith('present.')&&res[k].data.length)cache[k.replace('present.','past_key_values.')]=res[k]
  if(!i){
   lang=mode==='auto'?[50259,50266,50264].sort((a,b)=>l[b]-l[a])[0]:opts.lang_to_id['<|'+mode+'|>']
   if(lang===50266){
   const audio=Int16Array.from(x,v=>v*32768)
   const text=await new Promise((resolve,reject)=>{
    self.response={resolve,reject};postMessage({japanese:audio},[audio.buffer])
   })
   return {text,lang}
  }
  ids=[lang,50359,50363];continue
  }
  for(let a of opts.suppress_tokens)if(a>=0)l[a]=-Infinity
  if(i===1)for(let a of opts.begin_suppress_tokens)l[a]=-Infinity
  let b=0;for(let k=1;k<=50257;k++)if(l[k]>l[b])b=k
  if(b===50257)break
  output.push(b);ids=[b]
  for(let n=2;n<=16&&n*3<=output.length;n++)if(output.slice(-n).join()==output.slice(-2*n,-n).join()&&output.slice(-n).join()==output.slice(-3*n,-2*n).join()){output.splice(-2*n);return {text:new TextDecoder().decode(Uint8Array.from(output.flatMap(i=>vocab[i]))).trim(),lang}}
 }
 const text=new TextDecoder().decode(Uint8Array.from(output.flatMap(i=>vocab[i]))).trim()
 return {text,lang}
}
let nextPreview=1500,lastText='',lastLang
function previewDelay(cost){return Math.max(900,Math.ceil(cost*3/100)*100)}
function reset(){prefix=null;energy=[];nextScan=2600;nextPreview=1500;used=0;first=null;last=0;lastText='';lastLang=undefined}
async function run(final){
 if(first==null)return
 if(voice-first>240){
  let {text,lang}=await paired(buffer.subarray(0,used),final)
  if(text.includes('�')||/(.{1,28})\1{3,}/u.test(text))text='（認識不明）'
  if((text||last)&&(final||text!==lastText||lang!==lastLang)){postMessage({id,text,detected:lang,final,start:first,end:voice,voiceAt,received,began,recognized:stamp()});last=elapsed;lastText=text;lastLang=lang;if(final)id++}
 }
 if(final)reset()
}
async function handle(d){
 if(d.type==='load'){await load(d);postMessage('ready');return}
 if(d==='start'){ack=elapsed=voice=0;id=1;buffer=new Float32Array(16*18000);reset();return}
 if(d==='end'){received=began=stamp();await run(true);postMessage('done');return}
 for(let p=0;p<d.pcm.length;p+=128){
  received=d.times?.[p/128]??d.received;began=stamp()
  const end=Math.min(d.pcm.length,p+128)
  for(let i=p;i<end;i++){
   let v=d.pcm[i];buffer[used++]=v/32768
   if(Math.abs(v)>600){voiceAt=received;voice=elapsed+8;first??=elapsed}
  }
  elapsed+=(end-p)/16;ack+=(end-p)/16
  if(ack>=256){postMessage({ack});ack=0}
  if(first==null){if(used>4800){buffer.copyWithin(0,used-3200,used);used=3200}continue}
  if((self.split&&elapsed-first>=5600&&elapsed-voice>=56)||elapsed-voice>=480||elapsed-first>=14900||(elapsed-first>7500&&elapsed-voice>=230))await run(true)
  else if(self.pair&&!prefix&&elapsed-first>=nextScan){nextScan=elapsed-first+160;await run(false)}
   else if(!self.pair&&elapsed-first>=nextPreview&&elapsed-voice<64&&stamp()-received<300){
    const started=stamp();await run(false)
    // Full-window recognizer is expensive. Back off proportionally to measured decoding time.
    nextPreview=elapsed-first+previewDelay(stamp()-started)
   }
 }
}
let chain=Promise.resolve()
onmessage=({data})=>{if(data.jpResult){if(data.error)self.response.reject(data.error);else self.response.resolve(data.text);self.response=null;return}chain=chain.then(()=>handle(data)).catch(e=>postMessage({error:String(e).slice(0,360)}))}
// Detect a sustained channel change, not a language label.
// Only run on explicit opt-in. Each side still uses the original model's language logits.
const taps=Array.from({length:8},(_,k)=>Float32Array.from({length:1280},(_,i)=>{
 const t=2*Math.PI*i/1280;return (.5-.5*Math.cos(t))*(k%2?Math.sin:Math.cos)((1+(k>>1))*t)/640
}))
let prefix=null,energy=[],nextScan=0
function boundary(x){
 while(energy.length*160+1280<=x.length){
  let p=0
  for(const tap of taps){
   let s=0;for(let i=0,j=energy.length*160;i<1280;i++)s+=tap[i]*x[j+i]
   p+=s*s
  }
  energy.push(Math.log1p(32768*Math.sqrt(p)))
 }
 let score=1.5,cut=0
 for(let i=Math.max(180,energy.length-100);i+75<=energy.length;i++){
  let d=0
  for(let j=0;j<75;j++)d+=energy[i+j]-energy[i-1-j]
  if(Math.abs(d)/75>score){score=Math.abs(d)/75;cut=(i+4)*160}
 }
 return cut
}
async function paired(x,final){
 if(!self.pair)return decode(x)
 if(!final){
  const cut=boundary(x)
  if(!cut)return {text:''}
  const a=await decode(x.subarray(0,cut+1280))
  if(a.text&&[50259,50266].includes(a.lang))prefix={...a,cut}
  return a
 }
 if(!prefix||x.length-prefix.cut<21600)return decode(x)
 const b=await decode(x.subarray(prefix.cut-1920))
 if(!b.text)return decode(x)
 return {text:prefix.text+'\n'+b.text,lang:prefix.lang===b.lang?b.lang:'en-ja'}
}
