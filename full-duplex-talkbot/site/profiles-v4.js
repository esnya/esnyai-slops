// Profile edits are local, and take effect on the next app load. No change
// to an active Talker's prompt, history, decoder slots or warm filler cache.
const key='talkbot-profiles-v4'
const aliases={'ルルカ':'ruruka','鉄丸':'tetsumaru','しおり':'shiori','ひびき':'hibiki'}
const states=['neutral','speaking','happy','thoughtful']
const validImage=s=>typeof s==='string'&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)&&s.length<=2000000
export function validateProfiles(raw,defaults){
 if(raw?.version!==1||!raw.characters||typeof raw.characters!=='object')throw Error('設定ファイルの形式が不正です')
 const entries={}
 for(const [id,base] of Object.entries(defaults)){
  const c=raw.characters[id]??raw.characters[aliases[id]]
  if(!c||typeof c!=='object')throw Error('4人分の設定が必要です')
  const next={...base}
  for(const [k,max] of [['name',30],['role',45],['persona',2000],['tone',1000]]){
   if(typeof c[k]!=='string'||!c[k].trim()||c[k].length>max)throw Error(k+' の設定が不正です')
   next[k]=c[k].trim()
  }
  if(!['mio','yamato'].includes(c.voice))throw Error('音声が不正です')
  next.voice=c.voice
  const filler=c.filler??(Array.isArray(c.fillers)?c.fillers[0]??'':undefined)
  if(typeof filler!=='string'||filler.length>30)throw Error('フィラーの設定が不正です')
  next.filler=filler.trim()
  next.openers=next.filler?[next.filler]:[] // published core adapter; clarify/cues remain defaults
  if(c.customFrames!==undefined){
   if(!states.every(state=>validImage(c.customFrames?.[state])))throw Error('立ち絵の画像形式が不正です')
   next.customFrames=Object.fromEntries(states.map(state=>[state,c.customFrames[state]]))
  }else delete next.customFrames
  entries[id]=next
 }
 return entries
}
export function loadProfiles(defaults,storage){
 try{const data=(storage??globalThis.localStorage)?.getItem(key);return data?validateProfiles(JSON.parse(data),defaults):structuredClone(defaults)}catch{return structuredClone(defaults)}
}
export function installProfileEditor(defaults,cards,doc=document){
 const $=id=>doc.getElementById(id)
 const modal=$('characterPrefs')
 let draft=structuredClone(cards),selected=Object.keys(draft)[0],images,dirty=false
 const select=$('profileCharacter'),fields=['name','role','persona','tone','voice','filler']
 for(const id of Object.keys(defaults)){select.add(new Option(defaults[id].name,id))}
 function read(){
  const r={...draft[selected]}
  for(const k of fields)r[k]=$('profile-'+k).value
  if(images)r.customFrames=images;else delete r.customFrames
  draft={...draft,[selected]:r}
 }
 function show(){
  const c=draft[selected]
  select.value=selected
  for(const k of fields)$('profile-'+k).value=c[k]
  images=c.customFrames
  $('profile-image').value=''
  $('profile-image-status').textContent=images?'差替画像あり':'標準の立ち絵'
 }
 function notify(s){$('profileStatus').textContent=s}
 function persist(){read();const candidate=validateProfiles({version:1,characters:draft},defaults);localStorage.setItem(key,JSON.stringify({version:1,characters:candidate}));draft=candidate;dirty=false;notify('保存しました。次回の読み込みから反映されます。')}
 $('characters').onclick=()=>{draft=loadProfiles(defaults);dirty=false;show();notify('現在の会話は変更せず、次回読み込みから反映します。');modal.showModal()}
 select.onchange=()=>{read();selected=select.value;show()}
 $('profileForm').addEventListener('input',()=>{dirty=true})
 $('profileForm').onsubmit=e=>{e.preventDefault();try{persist()}catch(err){notify(err.message)}}
 $('closeProfiles').onclick=()=>{if(!dirty||confirm('未保存の編集を閉じますか？'))modal.close()}
 modal.addEventListener('cancel',e=>{if(dirty&&!confirm('未保存の編集を閉じますか？'))e.preventDefault()})
 $('profile-reset').onclick=()=>{draft[selected]=structuredClone(defaults[selected]);show();dirty=true;notify('初期値を選択しました。保存で確定します。')}
 $('profile-remove-image').onclick=()=>{images=undefined;dirty=true;$('profile-image-status').textContent='標準の立ち絵'}
 $('profile-image').onchange=async e=>{
  const file=e.target.files?.[0];if(!file)return
  const id=selected
  try{
   if(file.size>15000000||!/^image\/(png|jpeg|webp)$/.test(file.type))throw Error('15MB以下のPNG/JPEG/WebPを選択してください')
   const bmp=await createImageBitmap(file)
   try{
    const strip=$('profile-atlas').checked
    if(strip&&bmp.width/bmp.height<3)throw Error('4枚横並びの画像を選択してください')
    const frames={}
    for(let i=0;i<4;i++){
     const c=doc.createElement('canvas');c.width=c.height=384
     const ctx=c.getContext('2d');ctx.fillStyle='#f9f0df';ctx.fillRect(0,0,384,384)
     const w=strip?bmp.width/4:bmp.width,h=bmp.height,sc=Math.min(384/w,384/h)
     ctx.drawImage(bmp,strip?i*w:0,0,w,h,(384-w*sc)/2,(384-h*sc)/2,w*sc,h*sc)
     frames[states[i]]=c.toDataURL('image/webp',.85)
    }
    if(id!==selected||!modal.open)return
    images=frames;dirty=true;$('profile-image-status').textContent='差替画像を選びました'
   }finally{bmp.close()}
  }catch(err){notify(err.message)}
 }
 $('profile-export').onclick=()=>{try{read();const candidate=validateProfiles({version:1,characters:draft},defaults);const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,characters:candidate},null,2)],{type:'application/json'}));const a=doc.createElement('a');a.href=url;a.download='Talkbot-characters.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(err){notify(err.message)}}
 $('profile-import').onchange=async e=>{const file=e.target.files?.[0];if(!file)return;try{if(file.size>12000000)throw Error('設定ファイルが大きすぎます');const candidate=validateProfiles(JSON.parse(await file.text()),defaults);if(dirty&&!confirm('編集中の設定を置き換えますか？'))return;draft=candidate;dirty=true;show();notify('読み込みました。保存で確定します。')}catch(err){notify(err.message)}finally{e.target.value=''}}
}
