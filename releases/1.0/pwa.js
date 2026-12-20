'use strict';
(()=>{
 const RELEASE='1.0';
 const scope=new URL('./',location.href),ackKey='verkaufszaehler-pwa-produktiv-offline-confirmed:'+scope.pathname;
 const el=id=>document.getElementById(id);
 let info=null,busy=false,initialized=false,lastSavedLock=false,ack=false,downloadError='',switchingUI=false;
 try{ack=localStorage.getItem(ackKey)==='1'}catch{}
 const currentWorker=()=>navigator.serviceWorker?.controller;
 function cmd(type,args={},timeout=15000){return new Promise((resolve,reject)=>{
  const w=currentWorker();if(!w||w.scriptURL!==new URL('sw.js',scope).href)return reject(Object.assign(Error('Startumgebung nicht verfügbar.'),{code:'network'}));
  const ch=new MessageChannel(),timer=setTimeout(()=>{ch.port1.close();reject(Object.assign(Error('Keine Antwort der Startumgebung.'),{code:'timeout'}))},timeout);
  ch.port1.onmessage=e=>{clearTimeout(timer);ch.port1.close();const r=e.data;r?.ok?resolve(r.result):reject(Object.assign(Error(r?.message||'Vorgang fehlgeschlagen.'),{code:r?.code||'error'}))};
  try{w.postMessage({type,...args},[ch.port2])}catch(e){clearTimeout(timer);ch.port1.close();reject(e)}
 })}
 function localLocked(){return isArticleImportLocked()||!!state.activeDayId}
 function lockOf(s){return !!(s?.activeDayId||s?.events?.some(e=>e.status!=='closed'&&(e.started||e.days.some(d=>d.status!=='pending'))))}
 function blocked(s){return localLocked()||s?.locked===true}
 function setControlsBlocked(value){for(const node of document.querySelectorAll('body > section, body > nav, body > .top, body > #backupReminder, body > #offlineNotice, body > #updateNotice, body > #updateError'))node.inert=value;}
 function gate(message){
  setControlsBlocked(true);if(el('modal').open&&!writeInProgress&&!switchingUI)closeModal();
  initialized=false;el('managedGate').classList.remove('hidden');el('gateStatus').textContent=message;
  el('updateNotice').classList.add('hidden');el('updateError').classList.add('hidden');
 }
 function showVersion(s){return s&&s.protocol===1&&s.current?.version===RELEASE&&s.ready===true&&s.compatible===true}
 function fillChanges(box,release){
  box.replaceChildren();if(!release?.changes?.length){const p=document.createElement('p');p.className='muted tiny';p.textContent='Keine weiteren Änderungsinformationen.';box.append(p);return}
  const ul=document.createElement('ul');for(const line of release.changes){const li=document.createElement('li');li.textContent=line;ul.append(li)}box.append(ul);
  const p=document.createElement('p');p.className='muted tiny';p.textContent=release.schema===35?'Keine Änderung am Datenformat.':'Änderung des Datenformats erforderlich.';box.append(p);
 }
 function updateUI(){
  if(!initialized||!info){el('updateNotice').classList.add('hidden');return}
  const lock=blocked(info),setup=state.setupComplete===false,c=info.candidate;
  const has=!!(c&&info.candidateReady&&info.candidateCompatible),skip=has&&info.skipped===c.version,snoozed=has&&info.snoozeVersion===c.version&&info.snoozeUntil>Date.now();
  el('updateCheck').disabled=lock||busy||switchingUI;
  el('updateInstall').classList.toggle('hidden',lock||!has);el('updateInstall').disabled=busy||switchingUI||setup;
  el('updateInstall').textContent=skip?'Version erneut installieren':'Jetzt aktualisieren';
  el('updateAvailable').textContent=lock?'Updates erst nach Veranstaltungsabschluss.':has?'Verfügbar: V'+c.version+(skip?' · Übersprungen':snoozed?' · Verschoben':' · Bereit zur Installation'):'Keine vollständig heruntergeladene neue Version.';
  el('updateNotice').classList.toggle('hidden',lock||setup||!has||skip||snoozed||switchingUI);
  el('updateVersion').textContent=has?'V'+RELEASE+' → V'+c.version:'';
  el('updateAccept').disabled=busy||switchingUI;el('updateLater').disabled=busy||switchingUI;
  el('updateChangesDetails').classList.toggle('hidden',lock||!has);
  fillChanges(el('updateChanges'),has?c:null);fillChanges(el('updateAboutChanges'),has?c:null);
  el('updateError').classList.toggle('hidden',lock||setup||!downloadError);
  el('updateErrorText').textContent=downloadError;
  el('recoveryLink').setAttribute('aria-disabled',lock?'true':'false');
  el('offlineStatus').textContent=info.ready?'Offline bereit.':'Offline-Bereitschaft noch nicht bestätigt.';
  el('offlineNotice').classList.toggle('hidden',ack||!info.ready);
 }
 async function refresh(){
  try{
   const s=await cmd('GET_STATUS');
   if(!showVersion(s)){gate('Die freigegebene Programmversion stimmt nicht überein oder Programmdateien fehlen. Bitte neu laden oder die Wiederherstellungsseite öffnen.');return false}
   info=s;initialized=true;setControlsBlocked(false);el('managedGate').classList.add('hidden');updateUI();return true;
  }catch(e){if(initialized){if(!localLocked())el('updateSearchStatus').textContent='Update-Status derzeit nicht verfügbar. Die bisherige App bleibt nutzbar.';return false}gate('Die lokal freigegebene Version konnte nicht geprüft werden. '+e.message);return false}
 }
 async function search(manual=false){
  if(!initialized||busy||switchingUI||localLocked())return;
  busy=true;downloadError='';el('updateSearchStatus').textContent='Suche nach Updates …';updateUI();
  try{
   const s=await cmd('CHECK_UPDATES',{},120000);
   if(!showVersion(s)){gate('Die freigegebene Version hat sich geändert. Bitte neu laden.');return}
   info=s;
   el('updateSearchStatus').textContent=s.result==='offline'?(manual?'Keine Verbindung. Die App bleibt offline verfügbar.':''):s.result==='current'?'Du verwendest die aktuelle Version.':'Update-Suche abgeschlossen.';
  }catch(e){
   if(e.code==='locked')el('updateSearchStatus').textContent='';
   else if(e.code==='network'){el('updateSearchStatus').textContent=manual?'Keine Verbindung. Die App bleibt offline verfügbar.':''}
   else{el('updateSearchStatus').textContent=e.message;downloadError=e.message+' Die bisherige Version bleibt nutzbar.'}
  }finally{busy=false;updateUI()}
 }
 async function later(){
  if(!info?.candidate||localLocked()||busy)return;
  try{info=await cmd('SNOOZE',{version:info.candidate.version});updateUI()}catch(e){notify(e.message)}
 }
 async function unchangedDisk(){
  const actual=await readDB();
  if(!actual)return !hasExistingData(state);
  const normalized=normalizeState(structuredClone(actual));if(normalized.setupComplete!==false||hasExistingData(normalized))normalized.setupComplete=true;
  return dataFingerprint(normalized)===dataFingerprint();
 }
 async function openUpdate(){
  if(busy||switchingUI||localLocked())return;
  if(!await refresh())return;
  if(blocked(info)||!info.candidateReady||!info.candidateCompatible)return notify('Kein kompatibles, vollständig heruntergeladenes Update verfügbar.');
  if(info.others)return modal('Aktualisierung noch nicht möglich','<p>Der Verkaufszähler ist in einem weiteren Fenster geöffnet. Schließe die anderen Verkaufszähler-Fenster und prüfe erneut.</p>',openUpdate,'Erneut prüfen');
  const target=info.candidate.version;
  modal('Auf V'+target+' aktualisieren?', '<p>Deine Geschäftsdaten und Einstellungen bleiben erhalten. Das Datenformat wird nicht verändert.</p><div class="section-actions"><button type="button" class="secondary wide" id="updateBackup">Vorher Sicherung herunterladen</button></div><p class="muted tiny">Die Sicherung ist freiwillig. Bestätige anschließend ausdrücklich den Versionswechsel.</p>',()=>install(target),'Jetzt aktualisieren');
  el('updateBackup').onclick=()=>doBackup();
 }
 async function install(target){
  if(busy||switchingUI||writeInProgress||localLocked())return notify('Ein Vorgang oder eine Veranstaltung läuft. Bitte zuerst abschließen.');
  switchingUI=true;el('modalSave').disabled=true;el('modalCancel').disabled=true;updateUI();
  try{
   if(!await unchangedDisk())throw Error('Der lokale Datenstand hat sich geändert oder wurde noch nicht gespeichert. Bitte sichern, App neu laden und erneut prüfen.');
   const result=await cmd('INSTALL',{version:target,expected:RELEASE},30000);
   el('gateStatus').textContent='Programmversion V'+result.version+' wird gestartet …';el('managedGate').classList.remove('hidden');
   location.replace(scope.href+'?updated='+encodeURIComponent(result.version));
  }catch(e){switchingUI=false;el('modalSave').disabled=false;el('modalCancel').disabled=false;await refresh();notify(e.message);updateUI()}
 }
 function fireStateChanged(){
  // Rendering a sale immediately suppresses the update notice; actual update search waits for the save.
  if(initialized){if(localLocked()){el('updateNotice').classList.add('hidden');el('updateError').classList.add('hidden');el('updateCheck').disabled=true;el('updateInstall').classList.add('hidden');el('updateAvailable').textContent='Updates erst nach Veranstaltungsabschluss.';el('updateChangesDetails').classList.add('hidden')}
   else updateUI()}
 }
 window.vzUpdateStateChanged=fireStateChanged;
 window.vzUpdateSaved=snapshot=>{
  const before=lastSavedLock;lastSavedLock=lockOf(snapshot);
  if(!initialized)return;
  if(before&&!lastSavedLock&&!localLocked()){refresh().then(ok=>{if(ok)search(false)})}
  else if(!localLocked()&&info?.locked)refresh();
 };
 window.vzManagedWriteBlocked=()=>gate('Die freigegebene Version wurde geändert. Bitte neu laden.');
 el('offlineDismiss').onclick=()=>{ack=true;try{localStorage.setItem(ackKey,'1')}catch{};el('offlineNotice').classList.add('hidden')};
 el('updateCheck').onclick=()=>search(true);el('updateAccept').onclick=openUpdate;el('updateInstall').onclick=openUpdate;el('updateLater').onclick=later;
 el('updateErrorClose').onclick=()=>{downloadError='';updateUI()};el('updateRetry').onclick=()=>search(true);
 el('gateRetry').onclick=()=>location.replace(scope.href);
 el('recoveryLink').onclick=e=>{if(localLocked()){e.preventDefault();notify('Schließe zuerst die gesamte Veranstaltung ab.')}};
 setControlsBlocked(true);
 if(!window.isSecureContext||!('serviceWorker' in navigator)){gate('Bitte über die sichere Adresse des Verkaufszählers öffnen.');return}
 navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='PROGRAM_VERSION_CHANGED'&&e.data.version!==RELEASE)gate('Die Programmversion wurde in einem anderen Fenster gewechselt. Bitte neu laden.')});
 navigator.serviceWorker.addEventListener('controllerchange',()=>refresh());
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!switchingUI)refresh()});
 // Keep a postponed update hidden until 24h have actually passed, even if the app stays open.
 setInterval(()=>{if(initialized&&!busy&&!switchingUI)updateUI()},60000);
 Promise.resolve(appReady).then(async()=>{
  lastSavedLock=localLocked();
  if(!await refresh())return;
  const params=new URLSearchParams(location.search);
  if(params.get('updated')===RELEASE||params.get('restored')===RELEASE){el('updateSearchStatus').textContent='Programmversion V'+RELEASE+' erfolgreich gestartet.';history.replaceState(null,'',scope.href)}
  search(false);
 });
})();
