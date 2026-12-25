// Keep the same longest-match, single-pass pronunciation rules as reading.py.
export function compileHints({names,terms}){
 const entries={...names,...terms}
 const keys=Object.keys(entries).sort((a,b)=>b.length-a.length)
 if(!keys.length)return text=>text
 const patterns=keys.map(key=>{
  if(!key||!entries[key])throw Error('Empty pronunciation entry')
  let token=key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  if(Object.hasOwn(names,key)){
   token='(?<![㐀-鿿々])'+token+'(?![㐀-鿿々])'
   if([...key].length===1)token+='(?=$|[、。！？!?・「」『』\\sはがもをにとのへや]|さん|くん|ちゃん|さま|だ|です|から)'
  }else if(/^[\x00-\x7f]+$/.test(key)){
   token='(?<![A-Za-z0-9_])'+token+'(?![A-Za-z0-9_])'
  }
  return token
 })
 const pattern=new RegExp(patterns.join('|'),'gu')
 return text=>text.normalize('NFKC').replace(pattern,key=>entries[key])
}
