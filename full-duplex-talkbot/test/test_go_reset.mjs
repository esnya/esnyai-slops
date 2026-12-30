import test from 'node:test'
import assert from 'node:assert/strict'
import {Recognition} from '../site/input.js'
const noop=()=>{}
test('late feed and reset ACK cannot contaminate next turn; FIFO with discarded old queued PCM',()=>{let cb,sends=[],text=[];const rec=new Recognition({listen(f){cb=f;return{feed(p){sends.push(['feed',p[0]])},reset(){sends.push(['reset'])},end(){throw Error('must not finalize')},close:noop}}},(t,q)=>text.push([t.id,q]),noop,noop)
 const a={id:'a',parts:[],words:[]},b={id:'b',parts:[],words:[]};const frames=x=>Array.from({length:4},()=>new Float32Array(320).fill(x));rec.push(a,frames(1));rec.push(a,frames(2));rec.release(a);rec.push(b,frames(3));assert.deepEqual(sends,[['feed',1]]);cb({partial:'stale'});assert.deepEqual(sends,[['feed',1],['reset']]);cb({reset:true});assert.deepEqual(sends,[['feed',1],['reset'],['feed',3]]);cb({partial:'new'});assert.deepEqual(text,[['b','new']]);rec.close()})
