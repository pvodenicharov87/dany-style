import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../backend/worker.js',import.meta.url),'utf8');
const {default:worker,googleSegments,googleCrypt,runGoogleAutoSync}=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {googleSegments,googleCrypt,runGoogleAutoSync};').toString('base64'));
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
env.GOOGLE_CALENDAR_CLIENT_SECRET='test-secret';
await call('/api/admin/google/status');
let fetches=0,fail=false,refreshRelease,delay=false;
let events=[{id:'one',summary:'Work client',start:{dateTime:date+'T12:00:00+02:00'},end:{dateTime:date+'T13:00:00+02:00'}}];
globalThis.fetch=async(url,o)=>{
 fetches++;
 if(url==='https://oauth2.googleapis.com/token'){if(delay){delay=false;await new Promise(r=>refreshRelease=r)}return Response.json({access_token:'test-server-access'});}
 assert(String(url).startsWith('https://www.googleapis.com/calendar/v3/'),'cron must not send email/SMS or call other endpoints');
 if(String(url).includes('/calendarList'))return Response.json({items:[{id:'work@example.test',summary:'Work',accessRole:'owner'},{id:'other@example.test',summary:'Other',accessRole:'owner'}]});
 return fail?Response.json({error:'do not expose provider details'},{status:503}):Response.json({items:events});
};
let r=await runGoogleAutoSync(env);assert(r.skipped);assert.equal(fetches,0,'no work before account is connected');
const encrypted=await googleCrypt(env,'private-refresh');env.DB.sql.prepare('UPDATE dany_google_state SET refresh_token=?,account_email=?,calendar_id=? WHERE id=1').run(encrypted,'admin@example.test','work@example.test');
let pending=[];await worker.scheduled({cron:'*/15 * * * *'},env,{waitUntil(p){pending.push(p)}});await Promise.all(pending);assert.equal(pending.length,1);
let state=(await call('/api/admin/google/status')).data;assert(state.auto_last_success>0);assert(state.auto_last_attempt>0);assert.equal(state.auto_error,null);assert.equal(state.autoIntervalMinutes,15);assert.equal(env.DB.sql.prepare('SELECT time FROM dany_google_busy').get().time,'12:00');
events[0].start.dateTime=date+'T15:00:00+02:00';events[0].end.dateTime=date+'T16:00:00+02:00';await runGoogleAutoSync(env);assert.equal(env.DB.sql.prepare('SELECT time FROM dany_google_busy').get().time,'15:00');
fail=true;const snapshot=JSON.stringify(env.DB.sql.prepare('SELECT * FROM dany_google_busy').all());r=await runGoogleAutoSync(env);assert.equal(r.ok,false);state=(await call('/api/admin/google/status')).data;assert(state.auto_error);assert(!state.auto_error.includes('do not expose'));assert.equal(JSON.stringify(env.DB.sql.prepare('SELECT * FROM dany_google_busy').all()),snapshot);fail=false;
await call('/api/admin/cancel',{source:'google',eventId:'one',calendarId:'work@example.test'});await runGoogleAutoSync(env);assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,0,'cron respects cancelled Google reservations');
// A manual calendar switch while the scheduled refresh is in flight must win.
delay=true;const auto=runGoogleAutoSync(env);while(!refreshRelease)await new Promise(r=>setImmediate(r));await call('/api/admin/google/sync',{calendarId:'other@example.test'});refreshRelease();await auto;assert.equal((await call('/api/admin/google/status')).data.calendar_id,'other@example.test');
// Explicitly clearing imports disables their automatic reimport until a calendar is selected again.
await call('/api/admin/google/disconnect',{});const count=fetches;r=await runGoogleAutoSync(env);assert(r.skipped);assert.equal(fetches,count);assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy').get().n,0);
console.log('PASS: closed-page scheduled handler, encrypted server refresh, 15-minute status, moved events, safe errors/old snapshot preservation, cancellation exclusions, manual-switch race and no-account/no-calendar skips.');
