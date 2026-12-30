import './avatar-raster-v4.js'
import {rasterCast} from './raster-cast-v4.mjs'
// Adapter for the *published* core's avatar interface. No audio or inference,
// and one lossy display update per animation frame; no request waits on it.
export function avatar(host,cards={}){
 let who,face='neutral',phase='idle',mouth=0,blink=false,renderer,rendered
 let frame=0,timer,last=0,nodAt=-1e6
 function draw(){
  frame=0; const base=rasterCast[who],settings=cards[who];const card=base?{...base,name:settings?.name||base.name,customFrames:settings?.customFrames}:null
  if(!card)return
  if(rendered!==who){renderer=window.TalkbotRaster.mount(host,card);rendered=who}
  const elapsed=performance.now()-nodAt
  const motion=elapsed>=0&&elapsed<390?Math.sin(elapsed/390*Math.PI):undefined
  renderer.update({phase,expression:face,mouth,blink,motion})
  window.dispatchEvent(new CustomEvent('talkbot:avatar',{detail:{character:card.name,characterId:who,expression:face,phase,mouth,blink}}))
  if(motion!==undefined)paint()
 }
 function paint(){if(!frame)frame=requestAnimationFrame(draw)}
 function reset(){clearTimeout(timer);face='neutral';phase='idle';mouth=0;blink=false;nodAt=-1e6;paint()}
 function person(name){who=name;reset()}
 function event(k,v){
  if(k==='onset'){reset();phase='listening'}
  if(k==='expression')face=v||'neutral'
  if(k==='endpoint'){phase='thinking';if(face==='neutral')face='thoughtful'}
  if(k==='intent'&&v==='clarify')face='concerned'
  if(k==='nod'||k==='backchannel'){phase='listening';nodAt=performance.now()}
  if(k==='playing')phase='speaking'
  if(k==='clear'){mouth=0;if(phase==='speaking')reset()}
  if(k==='done'||k==='error'||(k==='intent'&&v==='listen')){clearTimeout(timer);phase='idle';timer=setTimeout(reset,900)}
  paint()
 }
 function audio(samples){
  const now=performance.now()
  if(now-last<32||!samples.length)return
  last=now
  let power=0; for(const x of samples)power+=x*x
  mouth=Math.round(100*(.35*mouth+.65*Math.min(1,Math.sqrt(power/samples.length)*7)))/100
  paint()
 }
 function wink(){
  if(!host.isConnected)return
  blink=true;paint();setTimeout(()=>{blink=false;paint()},105)
  setTimeout(wink,2700+Math.random()*3000)
 }
 if(!window.replayMode)setTimeout(wink,3200)
 function seek(f){clearTimeout(timer);phase=f.phase;mouth=f.mouth;blink=f.blink;face=f.face||f.expression||'neutral';nodAt=performance.now()-(f.nodAge??1e6);paint()}
 return {person,event,audio,reset,seek}
}
