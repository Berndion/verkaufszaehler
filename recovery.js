'use strict';
(()=>{
 const el=id=>document.getElementById(id);let snapshot=null,busy=false;
 const controller=()=>{const w=navigator.serviceWorker?.controller;return w?.scriptURL===new URL('./sw.js',location.href).href?w:null};
 function cmd(type,args={}){return new Promise((resolve,reject)=>{
  const w=controller();if(!w)return reject(Error('Lokale Wiederherstellung ist noch nicht verfügbar.'));
  const c=new MessageChannel(),timer=setTimeout(()=>{c.port1.close();reject(Error('Keine Antwort der Startumgebung.'))},20000);
  c.port1.onmessage=e=>{clearTimeout(timer);c.port1.close();const r=e.data;r?.ok?resolve(r.result):reject(Error(r?.message||'Vorgang fehlgeschlagen.'))};
  try{w.postMessage({type,...args},[c.port2])}catch(e){clearTimeout(timer);c.port1.close();reject(e)}
 })}
 function render(s){
  snapshot=s;el('current').textContent=s.current?'V'+s.current.version:'Nicht verfügbar';el('previous').textContent=s.previous?'V'+s.previous.version:'Nicht verfügbar';
  el('compatibility').textContent=!s.previous?'Keine Rückfallversion':!s.previousReady?'Programmdateien fehlen':s.previousCompatible?'Kompatibel':'Nicht kompatibel';
  el('rollback').disabled=busy||!s.previousReady||!s.previousCompatible||s.locked||s.others>0;
  el('message').textContent=s.locked?'Eine begonnene Veranstaltung sperrt die Wiederherstellung.':s.others?'Schließe alle anderen Verkaufszähler-Fenster und prüfe erneut.':!s.previous?'Noch keine vorherige verwaltete Version vorhanden.':!s.previousReady?'Die Dateien der Rückfallversion fehlen.':!s.previousCompatible?'Die Datenstruktur ist nicht kompatibel.':'Die Rückfallversion ist lokal verfügbar.';
 }
 async function refresh(){try{render(await cmd('GET_STATUS'))}catch(e){snapshot=null;el('rollback').disabled=true;el('message').textContent=e.message}}
 el('refresh').onclick=refresh;
 el('backup').onclick=async()=>{try{const {state}=await cmd('RECOVERY_BACKUP');const stamp=new Date().toISOString(),data=JSON.stringify({...state,lastBackup:stamp,backupPendingEvent:null},null,2),url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='verkaufszaehler-pwa-produktiv-wiederherstellung-'+stamp.replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);el('message').textContent='Download gestartet. Prüfe die gespeicherte Sicherung.'}catch(e){el('message').textContent=e.message}};
 el('rollback').onclick=async()=>{
  if(busy||!snapshot?.previous)return;
  const target=snapshot.previous.version,expected=snapshot.current.version;
  if(!confirm('Programmversion V'+target+' wiederherstellen? Geschäftsdaten werden nicht zurückgesetzt.'))return;
  busy=true;el('rollback').disabled=true;el('message').textContent='Programmversion wird geprüft …';
  try{const r=await cmd('ROLLBACK',{version:target,expected});location.replace(new URL('./',location.href).href+'?restored='+encodeURIComponent(r.version))}
  catch(e){busy=false;await refresh();el('message').textContent=e.message}
 };
 navigator.serviceWorker?.addEventListener('controllerchange',refresh);refresh();
})();
