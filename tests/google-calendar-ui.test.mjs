import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../assets/google-calendar-admin.js',import.meta.url),'utf8');
async function boot(clientId='test-client'){
 const elements=new Map();const $=id=>{if(!elements.has(id))elements.set(id,{textContent:'',disabled:false,hidden:false,value:'',options:[],style:{display:'block'},replaceChildren(){this.options=[];this.value=''},add(o){this.options.push(o)}});return elements.get(id)};
 const calls=[];let config,requestOptions,refreshed=0;
 const google={accounts:{oauth2:{initTokenClient(c){config=c;return {requestAccessToken(o){requestOptions=o}}},hasGrantedAllScopes(){return true}}}};
 const api=async(path,method,body)=>{calls.push({path,body});if(path.endsWith('/status'))return {version:1,clientId,calendar_id:'work',calendar_name:'Work',last_sync:Date.now(),range_to:'2027-12-01'};if(path.endsWith('/calendars'))return {items:[{id:'work',name:'Work'}]};if(path.endsWith('/sync'))return {events:3,calendarName:'Work',from:'2026-12-10',to:'2027-12-15',last_sync:Date.now(),conflicts:1};return {ok:true}};
 const window={danyGoogleCalendar:{api,refresh:async()=>refreshed++}};
 vm.runInNewContext(code,{window,google,document:{getElementById:$,createElement:()=>({}),head:{append(s){s.onload()}}},Option:class{constructor(text,value){this.text=text;this.value=value}},Date,Number,Error,confirm:()=>true});
 for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));
 return {$,calls,get config(){return config},get requestOptions(){return requestOptions},get refreshed(){return refreshed}};
}
const ui=await boot();assert(!ui.$('googleConnect').disabled);assert(!ui.calls.some(x=>x.path.endsWith('/sync')));
ui.$('googleConnect').onclick();assert.equal(ui.requestOptions.prompt,'select_account');assert(ui.$('googleSync').disabled);
await ui.config.callback({access_token:'secret-test-token',expires_in:3600});assert.equal(ui.$('googleCalendar').value,'work');
await ui.$('googleSync').onclick();for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));assert.equal(ui.calls.filter(x=>x.path.endsWith('/sync')).length,1);assert.equal(ui.refreshed,1);assert(ui.$('googleStatus').textContent.includes('застъпват'));
await ui.$('googleDisconnect').onclick();assert.equal(ui.refreshed,2);assert(ui.$('googleCalendarLabel').hidden);
ui.$('googleSync').onclick();assert.equal(ui.requestOptions.prompt,'');await ui.config.callback({error:'access_denied'});assert(ui.$('googleStatus').textContent.includes('Не е дадено'));assert(!ui.$('googleSync').disabled);
const unconfigured=await boot('');assert(unconfigured.$('googleConnect').disabled);assert(unconfigured.$('googleStatus').textContent.includes('GOOGLE_CALENDAR_CLIENT_ID'));
assert(!/localStorage|sessionStorage/.test(code));
console.log('PASS: Google UI permission flow, calendar choice, manual sync only, conflict warning, disconnect, denied permission recovery, unconfigured state and no token persistence.');
