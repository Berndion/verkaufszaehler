'use strict';
(()=>{
 const status=document.getElementById('bootStatus'),retry=document.getElementById('bootRetry');
 const scope=new URL('./',location.href);
 if(!(['127.0.0.1','localhost','[::1]'].includes(scope.hostname)||scope.protocol==='https:'&&scope.hostname.endsWith('.github.io')&&scope.pathname==='/verkaufszaehler/')){status.textContent='Bitte die vorgesehene Adresse des Verkaufszählers verwenden.';retry.hidden=true;return;}
 status.textContent='Die lokal freigegebene Programmversion wird vorbereitet.';document.getElementById('bootRecovery').hidden=false;
 let navigating=false,inquiry=false;
 function error(message){status.textContent=message;retry.hidden=false}
 function query(controller){return new Promise(resolve=>{
  const c=new MessageChannel(),timer=setTimeout(()=>{c.port1.close();resolve(null)},3500);
  c.port1.onmessage=e=>{clearTimeout(timer);c.port1.close();resolve(e.data)};
  try{controller.postMessage({type:'GET_STATUS'},[c.port2])}catch{clearTimeout(timer);c.port1.close();resolve(null)}
 })}
 async function check(){
  const controller=navigator.serviceWorker.controller;
  if(inquiry||navigating||!controller||controller.scriptURL!==new URL('sw.js',scope).href)return;
  inquiry=true;const res=await query(controller);inquiry=false;if(controller!==navigator.serviceWorker.controller){check();return}
  if(res?.ok&&res.result?.protocol===1&&res.result.ready){navigating=true;location.replace(scope.href)}
  else if(res?.ok&&res.result?.protocol===1)error('Die lokal freigegebene Version ist nicht vollständig. Bitte die Wiederherstellungsseite öffnen.');
  else error('Der bisherige Service Worker wird noch verwendet. Schließe alle lokalen Verkaufszähler-Fenster und öffne die App erneut.');
 }
 if(!window.isSecureContext||!('serviceWorker' in navigator)){error('Bitte den Verkaufszähler über HTTPS oder den lokalen Webserver öffnen.');return}
 navigator.serviceWorker.addEventListener('controllerchange',check);
 navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
  const watch=w=>w?.addEventListener('statechange',()=>{if(w.state==='activated')check();if(w.state==='redundant'&&!navigator.serviceWorker.controller)error('Programmdateien konnten nicht vollständig heruntergeladen werden.')});
  watch(reg.installing);reg.addEventListener('updatefound',()=>watch(reg.installing));navigator.serviceWorker.ready.then(check);check();
  if(reg.waiting)error('Eine neue Startumgebung wartet. Schließe alle Verkaufszähler-Fenster und öffne die App erneut.');
 }).catch(()=>error('Startumgebung konnte nicht eingerichtet werden. Bitte online erneut versuchen.'));
 setTimeout(()=>{if(!navigating)error('Programm noch nicht bereit. Prüfe die Verbindung oder schließe andere Verkaufszähler-Fenster und versuche es erneut.')},20000);
})();
