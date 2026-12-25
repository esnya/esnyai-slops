/** No actual media, model or network. The browser module runs against fake native device/worker APIs. */
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const jsdomRoot=process.env.SORA_JSDOM;
assert(jsdomRoot,'Set SORA_JSDOM to the exact local jsdom package directory for this optional test');
const {JSDOM}=createRequire(import.meta.url)(jsdomRoot);
const lock=JSON.parse(readFileSync(new URL('../assets.lock.json',import.meta.url),'utf8'));
for(const mode of ['english','hybrid']){
 const base=new URL('../src/'+mode+'/',import.meta.url);
 const head=readFileSync(new URL('index.html',base),'utf8');
 const entries=lock.modes[mode].map(x=>x.split(':').at(-1));
 const html=head+entries.map(id=>'<script type="application/octet-stream" id="bin-'+id+'">'+(id==='mixed-generation'||id==='mixed-vocab'?'e30=':'AA==')+'</script>').join('');
 const dom=new JSDOM(html,{url:'http://127.0.0.1:8795/'+mode+'.html',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window,d=w.document;
 let n=0,mic=0,micStopped=0,mediaPlayed=0,mediaStopped=0,worklet=null,workers=[];
 w.Response=Response;w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder;
 w.URL.createObjectURL=()=> 'blob:fixture-'+(++n);w.URL.revokeObjectURL=()=>{};
 w.performance.mark=()=>{};w.performance.measure=()=>{};
 const track={kind:'audio',stop(){micStopped++}},stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
 Object.defineProperty(w.navigator,'mediaDevices',{value:{getUserMedia:async()=>{mic++;return stream;},enumerateDevices:async()=>[{kind:'audioinput',deviceId:'fixture',label:'Fixture mic'}],addEventListener(){}}});
 const source=()=>({connect(x){return x},disconnect(){}});
 w.AudioContext=class{state='running';destination={};audioWorklet={addModule:async()=>{}};async resume(){}async close(){this.state='closed'}createMediaStreamSource(){return source()}createMediaElementSource(){return source()}createBufferSource(){return {...source(),start(){}}}};
 w.AudioWorkletNode=class{port={close(){}};constructor(){worklet=this;}connect(){return this;}};
 w.Audio=class{async play(){mediaPlayed++}pause(){mediaStopped++}removeAttribute(){}load(){}};
 w.Worker=class {
  constructor(){this.index=workers.length;workers.push(this);this.listeners=[];this.sent=[];}
  addEventListener(name,f){if(name==='message')this.listeners.push(f)}
  postMessage(message){this.sent.push(message);queueMicrotask(()=>{if(this.index===0){if(message?.type==='load')this.onmessage?.({data:'ready'});else if(message==='end')this.onmessage?.({data:'done'});else if(message?.pcm)this.onmessage?.({data:{ack:message.pcm.length/16}});}else if(message?.id){const result=message.name==='hasTranslationModel'?true:message.name==='translate'?[{target:{text:'合成fixture'}}]:null;for(const fn of this.listeners)fn({data:{id:message.id,result}});}})}
  terminate(){}
 };
 const script=readFileSync(new URL('app.mjs',base),'utf8').replace(/\bexport class /g,'class ');
 w.eval(script);
 const el=id=>d.getElementById(id),wait=async fn=>{for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,10))}throw Error('timeout: '+mode+' '+el('state').textContent+' '+el('error').textContent)};
 assert(!el('demo')&&!el('neg'));
 await el('boot').onclick();await wait(()=>!el('controls').disabled);
 await el('mic').onclick();await wait(()=>el('state').textContent==='マイク入力中');
 worklet.port.onmessage({data:new w.Int16Array(128)});
 assert.equal(mic,1);assert(workers[0].sent.some(x=>x==='start'));assert(workers[0].sent.some(x=>x?.pcm?.length===128));
 el('stop').onclick();await wait(()=>el('state').textContent==='入力待ち');assert.equal(micStopped,1);
 const file=new w.File([new Uint8Array([0,0])],'fixture.wav',{type:'audio/wav'});
 Object.defineProperty(el('file'),'files',{value:[file]});
 el('file').onchange({target:el('file')});await wait(()=>el('state').textContent==='音声を再生中');
 assert.equal(mic,1);assert.equal(mediaPlayed,1);
 el('stop').onclick();await wait(()=>el('state').textContent==='入力待ち');assert.equal(mediaStopped,1);
 assert.equal(workers[0].sent.filter(x=>x==='start').length,2);assert.equal(workers[0].sent.filter(x=>x==='end').length,2);
 assert.equal(el('error').textContent,'');dom.window.close();
 console.log(JSON.stringify({mode,boot:true,micStartStop:true,fileStartStop:true,noSampleButton:true,realAudioOrInference:false}));
}
