// Gemma 4's non-thinking template. Keep the final user message OPEN while
// ASR revises it. Never tokenize a spurious assistant turn in a prefix.
// Gemma's flat argument schema (the local tools accept strings/numbers).
const arg=v=>typeof v==='string'?'<|"|>'+v+'<|"|>':String(v)
function event(m){
 if(!m.tool_calls)return ''
 const f=m.tool_calls[0].function,r=m.tool_responses[0]
 const args=Object.keys(f.arguments).sort().map(k=>k+':'+arg(f.arguments[k])).join(',')
 return '<|tool_call>call:'+f.name+'{'+args+'}<tool_call|><|tool_response>response:'+r.name+'{value:'+arg(r.response)+'}<tool_response|>'
}
export function openPrompt(messages,sealed){
 if(messages.at(-1)?.role!=='user')throw Error('invalid voice request')
 let prompt=''
 for(const [i,{role,content}] of messages.entries()){
  if(!['user','system','assistant'].includes(role))throw Error('invalid role')
  prompt+='<|turn>'+(role==='assistant'?'model':role)+'\n'+event(messages[i])+content.trim()
  if(messages[i].tool_responses&&!content)continue
  if(i+1<messages.length||sealed)prompt+='<turn|>\n'
 }
 return prompt+(sealed?'<|turn>model\n':'')
}
