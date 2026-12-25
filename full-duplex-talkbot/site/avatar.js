// Browser-side animation follows the local output bus, never the microphone.
export function avatar(host){
 const root=host.attachShadow({mode:'open'})
 const el=id=>root.getElementById(id)
 root.innerHTML=`<svg style="display:block;width:100%" viewBox="0 0 200 200" role="img" aria-label="表情モニター">
 <defs>
 <linearGradient id="locks" x2="0" y2="1"><stop stop-color="var(--light)"/><stop offset="1" stop-color="var(--dark)"/></linearGradient>
 <linearGradient id="iris" x2="0" y2="1"><stop stop-color="#352e48"/><stop offset="1" stop-color="var(--light)"/></linearGradient>
 <path id="spark" d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9" fill="#ffe2a4"/>
 <g id="eye"><ellipse rx="9" ry="13" fill="url(#iris)"/><ellipse rx="5" ry="9" fill="#34283d"/><circle cx="-3" cy="-6" r="3.6" fill="white"/><circle cx="3" cy="5" r="1.7" fill="#fff0ca"/><path d="M-12-12Q-4-17 9-11" fill="none" stroke="#392837" stroke-linecap="round" stroke-width="3"/></g>
 </defs>
 <use href="#spark" x="24" y="81"/><use href="#spark" x="178" y="48"/>
 <g stroke="#2a263a" stroke-width="2.5" stroke-linejoin="round">
 <path fill="url(#locks)" d="M42 164Q18 137 36 84Q49 21 101 31Q167 28 167 111L172 160Q109 192 42 164"/>
 <path fill="var(--dark)" d="M41 181Q44 159 83 150L117 150Q156 159 159 181Q102 210 41 181Z"/>
 <path fill="#f8e9d9" d="M69 152L100 186L131 152Z"/>
 <path fill="var(--light)" d="M58 158L92 165L100 185Q72 182 58 158M142 158L108 165L100 185Q128 182 142 158"/>
 <path fill="#ffc379" d="M100 157L109 167L100 179L91 167Z"/>
 <g id="head">
 <path fill="#ffdec6" d="M45 82Q30 89 49 124C61 169 139 169 151 124Q170 89 155 82Q108 5 45 82Z"/>
 <path fill="url(#locks)" d="M47 151Q16 102 41 62Q60 22 101 30Q94 20 79 20Q96 7 112 28Q163 31 168 95Q171 132 145 150L147 95Q127 88 120 67Q111 83 78 93Q88 81 86 73Q77 91 53 98Z"/>
 <path d="M53 67Q70 42 93 42M118 43Q135 47 145 62" fill="none" stroke="#ffffff62" stroke-width="5" stroke-linecap="round"/>
 <g id="horns" fill="#49375c"><path d="M48 61Q14 38 43 11Q40 32 65 41Z"/><path d="M152 61Q186 38 157 11Q160 32 135 41Z"/></g>
 <g id="ears" fill="#87514a"><circle cx="48" cy="44" r="18"/><circle cx="152" cy="44" r="18"/><g fill="#ffbf90" stroke="none"><circle cx="48" cy="44" r="10"/><circle cx="152" cy="44" r="10"/></g></g>
 <g fill="#ff938a" opacity=".46" stroke="none"><ellipse cx="64" cy="126" rx="10" ry="5"/><ellipse cx="136" cy="126" rx="10" ry="5"/></g>
 <g stroke="none" id="eyes"><use href="#eye" x="77" y="111"/><use href="#eye" transform="translate(123 111) scale(-1 1)"/></g>
 <g fill="none" stroke="#422839" stroke-linecap="round">
 <path id="brows"/><path id="closed" stroke-width="4" d="M68 112Q77 102 86 112M114 112Q123 102 132 112"/>
 <path id="smile" d="M93 135Q100 142 107 135"/>
 </g>
 <ellipse id="lips" fill="#b85563" cx="100" cy="136" rx="6" ry="0" stroke-width="1.6"/>
 <use href="#spark" x="145" y="74" stroke="none"/>
 </g></g></svg><img hidden alt="選択中の立ち絵">`
 const names={neutral:'ふつう',happy:'笑顔',thoughtful:'考え中',surprised:'驚き',concerned:'心配'}
 const palette={'凪':['#80ceca','#265377'],'律':['#83a7e0','#303857'],'澪':['#d495a5','#763d63'],'修':['#db936a','#61393c'],'ルルカ':['#c19aef','#583e8c'],'鉄丸':['#edac70','#713d38']}
 const banks=new Map(), image=root.querySelector('img'),svg=root.querySelector('svg')
 let who='',face='neutral',phase='idle',mouth=0,blink=false,timer,last=0,nodAt=-1000
 function send(){
   window.dispatchEvent(new CustomEvent('talkbot:avatar',{detail:{character:who,expression:face,phase,mouth,blink}}))
 }
 function draw(){
   const joy=face==='happy',wow=face==='surprised',sad=face==='concerned'
   el('eyes').style.display=blink||joy?'none':''
   el('closed').style.display=blink||joy?'':'none'
   el('eyes').setAttribute('transform',wow?'translate(0 -17) scale(1 1.15)':'')
   el('brows').setAttribute('d',sad?'M68 96L84 90M116 90L132 96':wow?'M69 89Q77 81 85 89M115 89Q123 81 131 89':face==='thoughtful'?'M68 90L84 95M116 92L131 90':'M69 94Q77 90 84 94M116 94Q123 90 131 94')
   el('smile').setAttribute('d',sad?'M94 139Q100 133 106 139':joy?'M89 133Q100 148 111 133':face==='thoughtful'?'M96 137H104':'M93 135Q100 142 107 135')
   el('smile').style.display=mouth>.06||wow?'none':''
   el('lips').setAttribute('ry',Math.max(wow?4:0,mouth*8))
   el('head').setAttribute('transform','translate(0 '+Math.max(0,Math.sin(Math.min(1,(performance.now()-nodAt)/390)*Math.PI)*6)+') rotate('+(face==='thoughtful'?-7:sad?5:phase==='listening'?3:0)+' 100 143)')
   send()
 }
 function show(key){
   face=key
   const map=banks.get(who),src=map?.[key]||map?.neutral
   if(src)image.src=src
   image.hidden=!src;svg.style.display=src?'none':''

   draw()
 }
 function reset(){clearTimeout(timer);mouth=0;phase='idle';nodAt=-1000;show('neutral')}
 function person(name){
   who=name
   const colors=palette[name]||palette['凪']
   host.style.setProperty('--light',colors[0]);host.style.setProperty('--dark',colors[1])
   el('horns').style.display=name==='ルルカ'?'':'none'
   el('ears').style.display=name==='鉄丸'?'':'none'
   reset()
 }
 function event(k,v){
   if(k==='onset'){reset();phase='listening';draw()}
   if(k==='expression')show(v)
   if(k==='endpoint'){phase='thinking';if(face==='neutral')show('thoughtful');else draw()}
   if(k==='intent'&&v==='clarify')show('concerned')
   if(k==='nod'||k==='backchannel'){phase='listening';nodAt=performance.now();draw()}
   if(k==='playing'){phase='speaking';draw()}
   if(k==='clear'){mouth=0;if(phase==='speaking')reset();else draw()}
   if(k==='done'||k==='error'||(k==='intent'&&v==='listen')){clearTimeout(timer);phase='idle';draw();timer=setTimeout(reset,900)}
 }
 function audio(samples){
   const now=performance.now()
   if(now-last<32)return
   last=now
   let power=0
   for(const x of samples)power+=x*x
   const value=Math.min(1,Math.sqrt(power/samples.length)*7)
   mouth=Math.round(100*(.35*mouth+.65*value))/100
   draw()
 }
 function wink(){
   blink=true;draw()
   setTimeout(()=>{blink=false;draw()},105)
   setTimeout(wink,2700+Math.random()*3000)
 }
 if(!window.replayMode)setTimeout(wink,3200)
 function seek(frame){
   clearTimeout(timer)
   phase=frame.phase;mouth=frame.mouth;blink=frame.blink
   nodAt=performance.now()-frame.nodAge
   if(face!==frame.face)show(frame.face);else draw()
 }
 return {person,event,audio,reset,seek}
}
