// Cloudflare Cron Trigger: */15 * * * *. Runs without an open admin page.
async function runGoogleAutoSync(env){
 if(!env.DB)return {ok:false,skipped:true};
 try{
  await ensureScheduleSchema(env.DB);
  const state=await env.DB.prepare('SELECT refresh_token,calendar_id,connection_version,generation FROM dany_google_state WHERE id=1').first();
  if(!state)return {ok:false,skipped:true};
  const attemptedAt=Date.now();
  const missing=!state.refresh_token?'Свържете Google акаунта, за да включите автоматичното обновяване.':!state.calendar_id?'Изберете календар и натиснете „Синхронизирай“ веднъж.':null;
  if(missing){await env.DB.prepare('UPDATE dany_google_state SET auto_last_attempt=?,auto_error=? WHERE id=1 AND connection_version=?').bind(attemptedAt,missing,state.connection_version).run();return {ok:false,skipped:true};}
  await env.DB.prepare('UPDATE dany_google_state SET auto_last_attempt=? WHERE id=1 AND connection_version=? AND calendar_id=?').bind(attemptedAt,state.connection_version,state.calendar_id).run();
  const request=new Request('https://dany-style.danystyle.workers.dev/api/admin/google/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({calendarId:state.calendar_id,expectedGeneration:state.generation})});
  const response=await googleRoutes(request,env,'/api/admin/google/sync','POST');
  const data=await response.json();
  // Match the connection/calendar so a late result cannot mark a replacement account current.
  if(response.ok){await env.DB.prepare('UPDATE dany_google_state SET auto_last_success=?,auto_error=NULL WHERE id=1 AND connection_version=? AND calendar_id=?').bind(Date.now(),state.connection_version,state.calendar_id).run();return {ok:true,events:data.events};}
  const message=typeof data.error==='string'?data.error:'Автоматичното обновяване не завърши.';
  await env.DB.prepare('UPDATE dany_google_state SET auto_error=? WHERE id=1 AND connection_version=? AND calendar_id=?').bind(message.slice(0,500),state.connection_version,state.calendar_id).run();
  console.error('DanyStyle Google auto sync failed',response.status);
  return {ok:false,status:response.status};
 }catch{
  console.error('DanyStyle Google auto sync processing failed');
  // Do not leak provider responses or credentials into cron logs.
  return {ok:false,status:500};
 }
}
