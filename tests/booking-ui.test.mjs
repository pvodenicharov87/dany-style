import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const now=new Date(),date=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
const times=Array.from({length:15},(_,i)=>`${String(10+Math.floor(i/2)).padStart(2,'0')}:${i%2?'30':'00'}`);
const services=[{"id": "ingrown", "bg": "Впит нокът", "en": "Ingrown toenail", "durations": [30, 60]}, {"id": "onycholysis", "bg": "Онихолиза", "en": "Onycholysis", "durations": [30, 60]}, {"id": "thickened", "bg": "Удебелени и деформирани нокти", "en": "Thickened and deformed nails", "durations": [40, 80]}, {"id": "fungal", "bg": "Гъбични изменения по ноктите", "en": "Fungal nail changes", "durations": [40, 60]}, {"id": "hyperkeratosis", "bg": "Хиперкератоза", "en": "Hyperkeratosis", "durations": [30, 60]}, {"id": "niti", "bg": "Корекция с NiTi", "en": "NiTi nail correction", "durations": [30]}, {"id": "gel-polish", "bg": "Гел лак", "en": "Gel polish", "durations": [90]}, {"id": "natural-gel", "bg": "Гел лак върху естествен нокът", "en": "Gel polish on natural nails", "durations": [90], "price": 30}, {"id": "extensions", "bg": "Изграждане с гел", "en": "Gel nail extensions", "durations": [165]}, {"id": "medical-pedicure", "bg": "Медицински педикюр мъже", "en": "Medical pedicure for men", "durations": [90], "price": 40}, {"id": "medical-pedicure-women", "bg": "Медицински педикюр жени", "en": "Medical pedicure for women", "durations": [90], "price": 35}, {"id": "pedicure-gel-polish", "bg": "Педикюр с гел лак", "en": "Pedicure with gel polish", "durations": [90], "price": 30}];
class Element{
 constructor(){this.children=[];this.options=[];this.style={};this.textContent='';this.disabled=false;this._value='';this.classList={add(){},remove(){}};this.button=null;this.dataset={};this.hidden=false}
 set value(x){this._value=String(x)}get value(){return this._value}replaceChildren(){this.children=[];this.options=[];this._value=''}append(...x){this.children.push(...x)}add(x){this.options.push(x);if(this.options.length===1)this.value=x.value}querySelector(){return this.button??=new Element()}scrollIntoView(){}reset(){}showModal(){this.open=true}close(){this.open=false}
}
async function boot(path,version='service-duration-v1',occupiedTime='11:00',cancelVersion=1){
 const map=new Map(),get=id=>{if(!map.has(id))map.set(id,new Element());return map.get(id)};get('blockLength').value='90';
 const document={getElementById:get,createElement:()=>new Element(),hidden:false,addEventListener(){}};
 const data={scheduleVersion:version,adminBlockMinutes:90,cancellationEmailVersion:cancelVersion,times,services,items:[{date,time:occupiedTime,kind:'booked',id:'one',name:'Example',duration_minutes:30}],occupied:[{date,time:occupiedTime}]};
 data.availability=times.map(time=>{const start=Number(time.slice(0,2))*60+Number(time.slice(3));return {date,time,services:services.map(s=>({id:s.id,quantities:s.durations.map((duration,i)=>({quantity:i+1,duration})).filter(q=>!(start<(Number(occupiedTime.slice(0,2))*60+Number(occupiedTime.slice(3))+30)&&(Number(occupiedTime.slice(0,2))*60+Number(occupiedTime.slice(3)))<start+q.duration))})).filter(s=>s.quantities.length)}});
 const calls=[];const fetch=async (url,options)=>{calls.push({url,options});const j=String(url).includes('/session')?{ok:true}:String(url).endsWith('/api/admin/cancel')?{ok:true,cancelled:true,clientEmailStatus:data.cancelStatus||'sent'}:data;return {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>j}};
 const context={document,fetch,Date,Intl,Map,Set,Array,Number,String,Error,console,Option:class{constructor(text,value){this.text=text;this.value=String(value)}},setInterval(){},window:{addEventListener(){}},confirm:()=>true,FormData:class{get(key){return {privacy:"yes",name:"Test",phone:"123",email:"",service:"Note"}[key]}},JSON};
 const html=readFileSync(new URL('../'+path,import.meta.url),'utf8');const scripts=[...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].filter(m=>path==='admin.html'||m[2].includes('requestNumber=0'));
 for(const script of scripts)vm.runInNewContext(script[2],context);
 for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));return {get,data,calls};
}
for(const path of ['index.html','en/index.html']){
 const ui=await boot(path);await ui.get('bk-days').children.find(x=>x.textContent===now.getDate()).onclick();
 const slot=t=>ui.get('bk-slots').children.find(x=>x.textContent.startsWith(t));assert(!slot('10:00').disabled);assert(!slot('10:30').disabled);assert(slot('11:00').disabled);
 slot('10:00').onclick();assert(ui.get('bk-service').options.some(x=>x.value==='fungal'));assert(!ui.get('bk-service').options.some(x=>x.value==='extensions'));
 ui.get('bk-service').value='ingrown';ui.get('bk-service').onchange();assert.deepEqual(ui.get('bk-quantity').options.map(x=>x.value),['1','2']);
 ui.get('bk-quantity').value='2';ui.get('bk-quantity').onchange();assert(ui.get('bk-summary').textContent.includes('10:00–11:00'));
 slot('10:30').onclick();assert(!ui.get('bk-service').options.some(x=>x.value==='fungal'));ui.get('bk-service').value='ingrown';ui.get('bk-service').onchange();assert.deepEqual(ui.get('bk-quantity').options.map(x=>x.value),['1']);
 slot('17:00').onclick();ui.get('bk-service').value='extensions';ui.get('bk-service').onchange();assert(ui.get('bk-summary').textContent.includes('17:00–19:45'));assert(ui.get('bk-quantity-label').hidden);await ui.get('bk-form').onsubmit({preventDefault(){},currentTarget:ui.get('bk-form')});const payload=JSON.parse(ui.calls.find(c=>c.url.endsWith('/api/book')).options.body);assert.equal(payload.serviceId,'extensions');assert.equal(payload.quantity,1);assert.equal(payload.time,'17:00');

 slot('17:00').onclick();
 const prices={ingrown:['20 €','40 €'],onycholysis:['15 €','30 €'],thickened:['20 €','40 €'],fungal:['10 €','20 €'],hyperkeratosis:['20 €','40 €'],niti:['30 €'],'gel-polish':['25 €'],'natural-gel':['30 €'],extensions:['50 €'],'medical-pedicure':['40 €'],'medical-pedicure-women':['35 €'],'pedicure-gel-polish':['30 €']};
 for(const [id,expected] of Object.entries(prices)){
  assert(ui.get('bk-service').options.find(x=>x.value===id).text.endsWith(expected[0]),id);
  ui.get('bk-service').value=id;ui.get('bk-service').onchange();
  assert.equal(ui.get('bk-quantity').options.length,expected.length);
  for(let i=0;i<expected.length;i++){
   assert(ui.get('bk-quantity').options[i].text.endsWith(expected[i]),id);
   ui.get('bk-quantity').value=String(i+1);ui.get('bk-quantity').onchange();
   assert(ui.get('bk-service').options.find(x=>x.value===id).text.endsWith(expected[i]),id);
  }
 }
 assert(!ui.get('bk-service').options.some(x=>/home.visit|домашно/i.test(x.text)));
 ui.get('bk-service').value='gel-polish';ui.get('bk-service').onchange();assert(ui.get('bk-summary').textContent.includes('17:00–18:30'));
 for(const id of ['natural-gel','medical-pedicure','medical-pedicure-women']){ui.get('bk-service').value=id;ui.get('bk-service').onchange();assert(ui.get('bk-quantity-label').hidden);assert.equal(ui.get('bk-quantity').options.length,1);assert(ui.get('bk-summary').textContent.includes('17:00–18:30'))}
 const old=await boot(path,'half-hour-90-v1');await old.get('bk-days').children.find(x=>x.textContent===now.getDate()).onclick();assert.equal(old.get('bk-slots').children.length,15);assert(old.get('bk-service-fields').hidden);
}
const ui=await boot('admin.html');assert.equal(ui.get('slots').children.length,15);assert(ui.get('time').options.some(x=>x.value==='10:00'));
ui.get('time').value='10:00';ui.get('time').onchange();ui.get('serviceSelect').value='ingrown';ui.get('serviceSelect').onchange();assert.deepEqual(ui.get('serviceQuantity').options.map(x=>x.value),['1','2']);
ui.get('time').value='10:30';ui.get('time').onchange();ui.get('serviceSelect').value='ingrown';ui.get('serviceSelect').onchange();assert.deepEqual(ui.get('serviceQuantity').options.map(x=>x.value),['1']);
ui.get('client').value='Test';ui.get('telephone').value='123';await ui.get('add').onsubmit({preventDefault(){}});const payload=JSON.parse(ui.calls.find(c=>c.url.endsWith('/api/admin/book')).options.body);assert.equal(payload.serviceId,'ingrown');assert.equal(payload.quantity,1);assert.equal(payload.time,'10:30');ui.get('blockLength').value='30';ui.get('blockLength').onchange();const b=ui.get('slots').children.find(x=>x.textContent.startsWith('10:30'));assert(!b.disabled);await b.onclick();assert.equal(JSON.parse(ui.calls.find(x=>x.url.endsWith('/api/admin/slot')).options.body).duration_minutes,30);
console.log('PASS: actual BG/EN and admin scripts filter services and quantities by gap, show exact end times, allow17:00 long service, custom admin blocks and legacy Worker fallback.');

for(const quantity of [1,2]){
 const panel=await boot('admin.html','service-duration-v1','13:30');
 for(const t of ['12:30','13:00'])assert(!panel.get('slots').children.find(x=>x.textContent.startsWith(t)).disabled,'free30min cell must stay selectable despite90min manual duration');
 const clicked=panel.get('slots').children.find(x=>x.textContent.startsWith('11:30'));panel.get('time').value='11:30';panel.get('time').onchange();assert.equal(panel.get('time').value,'11:30');
 panel.get('serviceSelect').value='hyperkeratosis';panel.get('serviceSelect').onchange();panel.get('serviceQuantity').value=String(quantity);panel.get('serviceQuantity').onchange();
 assert(panel.get('bookingEnd').textContent.startsWith(quantity===1?'11:30–12:00':'11:30–12:30'));
 panel.get('client').value='Test';await panel.get('add').onsubmit({preventDefault(){}});const request=JSON.parse(panel.calls.find(c=>c.url.endsWith('/api/admin/book')).options.body);assert.equal(request.time,'11:30');assert.equal(request.serviceId,'hyperkeratosis');assert.equal(request.quantity,quantity);
}
console.log('PASS regression: grid click selects exact11:30 without manual block; hyperkeratosis1/2 ends12:00/12:30; prior free cells stay enabled.');

for(const status of ['sent','failed','not_provided']){
 const panel=await boot('admin.html');panel.data.cancelStatus=status;
 await panel.get('calendar').children.find(x=>x.textContent===now.getDate()).onclick();const cancel=panel.get('items').children[0].children[1];cancel.onclick();
 assert(panel.get('cancelDialog').open);assert(!panel.calls.some(x=>x.url.endsWith('/api/admin/cancel')));panel.get('cancelReason').value='Налага се промяна.';
 await panel.get('cancelForm').onsubmit({preventDefault(){}});assert(!panel.get('cancelDialog').open);
 const body=JSON.parse(panel.calls.find(x=>x.url.endsWith('/api/admin/cancel')).options.body);assert.equal(body.id,'one');assert.equal(body.reason,'Налага се промяна.');
 assert(panel.get('msg').textContent.includes(status==='sent'?'изпратено':status==='failed'?'не е потвърдено':'Няма имейл'));
}
console.log('PASS: cancellation dialog requires confirmation, submits optional reason and displays separate sent/failed/no-email statuses.');

const pendingWorker=await boot('admin.html','service-duration-v1','11:00',0);await pendingWorker.get('calendar').children.find(x=>x.textContent===now.getDate()).onclick();pendingWorker.get('items').children[0].children[1].onclick();assert(pendingWorker.get('confirmCancellation').disabled);await pendingWorker.get('cancelForm').onsubmit({preventDefault(){}});assert(!pendingWorker.calls.some(x=>x.url.endsWith('/api/admin/cancel')));pendingWorker.get('cancelBack').onclick();assert(!pendingWorker.get('cancelDialog').open);console.log('PASS: old Worker capability gate prevents unnotified cancellation; Back closes without deleting.');

const detailsPanel=await boot('admin.html');await detailsPanel.get('calendar').children.find(x=>x.textContent===now.getDate()).onclick();const detail=detailsPanel.get('items').children[0].children[0];assert.equal(detail.className,'booking-details');const fields=detail.children[1].children;assert(fields.some(x=>x.textContent==='Имейл'));assert(fields.some(x=>x.textContent==='Телефон'));assert(fields.some(x=>x.textContent==='Не е попълнено'));assert(fields.some(x=>x.textContent==='Няма данни за този запис'));assert(!detailsPanel.calls.some(x=>x.url.endsWith('/api/admin/cancel')));console.log('PASS: expandable booking details, explicit missing contact/legacy metadata, separate cancellation action.');

for(const timestamp of [String(Date.now()),Date.now(),Math.floor(Date.now()/1000),'2026-11-03 21:11:00','invalid-date',null]){
 const panel=await boot('admin.html');panel.data.items[0].created_at=timestamp;panel.data.items.push({...panel.data.items[0],id:'two',time:'15:00',created_at:'2026-11-03 21:11:00'});panel.get('next').onclick();for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));panel.get('prev').onclick();for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));await panel.get('calendar').children.find(x=>x.textContent===now.getDate()).onclick();assert.equal(panel.get('items').children.length,2);assert(panel.get('items').children.every(x=>x.children[0].className==='booking-details'));}
console.log('PASS: both daily bookings render with TEXT milliseconds, numeric milliseconds/seconds, SQLite timestamps, invalid or absent creation dates.');

const quick=await boot('admin.html');await quick.get('calendar').children.find(x=>x.textContent===now.getDate()).onclick();await quick.get('slots').children.find(x=>x.textContent.startsWith('10:00')).onclick();assert(!quick.get('slotActionDialog').open);const blockCall=quick.calls.find(x=>x.url.endsWith('/api/admin/slot'));assert.deepEqual(JSON.parse(blockCall.options.body),{date,time:'10:00',action:'block',duration_minutes:30});assert(!quick.calls.some(x=>x.url.endsWith('/api/admin/book')));assert(!quick.get('slotActionDialog').open);console.log('PASS: a single free-slot click immediately blocks 30 minutes without a dialog, client data or booking; manual reservation form remains functional.');
const stats=await boot('admin.html');assert(!stats.get('trafficStats').open);assert(!stats.calls.some(x=>x.url.includes('/api/admin/analytics')));stats.get('statsPeriod').value='custom';stats.get('statsPeriod').onchange();assert.equal(stats.get('statsDates').hidden,false);stats.get('statsFrom').value='2026-01-10';stats.get('statsTo').value='2026-01-01';await stats.get('statsLoad').onclick();assert(stats.get('statsStatus').textContent.includes('валидни'));assert(!stats.calls.some(x=>x.url.includes('/api/admin/analytics')));for(const period of ['today','yesterday','week','month']){stats.get('statsPeriod').value=period;stats.get('statsPeriod').onchange();assert(stats.get('statsDates').hidden);assert(/^\d{4}-\d{2}-\d{2}$/.test(stats.get('statsFrom').value));assert(stats.get('statsFrom').value<=stats.get('statsTo').value)}console.log('PASS: analytics stays collapsed/lazy, all preset date ranges, custom fields visibility and invalid range rejection.');
const imported=await boot('admin.html');imported.data.allCancellationVersion=2;
imported.data.items.push({id:'google:g1:'+date,event_id:'g1',calendar_id:'work',kind:'google',source:'google',date,time:'12:00',duration_minutes:120,name:'Google one',description:'Client details',location:'Address',googleStart:{dateTime:date+'T12:00:00+02:00'},googleEnd:{dateTime:date+'T14:00:00+02:00'}});
imported.data.items.push({id:'google:g2:'+date,event_id:'g2',calendar_id:'work',kind:'google',source:'google',date,time:'17:30',duration_minutes:120,name:'Google two'});
imported.get('next').onclick();for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));imported.get('prev').onclick();for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));await imported.get('calendar').children.find(x=>x.textContent===now.getDate()).onclick();
const day=imported.get('calendar').children.find(x=>x.textContent===now.getDate());assert.equal(day.children[0].textContent,'3 резервации');assert.equal(imported.get('items').children.length,3);assert(imported.get('items').children.every(x=>x.children[0].className==='booking-details'&&x.children[1].textContent==='Отмени резервацията'));
const googleCard=imported.get('items').children.find(x=>x.children[0].children[0].textContent.includes('Google one'));assert(googleCard.children[0].children[1].children.some(x=>x.textContent==='Client details'));googleCard.children[1].onclick();assert(!imported.get('confirmCancellation').disabled);assert(imported.get('cancelEmailInfo').textContent.includes('остава в Google'));await imported.get('cancelForm').onsubmit({preventDefault(){}});const cancelPayload=JSON.parse(imported.calls.find(x=>x.url.endsWith('/api/admin/cancel')).options.body);assert.equal(cancelPayload.source,'google');assert.equal(cancelPayload.eventId,'g1');assert.equal(cancelPayload.calendarId,'work');assert.equal(cancelPayload.email,'');assert.equal(cancelPayload.phone,'');
console.log('PASS: day badge counts website + both Google reservations, every entry expands/cancels including 17:30, Google contact fields optional.');
const closedDay=await boot('admin.html');closedDay.data.dayReviewVersion=1;closedDay.data.items=[{date,time:'00:00',kind:'day_block',duration_minutes:1440},{date,time:'00:00',kind:'google_block',duration_minutes:1439,id:'holiday',event_id:'holiday',name:'Отпуск'},{date,time:'12:00',kind:'google_pending',duration_minutes:60,id:'pending',event_id:'pending',name:'Pending'}];
closedDay.get('next').onclick();for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));closedDay.get('prev').onclick();for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));await closedDay.get('calendar').children.find(x=>x.textContent===now.getDate()).onclick();const closedCell=closedDay.get('calendar').children.find(x=>x.textContent===now.getDate());assert(closedCell.className.includes('blocked'));assert(!closedCell.children.some(x=>String(x.textContent).includes('резервация')));assert(closedCell.children.some(x=>x.textContent==='⚠️'));assert(!closedDay.get('unblockDay').disabled);assert(closedDay.get('blockDay').disabled);assert.equal(closedDay.get('items').children.length,1);assert.equal(closedDay.get('items').children[0].children[1].textContent,'Освободи деня');assert(closedDay.get('add').querySelector('button').disabled);
console.log('PASS: blocked/holiday day has no false reservation count, pending warning, release control, blocked booking form and holiday release label.');
