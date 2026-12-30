import './avatar-raster-v4.js'
import {rasterCast} from './raster-cast-v4.mjs'
// V4 raster portraits. Animation only observes output; no mic, inference
// request, asset loading promise or model state crosses this boundary.
export function avatar(host,cards={}){
 let character,expression='neutral',phase='idle',mouth=0,blink=false
 let renderer,rendered
 function draw(){
  const card=cards[character]
  const base=rasterCast[character]
  if(base){
   if(renderer&&rendered===character){
    renderer.update({expression,phase,mouth,blink})
   }else{
    const visual={...base,name:card?.name||base.name,customFrames:card?.customFrames}
    renderer=window.TalkbotRaster.mount(host,visual)
    rendered=character
    renderer.update({expression,phase,mouth,blink})
   }
  }
  window.dispatchEvent(new CustomEvent('talkbot:avatar',{detail:{character:card?.name||character,characterId:character,expression,phase,mouth,blink}}))
 }
 function reset(){phase='idle';expression='neutral';mouth=0;blink=false;draw()}
 function person(name){character=name;reset()}
 function event(k,v){
  if(k==='onset'){phase='listening';expression='neutral'}
  if(k==='expression')expression=v
  if(k==='endpoint'){phase='thinking';expression='thoughtful'}
  if(k==='playing'){phase='speaking';if(expression==='thoughtful')expression='neutral'}
  draw()
 }
 function audio(samples){
  let power=0
  for(const x of samples)power+=x*x
  mouth=Math.min(1,Math.sqrt(power/samples.length)*7)
  draw()
 }
 function wink(){
  if(!host.isConnected)return
  blink=true;draw()
  setTimeout(()=>{blink=false;draw()},105)
  setTimeout(wink,2700+Math.random()*3000)
 }
 setTimeout(wink,3200)
 return {person,event,audio,reset}
}
