// Bundled into worker.js for direct Cloudflare dashboard deployment.
// Tokens are used only for the current request; never stored in D1 or logged.
const GOOGLE_CALENDAR_VERSION = 1;
async function ensureGoogleSchema(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_google_busy (event_id TEXT NOT NULL,date TEXT NOT NULL,time TEXT NOT NULL,duration_minutes INTEGER NOT NULL,title TEXT NOT NULL,PRIMARY KEY(event_id,date))').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS dany_google_busy_date ON dany_google_busy(date)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_google_state (id INTEGER PRIMARY KEY CHECK(id=1),generation INTEGER NOT NULL DEFAULT 0,calendar_id TEXT,calendar_name TEXT,last_sync INTEGER,range_from TEXT,range_to TEXT)').run();
  await db.prepare('INSERT OR IGNORE INTO dany_google_state(id,generation) VALUES(1,0)').run();
}
function googleFailure(message,status=400) {return Object.assign(new Error(message),{googleStatus:status});}
async function googleGet(path,accessToken) {
  let response;
  try {response=await fetch('https://www.googleapis.com/calendar/v3/'+path,{headers:{Authorization:'Bearer '+accessToken},signal:AbortSignal.timeout(20000)});}
  catch {throw googleFailure('Няма връзка с Google Calendar. Старите внесени часове са запазени.',502);}
  if(!response.ok) {
    if(response.status===401)throw googleFailure('Разрешението за Google е изтекло. Натиснете „Свържи Google календар“ отново.',400);
    if(response.status===403)throw googleFailure('Google отказа достъп. Разрешете четене на календара и проверете дали Google Calendar API е включен.',403);
    throw googleFailure('Google Calendar не отговори успешно. Предишните данни са запазени. Опитайте отново.',502);
  }
  const data=await response.json();
  if(!data||typeof data!=='object')throw googleFailure('Невалиден отговор от Google Calendar.',502);
  return data;
}
async function googleCalendars(accessToken) {
  const items=[];let page='';const seen=new Set();
  do {
    const data=await googleGet('users/me/calendarList?maxResults=250'+(page?'&pageToken='+encodeURIComponent(page):''),accessToken);
    if(!Array.isArray(data.items))throw googleFailure('Google не върна списък с календари.',502);
    for(const c of data.items)if(!c.deleted&&['owner','writer','reader'].includes(c.accessRole))items.push({id:c.id,name:safe(c.summaryOverride||c.summary||c.id,250),primary:!!c.primary});
    page=data.nextPageToken||'';if(page&&seen.has(page))throw googleFailure('Непълен списък от Google. Опитайте отново.',502);seen.add(page);
    if(seen.size>20)throw googleFailure('Твърде много календари. Ограничете списъка в Google Calendar.');
  }while(page);
  return items;
}
const googleDate = date => new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
const googleMinute = date => {const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Sofia',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);return Number(p.find(x=>x.type==='hour').value)*60+Number(p.find(x=>x.type==='minute').value)};
const googleNextDay = day => new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);
function googleSegments(events,from,to) {
  const out=[],ids=new Set();
  for(const event of events) {
    if(event.status==='cancelled'||event.transparency==='transparent'||event.attendees?.some(a=>a.self&&a.responseStatus==='declined'))continue;
    if(!event.id||ids.has(event.id))continue;ids.add(event.id);
    const title=safe(event.summary||'Заето — Google Calendar',250);
    if(event.start?.date&&event.end?.date) {
      if(!validDate(event.start.date)||!validDate(event.end.date)||event.end.date<=event.start.date)throw googleFailure('Google върна невалидно целодневно събитие.',502);
      for(let day=event.start.date<from?from:event.start.date;day<event.end.date&&day<=to;day=googleNextDay(day))out.push({event_id:event.id,date:day,time:'00:00',duration_minutes:1440,title});
    }else {
      const a=event.start?.dateTime,b=event.end?.dateTime;
      // RFC3339 timestamps must include an offset. Never interpret in server-local time.
      if(!a||!b||!/(Z|[+-]\d\d:\d\d)$/.test(a)||!/(Z|[+-]\d\d:\d\d)$/.test(b)||!Number.isFinite(Date.parse(a))||!Number.isFinite(Date.parse(b))||Date.parse(b)<=Date.parse(a))throw googleFailure('Google върна събитие с невалиден час.',502);
      const start=new Date(a),end=new Date(b),first=googleDate(start),last=googleDate(end);
      for(let day=first<from?from:first;day<=last&&day<=to;day=googleNextDay(day)) {
        let begin=day===first?googleMinute(start):0;
        let finish=day===last?googleMinute(end)+(end.getUTCSeconds()||end.getUTCMilliseconds()?1:0):1440;
        // During the autumn repeated hour, reserve the entire ambiguous hour.
        if(first===last&&day===first&&(end-start)/60000>finish-begin+1){const low=Math.min(begin,finish),high=Math.max(begin,finish);begin=Math.floor(low/60)*60;finish=Math.min(1440,Math.ceil((high+1)/60)*60);}
        if(finish>begin)out.push({event_id:event.id,date:day,time:String(Math.floor(begin/60)).padStart(2,'0')+':'+String(begin%60).padStart(2,'0'),duration_minutes:finish-begin,title});
      }
    }
    if(out.length>10000)throw googleFailure('Календарът е твърде голям за еднократен импорт. Изберете отделен работен календар.');
  }
  return out;
}
async function googleBusyRows(db,from,to,admin=false) {
  const rows=await db.prepare('SELECT date,time,duration_minutes'+(admin?',event_id,title':'')+' FROM dany_google_busy WHERE date BETWEEN ? AND ? ORDER BY date,time').bind(from,to).all();
  return rows.results.map(row=>({date:row.date,time:row.time,duration_minutes:row.duration_minutes,kind:'google',...(admin?{id:'google:'+row.event_id+':'+row.date,name:row.title,service:'Google Calendar',source:'google'}:{})}));
}
async function googleRoutes(request,env,path,method) {
  const state=()=>env.DB.prepare('SELECT calendar_id,calendar_name,last_sync,range_from,range_to,generation FROM dany_google_state WHERE id=1').first();
  if(method==='GET'&&path==='/api/admin/google/status')return json({version:GOOGLE_CALENDAR_VERSION,clientId:env.GOOGLE_CALENDAR_CLIENT_ID||'',...(await state())});
  if(method!=='POST')return err('Непозната операция',404);
  let body;try{body=await request.json();}catch{return err('Невалидна заявка');}
  if(path==='/api/admin/google/disconnect') {
    await env.DB.batch([env.DB.prepare('DELETE FROM dany_google_busy'),env.DB.prepare('UPDATE dany_google_state SET generation=generation+1,calendar_id=NULL,calendar_name=NULL,last_sync=NULL,range_from=NULL,range_to=NULL WHERE id=1')]);
    return json({ok:true});
  }
  const accessToken=body.accessToken;
  if(typeof accessToken!=='string'||accessToken.length<10||accessToken.length>4096||/[\s\r\n]/.test(accessToken))return err('Първо свържете Google календар.');
  try {
    const prior=await state(),calendars=await googleCalendars(accessToken);
    if(path==='/api/admin/google/calendars')return json({items:calendars});
    if(path!=='/api/admin/google/sync')return err('Непозната операция',404);
    const calendar=calendars.find(c=>c.id===body.calendarId);
    if(!calendar)return err('Изберете календар от свързания Google акаунт.');
    const from=localDate(),to=new Date(Date.parse(from+'T12:00:00Z')+370*86400000).toISOString().slice(0,10);
    const events=[],seen=new Set();let page='';
    do {
      // Expand recurring events; only busy, non-cancelled instances become blocks.
      const params=new URLSearchParams({timeMin:from+'T00:00:00+02:00',timeMax:googleNextDay(to)+'T00:00:00+02:00',singleEvents:'true',showDeleted:'false',maxResults:'2500',timeZone:'Europe/Sofia'});
      // A wider UTC range avoids dropping events near Sofia DST boundaries; split/filter below.
      params.set('timeMin',new Date(Date.parse(from+'T00:00:00Z')-4*3600000).toISOString());
      params.set('timeMax',googleNextDay(to)+'T01:00:00Z');
      if(page)params.set('pageToken',page);
      const data=await googleGet('calendars/'+encodeURIComponent(calendar.id)+'/events?'+params,accessToken);
      if(!Array.isArray(data.items))throw googleFailure('Непълен отговор от Google. Старите данни са запазени.',502);
      events.push(...data.items);if(events.length>10000)throw googleFailure('Календарът съдържа над 10 000 събития. Изберете отделен работен календар.');
      page=data.nextPageToken||'';if(page&&seen.has(page))throw googleFailure('Непълен отговор от Google. Опитайте отново.',502);seen.add(page);
    }while(page);
    const rows=googleSegments(events,from,to),generation=prior.generation;
    // One transaction replaces ONLY imported blocks after every Google page succeeded.
    // Generation checks prevent concurrent sync/disconnect from publishing stale data.
    const result=await env.DB.batch([
      env.DB.prepare('DELETE FROM dany_google_busy WHERE (SELECT generation FROM dany_google_state WHERE id=1)=?').bind(generation),
      env.DB.prepare("INSERT INTO dany_google_busy(event_id,date,time,duration_minutes,title) SELECT json_extract(value,'$.event_id'),json_extract(value,'$.date'),json_extract(value,'$.time'),json_extract(value,'$.duration_minutes'),json_extract(value,'$.title') FROM json_each(?) WHERE (SELECT generation FROM dany_google_state WHERE id=1)=?").bind(JSON.stringify(rows),generation),
      env.DB.prepare('UPDATE dany_google_state SET generation=generation+1,calendar_id=?,calendar_name=?,last_sync=?,range_from=?,range_to=? WHERE id=1 AND generation=?').bind(calendar.id,calendar.name,Date.now(),from,to,generation)
    ]);
    if(result[2].meta.changes!==1)return err('Друга синхронизация приключи преди тази. Натиснете отново „Синхронизирай“.',409);
    const existing=await env.DB.prepare("SELECT date,time,kind,duration_minutes FROM slots WHERE kind='booked' AND date BETWEEN ? AND ?").bind(from,to).all();
    const conflicts=existing.results.filter(b=>rows.some(g=>g.date===b.date&&overlaps(b.time,g,durationOf(b)))).length;
    return json({ok:true,segments:rows.length,events:new Set(rows.map(r=>r.event_id)).size,conflicts,calendarName:calendar.name,from,to,last_sync:Date.now()});
  }catch(e){if(e.googleStatus)return err(e.message,e.googleStatus);return err('Синхронизацията не завърши. Опитайте отново.',502);}
}
