// The model can request structured calls. Text is never parsed as an action.
export function calculate(expression){
 const parts=expression.normalize('NFKC').replaceAll('×','*').replaceAll('÷','/').match(/\d+(?:\.\d+)?|[^\s]/gu)||[]
 let at=0
 function factor(){
  const t=parts[at++]
  if(t==='-')return -factor()
  if(t==='('){
   const x=sum()
   if(parts[at++]!==')')throw Error('括弧が合いません')
   return x
  }
  if(!/^\d/.test(t))throw Error('数式が不正です')
  return Number(t)
 }
 function product(){
  let x=factor()
  while(['*','/'].includes(parts[at]))x=parts[at++]==='*'?x*factor():x/factor()
  return x
 }
 function sum(){
  let x=product()
  while(['+','-'].includes(parts[at]))x=parts[at++]==='+'?x+product():x-product()
  return x
 }
 const value=sum()
 if(at!==parts.length||!Number.isFinite(value))throw Error('計算できません')
 return value
}

export function toolsFor(list,search){
 const tools=list.slice()
 if(search)tools.push({type:'function',function:{name:'search',description:'依頼された公開情報の検索。個人情報は含めない',parameters:{type:'object',properties:{query:{type:'string'}},required:['query']}}})
 return tools
}

export function parseCall(deltas,tools){
 let id='',name='',args=''
 for(const c of deltas){
  if((c.index??0)!==0)throw Error('複数同時の実行には未対応')
  if(c.id)id=c.id
  name+=c.function?.name||''
  args+=c.function?.arguments||''
 }
 const spec=tools.find(t=>t.function.name===name)?.function.parameters
 if(!id||!spec)throw Error('未対応の呼び出し')
 const data=JSON.parse(args)
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==spec.required.length)throw Error('引数が不正です')
 for(const key of spec.required){
  const v=data[key]
  if(spec.properties[key].type==='integer'?(!Number.isSafeInteger(v)||v<=0||v*1000>2147483647):
     (typeof v!=='string'||!v.trim()||v.length>256))throw Error('引数を確認してください')
 }
 return {call:{id,type:'function',function:{name,arguments:args}},name,data}
}

export class Jobs {
 constructor(emit,complete){
  this.emit=emit
  this.complete=complete
  this.active=new Map()
 }
 cancel(name){
  const job=this.active.get(name)
  if(!job)return false
  this.active.delete(name)
  job.abort()
  this.emit('job',{kind:name,state:'cancelled'})
  return true
 }
 close(){for(const key of this.active.keys())this.cancel(key)}
 execute({name,data},run){
  switch(name){
   case 'calculate':return String(calculate(data.expression))
   case 'clock':return new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit',hour12:false})
   case 'cancel_timer':return this.cancel('timer')?'タイマーを中止':'タイマーなし'
   case 'timer':case 'reflect':case 'search':break
   default:throw Error('未対応')
  }
  if(this.active.has(name))return 'すでに実行中'
  const job=new AbortController()
  this.active.set(name,job)
  this.emit('job',{kind:name,state:'running'})
  const finish=result=>{
   if(job.signal.aborted)return
   this.active.delete(name)
   this.emit('job',{kind:name,state:'done'})
   this.complete({name,data,result})
  }
  if(name==='timer'){
   const timer=setTimeout(()=>finish('設定時間になった'),data.seconds*1000)
   job.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
  }else run(name,data,job.signal).then(finish,()=>finish('取得できなかった'))
  return name==='timer'?data.seconds+'秒のタイマーを開始した':'作業開始。結果は後で届く'
 }
}
