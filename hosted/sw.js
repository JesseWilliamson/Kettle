const version='slate-static-BUILD_HASH'
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(version)
 for(const path of ['/','/manifest.webmanifest','/filament-knot.svg']){
 const response=await fetch(path,{cache:'no-cache'})
 if(!response.ok||response.headers.get('X-Slate-Shell')!=='1')throw Error('Unverified asset')
 await cache.put(path,response)
 }
 await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('slate-static-')&&k!==version)await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url)
 if(event.request.method!=='GET'||u.origin!==self.location.origin||!['/','/filament-knot.svg','/manifest.webmanifest'].includes(u.pathname)||u.search)return
 event.respondWith(fetch(event.request).catch(async()=>await (await caches.open(version)).match(u.pathname)||Response.error()))
})
