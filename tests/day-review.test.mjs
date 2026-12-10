import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../backend/worker.js',import.meta.url),'utf8');
const {default:worker,googleSegments}=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {googleSegments};').toString('base64'));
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
let events=[],calls=0;
globalThis.fetch=async(url,o)=>{calls++;assert(String(url).startsWith('https://www.googleapis.com/calendar/v3/'),'review/unblock must not send email or SMS');return Response.json(String(url).includes('/calendarList')?{items:[{id:'work@example.test',summary:'Work',accessRole:'owner'}]}:{items:events});};
const payload={accessToken:'test-calendar-access',calendarId:'work@example.test'};
const sync=()=>call('/api/admin/google/sync',payload);
const getAdmin=async()=> (await call('/api/admin/calendar?from='+date+'&to='+date)).data;
const publicCalendar=async()=> (await call('/api/calendar?from='+date+'&to='+date,null,false)).data;
const book=time=>call('/api/book',{date,time,name:'Website client',phone:'123',privacy:true,serviceId:'ingrown',quantity:1},false);
const review=(id,action,auth=true)=>call('/api/admin/google/review',{eventId:id,calendarId:'work@example.test',action},auth);
const appointment=(id,time)=>({id,summary:id,start:{dateTime:date+'T'+time+':00+02:00'},end:{dateTime:date+'T'+time.replace(':00',':30')+':00+02:00'},description:'Full private details',location:'Private address'});
await sync();assert.equal((await book('11:00')).status,201);await call('/api/admin/day',{date,action:'block'});
let admin=await getAdmin();assert.equal(admin.items.filter(x=>x.kind==='day_block').length,1);assert.equal(admin.items.filter(x=>x.kind==='booked').length,1);assert((await publicCalendar()).availability.every(x=>!x.services.length));assert.equal((await book('16:00')).status,409);
events=[appointment('new-a','12:00'),appointment('new-b','14:00')];await sync();admin=await getAdmin();assert.equal(admin.items.filter(x=>x.kind==='google_pending').length,2);assert.equal(admin.items.filter(x=>x.kind==='google').length,0);
let network=calls;assert.equal((await review('new-a','approve',false)).status,401);assert.equal((await review('new-a','approve')).status,200);assert.equal(calls,network);assert.equal((await review('new-a','approve')).status,409);admin=await getAdmin();assert.equal(admin.items.filter(x=>x.kind==='google_pending').length,1);assert.equal(admin.items.filter(x=>x.kind==='google').length,1);assert(admin.items.some(x=>x.kind==='day_block'));assert((await publicCalendar()).availability.every(x=>!x.services.length));
assert.equal((await review('new-b','reject')).status,200);assert.equal(calls,network);await sync();admin=await getAdmin();assert.equal(admin.items.filter(x=>x.kind==='google_pending').length,0);assert.equal(admin.items.filter(x=>x.kind==='google').length,1);assert.equal(admin.items.filter(x=>x.kind==='booked').length,1);assert(!admin.items.some(x=>x.event_id==='new-b'));
// Release a day without deleting accepted Google or website appointments.
await call('/api/admin/day',{date,action:'unblock'});admin=await getAdmin();assert(!admin.items.some(x=>x.kind==='day_block'));assert.equal(admin.items.filter(x=>x.kind==='booked'||x.kind==='google').length,2);assert((await publicCalendar()).availability.some(x=>x.services.length));assert.equal((await book('16:00')).status,201);
// Re-closing a day does not turn previously accepted imports back into pending items.
await call('/api/admin/day',{date,action:'block'});await sync();assert.equal((await getAdmin()).items.filter(x=>x.kind==='google_pending').length,0);
await call('/api/admin/day',{date,action:'unblock'});
// All-day Google holidays block, but are never counted as client appointments.
const next=new Date(Date.parse(date+'T12:00:00Z')+2*86400000).toISOString().slice(0,10);
events=[{id:'holiday',summary:'Отпуск',start:{date},end:{date:next}}];await sync();admin=await getAdmin();assert.equal(admin.items.filter(x=>x.kind==='google_block').length,1);assert.equal(admin.items.filter(x=>x.kind==='google').length,0);assert((await publicCalendar()).availability.every(x=>!x.services.length));
network=calls;await call('/api/admin/day',{date,action:'unblock'});assert.equal(calls,network);await sync();admin=await getAdmin();assert(!admin.items.some(x=>x.event_id==='holiday'));const following=new Date(Date.parse(date+'T12:00:00Z')+86400000).toISOString().slice(0,10);assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM dany_google_busy WHERE date=?').get(following).n,1,'releasing one holiday day must leave the following day blocked');
// Whole-day timed vacation entries such as 00:00–23:59 are also block records.
events=[{id:'timed-holiday',summary:'Отпуск',start:{dateTime:date+'T00:00:00+02:00'},end:{dateTime:date+'T23:59:00+02:00'}}];await sync();assert.equal((await getAdmin()).items.find(x=>x.event_id==='timed-holiday').kind,'google_block');
// Parallel approve/reject yields one decision and never changes the manual closure.
await call('/api/admin/day',{date,action:'block'});events=[appointment('race','13:00')];await sync();const decisions=await Promise.all([review('race','approve'),review('race','reject')]);assert.equal(decisions.filter(x=>x.status===200).length,1);assert((await getAdmin()).items.some(x=>x.kind==='day_block'));
console.log('PASS: independent full-day closures, protected public booking/availability, two pending imports, approval/rejection persistence and races, no notifications, accepted booking preservation, Google holiday classification and per-day release.');
