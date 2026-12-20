'use strict';
// V0.3. Only this test scope and this version's program files are cached.
// Never read IndexedDB or store user-created backup / report files here.
const RELEASE='0.3';
const SCOPE=new URL(self.registration.scope);
const PREFIX='verkaufszaehler-pwa-test-shell:'+encodeURIComponent(SCOPE.pathname)+':';
const CACHE=PREFIX+RELEASE;
const FILES=['index.html','manifest.webmanifest','pwa.js','favicon.ico','icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png'];
const ASSETS=FILES.map(path=>new URL(path,SCOPE).href);
const INDEX=ASSETS[0];
function validScope(){return SCOPE.pathname.endsWith('/test/')}
async function readyState(){
 if(!validScope()||!await caches.has(CACHE))return false;
 const cache=await caches.open(CACHE);
 return (await Promise.all(ASSETS.map(url=>cache.match(url)))).every(Boolean);
}
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  if(!validScope())throw Error('Test-Service-Worker: ungültiger Geltungsbereich.');
  const cache=await caches.open(CACHE);
  try{
   // Cache API addAll is atomic. Reload to avoid a stale HTTP cache at installation time.
   await cache.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'})));
   const index=await cache.match(INDEX),runtime=await cache.match(new URL('pwa.js',SCOPE).href);
   if(!index||!runtime||!(await index.text()).includes('name="app-version" content="'+RELEASE+'"')||
      !(await runtime.text()).includes("const RELEASE='"+RELEASE+"';"))
    throw Error('Programmdateien passen nicht zur Service-Worker-Version.');
   if(!await readyState())throw Error('Offline-Dateien unvollständig.');
  }catch(err){
   await caches.delete(CACHE);
   throw err;
  }
 })());
 // Never force an update or reload an open sales page.
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  if(!validScope()||!await readyState())return;
  for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
 })());
});
self.addEventListener('fetch',event=>{
 if(!validScope()||event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(url.origin!==SCOPE.origin||!url.pathname.startsWith(SCOPE.pathname))return;
 let key=null;
 // Only the two canonical app entry points or exact static shell assets.
 if(event.request.mode==='navigate'&&(url.pathname===SCOPE.pathname||url.pathname===new URL('index.html',SCOPE).pathname))key=INDEX;
 else if(ASSETS.includes(url.href))key=url.href;
 if(!key)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  const cached=await cache.match(key);
  if(cached)return cached;
  // Do not mix in other release files or cache arbitrary content on a miss.
  try{return await fetch(event.request)}catch(err){
   if(event.request.mode==='navigate')return new Response('Offline-Dateien fehlen. Bitte die Testversion erneut online öffnen.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
   return new Response('Offline-Datei nicht verfügbar.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }
 })());
});
self.addEventListener('message',event=>{
 if(event.data?.type!=='CHECK_OFFLINE'||!event.ports?.[0])return;
 event.waitUntil((async()=>{
  let ready=false;
  try{ready=await readyState()}catch{}
  event.ports[0].postMessage({type:'OFFLINE_STATUS',version:RELEASE,ready});
 })());
});
