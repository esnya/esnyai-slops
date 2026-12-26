// Pages-only asset preparation. Existing single-file builds keep their embedded assets.
export async function verified(spec, bytes, hash = input => crypto.subtle.digest('SHA-256', input)){
 if(bytes.byteLength !== spec.bytes)throw Error('サイズが一致しません')
 const digest=Array.from(new Uint8Array(await hash(bytes)), x=>x.toString(16).padStart(2,'0')).join('')
 if(digest!==spec.sha256)throw Error('SHA-256が一致しません')
 return bytes
}

export async function readExact(response, size){
 if(!response.ok)throw Error('HTTP '+response.status)
 if(!response.body)throw Error('データを取得できません')
 const reader=response.body.getReader()
 const bytes=new Uint8Array(size)
 let offset=0
 try{
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   if(offset+value.byteLength>size)throw Error('サイズが一致しません')
   bytes.set(value,offset);offset+=value.byteLength
  }
  if(offset!==size)throw Error('サイズが一致しません')
  return bytes
 }catch(e){
  await reader.cancel().catch(()=>{})
  throw e
 }finally{reader.releaseLock()}
}

export async function downloadAsset(spec, fetcher=fetch){
 const response=await fetcher(spec.url,{credentials:'omit',referrerPolicy:'no-referrer',
  signal:AbortSignal.timeout(180000)})
 return verified(spec,await readExact(response,spec.bytes))
}

export async function identifyFile(file, manifest){
 const candidates=Object.entries(manifest).filter(([,spec])=>spec.model&&spec.bytes===file.size)
 if(!candidates.length)throw Error(file.name+' は必要なモデルではありません')
 const bytes=new Uint8Array(await file.arrayBuffer())
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), x=>x.toString(16).padStart(2,'0')).join('')
 const match=candidates.find(([,spec])=>spec.sha256===digest)
 if(!match)throw Error(file.name+' のSHA-256が一致しません')
 return [match[0], bytes]
}

async function main(){
 const $=id=>document.getElementById(id)
 const button=$('boot'), state=$('state'), error=$('error')
 if(!globalThis.isSecureContext||!crypto.subtle){
  state.textContent='HTTPS または localhost で開いてください。'
  return
 }
 const response=await fetch('./assets.json')
 if(!response.ok)throw Error('モデル一覧 HTTP '+response.status)
 const manifest=await response.json()
 const assets=globalThis.soraPageAssets=new Map()
 const models=Object.entries(manifest).filter(([,spec])=>spec.model)
 const total=models.reduce((sum,[,spec])=>sum+spec.bytes,0)
 const mb=n=>(n/1e6).toFixed(1)+' MB'
 const details=document.createElement('details')
 details.id='page-assets-controls'
 const summary=document.createElement('summary')
 summary.textContent='モデルを手動で用意する'
 const explanation=document.createElement('p')
 explanation.textContent='直接取得できない場合だけ、該当する配布元からファイルを保存し、下で指定してください。ファイル名にかかわらず、サイズとSHA-256の一致するものだけ使います。'
 const list=document.createElement('ul')
 const marks=new Map()
 for(const [name,spec] of models){
  const item=document.createElement('li')
  const a=document.createElement('a')
  a.href=spec.url;a.target='_blank';a.rel='noopener noreferrer'
  a.textContent=name
  const mark=document.createElement('span')
  mark.textContent=' ('+mb(spec.bytes)+')'
  item.append(a,mark);list.append(item);marks.set(name,mark)
 }
 const label=document.createElement('label'), files=document.createElement('input')
 files.type='file';files.multiple=true
 label.append(' モデルファイル ',files)
 const fileStatus=document.createElement('p')
 fileStatus.setAttribute('role','status')
 details.append(summary,explanation,list,label,fileStatus)
 error.after(details)
 const update=()=>{
  let n=0
  for(const [name,spec] of models){
   if(assets.has(name))n+=spec.bytes
   marks.get(name).textContent=' ('+mb(spec.bytes)+(assets.has(name)?'・確認済':'')+')'
  }
  state.textContent='モデル '+mb(n)+' / '+mb(total)+' 確認済み。音声は送信しません。'
 }
 update()
 button.textContent='モデルを準備';button.disabled=false
 files.onchange=async()=>{
  files.disabled=button.disabled=true
  const failures=[]
  for(const file of files.files){
   try{
    const [name,bytes]=await identifyFile(file,manifest)
    assets.set(name,bytes)
   }catch(e){failures.push(String(e))}
  }
  files.value=''
  fileStatus.textContent=failures.join(' / ')
  update()
  files.disabled=button.disabled=false
 }
 button.onclick=async()=>{
  button.disabled=files.disabled=true
  error.textContent=''
  const failed=[]
  for(const [name,spec] of Object.entries(manifest)){
   if(assets.has(name))continue
   state.textContent=name+' を取得・照合中…'
   try{
    assets.set(name,await downloadAsset(spec))
    update()
   }catch(e){failed.push(name+': '+String(e))}
  }
  if(failed.length){
   error.textContent='取得できませんでした。'+failed.join(' / ')
   details.open=true
   update()
   files.disabled=button.disabled=false
   button.textContent='残りを再試行'
   return
  }
  state.textContent='モデルを読み込み中…'
  details.remove()
  try{
   // The app's original initialization continues without separate user action.
   await import(new URL('./app.mjs',location.href).href)
   await button.onclick()
  }catch(e){
   error.textContent=String(e)
   state.textContent='初期化できませんでした。ページを再読み込みしてください。'
   button.disabled=true
  }
 }
}

if(typeof document!=='undefined')main().catch(e=>{
 document.getElementById('error').textContent=String(e)
 document.getElementById('state').textContent='準備できませんでした。ページを再読み込みしてください。'
})
