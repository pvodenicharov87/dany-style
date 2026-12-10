/* Dany Style Google connection v2. OAuth credentials stay on the Worker. */
(()=>{'use strict';
 const host=window.danyGoogleCalendar;if(!host)return;
 const $=id=>document.getElementById(id);let state={},busy=false,loading=false,popup=null,watch=null;
 const status=text=>{$('googleStatus').textContent=text};
 function controls(){const ready=state.version===2;$('googleConnect').disabled=busy||!ready||!state.persistentConfigured;$('googleSync').disabled=busy||!ready||!state.connected;$('googleCalendar').disabled=busy;$('googleDisconnect').disabled=busy||!state.last_sync;$('googleLogout').disabled=busy||!state.connected;$('googleConnect').textContent=state.connected?'Смени Google акаунта':'Свържи Google календар';}
 function rememberState(data){state=data;$('googleAccount').textContent=data.connected?'Свързан акаунт: '+data.accountEmail+' · остава свързан до „Изход от Google“.':'Няма запомнен Google акаунт.';$('googleLastSync').textContent=data.last_sync?'Последна синхронизация: '+new Date(data.last_sync).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'})+' · '+data.calendar_name+' · до '+data.range_to.split('-').reverse().join('.'):'Все още няма внесени събития.';const time=x=>new Date(x).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'});$('googleAutoSync').textContent=!data.connected?'Автоматично обновяване: свържете Google акаунта.':data.autoSyncVersion!==1?'За автоматично обновяване обновете Worker-а.':data.auto_error?'Автоматично обновяване: '+data.auto_error+(data.auto_last_success?' Последен успех: '+time(data.auto_last_success)+'.':''):data.auto_last_success?(Date.now()-data.auto_last_success>35*60000?'Внимание: автоматичното обновяване закъснява. ':'')+'Последно автоматично обновяване: '+time(data.auto_last_success)+'. Планов интервал: 15 минути.':data.auto_last_attempt?(Date.now()-data.auto_last_attempt>10*60000?'Не е отчетено завършено автоматично обновяване. Проверете Cron Events в Cloudflare.':'Първото автоматично обновяване се обработва.'):'Автоматично обновяване: очаква първото изпълнение. Активирайте Cron Trigger през 15 минути в Cloudflare.';}
 async function calendars(){const data=await host.api('/api/admin/google/calendars','POST',{}),select=$('googleCalendar'),previous=select.value||state.calendar_id;select.replaceChildren();select.add(new Option('Изберете календар',''));for(const c of data.items)select.add(new Option(c.name+(c.primary?' (основен)':''),c.id));if(data.items.some(c=>c.id===previous))select.value=previous;else if(data.items.length===1)select.value=data.items[0].id;$('googleCalendarLabel').hidden=false;}
 async function setup(force=false){if(loading||busy&&!force)return;loading=true;
  try{const data=await host.api('/api/admin/google/status');rememberState(data);
   if(data.version!==2){status('За запомнената Google връзка и отмяната публикувайте новия Worker v2.');return;}
   if(!data.persistentConfigured){status('За запомнена връзка добавете GOOGLE_CALENDAR_CLIENT_SECRET в Cloudflare и redirect URI в Google Cloud. Внесените часове остават.');return;}
   if(data.connected){await calendars();status('Google акаунтът е запомнен. Натиснете „Синхронизирай“, за да обновите часовете.');}else status('Свържете Google календар веднъж. След това акаунтът остава запомнен.');
  }catch(e){status(e.message)}finally{loading=false;controls()}
 }
 $('googleConnect').onclick=async()=>{
  // Open synchronously so mobile browsers do not block the authorization window.
  popup=window.open('about:blank','dany-google-oauth','popup,width=520,height=720');
  if(!popup){status('Разрешете изскачащия прозорец за Google и опитайте отново.');return;}
  busy=true;controls();status('Отваряне на Google…');
  try{const data=await host.api('/api/admin/google/connect','POST',{});popup.location.href=data.url;clearInterval(watch);watch=setInterval(async()=>{if(popup?.closed){clearInterval(watch);watch=null;popup=null;busy=false;await setup(true);}},1000);}
  catch(e){popup.close();popup=null;busy=false;status(e.message);controls();}
 };
 window.addEventListener('message',async event=>{if(event.origin!=='https://dany-style.danystyle.workers.dev'||event.source!==popup||event.data?.type!=='dany-google-connected')return;clearInterval(watch);watch=null;popup=null;busy=false;if(event.data.ok)await setup(true);else{status(event.data.message||'Google свързването не завърши. Проверете разрешенията и опитайте отново.');controls();}});
 $('googleSync').onclick=async()=>{
  const calendarId=$('googleCalendar').value;if(!calendarId){status('Изберете Google календар.');return;}
  if(state.calendar_id&&state.calendar_id!==calendarId&&!confirm('Внесените Google часове ще бъдат заменени с избрания календар. Резервациите от сайта остават. Продължаваме ли?'))return;
  busy=true;controls();status('Синхронизация…');
  try{const r=await host.api('/api/admin/google/sync','POST',{calendarId});rememberState({...state,calendar_id:calendarId,calendar_name:r.calendarName,last_sync:r.last_sync,range_to:r.to});status('Синхронизирани събития: '+r.events+'.'+(r.conflicts?' Внимание: '+r.conflicts+' резервации се застъпват с Google. Проверете календара.':''));await host.refresh();}catch(e){status(e.message)}finally{busy=false;controls();}
 };
 $('googleLogout').onclick=async()=>{if(!confirm('Да разкачим Google акаунта? Внесените часове остават в сайта.'))return;busy=true;controls();try{await host.api('/api/admin/google/logout','POST',{});$('googleCalendar').replaceChildren();$('googleCalendarLabel').hidden=true;busy=false;await setup(true);status('Google акаунтът е разкачен. Внесените часове са запазени.');}catch(e){status(e.message)}finally{busy=false;controls();}};
 $('googleDisconnect').onclick=async()=>{if(!confirm('Да премахнем всички внесени Google часове от сайта? Резервациите от сайта и събитията в Google остават.'))return;busy=true;controls();try{await host.api('/api/admin/google/disconnect','POST',{});busy=false;await setup(true);await host.refresh();status('Внесените Google часове са премахнати.');}catch(e){status(e.message)}finally{busy=false;controls();}};
 setInterval(()=>{if(!document.hidden&&!busy&&!loading&&$('dany-admin-content').style.display==='block')host.api('/api/admin/google/status').then(rememberState).catch(()=>{});},60000);
 host.onShow=()=>setup();if($('dany-admin-content').style.display==='block')setup();
})();
