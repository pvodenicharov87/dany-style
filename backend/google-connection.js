// Server-side offline OAuth. Refresh tokens and PKCE verifiers are AES-GCM encrypted.
const GOOGLE_REDIRECT_URI='https://dany-style.danystyle.workers.dev/api/google/callback';
const googleB64url=bytes=>b64(bytes).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
async function googleCrypt(env,value,decode=false){
 if(!env.SESSION_SECRET)throw googleFailure('Липсва ключ за защита на Google връзката.',503);
 const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('dany-google-oauth-v2:'+env.SESSION_SECRET));
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 if(!decode){const iv=crypto.getRandomValues(new Uint8Array(12));const bytes=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(value)));return b64(iv)+'.'+b64(bytes);}
 const [iv,data]=value.split('.');const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
 return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv)},key,bytes(data)));
}
async function googleTokenRequest(env,params){
 if(!env.GOOGLE_CALENDAR_CLIENT_ID||!env.GOOGLE_CALENDAR_CLIENT_SECRET)throw googleFailure('Добавете GOOGLE_CALENDAR_CLIENT_SECRET в Cloudflare, за да запомним Google връзката.',503);
 let r;try{r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CALENDAR_CLIENT_ID,client_secret:env.GOOGLE_CALENDAR_CLIENT_SECRET,...params}),signal:AbortSignal.timeout(20000)});}catch{throw googleFailure('Няма връзка с Google. Опитайте отново.',502)}
 const data=await r.json().catch(()=>({}));
 if(!r.ok||!data.access_token){if(data.error==='invalid_grant')throw Object.assign(googleFailure('Google разрешението е изтекло или отнето. Свържете Google календара отново.',400),{googleExpired:true});throw googleFailure('Google отказа свързването. Проверете Client secret и разрешения адрес за връщане.',400);}
 return data;
}
async function googleAccessToken(env,legacyToken){
 const c=await env.DB.prepare('SELECT refresh_token,connection_version FROM dany_google_state WHERE id=1').first();
 // Version 1 pages remain usable during a staged deployment, but never override a stored connection.
 if(!c?.refresh_token){if(typeof legacyToken==='string'&&legacyToken.length>=10&&legacyToken.length<=4096&&!/\s/.test(legacyToken))return legacyToken;throw googleFailure('Свържете Google календара, за да продължите.');}
 let refreshToken;try{refreshToken=await googleCrypt(env,c.refresh_token,true)}catch{throw googleFailure('Запазената Google връзка не може да се отвори. Свържете календара отново.');}
 let data;try{data=await googleTokenRequest(env,{grant_type:'refresh_token',refresh_token:refreshToken});}catch(e){if(e.googleExpired)await env.DB.prepare('UPDATE dany_google_state SET refresh_token=NULL,connection_version=connection_version+1,generation=generation+1 WHERE id=1 AND connection_version=?').bind(c.connection_version).run();throw e;}
 const current=await env.DB.prepare('SELECT connection_version FROM dany_google_state WHERE id=1').first();
 if(current.connection_version!==c.connection_version)throw googleFailure('Google връзката е променена. Опитайте отново.',409);
 if(data.refresh_token)await env.DB.prepare('UPDATE dany_google_state SET refresh_token=? WHERE id=1 AND connection_version=?').bind(await googleCrypt(env,data.refresh_token),c.connection_version).run();
 return data.access_token;
}
async function googleConnect(request,env){
 if(!env.GOOGLE_CALENDAR_CLIENT_ID||!env.GOOGLE_CALENDAR_CLIENT_SECRET)return err('Добавете GOOGLE_CALENDAR_CLIENT_SECRET в Cloudflare и разрешения redirect URI в Google Cloud.',503);
 const origin=request.headers.get('Origin')||'https://www.dany.style';
 if(!['https://www.dany.style','https://dany.style'].includes(origin))return err('Свържете календара от админ страницата на dany.style.',403);
 const connection=await env.DB.prepare('SELECT connection_version FROM dany_google_state WHERE id=1').first();
 const state=googleB64url(crypto.getRandomValues(new Uint8Array(32))),verifier=googleB64url(crypto.getRandomValues(new Uint8Array(32)));
 const challenge=googleB64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
 await env.DB.batch([env.DB.prepare('DELETE FROM dany_google_oauth'),env.DB.prepare('INSERT INTO dany_google_oauth(state,verifier,origin,expires,connection_version) VALUES(?,?,?,?,?)').bind(state,await googleCrypt(env,verifier),origin,Date.now()+600000,connection.connection_version)]);
 const params=new URLSearchParams({client_id:env.GOOGLE_CALENDAR_CLIENT_ID,redirect_uri:GOOGLE_REDIRECT_URI,response_type:'code',scope:'openid email https://www.googleapis.com/auth/calendar.readonly',access_type:'offline',prompt:'consent select_account',state,code_challenge:challenge,code_challenge_method:'S256'});
 return json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
}
function googleCallbackPage(origin,ok,message){
 const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const nonce=crypto.randomUUID();
 return new Response('<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Google Calendar — Dany Style</title><p>'+escape(message)+'</p><p><a href="'+escape(origin)+'/admin.html">Върни се в админ панела</a></p><script nonce="'+nonce+'">if(window.opener){window.opener.postMessage({type:"dany-google-connected",ok:'+JSON.stringify(ok)+',message:'+JSON.stringify(message)+'},'+JSON.stringify(origin)+');window.close();}</script></html>',{status:ok?200:400,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; base-uri 'none'; frame-ancestors 'none'"}});
}
async function googleCallback(request,env){
 await ensureScheduleSchema(env.DB);
 const url=new URL(request.url),state=url.searchParams.get('state');
 if(!state||state.length>100)return googleCallbackPage('https://www.dany.style',false,'Невалидна Google заявка. Започнете свързването от админ панела.');
 const pending=await env.DB.prepare('DELETE FROM dany_google_oauth WHERE state=? RETURNING verifier,origin,expires,connection_version').bind(state).first();
 if(!pending||pending.expires<Date.now())return googleCallbackPage('https://www.dany.style',false,'Свързването е изтекло. Опитайте отново от админ панела.');
 const origin=pending.origin;
 try{
  if(url.searchParams.get('error'))throw googleFailure('Достъпът не е разрешен. Върнете се и свържете календара отново.');
  const code=url.searchParams.get('code');if(!code||code.length>4096)throw googleFailure('Липсва Google код за свързване.');
  const data=await googleTokenRequest(env,{grant_type:'authorization_code',code,redirect_uri:GOOGLE_REDIRECT_URI,code_verifier:await googleCrypt(env,pending.verifier,true)});
  if(!String(data.scope||'').split(' ').includes('https://www.googleapis.com/auth/calendar.readonly'))throw googleFailure('Разрешете четене на Google Calendar.');
  if(!data.refresh_token)throw googleFailure('Google не върна разрешение за запомнена връзка. Опитайте свързването отново.');
  const r=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+data.access_token},signal:AbortSignal.timeout(15000)});
  const profile=r.ok?await r.json():{};if(!profile.email||!profile.email_verified)throw googleFailure('Не можем да потвърдим Google акаунта. Свържете отново.');
  const updated=await env.DB.prepare('UPDATE dany_google_state SET refresh_token=?,account_email=?,auto_last_attempt=NULL,auto_last_success=NULL,auto_error=NULL,connection_version=connection_version+1,generation=generation+1 WHERE id=1 AND connection_version=?').bind(await googleCrypt(env,data.refresh_token),safe(profile.email,250),pending.connection_version).run();
  if(!updated.meta.changes)throw googleFailure('Връзката е променена в друг прозорец. Свържете отново.');
  return googleCallbackPage(origin,true,'Google акаунтът е свързан и запомнен. Върнете се в админ панела и изберете календар.');
 }catch(e){return googleCallbackPage(origin,false,e.googleStatus?e.message:'Свързването не завърши. Опитайте отново от админ панела.');}
}
async function googleLogout(env){
 const connection=await env.DB.prepare('SELECT refresh_token FROM dany_google_state WHERE id=1').first();
 await env.DB.batch([env.DB.prepare('DELETE FROM dany_google_oauth'),env.DB.prepare('UPDATE dany_google_state SET refresh_token=NULL,account_email=NULL,auto_last_attempt=NULL,auto_last_success=NULL,auto_error=NULL,connection_version=connection_version+1,generation=generation+1 WHERE id=1')]);
 let revoked=false;
 if(connection?.refresh_token){try{const token=await googleCrypt(env,connection.refresh_token,true);const r=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token}),signal:AbortSignal.timeout(10000)});revoked=r.ok;}catch{}}
 return json({ok:true,revoked,importsPreserved:true});
}
async function cancelGoogleBooking(env,b){
 if(typeof b.eventId!=='string'||b.eventId.length>1024||typeof b.calendarId!=='string'||b.calendarId.length>1024)return null;
 const booking=await env.DB.prepare('SELECT * FROM dany_google_busy WHERE event_id=? AND COALESCE(calendar_id,(SELECT calendar_id FROM dany_google_state WHERE id=1))=? ORDER BY date,time LIMIT 1').bind(b.eventId,b.calendarId).first();
 if(!booking)return null;
 const result=await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO dany_google_excluded(calendar_id,event_id,cancelled_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM dany_google_busy WHERE event_id=? AND COALESCE(calendar_id,(SELECT calendar_id FROM dany_google_state WHERE id=1))=?)').bind(b.calendarId,b.eventId,Date.now(),b.eventId,b.calendarId),
  env.DB.prepare('DELETE FROM dany_google_busy WHERE event_id=? AND COALESCE(calendar_id,(SELECT calendar_id FROM dany_google_state WHERE id=1))=?').bind(b.eventId,b.calendarId),
  env.DB.prepare('UPDATE dany_google_state SET generation=generation+1 WHERE id=1')
 ]);
 if(!result[0].meta.changes)return null;
 const smsId=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(b.calendarId+'\n'+b.eventId))),x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);
 return {id:'g-'+smsId,date:booking.date,time:booking.time,name:booking.title,service:'Google Calendar',duration_minutes:booking.duration_minutes,email:'',phone:''};
}
