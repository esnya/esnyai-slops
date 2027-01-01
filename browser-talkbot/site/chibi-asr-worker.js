// chibi-runtime 0.8.0, streaming ASR v2. Worker owns one recognition stream.
// The timed relaxed build is the measured research artifact; the standard
// SIMD release build has no internal timing API, so do not invent spans.
let recognizer,stream
const relaxed=()=>WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,15,1,13,0,65,1,253,15,65,2,253,15,253,128,2,11]))
const stamp=()=>performance.timeOrigin+performance.now()
const reset=()=>{stream?.free();stream=recognizer.stream(undefined,undefined,[],undefined,undefined)}
self.onmessage=async({data:m})=>{
 const start=stamp()
 try{
  let result
  if(m.kind==='init'){
   const useRelaxed=relaxed(),dir=useRelaxed?'relaxed':'simd'
   const runtime=await import('./asr-v2/'+dir+'/chibi_asr_v2.js')
   await runtime.default({module_or_path:new URL('./asr-v2/'+dir+'/chibi_asr_v2_bg.wasm',import.meta.url)})
   const bytes=new Uint8Array(await m.model.arrayBuffer()),ptr=runtime.reserve(bytes.length)
   new Uint8Array(runtime.wasm_memory().buffer,ptr,bytes.length).set(bytes)
   recognizer=runtime.Recognizer.from_reserved();reset();result={ready:true,build:dir,timed:typeof stream.accept_timed==='function'}
  }else if(m.kind==='feed'){
   if(typeof stream.accept_timed==='function'){
    const x=JSON.parse(stream.accept_timed(m.pcm));result={partial:x.changes.at(-1)??x.text,changes:x.changes,stageSpans:x.spans.map(([k,t])=>[k,t+performance.timeOrigin])}
   }else{
    const changes=stream.accept(m.pcm);result={partial:changes.at(-1)??stream.text(),changes}
   }
  }else if(m.kind==='end'){result={text:stream.finish()};reset()}
  else if(m.kind==='reset'){reset();result={reset:true}}
  else throw Error('unknown recognizer request')
  postMessage({id:m.id,result,start,end:stamp()})
 }catch(e){postMessage({id:m.id,error:String(e.stack??e),start,end:stamp()})}
}
