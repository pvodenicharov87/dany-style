/* Dany Style: Google -> website. No access tokens are persisted. */
(()=>{'use strict';
 const host=window.danyGoogleCalendar;if(!host)return;
 const $=id=>document.getElementById(id);let state={},accessToken='',expiresAt=0,tokenClient=null,loading=false,busy=false,pendingSync=false,initialized=false;
 const status=text=>{$('googleStatus').textContent=text};
 function controls(){const ready=!!tokenClient;$('googleConnect').disabled=busy||!ready;$('googleSync').disabled=busy||!ready;$('googleCalendar').disabled=busy;$('googleDisconnect').disabled=busy||!state.calendar_id;}
 function rememberState(data){state=data;$('googleLastSync').textContent=data.last_sync?'Последна синхронизация: '+new Date(data.last_sync).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'})+' · '+data.calendar_name+' · до '+data.range_to.split('-').reverse().join('.'):'Все още няма внесени събития.';}
 async function setup(){
  if(loading||initialized)return;loading=true;
  try{
   const data=await host.api('/api/admin/google/status');
   if(data.version!==1){status('За Google Calendar трябва да се публикува новият Worker код.');return;}
   rememberState(data);$('googleDisconnect').disabled=!data.calendar_id;
   if(!data.clientId){status('Нужно е еднократно свързване: добавете GOOGLE_CALENDAR_CLIENT_ID в Cloudflare.');return;}
   status('Зареждане на свързването с Google…');
   const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.referrerPolicy='no-referrer';
   await new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=()=>reject(Error('Google не се зареди. Проверете връзката или блокирането на изскачащи прозорци.'));document.head.append(script)});
   tokenClient=google.accounts.oauth2.initTokenClient({client_id:data.clientId,scope:'https://www.googleapis.com/auth/calendar.readonly',callback:authorized,error_callback:()=>{busy=false;pendingSync=false;status('Прозорецът на Google е затворен или блокиран. Опитайте отново.');controls();}});
   initialized=true;status('Четене от Google Calendar. Часовете в сайта се обновяват само при „Синхронизирай“.');
  }catch(e){status(e.message)}finally{loading=false;controls()}
 }
 async function authorized(response){
  try{
   if(response.error||!response.access_token)throw Error('Не е дадено разрешение за Google Calendar. Опитайте отново.');
   if(!google.accounts.oauth2.hasGrantedAllScopes(response,'https://www.googleapis.com/auth/calendar.readonly'))throw Error('Разрешете четене на Google Calendar, за да внесем часовете.');
   accessToken=response.access_token;expiresAt=Date.now()+Number(response.expires_in||300)*1000-30000;
   status('Зареждане на календарите…');const result=await host.api('/api/admin/google/calendars','POST',{accessToken});
   const select=$('googleCalendar'),previous=select.value||state.calendar_id;select.replaceChildren();select.add(new Option('Изберете календар',''));
   for(const c of result.items)select.add(new Option(c.name+(c.primary?' (основен)':''),c.id));
   if(result.items.some(c=>c.id===previous))select.value=previous;
   else if(result.items.length===1)select.value=result.items[0].id;
   $('googleCalendarLabel').hidden=false;status('Свързан Google акаунт. Изберете календар и натиснете „Синхронизирай“.');
   if(pendingSync&&select.value){pendingSync=false;await synchronize();}
  }catch(e){accessToken='';status(e.message)}finally{busy=false;pendingSync=false;controls()}
 }
 function connect(sync=false){pendingSync=sync;busy=true;controls();try{tokenClient.requestAccessToken({prompt:sync?'':'select_account'});}catch(e){busy=false;pendingSync=false;status(e.message);controls();}}
 async function synchronize(){
  const calendarId=$('googleCalendar').value;
  if(!calendarId){status('Изберете Google календар.');return;}
  if(state.calendar_id&&state.calendar_id!==calendarId&&!confirm('Избрали сте друг календар. Внесените Google часове ще бъдат заменени. Резервациите от сайта остават. Продължаваме ли?'))return;
  busy=true;controls();status('Синхронизация… Изчакайте да приключи.');
  try{
   const result=await host.api('/api/admin/google/sync','POST',{accessToken,calendarId});
   rememberState({calendar_id:calendarId,calendar_name:result.calendarName,last_sync:result.last_sync,range_to:result.to});
   status('Синхронизирани събития: '+result.events+'. Период: '+result.from.split('-').reverse().join('.')+' – '+result.to.split('-').reverse().join('.')+'.'+(result.conflicts?' Внимание: '+result.conflicts+' резервации от сайта се застъпват с Google. Проверете календара; резервациите са запазени.':''));
   await host.refresh();
  }catch(e){status(e.message)}finally{busy=false;controls()}
 }
 $('googleConnect').onclick=()=>connect(false);
 $('googleSync').onclick=()=>{if(!accessToken||Date.now()>=expiresAt){connect(true);return;}synchronize();};
 $('googleDisconnect').onclick=async()=>{
  if(!confirm('Да премахнем внесените Google часове от сайта? Резервациите от сайта и събитията в Google остават.'))return;
  busy=true;controls();try{await host.api('/api/admin/google/disconnect','POST',{});accessToken='';expiresAt=0;$('googleCalendar').replaceChildren();$('googleCalendarLabel').hidden=true;rememberState({});status('Внесените Google часове са премахнати.');await host.refresh();}catch(e){status(e.message)}finally{busy=false;controls()}
 };
 host.onShow=setup;if($('dany-admin-content').style.display==='block')setup();
})();
