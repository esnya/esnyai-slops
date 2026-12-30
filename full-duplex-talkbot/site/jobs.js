// One session per person. Only literal allowlisted commands can create jobs.
const choices=['雑談','時刻','計算','タイマー','さいころ','お題','配色','占い','記憶','比較','結果','取消']
const guide=`次に実行する機能を一つ選ぶ。
B 今何時か答える。C 数値を計算。D タイマーをセット。E サイコロを振る。F 物語のお題を生成。G 複数の色の組合せを提案。H 運勢を占う。I 以前の発言を思い出す。J 二案をじっくり比較。K 作業の進捗照会。L 作業中止。
A それ以外。普通の質問、意見や好み、提案への感想、道具が話題に出ただけなら必ずA。`
// The microphone path can make a listening decision in the same token.
export async function classify(engine,q,signal,voice=false){
 const instruction=voice?guide+' M 相槌だけ、言い淀み、静かにしてほしい。N 聞き間違いで意味が通らず再確認。反対や訂正はA。':guide
 let label=''
 await engine.generate([{role:'system',content:instruction},{role:'user',content:q}],1,signal,s=>{label+=s;return false},1,{temperature:0,grammar:voice?'root ::= [A-N]':'root ::= [A-L]'})
 if(voice&&label.trim()==='M')return '傾聴'
 if(voice&&label.trim()==='N')return '確認'
 const kind=choices[label.trim().charCodeAt(0)-65]
 return kind
}
// Published tool policy, independent of the internal voice classifier.
export async function routeClock(engine,q,signal,preview){
 const kind=(preview?.q===q?await preview.promise:null)??await classify(engine,q,signal)
 return kind==='時刻'&&!signal.aborted?['時刻','']:null
}
export async function route(engine,q,signal,preview){
 const kind=(preview?.q===q?await preview.promise:null)??await classify(engine,q,signal)
 if(!choices.includes(kind)||kind==='雑談'||signal.aborted)return null
 // Once the model chose the operation, avoid a second decode for literal arguments.
 const input=q.normalize('NFKC')
 if(kind==='タイマー'){
  const t=input.match(/(\d{1,4})\s*(秒|分)/g)
  if(t?.length===1&&!/[時半.点-]|[一二三四五六七八九十]/.test(input)&&!/[0-9]/.test(input.replace(t[0],'')))
   return [kind,String(parseInt(t[0])*(t[0].endsWith('分')?60:1))]
 }
 if(kind==='計算'){
  const expr=input.replace(/かける|掛ける|×/g,'*').replace(/わる|割る|÷/g,'/').replace(/足す|たす/g,'+').replace(/ひく|引く/g,'-')
  const m=expr.match(/^[^\d+*/.()-]*(\d{1,6}\s*[-+*/]\s*\d{1,6})[^\d+*/.()-]*$/)
  if(m)return [kind,m[1]]
 }
 return [kind,'']
}
async function inferArgument(engine,kind,q,signal){
  let arg=''
  const task=kind==='計算'?'四則演算式だけを半角で。例 12*3。計算結果は書かない。':'時間を秒に換算。数字だけ。'
  await engine.generate([{role:'user',content:task+'入力：'+q}],2,signal,s=>{arg+=s;if(arg.includes('\n'))return false},32,{temperature:0})
  arg=arg.trim().split('\n')[0].replace(/[「」。*]+$/,'').replace(/^[「]+/,'')
  return arg
}
const pick=a=>a[Math.floor(Math.random()*a.length)]
function tags(s){
 const keys=new Set(s.match(/[一-龥ァ-ヴA-Za-z0-9ー]+/g))
 for(let i=0;i<s.length-1;i++)if(/[一-龥ァ-ヴ0-9]/.test(s.slice(i,i+2)))keys.add(s.slice(i,i+2))
 return keys
}
function overlap(a,b){let n=0;for(const k of a)if(b.has(k))n++;return n}
export function calculate(expr){
 const m=expr.normalize('NFKC').match(/^(\d{1,6})\s*([+*/×÷-])\s*(\d{1,6})$/)
 if(!m)return '数字を二つでお願い。'
 const [,x,op,y]=m,a=Number(x),b=Number(y)
 const n=op==='+'?a+b:op==='-'?a-b:'×*'.includes(op)?a*b:a/b
 return Number.isFinite(n)?Number(n.toFixed(5))+'だよ。':'ゼロでは割れないよ。'
}
function delay(ms,signal){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(resolve,ms)
  signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason)},{once:true})
 })
}
export async function stillNeeded(engine,j,latest,signal){
 if(!latest||latest.slice(0,100)===j.request)return true
 const prompt='相談「'+j.request+'」\n相手の最新発言「'+latest.slice(0,180)+'」\n発言の種類を選ぶ。A 同じ相談の続き、条件の追加、返事待ち。B 別の話題や別の質問。C もう決めた、断った、お礼、終了。英字：'
 let label=''
 try{
  await engine.generate([{role:'system',content:'日本語の会話判定。選択肢から一つだけ出力。'},{role:'user',content:prompt}],1,signal,t=>{label+=t;return false},1,{temperature:0,grammar:'root ::= [ABC]'})
 }catch{return false}
 return label.trim()==='A'
}
export function ideaPrompt(j,wake=false){
 const note='相談「'+j.request+'」への参考案「'+j.result+'」'
 return wake?'考えた結論「'+j.result+'」を、結論を変えず今の会話に合わせて自分の口調で短い一文に言い換えて。'
  :'（'+note+'。今の発言に関係するときだけ使う。相手の決定を優先。）'
}
export class Jobs{
 constructor(bot){
  this.bot=bot;this.mem=bot.memory?null:[];this.list=[];this.out=[];this.serial=0;this.lastIdle=-Infinity
 }
 interrupt(){
  clearTimeout(this.idle);this.thought?.abort()
 }
 dispose(){
  this.closed=true;this.interrupt()
  for(const j of this.list)j.controller.abort()
 }
 remember(q){
  this.latest=q
  if(!this.mem)return
  queueMicrotask(()=>{
   if(this.closed)return
   this.mem.push({q,tags:tags(q)})
   if(this.mem.length>64)this.mem.shift()
  })
 }
 recall(q){
  const quote=this.bot.memory?.find(q,true)
  if(quote)return '前に、'+quote.text.slice(0,80)+(quote.who==='自分'?'って言ったよ。':'って言ってたよ。')
  if(!this.mem)return 'まだ思い出せないな。'
  const keys=tags(q)
  const rows=this.mem.slice().reverse().filter(r=>r.q!==q&&overlap(keys,r.tags))
  rows.sort((a,b)=>overlap(keys,b.tags)-overlap(keys,a.tags))
  return rows[0]?'前に、'+rows[0].q.slice(0,80)+'って言ってたよ。':'まだ思い出せないな。'
 }
 hint(q){
  const h=this.idea;this.idea=null
  return h&&Date.now()<h.until&&overlap(h.tags,tags(q))?'（関連するときだけ使う話題候補：'+h.s+'）':''
 }
 free(){return !this.closed&&!this.bot.busy&&!this.bot.active&&!this.bot.waiting}
 async think(task,signal,limit=42,options){
  let s=''
  await this.bot.engine.generate([{role:'user',content:task}],2,signal,v=>{
   s+=v
   if(/[。！？\n]/u.test(s))return false
  },limit,options)
  if(signal.aborted)throw signal.reason
  return s.trim().split('\n')[0].slice(0,96)
 }
 settled(){
  this.interrupt()
  if(this.closed||!this.latest)return
  this.idle=setTimeout(async()=>{
   if(!this.free()||this.list.some(j=>j.state==='running'&&j.kind!=='タイマー'))return
   const q=this.latest
   this.thought=new AbortController()
   this.lastIdle=Date.now()
   try{
    const s=(await this.think('次の雑談を広げる新しい話題を一つ、具体的な名詞句だけで15字以内。'+q,this.thought.signal,18)).replace(/[*#]/g,'')
    if(s&&!/承知|わかりました|了解|かしこまり/.test(s)&&this.free()){this.idea={s,tags:tags(q),until:Date.now()+60000};this.bot.emit('idea',s)}
   }catch{/* User input takes priority. */}
  },Math.max(2200,this.lastIdle+10000-Date.now()))
 }
 takeIdea(job){
  const i=this.out.findIndex(j=>j.kind==='比較'&&j.state==='done'&&(!job||j===job))
  if(i>=0)return this.out.splice(i,1)[0]
 }
 drain(){
  if(!this.out.length||!this.free())return
  const job=this.out.shift()
  const idea=job.kind==='比較'&&job.state==='done'?job:null
  this.bot.writeText(idea?'熟考':job.result,{notice:true,idea,silent:this.bot.muted()}).finally(()=>this.drain())
 }
 async work(j,q,arg){
  const signal=j.controller.signal
  if(!arg&&(j.kind==='計算'||j.kind==='タイマー')){
   arg=await inferArgument(this.bot.engine,j.kind,q,signal)
   if(signal.aborted)throw signal.reason
   if(j.kind==='計算')return calculate(arg)
   if(!/^\d{1,4}$/.test(arg)||+arg<1||+arg>3600)return '何秒にする？'
  }
  if(j.kind==='タイマー'){
   await delay(Number(arg)*1000,signal)
   return arg+'秒経ったよ。'
  }
  if(j.kind==='比較'){
   const messages=[
    {role:'system',content:this.bot.card.persona+this.bot.card.tone+'友人の相談。比較する両方の利点を述べ、結論を言い切る。質問や見出しや箇条書きは禁止。'},
    {role:'user',content:'自転車と電車を比較して'},
    {role:'assistant',content:'電車は雨の日も楽だけど、自転車は寄り道が自由だから、晴れたら自転車がいいな。'},
    {role:'user',content:q}
   ]
   let text=''
   await this.bot.engine.generate(messages,2,signal,v=>{
    text+=v
    if((text.match(/[。！？]/g)||[]).length>=3)return false
   },110)
   const lines=text.replace(/[*#「」]/g,'').split(/(?<=[。！？])|\n/).map(s=>s.trim())
    .filter(s=>s.length>=5&&!/仮定します|比較します|承知|わかりました|[？?]|画面|https?:/.test(s))
   return lines.slice(-2).join('').slice(0,145)||'どの点を一番比べたい？'
  }
 }
 call([kind,arg],q){
  if(kind!=='時刻')throw Error('Unavailable public tool')
  const previous=this.list.at(-1)
  this.bot.emit('tool',{kind,arg})
  switch(kind){
   case '時刻':{const d=new Date();return '今は'+d.getHours()+'時'+d.getMinutes()+'分だよ。'}
   case '計算':if(arg)return calculate(arg);break
   case 'さいころ':return pick([1,2,3,4,5,6])+'が出たよ。'
   case 'お題':return pick(['雨の駅','夜の図書館','雲の上の町'])+'で'+pick(['なくした手紙','空飛ぶ猫','光る石'])+'を見つける話はどう？'
   case '占い':return '今日の運勢は'+pick(['大吉','中吉','小吉'])+'だよ。'
   case '配色':return pick(['紺と金と白','薄紫と銀と白','深緑と茶色とクリーム色'])+'はどう？'
   case '記憶':return this.recall(q)
   case '結果':return previous?.result||(previous?.state==='running'?'まだ作業中だよ。':'待っている作業はないよ。')
   case '取消':{
    const j=this.list.findLast(x=>x.state==='running')
    if(!j)return '待っている作業はないよ。'
    j.controller.abort();j.state='cancelled';this.bot.emit('job',{id:j.id,state:j.state})
    return '取り消したよ。'
   }
   case 'タイマー':if(!arg)break;if(!/^\d{1,4}$/.test(arg)||+arg<1||+arg>3600)return '何秒にする？';break
   case '比較':break
   default:return 'もう一度お願い。'
  }
  if(this.list.filter(x=>x.state==='running').length>=3)return '今は手がいっぱいだよ。'
  const j={id:++this.serial,kind,request:q.slice(0,100),state:'running',controller:new AbortController()}
  this.list=this.list.filter(x=>x.state==='running').concat(this.list.filter(x=>x.state!=='running').slice(-12)).sort((a,b)=>a.id-b.id)
  this.list.push(j)
  const event=()=>this.bot.emit('job',{id:j.id,kind,state:j.state})
  event()
  this.work(j,q,arg).then(s=>{j.result=s||'答えがまとまらなかったよ。';j.state='done'},()=>{
   if(!j.controller.signal.aborted){j.result='うまくいかなかったよ。';j.state='failed'}
  }).finally(()=>{
   if(this.closed||j.controller.signal.aborted)return
   event();this.out.push(j);this.drain()
  })
  if(kind==='計算')return 'ちょっと計算するね。'
  if(kind==='タイマー')return arg?arg+'秒、計るね。':'時間を確認するね。'
  return 'ちょっと考えてみるね。'
 }
}
