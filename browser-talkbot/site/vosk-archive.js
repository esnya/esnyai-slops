// Vosk 0.0.8 expects a gzipped tar with one enclosing model directory.
// The downloaded zip is already pinned by SHA-256 before conversion.
const text = new TextDecoder('utf-8',{fatal:true})
const encode = new TextEncoder()
const limit = 256*1024*1024
const root = 'vosk-model-small-ja-0.22'
const fail=()=>{throw Error('Vosk ZIPの構造が不正です')}

function directory(zip){
 const d = new DataView(zip.buffer,zip.byteOffset,zip.byteLength)
 const u16=p=>d.getUint16(p,true),u32=p=>d.getUint32(p,true)
 let end=zip.length-22
 for(;end>=Math.max(0,zip.length-65557);end--){
  if(u32(end)===0x06054b50&&end+22+u16(end+20)===zip.length)break
 }
 if(end<Math.max(0,zip.length-65557)||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))fail()
 const count=u16(end+10),size=u32(end+12),offset=u32(end+16)
 if(!count||count>128||offset+size!==end)fail()
 const entries=[],seen=new Set()
 let total=0,p=offset
 for(let i=0;i<count;i++){
  if(p+46>end||u32(p)!==0x02014b50)fail()
  const flags=u16(p+8),method=u16(p+10),compressed=u32(p+20),length=u32(p+24)
  const n=u16(p+28),x=u16(p+30),c=u16(p+32),local=u32(p+42)
  if(p+46+n+x+c>end||flags&1||![0,8].includes(method)||u16(p+34))fail()
  const name=text.decode(zip.subarray(p+46,p+46+n)),dir=name.endsWith('/')
  const parts=name.replace(/\/$/,'').split('/')
  const mode=u32(p+38)>>>16
  if(parts[0]!==root||parts.some(v=>!v||v==='.'||v==='..'||!/^[a-zA-Z0-9._-]+$/.test(v))||name.length>100||seen.has(name)||(mode&0xf000)===0xa000)fail()
  seen.add(name);total+=length
  if(total>limit||dir&&length||local+30>offset||u32(local)!==0x04034b50||u16(local+8)!==method)fail()
  const start=local+30+u16(local+26)+u16(local+28)
  if(start+compressed>offset||text.decode(zip.subarray(local+30,local+30+u16(local+26)))!==name)fail()
  entries.push({name,dir,method,length,bytes:zip.subarray(start,start+compressed)})
  p+=46+n+x+c
 }
 if(p!==end)fail()
 for(const file of ['am/final.mdl','conf/mfcc.conf','conf/model.conf','graph/Gr.fst','graph/HCLr.fst','graph/phones/word_boundary.int']){
  if(!entries.some(e=>e.name===root+'/'+file&&!e.dir&&e.length>0))fail()
 }
 return entries
}

function tarHeader(name,length,dir){
 const header=new Uint8Array(512)
 const put=(p,s)=>header.set(encode.encode(s),p)
 const oct=(n,w)=>n.toString(8).padStart(w-1,'0')+'\0'
 put(0,name);put(100,oct(dir?0o755:0o644,8));put(108,oct(0,8));put(116,oct(0,8))
 put(124,oct(length,12));put(136,oct(0,12));put(148,'        ');put(156,dir?'5':'0')
 put(257,'ustar\0');put(263,'00')
 put(148,header.reduce((sum,b)=>sum+b,0).toString(8).padStart(6,'0')+'\0 ')
 return header
}

async function inflate(entry,signal){
 const bytes=entry.method===0?entry.bytes:new Uint8Array(await new Response(
  new Blob([entry.bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'),{signal})
 ).arrayBuffer())
 if(bytes.length!==entry.length)fail()
 return bytes
}

export async function zipToVosk(zipBytes,signal){
 const entries=directory(new Uint8Array(zipBytes))
 // Stream each entry through gzip: no concatenated 100 MB tar buffer.
 let i=0
 const stream=new ReadableStream({
  async pull(controller){
   signal?.throwIfAborted()
   if(i===entries.length){controller.enqueue(new Uint8Array(1024));controller.close();return}
   const entry=entries[i++]
   const bytes=await inflate(entry,signal)
   controller.enqueue(tarHeader(entry.name,bytes.length,entry.dir))
   if(bytes.length)controller.enqueue(bytes)
   const padding=(512-bytes.length%512)%512
   if(padding)controller.enqueue(new Uint8Array(padding))
  }
 })
 const tar=await new Response(stream.pipeThrough(new CompressionStream('gzip'),{signal})).blob()
 return new File([tar],'japanese.tar.gz',{type:'application/gzip'})
}
