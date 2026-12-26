import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readExact, verified, downloadAsset, identifyFile} from '../src/pages/prepare.mjs'
const data=new Uint8Array([1,2,3,4])
const spec={bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),url:'https://example.invalid/model',model:true}
assert.deepEqual(await verified(spec,data),data)
await assert.rejects(verified({...spec,bytes:5},data),/サイズ/)
await assert.rejects(verified({...spec,sha256:'0'.repeat(64)},data),/SHA-256/)
assert.deepEqual(await readExact(new Response(data),4),data)
await assert.rejects(readExact(new Response(new Uint8Array(3)),4),/サイズ/)
await assert.rejects(readExact(new Response(new Uint8Array(5)),4),/サイズ/)
await assert.rejects(readExact(new Response(null,{status:404}),4),/HTTP 404/)
let calls=0
const result=await downloadAsset(spec,async(url,opts)=>{
 calls++;assert.equal(url,spec.url);assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');return new Response(data)
})
assert.equal(calls,1);assert.deepEqual(result,data)
await assert.rejects(downloadAsset(spec,async()=>{throw Error('CORS')}),/CORS/)
const f=new File([data],'download.bin'), invalid=new File([new Uint8Array(4)],'invalid.bin')
const manifest={first:spec,second:{...spec,sha256:'0'.repeat(64)},notModel:{...spec,model:false}}
assert.deepEqual(await identifyFile(f,manifest),['first',data])
await assert.rejects(identifyFile(invalid,manifest),/SHA-256/)
await assert.rejects(identifyFile(new File([new Uint8Array(1)],'bad.bin'),manifest),/必要なモデルではありません/)
await assert.rejects(identifyFile(f,{notModel:manifest.notModel}),/必要なモデルではありません/)
console.log('Pages asset integrity, size bounds, fetch options, CORS failure and manual fallback PASS (no network or model inference)')
