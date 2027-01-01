import test from 'node:test';import assert from 'node:assert/strict';import {createRoleActor} from '../site/revision-role-decoder.js';
test('urgent floor owns the gap between native operations; running voice finishes, queued voice waits', async()=>{
 const a=createRoleActor(),trace=[];let endFirst;
 const first=a.submit(0,async()=>{trace.push('voice running');await new Promise(r=>endFirst=r);trace.push('voice done')})
 const waiting=a.submit(0,()=>trace.push('next voice'))
 const release=a.reserveFloor()
 const f1=a.submit(1,()=>trace.push('floor prefill'))
 endFirst();await first;await f1
 // Independent promise continuation must not leak a voice step into the gap.
 await Promise.resolve();assert.deepEqual(trace,['voice running','voice done','floor prefill'])
 await a.submit(1,()=>trace.push('floor decision'));release();release();await waiting
 assert.deepEqual(trace,['voice running','voice done','floor prefill','floor decision','next voice']);assert.equal(a.reservations,0)
})
test('rejected operation does not strand the queue',async()=>{
 const a=createRoleActor(),release=a.reserveFloor()
 await assert.rejects(a.submit(1,()=>{throw Error('failed')}))
 const b=a.submit(0,()=>42);release();assert.equal(await b,42)
})
