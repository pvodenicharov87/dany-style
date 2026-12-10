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
const event=(id,start,end,title='Private appointment')=>({id,summary:title,start:{dateTime:date+'T'+start+':00+02:00'},end:{dateTime:date+'T'+end+':00+02:00'}});
let events=[event('one','10:15','11:10')],failPage=false,paginated=false,second=[event('two','14:00','14:30')];
let calls=[];globalThis.fetch=async(url,options)=>{
 assert.equal(options.headers.Authorization,'Bearer google-test-access');assert(!String(url).includes('google-test-access'));calls.push(String(url));
 if(String(url).includes('/calendarList'))return Response.json({items:[{id:'work@example.test',summary:'Work',accessRole:'owner'}]});
 const query=new URL(url).searchParams;assert.equal(query.get('singleEvents'),'true');assert.equal(query.get('showDeleted'),'false');
 if(query.get('pageToken'))return failPage?Response.json({error:'private error'},{status:503}):Response.json({items:second});
 return Response.json({items:events,...(paginated?{nextPageToken:'next'}:{})});
};
const payload={accessToken:'google-test-access',calendarId:'work@example.test'};
assert.equal((await call('/api/admin/google/status',null,false)).status,401);
assert.equal((await call('/api/admin/google/sync',payload,false)).status,401);assert.equal(calls.length,0);
assert.equal((await call('/api/admin/google/status')).data.clientId,env.GOOGLE_CALENDAR_CLIENT_ID);
let r=await call('/api/admin/google/sync',payload);assert.equal(r.status,200);assert.equal(r.data.events,1);
const rows=()=>env.DB.sql.prepare('SELECT * FROM dany_google_busy').all();assert.equal(rows().length,1);assert.equal(rows()[0].duration_minutes,55);
r=await call('/api/calendar?from='+date+'&to='+date,null,false);assert(r.data.occupied.some(x=>x.time==='10:00'));assert(r.data.occupied.some(x=>x.time==='11:00'));assert(!JSON.stringify(r.data).includes('Private appointment'));assert(!JSON.stringify(r.data).includes('work@example'));
const book=(time)=>call('/api/book',{date,time,name:'Website booking',phone:'123',privacy:true,serviceId:'ingrown',quantity:1},false);
assert.equal((await book('10:00')).status,409);assert.equal((await book('11:00')).status,409);assert.equal((await book('11:30')).status,201);
assert.equal((await call('/api/admin/slot',{date,time:'10:30',action:'block',duration_minutes:30})).status,409);
await call('/api/admin/day',{date,action:'unblock'});assert.equal(rows().length,1);
await call('/api/admin/google/sync',payload);assert.equal(rows().length,1,'no duplicate on resync');
events=[event('one','12:00','13:00')];await call('/api/admin/google/sync',payload);assert.equal(rows()[0].time,'12:00');assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM slots').get().n,1);
events=[event('conflict','11:30','12:00')];r=await call('/api/admin/google/sync',payload);assert.equal(r.data.conflicts,1);assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM slots').get().n,1);
const before=JSON.stringify(rows());paginated=true;failPage=true;events=[];r=await call('/api/admin/google/sync',payload);assert.equal(r.status,502);assert.equal(JSON.stringify(rows()),before,'failed pagination preserves entire old snapshot');
failPage=false;await call('/api/admin/google/sync',payload);assert.equal(rows()[0].event_id,'two');paginated=false;
events=[{...event('cancel','10:00','11:00'),status:'cancelled'},{...event('free','10:00','11:00'),transparency:'transparent'},{...event('declined','10:00','11:00'),attendees:[{self:true,responseStatus:'declined'}]}];r=await call('/api/admin/google/sync',payload);assert.equal(r.data.events,0);assert.equal(rows().length,0);
assert.equal((await call('/api/admin/google/sync',{...payload,calendarId:'forged'})).status,400);
events=[event('one','15:00','15:30')];await call('/api/admin/google/sync',payload);await call('/api/admin/google/disconnect',{});assert.equal(rows().length,0);assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM slots').get().n,1);
const allDay=googleSegments([{id:'all',start:{date:'2027-03-27'},end:{date:'2027-03-30'}}],'2027-03-27','2027-03-30');assert.equal(allDay.length,3);assert(allDay.every(x=>x.duration_minutes===1440));
const dst=googleSegments([{id:'dst',start:{dateTime:'2027-03-28T00:30:00Z'},end:{dateTime:'2027-03-28T02:30:00Z'}}],'2027-03-28','2027-03-28');assert.equal(dst[0].time,'02:30');assert.equal(dst[0].duration_minutes,180);
const midnight=googleSegments([{id:'overnight',start:{dateTime:'2027-05-01T22:30:00+03:00'},end:{dateTime:'2027-05-02T00:00:00+03:00'}}],'2027-05-01','2027-05-02');assert.equal(midnight.length,1);assert.equal(midnight[0].duration_minutes,90);
assert.throws(()=>googleSegments([{id:'bad',start:{dateTime:'2027-01-01T10:00:00'},end:{dateTime:'2027-01-01T11:00:00'}}],'2027-01-01','2027-01-02'));
// A disconnect during an in-flight fetch must prevent that old sync restoring imports.
let release;const realFetch=globalThis.fetch;globalThis.fetch=async(url,o)=>{if(String(url).includes('/events?')){await new Promise(r=>release=r);}return realFetch(url,o)};
const pending=call('/api/admin/google/sync',payload);while(!release)await new Promise(r=>setImmediate(r));await call('/api/admin/google/disconnect',{});release();assert.equal((await pending).status,409);assert.equal(rows().length,0);
console.log('PASS: authenticated Google import, exact overlaps, no duplicates, moves/deletes, pagination failure atomicity, conflict warnings, privacy, all-day/overnight/DST, no local-time parsing, disconnect race and website booking preservation.');
const repeated=googleSegments([{id:'repeat',start:{dateTime:'2027-10-31T03:30:00+03:00'},end:{dateTime:'2027-10-31T03:15:00+02:00'}}],'2027-10-31','2027-10-31');assert.equal(repeated[0].time,'03:00');assert.equal(repeated[0].duration_minutes,60);
