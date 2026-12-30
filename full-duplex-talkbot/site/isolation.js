// Limit isolation to this app's document and same-origin workers.
// No model traffic, blob URLs, caches, opaque responses or other sites.
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
 const request=e.request,url=new URL(request.url),scope=self.registration.scope
 if(request.method!=='GET'||!url.href.startsWith(scope))return
 const document=request.mode==='navigate'&&[scope,scope+'index.html'].includes(url.origin+url.pathname)
 if(!document&&request.destination!=='worker')return
 e.respondWith(fetch(request).then(response=>{
  if(!response.ok||response.redirected||response.type!=='basic')return response
  const headers=new Headers(response.headers)
  headers.set('Cross-Origin-Embedder-Policy','require-corp')
  if(document)headers.set('Cross-Origin-Opener-Policy','same-origin')
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers})
 }))
})
