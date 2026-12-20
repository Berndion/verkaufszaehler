'use strict';
// Stable update router, protocol 1. Do not change this file for ordinary app releases.
// The active service worker is independent of the approved application version.
const PROTOCOL=1, SCHEMA=35, DB='verkaufszaehler-pwa-produktiv', STORE='data', STATE_KEY='state';
const SCOPE=new URL(self.registration.scope);
const CONTROL_KEY='pwa-managed-control:'+SCOPE.pathname;
const PREFIX='verkaufszaehler-pwa-produktiv-managed:'+encodeURIComponent(SCOPE.pathname)+':';
// Router cache revision 2: refresh product manifest with separate PWA id.
const STABLE=PREFIX+'router-3';
const STABLE_FILES=['index.html','boot.js','recovery.html','recovery.js','manifest.webmanifest','favicon.ico','icons/icon-192.png','icons/icon-512.png','icons/icon-maskable-512.png'];
const APP_FILES=['index.html','pwa.js'];
const versionRE=/^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5}))?$/;
let checking=null,switching=false;
function validScope(){
 const local=['127.0.0.1','localhost','[::1]'].includes(SCOPE.hostname)&&!/(?:^|\/)(?:test|hilfe|versionen|releases|__managed)\//.test(SCOPE.pathname);
 const hosted=SCOPE.protocol==='https:'&&SCOPE.hostname.endsWith('.github.io')&&SCOPE.pathname==='/verkaufszaehler/';
 return local||hosted;
}
const href=p=>new URL(p,SCOPE).href;
const cacheName=v=>PREFIX+'release:'+v;
const assetKey=(v,p)=>href('__managed/'+v+'/'+p);
function cmp(a,b){const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++){const d=(x[i]||0)-(y[i]||0);if(d)return Math.sign(d)}return 0}
function fail(code,message){const e=new Error(message);e.code=code;return e}
function locked(s){if(!s)return false;if(!Array.isArray(s.events))return true;return !!(s.activeDayId||s.events.some(e=>!e||!Array.isArray(e.days)||(e.status!=='closed'&&(e.started||e.days.some(d=>d?.status!=='pending')))))}
function compatible(s,release){return !!release&&release.schema===SCHEMA&&(!s||s.version===SCHEMA)}
function dbOpen(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE)};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(fail('storage','Lokaler Speicher ist belegt.'))})}
// All transitions read the sales state and control record in one transaction.
async function transaction(mutator=null){
 const db=await dbOpen();
 return new Promise((resolve,reject)=>{
  const t=db.transaction(STORE,mutator?'readwrite':'readonly'),store=t.objectStore(STORE),a=store.get(STATE_KEY),b=store.get(CONTROL_KEY);
  let result,err,done=0;const finish=()=>{if(++done!==2)return;try{
   const state=a.result||null,control=b.result||null;
   result=mutator?mutator(state,control):{state,control};
   if(mutator&&result?.write)store.put(result.control,CONTROL_KEY);
  }catch(e){err=e;try{t.abort()}catch{}reject(e)}};
  a.onsuccess=finish;b.onsuccess=finish;
  t.oncomplete=()=>{db.close();if(!err)resolve(result)};
  t.onerror=()=>{db.close();reject(err||t.error||fail('storage','Lokaler Speicher nicht verfügbar.'))};
  t.onabort=()=>{db.close();reject(err||t.error||fail('storage','Speichervorgang abgebrochen.'))};
 });
}
function validate(raw){
 if(!raw||raw.protocol!==PROTOCOL||!versionRE.test(raw.version)||!Number.isSafeInteger(raw.schema)||!Array.isArray(raw.assets)||raw.assets.length!==APP_FILES.length)throw fail('manifest','Update-Beschreibung ungültig.');
 const files=APP_FILES.map(path=>{const a=raw.assets.find(x=>x?.path===path);if(!a||!Number.isSafeInteger(a.bytes)||a.bytes<1||a.bytes>(path==='index.html'?4*1024*1024:512*1024)||!/^([a-f0-9]{64})$/.test(a.sha256))throw fail('manifest','Ungültige Programmdatei in Update-Beschreibung.');return{path,bytes:a.bytes,sha256:a.sha256}});
 if(new Set(raw.assets.map(a=>a.path)).size!==APP_FILES.length)throw fail('manifest','Doppelte Programmdatei.');
 const changes=Array.isArray(raw.changes)?raw.changes.filter(x=>typeof x==='string').slice(0,8).map(x=>x.slice(0,300)):[];
 return {version:raw.version,schema:raw.schema,protocol:PROTOCOL,assets:files,changes};
}
const sameRelease=(a,b)=>a&&b&&a.version===b.version&&a.schema===b.schema&&JSON.stringify(a.assets)===JSON.stringify(b.assets);
async function digest(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')}
async function readManifest(){
 let r;try{r=await fetch(href('release.json'),{cache:'no-store',credentials:'same-origin',redirect:'error'})}catch{throw fail('network','Keine Verbindung zum Update-Server.')}
 if(!r.ok)throw fail('download','Update-Beschreibung konnte nicht geladen werden.');
 try{return validate(await r.json())}catch(e){throw e.code?e:fail('manifest','Update-Beschreibung ist beschädigt.')}
}
async function complete(release,verify=false){
 if(!release||!versionRE.test(release.version)||!await caches.has(cacheName(release.version)))return false;
 const c=await caches.open(cacheName(release.version));
 for(const a of release.assets){const r=await c.match(assetKey(release.version,a.path));if(!r)return false;if(verify){const b=await r.arrayBuffer();if(b.byteLength!==a.bytes||await digest(b)!==a.sha256)return false}}
 return true;
}
async function allowedDownload(){const {state}=await transaction();if(locked(state))throw fail('locked','Während einer begonnenen Veranstaltung sind Updates gesperrt.')}
async function fetchRelease(release){
 // Never mutate an approved cache; a version is immutable.
 const {control,state}=await transaction();
 if(!compatible(state,release))throw fail('schema','Dieses Update erfordert eine noch nicht unterstützte Datenmigration.');
 if(locked(state))throw fail('locked','Während einer begonnenen Veranstaltung sind Updates gesperrt.');
 if(control?.current?.version===release.version||control?.previous?.version===release.version){
  const old=control.current?.version===release.version?control.current:control.previous;
  if(!sameRelease(old,release)||!await complete(old,true))throw fail('immutable','Die vorhandene Version ist nicht vollständig oder wurde nachträglich verändert.');
  return;
 }
 if(control?.candidate?.version===release.version&&!sameRelease(control.candidate,release))throw fail('immutable','Die Version wurde nachträglich verändert. Bitte verwende eine neue Versionsnummer.');
 if(await complete(release,true))return;
 const name=cacheName(release.version);await caches.delete(name);const c=await caches.open(name);
 try{
  for(const a of release.assets){
   await allowedDownload();
   let response;try{response=await fetch(href('releases/'+release.version+'/'+a.path),{cache:'no-store',credentials:'same-origin',redirect:'error'})}catch{throw fail('download','Download unterbrochen.')}
   if(!response.ok)throw fail('download','Eine Programmdatei fehlt.');
   const bytes=await response.arrayBuffer();
   if(bytes.byteLength!==a.bytes||await digest(bytes)!==a.sha256)throw fail('download','Eine Programmdatei ist unvollständig oder verändert.');
   const decoded=new TextDecoder().decode(bytes);
   if(a.path==='index.html'&&!decoded.includes('name="app-version" content="'+release.version+'"'))throw fail('manifest','HTML-Version stimmt nicht überein.');
   if(a.path==='pwa.js'&&!decoded.includes("const RELEASE='"+release.version+"';"))throw fail('manifest','Programmversion stimmt nicht überein.');
   // Response with clean headers and no original URL; navigation remains at the stable app address.
   await c.put(assetKey(release.version,a.path),new Response(bytes,{headers:{'Content-Type':a.path==='index.html'?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'}}));
  }
  await allowedDownload();
  if(!await complete(release,true))throw fail('download','Update vollständigkeitsprüfung fehlgeschlagen.');
 }catch(e){await caches.delete(name);throw e}
}
async function cleanReleases(){
 const {control}=await transaction();if(!control)return;
 const keep=new Set([control.current,control.previous,control.candidate].filter(Boolean).map(r=>cacheName(r.version)));
 for(const k of await caches.keys())if(k.startsWith(PREFIX+'release:')&&!keep.has(k))await caches.delete(k);
}
async function bootstrap(){
 const {control,state}=await transaction();
 if(control?.current)return;
 if(locked(state))throw fail('locked','Schließe vor V0.5 die laufende Veranstaltung ab.');
 const release=await readManifest();await fetchRelease(release);
 await transaction((s,c)=>{
  if(c?.current)return {write:false,control:c};
  if(locked(s)||!compatible(s,release))throw fail('locked','Wechsel auf V0.5 derzeit gesperrt.');
  return {write:true,control:{current:release,previous:null,candidate:null,skipped:null,snoozeVersion:null,snoozeUntil:0}};
 });
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 if(!validScope())throw fail('scope','Ungültige Adresse des Verkaufszählers.');
 const {control,state}=await transaction();
 if(!control?.current&&locked(state))throw fail('locked','V0.4-Veranstaltung zuerst abschließen.');
 const cache=await caches.open(STABLE);
 await cache.addAll(STABLE_FILES.map(p=>new Request(href(p),{cache:'reload'})));
 await bootstrap();
 // No skipWaiting. Ordinary app updates do not alter this router at all.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{if(validScope()){await bootstrap();await self.clients.claim()}})()));
function inScope(url){
 try{const u=new URL(url);if(u.origin!==SCOPE.origin||!u.pathname.startsWith(SCOPE.pathname))return false;
  const rel=u.pathname.slice(SCOPE.pathname.length);
  return rel===''||STABLE_FILES.includes(rel)||rel==='release.json'||rel.startsWith('releases/')||rel.startsWith('__managed/');
 }catch{return false}
}
function isAppClient(url){
 try{const u=new URL(url);return u.origin===SCOPE.origin&&['','index.html','recovery.html'].includes(u.pathname.startsWith(SCOPE.pathname)?u.pathname.slice(SCOPE.pathname.length):null)}catch{return false}
}
async function otherClients(source){
 const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 return all.filter(c=>c.id!==source.id&&isAppClient(c.url)).length;
}
async function status(source){
 const {state,control}=await transaction();
 const current=control?.current||null,previous=control?.previous||null,candidate=control?.candidate||null;
 const [ready,previousReady,candidateReady]=await Promise.all([complete(current),complete(previous),complete(candidate)]);
 return {protocol:PROTOCOL,current,previous,candidate,ready,previousReady,candidateReady,locked:locked(state),compatible:compatible(state,current),previousCompatible:compatible(state,previous),candidateCompatible:compatible(state,candidate),snoozeVersion:control?.snoozeVersion||null,snoozeUntil:control?.snoozeUntil||0,skipped:control?.skipped||null,others:source?await otherClients(source):0};
}
async function checkUpdates(){
 const {control,state}=await transaction();
 if(!control?.current)throw fail('notready','Programmversion ist noch nicht bereit.');
 if(locked(state))throw fail('locked','Während einer begonnenen Veranstaltung wird nicht nach Updates gesucht.');
 if(switching)throw fail('busy','Versionswechsel läuft.');
 let r;
 try{r=await readManifest()}catch(e){if(e.code==='network')return {result:'offline'};throw e}
 if(cmp(r.version,control.current.version)<=0)return {result:'current'};
 if(r.schema!==SCHEMA||!compatible(state,r))throw fail('schema','Eine Datenformatänderung benötigt eine dafür vorbereitete Migration und eine geprüfte Sicherung. Dieses Update kann noch nicht installiert werden.');
 if(control.candidate&&cmp(r.version,control.candidate.version)<0)return{result:'candidate'};
 await fetchRelease(r);
 await transaction((s,c)=>{
  if(!c?.current||!sameRelease(c.current,control.current))throw fail('stale','Programmversion wurde zwischenzeitlich geändert.');
  if(locked(s))throw fail('locked','Veranstaltung begonnen. Update wird zurückgestellt.');
  if(c.candidate&&cmp(r.version,c.candidate.version)<0)return {write:false,control:c};
  const next={...c,candidate:r};
  if(c.snoozeVersion!==r.version){next.snoozeVersion=null;next.snoozeUntil=0}
  return {write:true,control:next};
 });
 await cleanReleases();return {result:'candidate'};
}
async function search(){
 if(!checking){checking=checkUpdates().finally(()=>{checking=null})}
 return checking;
}
async function snooze(version){
 await transaction((s,c)=>{
  if(locked(s))throw fail('locked','Während einer Veranstaltung gesperrt.');
  if(!c?.candidate||c.candidate.version!==version)throw fail('stale','Update hat sich geändert.');
  return {write:true,control:{...c,snoozeVersion:version,snoozeUntil:Date.now()+86400000}};
 });
}
async function switchRelease(mode,version,expected,source){
 if(switching||checking)throw fail('busy','Ein anderer Update-Vorgang läuft. Bitte erneut versuchen.');
 switching=true;
 try{
  if(await otherClients(source))throw fail('windows','Bitte schließe die anderen Verkaufszähler-Fenster.');
  const {state,control}=await transaction();
  if(!control?.current||control.current.version!==expected)throw fail('stale','Die Programmversion hat sich geändert. Bitte neu laden.');
  if(locked(state))throw fail('locked','Schließe zuerst die gesamte begonnene Veranstaltung ab.');
  const target=mode==='rollback'?control.previous:control.candidate;
  if(!target||target.version!==version)throw fail('stale','Die gewünschte Version ist nicht verfügbar.');
  if(!compatible(state,target))throw fail('schema','Datenformat nicht kompatibel. Ein Versionswechsel ist gesperrt.');
  if(!await complete(target,true))throw fail('download','Programmdateien fehlen oder sind beschädigt. Bitte erneut prüfen.');
  if(await otherClients(source))throw fail('windows','Bitte schließe die anderen Verkaufszähler-Fenster.');
  // Check state/target again atomically with the pointer write.
  await transaction((s,c)=>{
   const nextTarget=mode==='rollback'?c?.previous:c?.candidate;
   if(!sameRelease(c?.current,control.current)||!sameRelease(nextTarget,target))throw fail('stale','Versionsstand hat sich geändert.');
   if(locked(s))throw fail('locked','Eine Veranstaltung wurde begonnen. Update gesperrt.');
   if(!compatible(s,target))throw fail('schema','Datenformat nicht kompatibel.');
   const next=mode==='rollback'?{...c,current:target,previous:null,candidate:c.current,skipped:c.current.version,snoozeVersion:null,snoozeUntil:0}:{...c,current:target,previous:c.current,candidate:null,skipped:c.skipped===target.version?null:c.skipped,snoozeVersion:null,snoozeUntil:0};
   return {write:true,control:next};
  });
  // Only after pointer commit; cleanup errors are not an unsuccessful switch.
  try{await cleanReleases()}catch{}
  try{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of windows)if(isAppClient(client.url)&&client.id!==source.id)try{client.postMessage({type:'PROGRAM_VERSION_CHANGED',version:target.version})}catch{}}catch{}
  return {version:target.version};
 }finally{switching=false}
}
function offlineResponse(message,statusCode=503){
 return new Response(message,{status:statusCode,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
}
async function stableResponse(path){
 const r=await(await caches.open(STABLE)).match(href(path));
 return r||offlineResponse('Wiederherstellungsdateien fehlen. Bitte den Verkaufszähler online öffnen.');
}
async function appResponse(){
 const {control}=await transaction();const release=control?.current;
 if(release&&await complete(release)){
  const r=await(await caches.open(cacheName(release.version))).match(assetKey(release.version,'index.html'));if(r)return r;
 }
 // Do not fetch an unapproved network app. Provide independent recovery entry point.
 return new Response('<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Verkaufszähler</title><body><h1>Programmdateien fehlen</h1><p>Die gespeicherten Geschäftsdaten wurden nicht verändert.</p><p><a href="'+href('recovery.html')+'">Wiederherstellungsseite öffnen</a></p></body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
self.addEventListener('fetch',event=>{
 if(!validScope()||event.request.method!=='GET'||!inScope(event.request.url))return;
 const u=new URL(event.request.url),rel=u.pathname.slice(SCOPE.pathname.length);
 if(event.request.mode==='navigate'&&(rel===''||rel==='index.html')){
  event.respondWith(appResponse().catch(()=>offlineResponse('Lokaler Programmstand nicht verfügbar. Öffne recovery.html.')));return;
 }
 if(STABLE_FILES.includes(rel)&&rel!=='index.html'){event.respondWith(stableResponse(rel));return}
 const match=rel.match(/^__managed\/([^/]+)\/(pwa\.js)$/);
 if(match){event.respondWith((async()=>{
  const {control}=await transaction(),r=[control?.current,control?.previous].find(x=>x?.version===match[1]);
  if(!r)return offlineResponse('Programmversion nicht freigegeben.',409);
  return await(await caches.open(cacheName(r.version))).match(assetKey(r.version,match[2]))||offlineResponse('Programmdatei fehlt.');
 })());return}
 // Do not let a managed browser navigate directly to an unapproved versioned app.
 if(rel.startsWith('releases/')&&event.request.mode==='navigate'){event.respondWith(Response.redirect(href(''),302));return}
});
self.addEventListener('message',event=>{
 if(!validScope()||!event.source?.id||!isAppClient(event.source.url)||!event.ports?.[0])return;
 const d=event.data||{},port=event.ports[0];
 event.waitUntil((async()=>{try{
  let result;
  if(d.type==='GET_STATUS')result=await status(event.source);
  else if(d.type==='CHECK_UPDATES'){const r=await search();result={...await status(event.source),...r}}
  else if(d.type==='SNOOZE'){await snooze(d.version);result=await status(event.source)}
  else if(d.type==='INSTALL'||d.type==='ROLLBACK')result=await switchRelease(d.type==='ROLLBACK'?'rollback':'install',d.version,d.expected,event.source);
  else if(d.type==='RECOVERY_BACKUP'){const {state}=await transaction();if(!state)throw fail('storage','Keine gespeicherten Geschäftsdaten vorhanden.');result={state}}
  else throw fail('message','Unbekannter Vorgang.');
  port.postMessage({ok:true,result});
 }catch(e){port.postMessage({ok:false,code:e.code||'error',message:e.message||'Vorgang fehlgeschlagen.'})}})());
});
