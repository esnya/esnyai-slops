// Use the browser's Japanese word boundaries before positing a case
// particle. A bare character at the end of a token can still be inside
// an unfinished word. Look at the following word before opening Yomi.
const words=typeof Intl.Segmenter==='function'?new Intl.Segmenter('ja',{granularity:'word'}):null
function leadBoundary(p,left,refill){
 if(p==='を')return 'letter'
 if(!/[\p{Script=Han}\p{Script=Katakana}ー]に?$/u.test(left))return ''
 if(p==='は'||p==='が')return 'letter'
 if(p==='に'||p==='と'||refill&&/^(で|から|まで)$/u.test(p))return 'content'
 return ''
}
function phraseEnd(s,refill){
 if(!words||!refill&&!/[にとがをは]\p{Letter}/u.test(s))return
 let previous
 for(const word of words.segment(s)){
  if(!word.isWordLike||/\p{Number}/u.test(word.segment))return
  if(previous&&previous.index>0&&(!refill||/^[\p{Script=Han}\p{Script=Katakana}]/u.test(word.segment))){
   const p=previous.segment
   const left=s.slice(0,previous.index),right=word.segment
   const kind=leadBoundary(p,left,refill)
   if(kind==='letter'&&/^\p{Letter}/u.test(right)||kind==='content'&&/^[\p{Script=Han}\p{Script=Katakana}]/u.test(right))return word.index
  }
  previous=word
 }
}

// Conversational punctuation has one owner. Commas release work into the
// reader/acoustic pipeline; a numeric grouping separator is not a boundary.
// In live decoder mode the token itself can carry an entire inflected
// tail. Require both a new word at its left edge and an internal word
// boundary. A partial spelling, a single particle, or numeric text is
// never released by this path. Never append imaginary punctuation.
function completeUnit(s,token){
 if(!words||!token||!/^\p{Script=Hiragana}+$/u.test(token))return false
 const start=s.length-token.length
 if(!/[\p{Script=Han}\p{Script=Katakana}ー]$/u.test(s.slice(0,start))||/[\p{Number}A-Za-z]/u.test(s))return false
 const segments=words.segment(s)
 return segments.containing(start).index===start&&segments.containing(s.length-1).index>start
}
export class SpeechPlan {
 constructor(lead=false,live=false){this.buffer='';this.lead=lead;this.live=live}
 // A currently complete left phrase may release on the very next word.
 // The predictive cue must not occupy its playback slot. This uses the
 // same lexical boundary as actual speech, not a second text classifier.
 awaitingWord(){
  if(!this.lead||!this.live||!words||!this.buffer)return false
  const end=words.segment(this.buffer).containing(this.buffer.length-1)
  return !!(end?.isWordLike&&end.index>0&&leadBoundary(end.segment,this.buffer.slice(0,end.index),false))
 }
 push(token,release,refill=false){
  this.buffer+=token
  // A complete noun phrase + particle followed by the start of the next
  // content word. Keep numbers and readings inside the phrase intact.
  // Use a later boundary only when the playback queue needs more PCM.
  if(this.lead||(this.live&&refill&&!/[。！？!?、，,\n]/u.test(this.buffer))){
   const at=phraseEnd(this.buffer,!this.lead)
   if(at)this.flush(release,at,true)
   else if(this.lead&&this.live&&completeUnit(this.buffer,token)){
    this.lead=false
    this.flush(release)
   }
  }
  const split=/[。！？!?、，,\n]/gu
  for(;;){
   const match=split.exec(this.buffer)
   if(!match)return
   const at=match.index
   if(/[,，]/u.test(match[0])&&/[0-9０-９]/u.test(this.buffer[at-1]||'')){
    const after=this.buffer.slice(at+1)
    // The next streamed token may complete a three-digit group. Wait only
    // for this lexical ambiguity; unrelated Japanese commas still release.
    if(/^[0-9０-９]{0,3}$/u.test(after))return
    if(/^[0-9０-９]{3}(?![0-9０-９])/u.test(after))continue
   }
   this.flush(release,at+1)
   split.lastIndex=0
  }
 }
 flush(release,at=this.buffer.length,continuing=false){
  const line=this.buffer.slice(0,at)
  this.buffer=this.buffer.slice(at)
  if(continuing)this.lead=false
  if(line.trim())release(line,continuing)
 }
}
