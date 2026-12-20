'use strict';
(()=>{
 const RELEASE='0.3';
 const status=document.getElementById('offlineStatus');
 const banner=document.getElementById('offlineNotice');
 const dismiss=document.getElementById('offlineDismiss');
 const scopeURL=new URL('./',location.href);
 const ackKey='verkaufszaehler-pwa-test-offline-confirmed:'+scopeURL.pathname;
 let ack=false,checkToken=0;
 try{ack=localStorage.getItem(ackKey)==='1'}catch{}
 const hide=()=>banner.classList.add('hidden');
 const needsReady=msg=>{status.textContent=msg;hide()};
 dismiss.addEventListener('click',()=>{
  ack=true;try{localStorage.setItem(ackKey,'1')}catch{}
  hide();
 });
 const messageReady=controller=>new Promise(resolve=>{
  const channel=new MessageChannel();
  const finish=value=>{clearTimeout(timer);channel.port1.close();resolve(value)};
  const timer=setTimeout(()=>finish(null),5000);
  channel.port1.onmessage=e=>finish(e.data);
  try{controller.postMessage({type:'CHECK_OFFLINE'},[channel.port2])}catch{finish(null)}
 });
 async function checkOffline(){
  const token=++checkToken;
  const controller=navigator.serviceWorker.controller;
  if(!controller||controller.scriptURL!==new URL('sw.js',scopeURL).href){
   needsReady('Offline-Funktion wird vorbereitet.');return;
  }
  let result;
  try{result=await messageReady(controller)}catch{result=null}
  // Ignore responses from a replaced controller or an out-of-date status check.
  if(token!==checkToken||navigator.serviceWorker.controller!==controller)return;
  if(result?.type==='OFFLINE_STATUS'&&result.version===RELEASE&&result.ready===true){
   status.textContent='Offline bereit.';
   banner.classList.toggle('hidden',ack);
  }else if(result?.version&&result.version!==RELEASE){
   needsReady('Offline-Version wird geprüft. Kein automatischer Neustart.');
  }else{
   needsReady('Offline-Bereitschaft noch nicht bestätigt. Bitte die Testversion online öffnen und erneut prüfen.');
  }
 }
 if(!window.isSecureContext||!('serviceWorker' in navigator)){
  needsReady('Offline-Funktion nicht verfügbar. Verwende den lokalen Testserver oder eine HTTPS-Adresse.');
  return;
 }
 navigator.serviceWorker.addEventListener('controllerchange',checkOffline);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkOffline()});
 function watch(worker){
  if(!worker)return;
  worker.addEventListener('statechange',()=>{
   if(worker.state==='activated')checkOffline();
   if(worker.state==='redundant'&&!navigator.serviceWorker.controller)
    needsReady('Offline-Dateien konnten nicht gespeichert werden. Prüfe die Internetverbindung und lade die Seite erneut.');
  });
 }
 navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(registration=>{
  watch(registration.installing);
  registration.addEventListener('updatefound',()=>watch(registration.installing));
  if(registration.active)checkOffline();
  navigator.serviceWorker.ready.then(checkOffline);
 }).catch(()=>{
  if(navigator.serviceWorker.controller)checkOffline();
  else needsReady('Offline-Funktion konnte nicht eingerichtet werden. Bitte die Testversion online neu öffnen.');
 });
})();
