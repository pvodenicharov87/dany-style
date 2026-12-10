// Day closures are independent of client bookings and imported appointments.
async function dayBlockRows(db,from,to){
 const result=await db.prepare('SELECT date FROM dany_closed_days WHERE date BETWEEN ? AND ?').bind(from,to).all();
 return result.results.map(x=>({date:x.date,time:'00:00',duration_minutes:1440,kind:'day_block'}));
}
async function closeAdminDay(db,date){
 await db.batch([
  // Already accepted appointments remain accepted when the admin closes their day.
  db.prepare("INSERT OR IGNORE INTO dany_google_approved(calendar_id,event_id) SELECT COALESCE(calendar_id,(SELECT calendar_id FROM dany_google_state WHERE id=1)),event_id FROM dany_google_busy WHERE date=? AND entry_type='reservation' AND review_state='accepted'").bind(date),
  db.prepare('INSERT OR IGNORE INTO dany_closed_days(date,created_at) VALUES(?,?)').bind(date,Date.now()),
  db.prepare('UPDATE dany_google_state SET generation=generation+1 WHERE id=1')
 ]);
}
async function releaseAdminDay(db,date){
 await db.batch([
  db.prepare('DELETE FROM dany_closed_days WHERE date=?').bind(date),
  db.prepare("DELETE FROM slots WHERE date=? AND kind='blocked'").bind(date),
  db.prepare("INSERT OR IGNORE INTO dany_google_released_days(calendar_id,event_id,date) SELECT COALESCE(calendar_id,(SELECT calendar_id FROM dany_google_state WHERE id=1)),event_id,date FROM dany_google_busy WHERE date=? AND entry_type='block'").bind(date),
  db.prepare("DELETE FROM dany_google_busy WHERE date=? AND entry_type='block'").bind(date),
  db.prepare('UPDATE dany_google_state SET generation=generation+1 WHERE id=1')
 ]);
}
async function reviewGoogleBooking(env,b){
 if(!['approve','reject'].includes(b.action)||typeof b.eventId!=='string'||typeof b.calendarId!=='string'||b.eventId.length>1024||b.calendarId.length>1024)return err('Невалидно решение.');
 const row=await env.DB.prepare("SELECT event_id FROM dany_google_busy WHERE event_id=? AND calendar_id=? AND review_state='pending' LIMIT 1").bind(b.eventId,b.calendarId).first();
 if(!row)return err('Резервацията вече е обработена или не съществува.',409);
 if(b.action==='approve'){
  const result=await env.DB.batch([
   env.DB.prepare("INSERT OR IGNORE INTO dany_google_approved(calendar_id,event_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM dany_google_busy WHERE calendar_id=? AND event_id=? AND review_state='pending')").bind(b.calendarId,b.eventId,b.calendarId,b.eventId),
   env.DB.prepare("UPDATE dany_google_busy SET review_state='accepted' WHERE calendar_id=? AND event_id=? AND review_state='pending'").bind(b.calendarId,b.eventId),
   env.DB.prepare('UPDATE dany_google_state SET generation=generation+1 WHERE id=1')
  ]);
  if(!result[1].meta.changes)return err('Резервацията вече е обработена.',409);
 }else{
  const result=await env.DB.batch([
   env.DB.prepare("INSERT OR IGNORE INTO dany_google_excluded(calendar_id,event_id,cancelled_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM dany_google_busy WHERE calendar_id=? AND event_id=? AND review_state='pending')").bind(b.calendarId,b.eventId,Date.now(),b.calendarId,b.eventId),
   env.DB.prepare('DELETE FROM dany_google_busy WHERE calendar_id=? AND event_id=? AND EXISTS(SELECT 1 FROM dany_google_excluded WHERE calendar_id=? AND event_id=?)').bind(b.calendarId,b.eventId,b.calendarId,b.eventId),
   env.DB.prepare('UPDATE dany_google_state SET generation=generation+1 WHERE id=1')
  ]);
  if(!result[0].meta.changes)return err('Резервацията вече е обработена.',409);
 }
 return json({ok:true,action:b.action,notificationsSent:false});
}
