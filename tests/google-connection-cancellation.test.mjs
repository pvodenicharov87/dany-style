import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../backend/worker.js',import.meta.url),'utf8');
const {default:worker,googleSegments,googleCrypt}=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {googleSegments,googleCrypt};').toString('base64'));
class D1 {
 constructor(){this.sql=new DatabaseSync(':memory:');this.sql.exec('CREATE TABLE slots(date TEXT NOT NULL,time TEXT NOT NULL,kind TEXT NOT NULL,id TEXT,name TEXT,phone TEXT,email TEXT,service TEXT,PRIMARY KEY(date,time));');}
 prepare(sql){const db=this;let args=[];return {bind(...v){args=v;return this},async all(){return {results:db.sql.prepare(sql).all(...args)}},async first(){return db.sql.prepare(sql).get(...args)||null},async run(){return {meta:{changes:Number(db.sql.prepare(sql).run(...args).changes)}}}}}
 async batch(list){this.sql.exec('BEGIN');try{const out=[];for(const x of list)out.push(await x.run());this.sql.exec('COMMIT');return out}catch(e){this.sql.exec('ROLLBACK');throw e}}
}
const secret='test-session';
const msg=Buffer.from(JSON.stringify({exp:Date.now()+600000})).toString('base64');
const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
const adminToken=msg+'.'+Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(msg))).toString('base64url');
const env={DB:new D1(),SESSION_SECRET:secret,GOOGLE_CALENDAR_CLIENT_ID:'test.apps.googleusercontent.com'};
const call=async(path,body,auth=true)=>{const r=await worker.fetch(new Request('https://dany-style.danystyle.workers.dev'+path,{method:body?'POST':'GET',headers:{Origin:'https://www.dany.style','Content-Type':'application/json',...(auth?{Authorization:'Bearer '+adminToken}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);return {status:r.status,data:await r.json()}};
const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
env.GOOGLE_CALENDAR_CLIENT_SECRET='test-google-secret';env.RESEND_API_KEY='test-mail-key';env.MAIL_FROM='Dany <noreply@example.test>';
let tokenRequests=0,sent=[],failMail=false,pendingConnection,releaseRefresh,delayRefresh=false;
let events=[{id:'one',summary:'Imported client',description:'Private description',location:'Private address',created:'2026-01-01T10:00:00Z',updated:'2026-02-01T10:00:00Z',start:{dateTime:date+'T12:00:00+02:00'},end:{dateTime:date+'T14:00:00+02:00'},attendees:[{email:'attendee@example.test',displayName:'Participant'}]}];
globalThis.fetch=async(url,o)=>{
 if(url==='https://oauth2.googleapis.com/token'){
  const b=new URLSearchParams(o.body);assert.equal(b.get('client_secret'),env.GOOGLE_CALENDAR_CLIENT_SECRET);tokenRequests++;
  if(b.get('grant_type')==='authorization_code'){
   assert.equal(b.get('redirect_uri'),'https://dany-style.danystyle.workers.dev/api/google/callback');
   const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(b.get('code_verifier')))).toString('base64url');assert.equal(hash,pendingConnection.searchParams.get('code_challenge'));
   return Response.json({access_token:'access-for-test',refresh_token:'private-refresh-token',scope:'openid email https://www.googleapis.com/auth/calendar.readonly'});
  }
  assert.equal(b.get('refresh_token'),'private-refresh-token');if(delayRefresh)await new Promise(r=>releaseRefresh=r);
  return Response.json({access_token:'access-for-test',expires_in:3600});
 }
 if(url==='https://openidconnect.googleapis.com/v1/userinfo')return Response.json({email:'admin@example.test',email_verified:true});
 if(url==='https://oauth2.googleapis.com/revoke')return new Response('',{status:200});
 if(url==='https://gate.mobica.bg/v2/multi/json/sms.php'){assert(JSON.parse(o.body).sms[0].phone==='359897123456');return Response.json({code:1004});}
 if(url==='https://api.resend.com/emails'){sent.push(JSON.parse(o.body));return Response.json({}, {status:failMail?503:200});}
 assert.equal(o.headers.Authorization,'Bearer access-for-test');
 if(String(url).includes('/calendarList'))return Response.json({items:[{id:'work@example.test',summary:'Work',accessRole:'owner'}]});
 return Response.json({items:events});
};
let r=await call('/api/admin/google/connect',{});assert.equal(r.status,200);pendingConnection=new URL(r.data.url);assert.equal(pendingConnection.searchParams.get('access_type'),'offline');assert.equal(pendingConnection.searchParams.get('code_challenge_method'),'S256');assert(!r.data.url.includes('test-google-secret'));
const callback=()=>worker.fetch(new Request('https://dany-style.danystyle.workers.dev/api/google/callback?state='+pendingConnection.searchParams.get('state')+'&code=test-code'),env);
let cb=await callback();assert.equal(cb.status,200);const html=await cb.text();assert(!html.includes('private-refresh-token'));assert(!html.includes('access-for-test'));assert(cb.headers.get('Content-Security-Policy').includes("default-src 'none'"));
assert.equal((await callback()).status,400,'OAuth state is single-use');
const encrypted=env.DB.sql.prepare('SELECT refresh_token FROM dany_google_state').get().refresh_token;assert.notEqual(encrypted,'private-refresh-token');assert.equal(await googleCrypt(env,encrypted,true),'private-refresh-token');
r=await call('/api/admin/google/status');assert(r.data.connected);assert.equal(r.data.accountEmail,'admin@example.test');assert(!JSON.stringify(r.data).includes('refresh_token'));assert(!JSON.stringify(r.data).includes('private-refresh-token'));
const sync=()=>call('/api/admin/google/sync',{calendarId:'work@example.test'});
assert.equal((await sync()).status,200);assert(tokenRequests>=2,'server refreshes Google access without browser token');
r=await call('/api/admin/calendar?from='+date+'&to='+date);const imported=r.data.items.find(x=>x.kind==='google');assert.equal(imported.description,'Private description');assert.equal(imported.location,'Private address');assert.equal(imported.attendees[0].email,'attendee@example.test');assert.equal(r.data.allCancellationVersion,2);
assert(!JSON.stringify((await call('/api/calendar?from='+date+'&to='+date,null,false)).data).includes('Private address'));
const cancel={source:'google',eventId:'one',calendarId:'work@example.test',email:'client@example.test',phone:'',reason:'Change of plans'};
r=await call('/api/admin/cancel',{...cancel,email:'invalid'});assert.equal(r.status,400);assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,1);
const race=await Promise.all([call('/api/admin/cancel',cancel),call('/api/admin/cancel',cancel)]);assert.deepEqual(race.map(x=>x.status).sort(),[200,404]);assert.equal(sent.length,1);assert.deepEqual(sent[0].to,['client@example.test']);assert(!sent[0].to.includes('attendee@example.test'));assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,0);
assert.equal((await sync()).data.events,0,'cancelled event never returns on resync');
events[0].summary='Changed title';assert.equal((await sync()).data.events,0,'title edits do not undo cancellation');
// Multi-day event cancellation removes every segment, not just the clicked day.
const next=new Date(Date.parse(date+'T12:00:00Z')+2*86400000).toISOString().slice(0,10);
events=[{id:'multi',summary:'Multi day',start:{date},end:{date:next}}];await sync();assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,2);
r=await call('/api/admin/cancel',{source:'google',eventId:'multi',calendarId:'work@example.test'});assert.equal(r.status,200);assert.equal(r.data.clientEmailStatus,'not_provided');assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,0);await sync();assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,0);
// Provider failure never reverses the cancellation or frees only part of the interval.
events=[{id:'failed-notice',summary:'No contact',start:{dateTime:date+'T16:00:00+02:00'},end:{dateTime:date+'T17:00:00+02:00'}}];await sync();failMail=true;r=await call('/api/admin/cancel',{source:'google',eventId:'failed-notice',calendarId:'work@example.test',email:'client@example.test'});assert.equal(r.status,200);assert.equal(r.data.clientEmailStatus,'failed');assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,0);
// Existing version-1 imports without metadata/calendar_id remain cancellable.
env.DB.sql.prepare("INSERT INTO dany_google_busy(event_id,date,time,duration_minutes,title) VALUES('legacy',?,'10:00',60,'Legacy')").run(date);
r=await call('/api/admin/cancel',{source:'google',eventId:'legacy',calendarId:'work@example.test'});assert.equal(r.status,200);
// Google cancellation can notify the explicitly entered client phone, never attendees.
events=[{id:'sms',summary:'SMS client',start:{dateTime:date+'T14:00:00+02:00'},end:{dateTime:date+'T15:00:00+02:00'}}];await sync();env.SMS_ENABLED='true';env.MOBICA_USER='test';env.MOBICA_PASSWORD='test';env.SMS_ADMIN_PHONE='359897001475';
r=await call('/api/admin/cancel',{source:'google',eventId:'sms',calendarId:'work@example.test',phone:'0897123456'});assert.equal(r.status,200);assert.equal(r.data.sms.client,'accepted');assert.equal(r.data.sms.admin,'not_required');env.SMS_ENABLED='false';
// Explicit logout clears encrypted credentials, retains imported blocks and invalidates in-flight refresh.
events=[{id:'kept',summary:'Keep',start:{dateTime:date+'T10:00:00+02:00'},end:{dateTime:date+'T11:00:00+02:00'}}];await sync();delayRefresh=true;const inflight=sync();while(!releaseRefresh)await new Promise(r=>setImmediate(r));r=await call('/api/admin/google/logout',{});assert(r.data.importsPreserved);releaseRefresh();assert.equal((await inflight).status,409);assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,1);assert.equal((await call('/api/admin/google/status')).data.connected,false);assert.equal((await sync()).status,400);
console.log('PASS: offline OAuth PKCE and one-use state, encrypted persistent refresh, no credential exposure, details privacy, all-source cancellation, no contacts, one-time notifications, provider failure, tombstones, multi-day removal, v1 imports and logout/refresh race.');
