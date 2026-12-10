import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../assets/google-calendar-admin.js',import.meta.url),'utf8');
async function boot(connected=true,configured=true){
 const map=new Map(),$=id=>{if(!map.has(id))map.set(id,{textContent:'',disabled:false,hidden:false,value:'',options:[],style:{display:'block'},replaceChildren(){this.options=[];this.value=''},add(o){this.options.push(o)}});return map.get(id)};
 const calls=[];let refreshed=0,listener,interval;const popup={closed:false,location:{},close(){this.closed=true}};
 const saved={version:2,autoSyncVersion:1,auto_last_success:Date.now()-40*60000,persistentConfigured:configured,connected,accountEmail:'admin@example.test',calendar_id:'work',calendar_name:'Work',last_sync:Date.now(),range_to:'2027-12-01'};
 const api=async(path,method,body)=>{calls.push({path,body});if(path.endsWith('/status'))return {...saved};if(path.endsWith('/calendars'))return {items:[{id:'work',name:'Work'}]};if(path.endsWith('/connect'))return {url:'https://accounts.google.com/test'};if(path.endsWith('/logout')){saved.connected=false;return {ok:true}};if(path.endsWith('/sync'))return {events:3,calendarName:'Work',from:'2026-12-10',to:'2027-12-15',last_sync:Date.now(),conflicts:1};return {ok:true}};
 const window={danyGoogleCalendar:{api,refresh:async()=>refreshed++},open:()=>popup,addEventListener(type,cb){listener=cb}};
 vm.runInNewContext(code,{window,document:{getElementById:$},Option:class{constructor(text,value){this.text=text;this.value=value}},Date,Number,Error,confirm:()=>true,clearInterval(){},setInterval(cb){interval=cb;return 1}});
 for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));
 return {$,calls,popup,window,saved,get listener(){return listener},get refreshed(){return refreshed}};
}
const ui=await boot();assert(ui.$('googleAutoSync').textContent.includes('закъснява'));assert(!ui.$('googleSync').disabled);assert.equal(ui.$('googleCalendar').value,'work');assert(ui.$('googleAccount').textContent.includes('admin@example.test'));assert(!ui.calls.some(x=>x.path.endsWith('/connect')),'page reload must reuse server connection without authorization');
await ui.$('googleSync').onclick();assert.equal(ui.refreshed,1);assert(ui.$('googleStatus').textContent.includes('застъпват'));assert(!JSON.stringify(ui.calls).includes('accessToken'));
await ui.$('googleConnect').onclick();assert.equal(ui.popup.location.href,'https://accounts.google.com/test');
await ui.listener({origin:'https://attacker.test',source:ui.popup,data:{type:'dany-google-connected',ok:true}});assert(ui.$('googleSync').disabled,'ignore foreign postMessage');
await ui.listener({origin:'https://dany-style.danystyle.workers.dev',source:ui.popup,data:{type:'dany-google-connected',ok:true}});assert(!ui.$('googleSync').disabled);
await ui.$('googleLogout').onclick();assert(ui.$('googleSync').disabled);assert(ui.$('googleStatus').textContent.includes('запазени'));assert(ui.calls.some(x=>x.path.endsWith('/logout')));
const unconfigured=await boot(false,false);assert(unconfigured.$('googleConnect').disabled);assert(unconfigured.$('googleStatus').textContent.includes('GOOGLE_CALENDAR_CLIENT_SECRET'));
assert(!/localStorage|sessionStorage|access_token|refresh_token/.test(code));
console.log('PASS: persistent account reload without Google popup, saved calendar selection, manual sync, conflict warning, origin/source-checked callback, explicit logout and no browser token storage.');
