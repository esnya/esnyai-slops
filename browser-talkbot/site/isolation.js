// build_pages.py supplies assets (relative path -> SHA-256).
// Keep normal worker activation: never replace code under an active conversation.
const scope=self.registration.scope
const name='talkbot-runtime:'+scope
const key=path=>scope+path+'?sha256='+assets[path]
// On an update, stage only changed paths that this browser had used.
// A failed update leaves the current worker and its cached files intact.
self.addEventListener('install',e=>e.waitUntil((async()=>{
 if(!self.registration.active)return
 const cache=await caches.open(name).catch(()=>null)
 if(!cache)return
 const entries=new Set((await cache.keys()).map(q=>q.url))
 const used=new Set([...entries].map(url=>url.slice(scope.length).split('?')[0]))
 for(const path of used)if(Object.hasOwn(assets,path)&&!entries.has(key(path)))await load(path,true)
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await self.clients.claim()
 const cache=await caches.open(name).catch(()=>null)
 if(!cache)return
 const keep=new Set(Object.keys(assets).map(key))
 for(const entry of await cache.keys())if(!keep.has(entry.url))await cache.delete(entry)
})().catch(()=>{})))

async function valid(r,path){
 if(!r?.ok)return false
 const bytes=await crypto.subtle.digest('SHA-256',await r.clone().arrayBuffer())
 return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')===assets[path]
}
async function load(path,updating=false){
 const cache=await caches.open(name).catch(()=>null)
 const saved=await cache?.match(key(path)).catch(()=>null)
 if(saved&&await valid(saved,path).catch(()=>false))return saved
 // Only the exact build may populate the cache. Bypass stale HTTP entries on repair.
 const r=await fetch(scope+path,{cache:'no-store',credentials:'omit'})
 if(!await valid(r,path))throw Error('Unexpected asset '+path)
 if(cache)await cache.put(key(path),r.clone()).catch(err=>{if(updating)throw err})
 return r
}
self.addEventListener('fetch',e=>{
 const q=e.request,url=new URL(q.url)
 if(q.method!=='GET'||!url.href.startsWith(scope)||q.headers.has('Range'))return
 const document=q.mode==='navigate'
 const path=(url.origin+url.pathname).slice(scope.length)||'index.html'
 if(!Object.hasOwn(assets,path)||(!document&&url.search))return
 e.respondWith((async()=>{
  const r=await load(path)
  if(!document&&q.destination!=='worker')return r
  const headers=new Headers(r.headers)
  headers.set('Cross-Origin-Embedder-Policy','require-corp')
  if(document)headers.set('Cross-Origin-Opener-Policy','same-origin')
  return new Response(r.body,{headers})
 })())
})
