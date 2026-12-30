/* Shared raster avatar view: immutable neutral + independent eye and mouth
 * patches. No global pose changes, animation clock, engine or audio dependency.
 * Also usable by a deterministic two-speaker replay adapter. */
(function(root){
 'use strict';
 const clamp=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
 function sourceMode(mode){
  return ({blink:'happy',happyMouth:'happy',thoughtEyes:'thoughtful',thoughtMouth:'thoughtful'})[mode]||mode;
 }
 function frame(c,s='neutral'){return (c.customFrames||c.frames)[s]||c.frames.neutral}
 function layer(overlay,c,mode){
  if(mode==='neutral'){overlay.hidden=true;return}
  const custom=!!c.customFrames;
  const src=custom?frame(c,sourceMode(mode)):c.overlays?.[mode];
  if(!src){overlay.hidden=true;return}
  if(overlay.src!==src)overlay.src=src;
  overlay.style.maskImage=custom?'url("'+c.masks[mode]+'")':'none';
  overlay.style.webkitMaskImage=overlay.style.maskImage;
  overlay.style.maskSize='contain';overlay.style.maskRepeat='no-repeat';overlay.style.maskPosition='center';
  overlay.hidden=false;
 }
 function baseImage(base,c){const neutral=frame(c);if(base.src!==neutral)base.src=neutral}
 function renderLayer(base,overlay,c,mode){baseImage(base,c);layer(overlay,c,mode)}
 function selectLayers(state={}){
  const thoughtful=state.phase==='thinking'||['thoughtful','concerned'].includes(state.expression);
  const happy=state.expression==='happy';
  // Blink changes only the eyes. Speech always has independent mouth control.
  const eyes=state.blink||happy?'blink':thoughtful?'thoughtEyes':'neutral';
  const mouth=state.phase==='speaking'?(clamp(state.mouth)>.13?'speaking':'neutral'):happy?'happyMouth':thoughtful?'thoughtMouth':state.expression==='surprised'?'speaking':'neutral';
  return {eyes,mouth};
 }
 function renderPortrait(base,eyes,mouth,c,state){baseImage(base,c);const m=selectLayers(state);layer(eyes,c,m.eyes);layer(mouth,c,m.mouth);return m}
 function mount(host,c,opts={}){
  const doc=host.ownerDocument||document;
  const holder=doc.createElement('div');holder.className='talkbot-portrait round';
  holder.style.cssText='position:relative;aspect-ratio:1;overflow:hidden;display:grid;place-items:center;border-radius:50%;background:#fff8eb;border:2px solid #dfd4c3';
  const stack=doc.createElement('div');stack.style.cssText='position:relative;aspect-ratio:1;width:98%;transform:translateY(8%);transform-origin:50% 60%;mix-blend-mode:normal;will-change:transform';
  const images=Array.from({length:3},()=>{const i=doc.createElement('img');i.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:contain';i.alt='';return i});
  images[0].alt=c.name;images[1].setAttribute('aria-hidden','true');images[2].setAttribute('aria-hidden','true');stack.append(...images);holder.append(stack);host.replaceChildren(holder);
  function update(state){const motion=Number.isFinite(state.motion)?state.motion:state.phase==='speaking'?Math.min(1, Math.max(0, Number(state.mouth)||0)):.0;stack.style.transform='translateY('+(8-motion*2.4)+'%) rotate('+(motion*1.4)+'deg)';return renderPortrait(...images,c,state||{})}
  update({});return {update,images};
 }
 const api={frame,selectLayers,renderLayer,renderPortrait,mount};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TalkbotRaster=api;
})(typeof window!=='undefined'?window:globalThis);
