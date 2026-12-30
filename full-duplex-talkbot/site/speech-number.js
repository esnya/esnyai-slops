// Japanese cardinal pronunciation is deterministic. This is speech-only,
// limited to large explicit amounts or distinctly grouped cardinal literals.
const digit=['','イチ','ニ','サン','ヨン','ゴ','ロク','ナナ','ハチ','キュウ']
function group(n){
 const a=Math.floor(n/1000),b=Math.floor(n/100)%10,c=Math.floor(n/10)%10,d=n%10
 return (a?({1:'セン',3:'サンゼン',8:'ハッセン'}[a]||digit[a]+'セン'):'')+
  (b?({1:'ヒャク',3:'サンビャク',6:'ロッピャク',8:'ハッピャク'}[b]||digit[b]+'ヒャク'):'')+
  (c?(c===1?'ジュウ':digit[c]+'ジュウ'):'')+digit[d]
}
export function speechNumberText(text){
 const literal=/(?<![\p{Nd}\p{Script=Latin}_,，.．+＋−－\-:/])([+＋\-−－]?)(?:([1-9１-９][0-9０-９]{0,2}(?:[,，][0-9０-９]{3}){2,3})(?=円|です|でした|[。！？!?、\s]|$)|([1-9１-９][0-9０-９]{6,11})(?=円))(?![\p{Nd},，.．])/gu
 return text.replace(literal,(_,sign,grouped,amount)=>{
  // At most twelve digits, so Number arithmetic is exact (below 2^53).
  let n=Number((grouped||amount).normalize('NFKC').replaceAll(',',''))
  const unit=['','マン','オク'],parts=[]
  for(let i=0;n>0;i++,n=Math.floor(n/10000)){
   const value=n%10000
   if(value)parts.unshift(group(value)+unit[i])
  }
  const prefix=sign?(/[+＋]/u.test(sign)?'プラス':'マイナス'):''
  return prefix+parts.join('、')
 })
}
