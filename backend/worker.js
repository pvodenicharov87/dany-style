var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
// src/worker.js
var TIMES = Array.from({length:15},(_,i)=>{const m=600+i*30;return String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0")});
const SCHEDULE_VERSION = "service-duration-v1";
const SERVICES = [{"id": "ingrown", "bg": "Впит нокът", "en": "Ingrown toenail", "durations": [30, 60]}, {"id": "onycholysis", "bg": "Онихолиза", "en": "Onycholysis", "durations": [30, 60]}, {"id": "thickened", "bg": "Удебелени и деформирани нокти", "en": "Thickened and deformed nails", "durations": [40, 80]}, {"id": "fungal", "bg": "Гъбични изменения по ноктите", "en": "Fungal nail changes", "durations": [40, 60]}, {"id": "hyperkeratosis", "bg": "Хиперкератоза", "en": "Hyperkeratosis", "durations": [30, 60]}, {"id": "niti", "bg": "Корекция с NiTi", "en": "NiTi nail correction", "durations": [30]}, {"id": "gel-polish", "bg": "Гел лак", "en": "Gel polish", "durations": [90]}, {"id": "natural-gel", "bg": "Гел лак върху естествен нокът", "en": "Gel polish on natural nails", "durations": [90], "price": 30}, {"id": "extensions", "bg": "Изграждане с гел", "en": "Gel nail extensions", "durations": [165]}, {"id": "medical-pedicure", "bg": "Медицински педикюр мъже", "en": "Medical pedicure for men", "durations": [90], "price": 40}, {"id": "medical-pedicure-women", "bg": "Медицински педикюр жени", "en": "Medical pedicure for women", "durations": [90], "price": 35}, {"id": "pedicure-gel-polish", "bg": "Педикюр с гел лак", "en": "Pedicure with gel polish", "durations": [90], "price": 30}];
const LEGACY_TIMES = ["10:00","11:30","13:00","14:30","16:00","17:30"];
const APPOINTMENT_MINUTES = 90;
var json =  __name((v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } }), "json");
var err =  __name((message, status = 400) => json({ error: message }, status), "err");
var safe =  __name((s, max = 2e3) => String(s ?? "").trim().slice(0, max), "safe");
var validDate =  __name((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T12:00:00Z")) && ( new Date(s + "T12:00:00Z")).toISOString().slice(0, 10) === s, "validDate");
var validTime =  __name((s) => TIMES.includes(s), "validTime");
var validEmail =  __name((s) => !s || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length < 160, "validEmail");
var localDate =  __name(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit" }).format( new Date()), "localDate");
var future =  __name((s) => validDate(s) && s >= localDate() && s <= new Date(Date.now() + 370 * 864e5).toISOString().slice(0, 10), "future");
var b64 =  __name((u) => btoa(String.fromCharCode(...u)), "b64");
async function sign(payload, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const msg = b64(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return msg + "." + b64(new Uint8Array(sig)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
__name(sign, "sign");
async function verify(token, secret) {
  try {
    const [msg, sig] = token.split(".");
    if (!msg || !sig) return false;
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(msg), (c) => c.charCodeAt(0))));
    if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) return false;
    return (await sign(payload, secret)).split(".")[1] === sig;
  } catch {
    return false;
  }
}
__name(verify, "verify");
async function sendMail(env, subject, body, clientEmail, attachments = [], cancellation = null, delivery = null) {
  if (delivery) Object.assign(delivery,{adminAttempted:0,adminAccepted:0,clientAttempted:false,clientAccepted:false,failures:[]});
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) {if(delivery)delivery.failures.push({role:"configuration",code:"email_not_configured"});return false;}
  const recipients = [...new Set((env.NOTIFY_EMAILS || "").split(",").map(x => x.trim()).filter(Boolean))];
  if (!recipients.length && !cancellation) {if(delivery)delivery.failures.push({role:"configuration",code:"notify_recipients_missing"});return false;}
  const text = body.split("\n").filter(line => !/^Номер:/.test(line)).join("\n");
  const fields = {};
  for (const line of text.split("\n")) {
    const match = line.match(/^([^:]+):\s*(.*)$/);
    if (match) fields[match[1]] = match[2];
  }
  const booking = subject.startsWith("Резервация") || Boolean(cancellation);
  const date = fields[booking ? "Дата" : "Предпочитана дата"] || "";
  const prettyDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split("-").reverse().join(".") : date;
  const clientSubject = cancellation ? "Dany Style — отмяна на Вашия час" : booking ? "Dany Style — потвърждение на Вашия час" : "Dany Style — получихме Вашата заявка";
  const greeting = fields["Име"] ? "Здравейте, " + fields["Име"] + "," : "Здравейте,";
  const intro = cancellation ? "Уведомяваме Ви, че Вашата резервация в Dany Style е отменена." : booking
    ? "Благодарим Ви за доверието. Вашият час в Dany Style е запазен."
    : "Благодарим Ви за заявката за домашно посещение. Ще се свържа с Вас, за да уточним подробностите и да потвърдим удобен час. Това писмо не е потвърждение на резервация.";
  const rows = booking
    ? [["Дата", prettyDate], ["Час", fields["Час"]], ["Продължителност", fields["Продължителност"]], ["Услуга / бележка", fields["Услуга"]]]
    : [["Предпочитана дата", prettyDate], ["Адрес", fields["Адрес"]]];
  const details = rows.filter(([, value]) => value);
  const closing = cancellation ? "Ще се радвам да изберете нов удобен час през сайта или да се свържете с мен на 0897 001 475." : booking
    ? "Очаквам Ви! Ако се налага промяна или отмяна на часа, моля свържете се с мен на 0897 001 475."
    : "Ако имате допълнителни въпроси, можете да се свържете с мен на 0897 001 475.";
  const reason = cancellation ? String(cancellation.reason || "").trim() : "";
  const cancellationNote = cancellation ? [...(reason ? ["Причина: " + reason] : []), "Молим за извинение."].join("\n") : "";
  const signature = "Поздрави,\nДаниела Ангелова\nПодолог | Dany Style";
  const clientText = ["Dany Style", "", greeting, "", intro, "", ...details.map(([label,value]) => label + ": " + value), ...(booking ? ["Адрес: гр. Пловдив, ж.к. Тракия, ул. Съединение 45"] : []), "", closing, ...(cancellation ? ["", cancellationNote] : []), "", signature, "https://www.dany.style/"].join("\n");
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const html = `<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#fbf5f7;color:#493641;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fbf5f7"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #eedde4;border-radius:16px"><tr><td style="padding:28px 24px 20px;border-bottom:1px solid #eedde4"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td><img src="https://www.dany.style/assets/home-0.png" width="72" height="72" alt="Лого Dany Style" style="display:block;width:72px;height:72px;border:0"></td><td style="padding-left:16px"><strong style="font-family:Georgia,serif;font-size:27px;color:#8b526c">Dany Style</strong><br><span style="font-size:13px;color:#77616d">Подологична грижа · Даниела Ангелова</span></td></tr></table></td></tr><tr><td style="padding:26px 24px;font-size:16px;line-height:1.65"><p style="margin:0 0 18px">${escape(greeting)}</p><p style="margin:0 0 22px">${escape(intro)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fcf4f7;border-radius:10px">${details.map(([label,value]) => `<tr><td style="padding:10px 14px;vertical-align:top;font-size:14px;color:#765368;width:34%">${escape(label)}</td><td style="padding:10px 14px;font-size:15px;overflow-wrap:anywhere">${escape(value)}</td></tr>`).join("")}</table>${booking ? '<p style="font-size:14px;color:#77616d;margin:18px 0">гр. Пловдив, ж.к. Тракия<br>ул. Съединение 45</p>' : ''}<p style="margin:22px 0">${escape(closing)}</p>${cancellation ? `<p style="margin:22px 0;white-space:pre-wrap;overflow-wrap:anywhere">${escape(cancellationNote)}</p>` : ""}${cancellation ? '<p style="margin:22px 0"><a href="https://www.dany.style/#rezervacii" style="display:inline-block;background:#8b526c;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none">Изберете нов час</a></p>' : ""}<p style="margin:0">Поздрави,<br><strong style="color:#8b526c">Даниела Ангелова</strong><br><span style="font-size:14px;color:#77616d">Подолог | Dany Style</span></p></td></tr><tr><td style="padding:18px 24px;border-top:1px solid #eedde4;font-size:13px;color:#77616d"><a href="tel:+359897001475" style="color:#8b526c">0897 001 475</a> &nbsp;·&nbsp; <a href="https://www.dany.style/" style="color:#8b526c">www.dany.style</a></td></tr></table></td></tr></table></body></html>`;
  const send = async (to, sub, plain, files = [], markup, role = "admin") => {
    if(delivery){if(role==="client")delivery.clientAttempted=true;else delivery.adminAttempted++;}
    try {
      const payload = {from: env.MAIL_FROM, to: [to], subject: sub, text: plain};
      if (files.length) payload.attachments = files;
      if (markup) payload.html = markup;
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json"},
        body: JSON.stringify(payload),
        ...(delivery ? {signal:AbortSignal.timeout(15000)} : {})
      });
      if (!response.ok) {
        console.error("Email provider error", response.status);
        if(delivery){
          const detail=await response.json().catch(()=>({}));
          const code=homeMailErrorCode(response.status,detail);
          delivery.failures.push({role,status:response.status,code});
          console.error("DanyStyle home email",JSON.stringify({role,status:response.status,code}));
        }
      }else if(delivery){if(role==="client")delivery.clientAccepted=true;else delivery.adminAccepted++;}
      return response.ok;
    } catch(e) {
      console.error("Email delivery request failed");
      if(delivery)delivery.failures.push({role,code:e?.name==="TimeoutError"||e?.name==="AbortError"?"email_request_timeout":"email_network_error"});
      return false;
    }
  };
  const results = cancellation ? [] : await Promise.all(recipients.map(to => send(to, subject, text, attachments)));
  const clientSent = clientEmail ? await send(clientEmail, clientSubject, clientText, [], html, "client") : true;
  return results.every(Boolean) && clientSent;
}
__name(sendMail, "sendMail");

// Only return allowlisted categories: never provider text, addresses, form data or keys.
function homeMailErrorCode(status,detail){
 const name=String(detail?.name||detail?.code||"");
 const message=String(detail?.message||"");
 if(status===401||/api key.*(?:invalid|not active|suspended)|invalid.*api key/i.test(message))return "invalid_api_key";
 if(/only send testing emails|testing emails.*own email/i.test(message))return "test_mode_restriction";
 if(/domain.*not verified|verify.*domain|sender.*not verified/i.test(message))return "unverified_sender";
 if(["daily_quota_exceeded","monthly_quota_exceeded","rate_limit_exceeded","invalid_attachment"].includes(name))return name;
 if(status===429)return "email_limit_exceeded";
 if(status>=500)return "provider_unavailable";
 return "provider_rejected";
}
function homeMailError(delivery){
 const failed=delivery.failures.find(x=>x.role!=="client")||delivery.failures[0];
 const code=failed?.code||"provider_rejected";
 const messages={
  email_not_configured:"Изпращането на имейли още не е настроено.",
  notify_recipients_missing:"Няма настроен получател за заявките.",
  invalid_api_key:"Ключът за изпращане на имейли е невалиден или неактивен.",
  test_mode_restriction:"Имейл услугата е ограничена до тестови получатели.",
  unverified_sender:"Домейнът на имейл изпращача не е потвърден при доставчика.",
  daily_quota_exceeded:"Дневният лимит за имейли е достигнат.",
  monthly_quota_exceeded:"Месечният лимит за имейли е достигнат.",
  rate_limit_exceeded:"Твърде много имейли се изпращат едновременно. Опитайте след малко.",
  email_limit_exceeded:"Достигнат е лимит на имейл услугата.",
  invalid_attachment:"Имейл услугата отказа приложената снимка.",
  provider_unavailable:"Имейл услугата е временно недостъпна.",
  email_request_timeout:"Имейл услугата не отговори навреме.",
  email_network_error:"Няма връзка с имейл услугата.",
  provider_rejected:"Имейл услугата отказа изпращането."
 };
 return (messages[code]||messages.provider_rejected)+" Код: "+code+". За връзка: 0897 001 475.";
}

const minutes = t => Number(t.slice(0,2))*60+Number(t.slice(3));
const durationOf = row => Number(row.duration_minutes) > 0 ? Number(row.duration_minutes) : (row.kind === "booked" || LEGACY_TIMES.includes(row.time) ? 90 : 60);
const overlaps = (time,row,duration=APPOINTMENT_MINUTES) => minutes(time) < minutes(row.time)+durationOf(row) && minutes(row.time) < minutes(time)+duration;
const scheduleInfo = {scheduleVersion:SCHEDULE_VERSION,times:TIMES,appointmentMinutes:APPOINTMENT_MINUTES,stepMinutes:30,adminBlockMinutes:90,services:SERVICES,cancellationEmailVersion:1,bookingDetailsVersion:1};
const expandSlots = rows => rows.flatMap(row => TIMES.filter(time=>overlaps(time,row,30)).map(time=>({date:row.date,time})));
const schemaChecks = new WeakMap();
async function ensureScheduleSchema(db) {
  if (!schemaChecks.has(db)) schemaChecks.set(db,(async()=>{
    await ensureGoogleSchema(db);
    const columns = await db.prepare("PRAGMA table_info(slots)").all();
    for(const [name,type] of [['duration_minutes','INTEGER'],['created_at','INTEGER'],['source','TEXT']]){
      if(!columns.results.some(c=>c.name===name)){
        try{await db.prepare('ALTER TABLE slots ADD COLUMN '+name+' '+type).run()}
        catch(e){const current=await db.prepare('PRAGMA table_info(slots)').all();if(!current.results.some(c=>c.name===name))throw e}
      }
    }
  })().catch(e=>{schemaChecks.delete(db);throw e}));
  await schemaChecks.get(db);
}
// The overlap predicate and insertion run in ONE SQLite statement. Different
// start times therefore cannot race past a separate JavaScript availability check.
const SQL_MINUTES = "(CAST(substr(time,1,2) AS INTEGER)*60+CAST(substr(time,4,2) AS INTEGER))";
const SQL_DURATION = "COALESCE(duration_minutes,CASE WHEN kind='booked' OR time IN ('10:00','11:30','13:00','14:30','16:00','17:30') THEN 90 ELSE 60 END)";
const CONFLICT_SQL = `SELECT 1 FROM (SELECT date,time,kind,duration_minutes FROM slots UNION ALL SELECT date,time,'google',duration_minutes FROM dany_google_busy UNION ALL SELECT date,'00:00','blocked',1440 FROM dany_closed_days) WHERE date=? AND ${SQL_MINUTES}<? AND ${SQL_MINUTES}+${SQL_DURATION}>?`;
async function insertBooking(env,date,time,booking) {
  const result=await env.DB.prepare(`INSERT INTO slots(date,time,kind,id,name,phone,email,service,duration_minutes,created_at,source) SELECT ?,?,'booked',?,?,?,?,?,?,?,? WHERE NOT EXISTS (${CONFLICT_SQL})`)
    .bind(date,time,booking.id,booking.name,booking.phone||"",booking.email||"",booking.service||"",booking.duration||90,Date.now(),booking.source||"website",date,minutes(time)+(booking.duration||90),minutes(time)).run();
  return result.meta.changes === 1;
}
function selection(b) {
  if (!b.serviceId) {
    if (b.quantity !== undefined || b.duration_minutes !== undefined) return null;
    return {service:safe(b.service,1000),duration:90};
  }
  const item=SERVICES.find(s=>s.id===b.serviceId), quantity=Number(b.quantity ?? 1);
  if (!item || !Number.isInteger(quantity) || quantity<1 || quantity>item.durations.length) return null;
  return {service:item.bg+(item.variants?` — ${item.variants[quantity-1].bg} — ${item.variants[quantity-1].price} €`:item.price?` — ${item.price} €`:item.durations.length>1?` — ${quantity} бр.`:"")+(safe(b.notes,700)?" • "+safe(b.notes,700):""),duration:item.durations[quantity-1]};
}
function publicAvailability(rows,from,to) {
  const out=[];
  for(let date=from;date<=to;date=new Date(Date.parse(date+"T12:00:00Z")+86400000).toISOString().slice(0,10)) {
    for(const time of TIMES) out.push({date,time,services:SERVICES.map(s=>({id:s.id,quantities:s.durations.map((duration,i)=>({quantity:i+1,duration})).filter(q=>!rows.some(x=>x.date===date&&overlaps(time,x,q.duration)))})).filter(s=>s.quantities.length)});
  }
  return out;
}
function blockStatement(db,date,time,duration=30) {
  return db.prepare(`INSERT INTO slots(date,time,kind,duration_minutes) SELECT ?,?,'blocked',? WHERE NOT EXISTS (${CONFLICT_SQL})`)
    .bind(date,time,duration,date,minutes(time)+duration,minutes(time));
}

// Transactional SMS: Mobica v2, one short Unicode message per recipient.
// Secrets live only in Worker environment variables; SMS stays off until configured.
function smsPhone(value) {
  let phone=String(value||"").replace(/[\s().-]/g,"");
  if(phone.startsWith("+"))phone=phone.slice(1);
  if(phone.startsWith("00"))phone=phone.slice(2);
  if(/^0[789]\d{8}$/.test(phone))phone="359"+phone.slice(1);
  if(/^3590[789]\d{8}$/.test(phone))phone="359"+phone.slice(4);
  if(/^3204\d{8}$/.test(phone))phone="32"+phone.slice(3);
  return /^(?:359(?:87|88|89|98|99)\d{7}|324\d{8})$/.test(phone)?phone:null;
}
const smsLimit=env=>{const n=Number(env.SMS_MAX_MESSAGES||100);return Number.isInteger(n)&&n>=1&&n<=10000?n:100};
const smsConfigured=env=>env.SMS_ENABLED==="true"&&Boolean(env.MOBICA_USER)&&Boolean(env.MOBICA_PASSWORD)&&Boolean(smsPhone(env.SMS_ADMIN_PHONE));
const smsSchema=new WeakMap();
async function ensureSmsSchema(db){
  if(!smsSchema.has(db))smsSchema.set(db,db.prepare("CREATE TABLE IF NOT EXISTS dany_sms_log (message_key TEXT PRIMARY KEY,event TEXT NOT NULL,recipient_role TEXT NOT NULL,created_at INTEGER NOT NULL,status TEXT NOT NULL,provider_code TEXT)").run().catch(e=>{smsSchema.delete(db);throw e}));
  await smsSchema.get(db);
}
function smsMessage(event,booking,role){
  if(event==="request")return role==="client"?"Dany Style: Получихме заявката Ви. Ще се свържем с Вас.":"Dany Style: Нова заявка. Проверете имейла си.";
  const date=String(booking.date).split("-").reverse().join("."),when=date+", "+booking.time;
  if(role==="client")return event==="booked"?"Dany Style: Часът Ви е запазен за "+when+".":"Dany Style: Отменен час за "+date+" "+booking.time+".\nМолим за извинение.";
  const phone=smsPhone(booking.phone),contact=phone?"0"+phone.slice(3):"няма";
  return event==="booked"?"Dany Style: Нов час "+when+". Тел. "+contact:"Dany Style: Отменен час "+when+".";
}
async function sendSmsOnce(env,event,booking,role,phone){
  if(!phone)return "unsupported_phone";
  const message=smsMessage(event,booking,role);
  // Mobica documents67 Unicode characters per part. Never allow a paid second part.
  if(message.length>67)return "too_long";
  const key=booking.id+":"+event+":"+role;
  try{
    await ensureSmsSchema(env.DB);
    // Reservation of quota and deduplication happen atomically, including across isolates.
    const claimed=await env.DB.prepare("INSERT INTO dany_sms_log(message_key,event,recipient_role,created_at,status) SELECT ?,?,?,?, 'reserved' WHERE NOT EXISTS(SELECT 1 FROM dany_sms_log WHERE message_key=?) AND (SELECT COUNT(*) FROM dany_sms_log)<?").bind(key,event,role,Date.now(),key,smsLimit(env)).run();
    if(!claimed.meta.changes){const prior=await env.DB.prepare("SELECT status FROM dany_sms_log WHERE message_key=?").bind(key).first();return prior?prior.status:"quota_reached"}
    let status="unknown",providerCode="";
    try{
      const bytes=new TextEncoder().encode(String(env.MOBICA_USER)+":"+String(env.MOBICA_PASSWORD));
      const response=await fetch("https://gate.mobica.bg/v2/multi/json/sms.php",{method:"POST",headers:{Authorization:"Basic "+b64(bytes),Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify({sms:[{idd:key,phone,message}]}),signal:AbortSignal.timeout(10000)});
      const result=await response.json().catch(()=>null);
      providerCode=String(result?.code||response.status).slice(0,20);
      status=response.ok&&Number(result?.code)===1004?"accepted":(result?.code?"rejected":"unknown");
    }catch{status="unknown"}
    await env.DB.prepare("UPDATE dany_sms_log SET status=?,provider_code=? WHERE message_key=?").bind(status,providerCode,key).run();
    return status;
  }catch{console.error("SMS notification processing failed");return "unconfirmed"}
}
async function notifySms(env,event,booking){
  if(!smsConfigured(env))return {enabled:false};
  const clientPhone=smsPhone(booking.phone),adminPhone=smsPhone(env.SMS_ADMIN_PHONE);
  // The client has priority when only one message remains in the100-message limit.
  const client=await sendSmsOnce(env,event,booking,"client",clientPhone);
  const admin=event==="cancelled"?"not_required":clientPhone===adminPhone?"same_recipient":await sendSmsOnce(env,event,booking,"admin",adminPhone);
  const extraPhone=smsPhone(env.SMS_ADMIN_PHONE_EXTRA);
  const adminExtra=event==="cancelled"?"not_required":!extraPhone?"not_configured":extraPhone===clientPhone||extraPhone===adminPhone?"same_recipient":await sendSmsOnce(env,event,booking,"admin_extra",extraPhone);
  return {enabled:true,client,admin,adminExtra};
}
async function smsOverview(env){
  await ensureSmsSchema(env.DB);
  const row=await env.DB.prepare("SELECT COUNT(*) AS used FROM dany_sms_log").first();
  const used=Number(row?.used||0),limit=smsLimit(env);
  return {enabled:smsConfigured(env),provider:"mobica",limit,used,remaining:Math.max(0,limit-used)};
}

const ANALYTICS_PAGES=new Set(["/","/index.html","/en/index.html","/za-daniela.html","/en/about-daniela.html","/medicinski-pedikyur-po-domovete-plovdiv.html","/en/home-visit-medical-pedicure-plovdiv.html","/vpit-nokat.html","/en/ingrown-toenail.html","/gabichni-izmenenia.html","/en/nail-changes.html","/oniholiza.html","/en/onycholysis.html","/udebeleni-nokti.html","/en/thickened-toenails.html","/niti.html","/en/niti-nail-correction.html","/gel-estestven-nokat.html","/en/gel-natural-nails.html","/izgrazhdane-gel.html","/en/gel-nail-extensions.html","/gellak.html","/en/gel-polish.html","/hiperkeratoza.html","/en/hyperkeratosis.html"]);
const analyticsSchema=new WeakMap();
async function ensureAnalytics(db){
 if(!analyticsSchema.has(db))analyticsSchema.set(db,db.prepare('CREATE TABLE IF NOT EXISTS site_analytics (day TEXT NOT NULL,hour INTEGER NOT NULL,event TEXT NOT NULL,page TEXT NOT NULL,country TEXT NOT NULL,city TEXT NOT NULL,referrer TEXT NOT NULL,total INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,hour,event,page,country,city,referrer))').run().catch(e=>{analyticsSchema.delete(db);throw e}));
 await analyticsSchema.get(db);
}
const analyticsRate=new Map();
function analyticsAllowed(request){
 const ua=request.headers.get('user-agent')||'';if(/bot|crawler|spider|headless|preview/i.test(ua))return false;
 const ip=request.headers.get('CF-Connecting-IP')||'unknown',now=Date.now(),prior=analyticsRate.get(ip);
 if(prior&&now-prior.at<60000){if(prior.count>=40)return false;prior.count++}else analyticsRate.set(ip,{at:now,count:1});
 if(analyticsRate.size>2000)analyticsRate.clear();return true;
}
const visitSchema=new WeakMap();
async function ensureVisits(db){
 if(!visitSchema.has(db))visitSchema.set(db,(async()=>{
 await db.prepare('CREATE TABLE IF NOT EXISTS site_visits (id TEXT PRIMARY KEY,day TEXT NOT NULL,started_at INTEGER NOT NULL,last_seen INTEGER NOT NULL,country TEXT NOT NULL,city TEXT NOT NULL,referrer TEXT NOT NULL)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS site_visits_day ON site_visits(day)').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS site_visit_visitors(visit_id TEXT PRIMARY KEY,visitor_key TEXT NOT NULL)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS site_visit_visitors_browser ON site_visit_visitors(visitor_key)').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS site_visit_daily (day TEXT PRIMARY KEY,total INTEGER NOT NULL)').run();
 await db.prepare('INSERT OR IGNORE INTO site_visit_daily(day,total) SELECT day,COUNT(*) FROM site_visits GROUP BY day').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS site_visit_events (id TEXT PRIMARY KEY,visit_id TEXT NOT NULL,at INTEGER NOT NULL,event TEXT NOT NULL,page TEXT NOT NULL)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS site_visit_events_visit ON site_visit_events(visit_id,at)').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS site_visit_pages(id TEXT PRIMARY KEY,visit_id TEXT NOT NULL,page TEXT NOT NULL,opened_at INTEGER NOT NULL,last_seen INTEGER NOT NULL,active_ms INTEGER NOT NULL DEFAULT 0)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS site_visit_pages_visit ON site_visit_pages(visit_id,opened_at)').run();
 await db.prepare('CREATE TABLE IF NOT EXISTS site_visit_page_bases(id TEXT PRIMARY KEY,base_ms INTEGER NOT NULL)').run();
 })().catch(e=>{visitSchema.delete(db);throw e}));await visitSchema.get(db);
}
// Entry records cannot be joined to subsequent browsing: no client identifier is received.
async function recordEntry(env,body,geo,day){
 if(body.mode!=='entries-v2'||body.event!=='pageview'||body.entry!==true||geo.referrer==='Вътрешна страница')return;
 await ensureVisits(env.DB);const now=Date.now(),id=crypto.randomUUID();
 await env.DB.batch([
 env.DB.prepare('INSERT INTO site_visits(id,day,started_at,last_seen,country,city,referrer) VALUES(?,?,?,?,?,?,?)').bind(id,day,now,now,geo.country,geo.city,geo.referrer),
 env.DB.prepare('INSERT INTO site_visit_daily(day,total) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET total=total+1').bind(day),
 env.DB.prepare('INSERT INTO site_visit_events(id,visit_id,at,event,page) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),id,now,'pageview',body.page)
 ]);
 await env.DB.prepare('DELETE FROM site_visit_events WHERE at<?').bind(now-30*864e5).run();
 await env.DB.prepare('DELETE FROM site_visits WHERE last_seen<?').bind(now-30*864e5).run();
}
const visitUuid=value=>/^[-a-f0-9]{36}$/.test(value||'');
const ANALYTICS_RESET='visits-reset-2026-11-06-v6';
const analyticsReady=new WeakMap();
async function ensureAnalyticsReady(db){
 if(!analyticsReady.has(db))analyticsReady.set(db,(async()=>{
 await ensureAnalytics(db);await ensureVisits(db);
 await db.prepare('CREATE TABLE IF NOT EXISTS site_analytics_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)').run();
 // Explicitly authorized reset, once per database, atomic across analytics tables only.
 const statements=['site_visit_page_bases','site_visit_pages','site_visit_events','site_visits','site_visit_daily','site_analytics'].map(table=>db.prepare('DELETE FROM '+table+' WHERE NOT EXISTS (SELECT 1 FROM site_analytics_meta WHERE key=?)').bind(ANALYTICS_RESET));
 statements.push(db.prepare('INSERT OR IGNORE INTO site_analytics_meta(key,value) VALUES(?,?)').bind(ANALYTICS_RESET,String(Date.now())));
 await db.batch(statements);
 })().catch(e=>{analyticsReady.delete(db);throw e}));await analyticsReady.get(db);
}
async function analyticsScopedId(kind,id,day){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ANALYTICS_RESET+':'+kind+':'+day+':'+id));const h=Array.from(new Uint8Array(bytes)).slice(0,16).map(n=>n.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
async function recordLinkedVisit(env,body,geo,day){
 if(!visitUuid(body.visitId)||!visitUuid(body.viewId)||!visitUuid(body.eventId)||!Number.isInteger(body.activeMs)||body.activeMs<0||body.activeMs>86400000)return false;
 await ensureAnalyticsReady(env.DB);const now=Date.now(),visitId=await analyticsScopedId('visit',body.visitId,day),viewId=await analyticsScopedId('view',body.viewId,day);
 const statements=[
 env.DB.prepare('INSERT OR IGNORE INTO site_visits(id,day,started_at,last_seen,country,city,referrer) VALUES(?,?,?,?,?,?,?)').bind(visitId,day,now,now,geo.country,geo.city,geo.referrer),
 env.DB.prepare('INSERT INTO site_visit_daily(day,total) SELECT ?,1 WHERE changes()=1 ON CONFLICT(day) DO UPDATE SET total=total+1').bind(day),
 env.DB.prepare('UPDATE site_visits SET last_seen=MAX(last_seen,?) WHERE id=?').bind(now,visitId),
 env.DB.prepare('INSERT OR IGNORE INTO site_visit_page_bases(id,base_ms) VALUES(?,?)').bind(viewId,body.event==='pageview'?0:body.activeMs),
 env.DB.prepare('INSERT OR IGNORE INTO site_visit_pages(id,visit_id,page,opened_at,last_seen,active_ms) SELECT ?,?,?,?,?,0 WHERE (SELECT COUNT(*) FROM site_visit_pages WHERE visit_id=?)<500').bind(viewId,visitId,body.page,now,now,visitId),
 // Also establishes the visible page when a tab continues into a new calendar day.
 env.DB.prepare("INSERT OR IGNORE INTO site_visit_events(id,visit_id,at,event,page) SELECT ?,?,?,'pageview',? WHERE (SELECT COUNT(*) FROM site_visit_events WHERE visit_id=?)<500").bind(viewId,visitId,now,body.page,visitId),
 env.DB.prepare('UPDATE site_visit_pages SET active_ms=MAX(active_ms,MIN(MAX(0,?-(SELECT base_ms FROM site_visit_page_bases WHERE id=?)),MAX(0,?-opened_at))),last_seen=MAX(last_seen,?) WHERE id=? AND visit_id=? AND page=?').bind(body.activeMs,viewId,now,now,viewId,visitId,body.page)
 ];
 if(!['pageview','heartbeat'].includes(body.event))statements.push(env.DB.prepare('INSERT OR IGNORE INTO site_visit_events(id,visit_id,at,event,page) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM site_visit_events WHERE visit_id=?)<500').bind(await analyticsScopedId('event',body.eventId,day),visitId,now,body.event,body.page,visitId));
 if(visitUuid(body.visitorId))statements.push(env.DB.prepare('INSERT OR IGNORE INTO site_visit_visitors(visit_id,visitor_key) VALUES(?,?)').bind(visitId,await analyticsScopedId('browser',body.visitorId,'browser-v1')));
 await env.DB.batch(statements);
 await env.DB.prepare('DELETE FROM site_visit_pages WHERE last_seen<?').bind(now-30*864e5).run();
 await env.DB.prepare('DELETE FROM site_visit_page_bases WHERE NOT EXISTS (SELECT 1 FROM site_visit_pages WHERE site_visit_pages.id=site_visit_page_bases.id)').run();
 await env.DB.prepare('DELETE FROM site_visit_events WHERE at<?').bind(now-30*864e5).run();
 await env.DB.prepare('DELETE FROM site_visits WHERE last_seen<?').bind(now-30*864e5).run();
 await env.DB.prepare('DELETE FROM site_visit_visitors WHERE NOT EXISTS (SELECT 1 FROM site_visits WHERE site_visits.id=site_visit_visitors.visit_id)').run();return true;
}
async function visitPeriodSummary(db,from,to,total){
 const recorded=await db.prepare('SELECT COUNT(*) AS total FROM site_visits WHERE day BETWEEN ? AND ?').bind(from,to).first();
 const timed=await db.prepare('SELECT COUNT(DISTINCT p.visit_id) AS visits,COALESCE(SUM(p.active_ms),0) AS activeMs FROM site_visit_pages p JOIN site_visits v ON p.visit_id=v.id WHERE v.day BETWEEN ? AND ?').bind(from,to).first();
 const pages=(await db.prepare("SELECT CASE WHEN e.page='/index.html' THEN '/' ELSE e.page END AS page,COUNT(*) AS views FROM site_visit_events e JOIN site_visits v ON e.visit_id=v.id WHERE v.day BETWEEN ? AND ? AND e.event='pageview' GROUP BY CASE WHEN e.page='/index.html' THEN '/' ELSE e.page END ORDER BY MIN(e.at),page").bind(from,to).all()).results;
 const group=async key=>(await db.prepare('SELECT '+key+' AS label,COUNT(*) AS total FROM site_visits WHERE day BETWEEN ? AND ? GROUP BY '+key+' ORDER BY total DESC,label').bind(from,to).all()).results;
 return {summaryVersion:1,pages,activeMs:Number(timed?.visits||0)?Number(timed.activeMs):null,timedVisits:Number(timed?.visits||0),recordedVisits:Number(recorded?.total||0),partial:Number(recorded?.total||0)<total||Number(timed?.visits||0)<Number(recorded?.total||0),sources:await group('referrer'),countries:await group('country'),cities:await group('city')};
}
async function visitReport(url,env){
 const from=url.searchParams.get('from'),to=url.searchParams.get('to');if(!validDate(from)||!validDate(to)||from>to||Date.parse(to)-Date.parse(from)>366*864e5)return err('Изберете валиден период до 367 дни.');
 await ensureAnalyticsReady(env.DB);
 const visitor=url.searchParams.get('visitor');
 if(visitor){
  if(!visitUuid(visitor))return err('Невалиден посетител.');
  const filter=' FROM site_visits v LEFT JOIN site_visit_visitors m ON m.visit_id=v.id WHERE v.day BETWEEN ? AND ? AND COALESCE(m.visitor_key,v.id)=?';
  const count=await env.DB.prepare('SELECT COUNT(*) AS total'+filter).bind(from,to,visitor).first();
  const items=(await env.DB.prepare('SELECT v.*'+filter+' ORDER BY v.started_at DESC,v.id DESC LIMIT 1000').bind(from,to,visitor).all()).results;
  return json({groupVersion:1,visitorKey:visitor,total:Number(count?.total||0),shown:items.length,items});
 }
 const count=await env.DB.prepare('SELECT COALESCE(SUM(total),0) AS total FROM site_visit_daily WHERE day BETWEEN ? AND ?').bind(from,to).first();
 const visits=(await env.DB.prepare('SELECT v.*, (SELECT COUNT(*) FROM site_visit_events e WHERE e.visit_id=v.id AND e.event=\'pageview\') AS pageviews FROM site_visits v WHERE day BETWEEN ? AND ? ORDER BY started_at DESC LIMIT 100').bind(from,to).all()).results;
 const visitorGroups=(await env.DB.prepare(`WITH ranked AS (
 SELECT v.*,COALESCE(m.visitor_key,v.id) AS visitorKey,ROW_NUMBER() OVER(PARTITION BY COALESCE(m.visitor_key,v.id) ORDER BY v.started_at DESC,v.id DESC) AS rn
 FROM site_visits v LEFT JOIN site_visit_visitors m ON m.visit_id=v.id WHERE v.day BETWEEN ? AND ?
 ) SELECT visitorKey,COUNT(*) AS total,MIN(started_at) AS firstAt,MAX(started_at) AS lastAt,
 MAX(CASE WHEN rn=1 THEN city END) AS city,MAX(CASE WHEN rn=1 THEN country END) AS country,COUNT(*) OVER() AS allGroups
 FROM ranked GROUP BY visitorKey ORDER BY lastAt DESC,visitorKey LIMIT 100`).bind(from,to).all()).results;
 const summary=await visitPeriodSummary(env.DB,from,to,Number(count?.total||0));
 return json({summary,groupVersion:1,visitorGroups,groupedVisitors:Number(visitorGroups[0]?.allGroups||0),visitVersion:3,measurement:'tab-visits',visits:Number(count?.total||0),items:visits,shown:visits.length,retentionDays:30,inactivityMinutes:null,timeZone:'Europe/Sofia'});
}
async function visitDetails(url,env){
 const id=url.searchParams.get('id');if(!/^[-a-f0-9]{36}$/.test(id||''))return err('Невалидно посещение.');await ensureAnalyticsReady(env.DB);
 const events=(await env.DB.prepare('SELECT at,event,page FROM site_visit_events WHERE visit_id=? ORDER BY at,rowid LIMIT 500').bind(id).all()).results;const pages=(await env.DB.prepare('SELECT page,COUNT(*) AS views,SUM(active_ms) AS activeMs,MIN(opened_at) AS firstAt,MAX(last_seen) AS lastAt FROM site_visit_pages WHERE visit_id=? GROUP BY page ORDER BY firstAt').bind(id).all()).results;const pageHistory=(await env.DB.prepare('SELECT page,opened_at AS at,active_ms AS activeMs FROM site_visit_pages WHERE visit_id=? ORDER BY opened_at,rowid LIMIT 500').bind(id).all()).results;return json({detailVersion:4,events,pages,pageHistory,activeMs:pages.reduce((n,p)=>n+Number(p.activeMs),0)});
}

async function collectAnalytics(request,env){
 if(!ALLOWED_ORIGINS.has(request.headers.get('Origin')))return err('Origin required',403);
 if(Number(request.headers.get('content-length')||0)>2048)return err('Too large',413);
 if(!analyticsAllowed(request))return new Response(null,{status:204});
 const raw=await request.text();if(raw.length>2048)return err('Too large',413);
 let body;try{body=JSON.parse(raw)}catch{return err('Invalid event')}
 if(!['pageview','phone_click','booking_click','home_click','heartbeat'].includes(body.event)||!ANALYTICS_PAGES.has(body.page))return err('Invalid event');
 let ref='Директно / неизвестно';try{const u=new URL(String(body.referrer||''));if(['http:','https:'].includes(u.protocol)&&!['www.dany.style','dany.style'].includes(u.hostname))ref=u.hostname.toLowerCase().slice(0,120);else if(['www.dany.style','dany.style'].includes(u.hostname))ref='Вътрешна страница'}catch{}
 await ensureAnalyticsReady(env.DB);
 const cf=request.cf||{},country=/^[A-Z]{2}$/.test(cf.country||'')?cf.country:'Неизвестно',city=safe(cf.city||'Неизвестно',80);
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(Date.now()));const part=t=>parts.find(x=>x.type===t).value,day=part('year')+'-'+part('month')+'-'+part('day'),hour=Number(part('hour'));
 if(body.mode==='visits-v3'){if(!await recordLinkedVisit(env,body,{country,city,referrer:ref},day))return err('Invalid visit');}else await recordEntry(env,body,{country,city,referrer:ref},day);
 if(body.event==='heartbeat')return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 await ensureAnalytics(env.DB);
 await env.DB.prepare('INSERT INTO site_analytics(day,hour,event,page,country,city,referrer,total) VALUES(?,?,?,?,?,?,?,1) ON CONFLICT(day,hour,event,page,country,city,referrer) DO UPDATE SET total=MIN(total+1,1000000)').bind(day,hour,body.event,body.page,country,city,ref).run();
 return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
}
async function analyticsReport(url,env){
 const from=url.searchParams.get('from'),to=url.searchParams.get('to');if(!validDate(from)||!validDate(to)||from>to||Date.parse(to)-Date.parse(from)>366*864e5)return err('Изберете валиден период до 367 дни.');
 await ensureAnalyticsReady(env.DB);
 const rows=(await env.DB.prepare('SELECT day,hour,event,page,country,city,referrer,total FROM site_analytics WHERE day BETWEEN ? AND ?').bind(from,to).all()).results;
 const groups=(key,event='pageview')=>{const map=new Map();for(const row of rows)if(row.event===event){const label=String(row[key]);map.set(label,(map.get(label)||0)+Number(row.total))}return [...map].map(([label,total])=>({label,total})).sort((a,b)=>key==='day'?a.label.localeCompare(b.label):key==='hour'?Number(a.label)-Number(b.label):b.total-a.total).slice(0,key==='day'?367:30)};
 const events={};for(const row of rows)events[row.event]=(events[row.event]||0)+Number(row.total);
 return json({analyticsVersion:1,from,to,timeZone:'Europe/Sofia',pageviews:events.pageview||0,events,pages:groups('page'),countries:groups('country'),cities:groups('city'),sources:groups('referrer'),days:groups('day'),hours:groups('hour'),uniqueVisitors:null,demographicsAvailable:false});
}

// Bundled into worker.js for direct Cloudflare dashboard deployment.
// Access tokens are request-local. Encrypted offline grants are handled by google-connection.js.
const GOOGLE_CALENDAR_VERSION = 2;
async function ensureGoogleSchema(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_google_busy (event_id TEXT NOT NULL,date TEXT NOT NULL,time TEXT NOT NULL,duration_minutes INTEGER NOT NULL,title TEXT NOT NULL,PRIMARY KEY(event_id,date))').run();
  await db.prepare('CREATE INDEX IF NOT EXISTS dany_google_busy_date ON dany_google_busy(date)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_google_state (id INTEGER PRIMARY KEY CHECK(id=1),generation INTEGER NOT NULL DEFAULT 0,calendar_id TEXT,calendar_name TEXT,last_sync INTEGER,range_from TEXT,range_to TEXT)').run();
  await db.prepare('INSERT OR IGNORE INTO dany_google_state(id,generation) VALUES(1,0)').run();
  for(const [table,fields] of [['dany_google_busy',[['calendar_id','TEXT'],['metadata','TEXT'],['entry_type',"TEXT NOT NULL DEFAULT 'reservation'"],['review_state',"TEXT NOT NULL DEFAULT 'accepted'"]]],['dany_google_state',[['refresh_token','TEXT'],['account_email','TEXT'],['connection_version','INTEGER NOT NULL DEFAULT 0'],['auto_last_attempt','INTEGER'],['auto_last_success','INTEGER'],['auto_error','TEXT']]]]) {
    const columns=await db.prepare('PRAGMA table_info('+table+')').all();
    for(const [name,type] of fields)if(!columns.results.some(c=>c.name===name)){
      try{await db.prepare('ALTER TABLE '+table+' ADD COLUMN '+name+' '+type).run()}
      catch(e){const current=await db.prepare('PRAGMA table_info('+table+')').all();if(!current.results.some(c=>c.name===name))throw e}
    }
  }
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_google_excluded(calendar_id TEXT NOT NULL,event_id TEXT NOT NULL,cancelled_at INTEGER NOT NULL,PRIMARY KEY(calendar_id,event_id))').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_google_oauth(state TEXT PRIMARY KEY,verifier TEXT NOT NULL,origin TEXT NOT NULL,expires INTEGER NOT NULL,connection_version INTEGER NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_closed_days(date TEXT PRIMARY KEY,created_at INTEGER NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_google_approved(calendar_id TEXT NOT NULL,event_id TEXT NOT NULL,PRIMARY KEY(calendar_id,event_id))').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS dany_google_released_days(calendar_id TEXT NOT NULL,event_id TEXT NOT NULL,date TEXT NOT NULL,PRIMARY KEY(calendar_id,event_id,date))').run();
  await db.prepare("UPDATE dany_google_busy SET entry_type='block' WHERE time='00:00' AND duration_minutes>=1439").run();
  // Recover complete legacy manual-day closures without guessing from Google appointments.
  await db.prepare("INSERT OR IGNORE INTO dany_closed_days(date,created_at) SELECT date,0 FROM slots WHERE kind='blocked' AND time IN ('10:00','10:30','11:00','11:30','12:00','12:30','13:00','13:30','14:00','14:30','15:00','15:30','16:00','16:30','17:00') GROUP BY date HAVING COUNT(DISTINCT time)=15").run();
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
    const metadata=JSON.stringify({description:safe(event.description,10000),location:safe(event.location,1000),start:event.start,end:event.end,created:event.created||null,updated:event.updated||null,organizer:safe(event.organizer?.email,250),attendees:(event.attendees||[]).slice(0,100).map(a=>({name:safe(a.displayName,250),email:safe(a.email,250),responseStatus:a.responseStatus||''})),htmlLink:/^https:\/\/(?:calendar\.google\.com|www\.google\.com)\//.test(event.htmlLink||'')?event.htmlLink:''});
    if(event.start?.date&&event.end?.date) {
      if(!validDate(event.start.date)||!validDate(event.end.date)||event.end.date<=event.start.date)throw googleFailure('Google върна невалидно целодневно събитие.',502);
      for(let day=event.start.date<from?from:event.start.date;day<event.end.date&&day<=to;day=googleNextDay(day))out.push({event_id:event.id,date:day,time:'00:00',duration_minutes:1440,title,metadata,entry_type:'block'});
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
        if(finish>begin)out.push({event_id:event.id,date:day,time:String(Math.floor(begin/60)).padStart(2,'0')+':'+String(begin%60).padStart(2,'0'),duration_minutes:finish-begin,title,metadata,entry_type:(begin===0&&finish>=1439?'block':'reservation')});
      }
    }
    if(out.length>10000)throw googleFailure('Календарът е твърде голям за еднократен импорт. Изберете отделен работен календар.');
  }
  return out;
}
async function googleBusyRows(db,from,to,admin=false) {
  const rows=await db.prepare('SELECT date,time,duration_minutes'+(admin?',event_id,title,metadata,calendar_id,entry_type,review_state':'')+' FROM dany_google_busy WHERE date BETWEEN ? AND ? ORDER BY date,time').bind(from,to).all();
  const selected=admin?await db.prepare('SELECT calendar_id FROM dany_google_state WHERE id=1').first():null;
  return rows.results.map(row=>{let meta={};try{meta=JSON.parse(row.metadata||'{}')}catch{};return {date:row.date,time:row.time,duration_minutes:row.duration_minutes,kind:admin?(row.entry_type==='block'?'google_block':row.review_state==='pending'?'google_pending':'google'):'google',...(admin?{id:'google:'+row.event_id+':'+row.date,event_id:row.event_id,calendar_id:row.calendar_id||selected?.calendar_id||'',name:row.title,service:meta.description||'Google Calendar',source:'google',entry_type:row.entry_type,review_state:row.review_state,description:meta.description||'',location:meta.location||'',googleStart:meta.start||null,googleEnd:meta.end||null,created_at:meta.created,updated_at:meta.updated,organizer:meta.organizer||'',attendees:meta.attendees||[],htmlLink:meta.htmlLink||''}:{})}});
}
async function googleRoutes(request,env,path,method) {
  const state=()=>env.DB.prepare('SELECT calendar_id,calendar_name,last_sync,range_from,range_to,generation,auto_last_attempt,auto_last_success,auto_error FROM dany_google_state WHERE id=1').first();
  if(method==='GET'&&path==='/api/admin/google/status'){const connection=await env.DB.prepare('SELECT refresh_token,account_email FROM dany_google_state WHERE id=1').first();return json({version:GOOGLE_CALENDAR_VERSION,autoSyncVersion:1,autoIntervalMinutes:15,clientId:env.GOOGLE_CALENDAR_CLIENT_ID||'',persistentConfigured:!!(env.GOOGLE_CALENDAR_CLIENT_ID&&env.GOOGLE_CALENDAR_CLIENT_SECRET&&env.SESSION_SECRET),connected:!!connection?.refresh_token,accountEmail:connection?.account_email||'',...(await state())});}
  if(method!=='POST')return err('Непозната операция',404);
  let body;try{body=await request.json();}catch{return err('Невалидна заявка');}
  if(path==='/api/admin/google/review')return reviewGoogleBooking(env,body);
  if(path==='/api/admin/google/connect')return googleConnect(request,env);
  if(path==='/api/admin/google/logout')return googleLogout(env);
  if(path==='/api/admin/google/disconnect') {
    await env.DB.batch([env.DB.prepare('DELETE FROM dany_google_busy'),env.DB.prepare('UPDATE dany_google_state SET generation=generation+1,calendar_id=NULL,calendar_name=NULL,last_sync=NULL,range_from=NULL,range_to=NULL,auto_last_attempt=NULL,auto_last_success=NULL,auto_error=NULL WHERE id=1')]);
    return json({ok:true});
  }
  try {
    const prior=await state();
    if(body.expectedGeneration!==undefined&&body.expectedGeneration!==prior.generation)return err('Календарът е променен. Обновяването ще се повтори при следващия опит.',409);
    const accessToken=await googleAccessToken(env,body.accessToken);
    const calendars=await googleCalendars(accessToken);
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
    const rows=googleSegments(events,from,to).map(row=>({...row,calendar_id:calendar.id})),generation=prior.generation;
    // One transaction replaces ONLY imported blocks after every Google page succeeded.
    // Generation checks prevent concurrent sync/disconnect from publishing stale data.
    const result=await env.DB.batch([
      env.DB.prepare('DELETE FROM dany_google_busy WHERE (SELECT generation FROM dany_google_state WHERE id=1)=?').bind(generation),
      env.DB.prepare("INSERT INTO dany_google_busy(event_id,date,time,duration_minutes,title,calendar_id,metadata,entry_type,review_state) SELECT json_extract(value,'$.event_id'),json_extract(value,'$.date'),json_extract(value,'$.time'),json_extract(value,'$.duration_minutes'),json_extract(value,'$.title'),json_extract(value,'$.calendar_id'),json_extract(value,'$.metadata'),json_extract(value,'$.entry_type'),CASE WHEN json_extract(value,'$.entry_type')='reservation' AND EXISTS(SELECT 1 FROM dany_closed_days d WHERE d.date=json_extract(value,'$.date')) AND NOT EXISTS(SELECT 1 FROM dany_google_approved a WHERE a.calendar_id=json_extract(value,'$.calendar_id') AND a.event_id=json_extract(value,'$.event_id')) THEN 'pending' ELSE 'accepted' END FROM json_each(?) WHERE (SELECT generation FROM dany_google_state WHERE id=1)=? AND NOT EXISTS(SELECT 1 FROM dany_google_excluded e WHERE e.calendar_id=json_extract(value,'$.calendar_id') AND e.event_id=json_extract(value,'$.event_id')) AND NOT EXISTS(SELECT 1 FROM dany_google_released_days r WHERE r.calendar_id=json_extract(value,'$.calendar_id') AND r.event_id=json_extract(value,'$.event_id') AND r.date=json_extract(value,'$.date') AND json_extract(value,'$.entry_type')='block')").bind(JSON.stringify(rows),generation),
      env.DB.prepare('UPDATE dany_google_state SET generation=generation+1,auto_last_attempt=CASE WHEN calendar_id IS ? THEN auto_last_attempt ELSE NULL END,auto_last_success=CASE WHEN calendar_id IS ? THEN auto_last_success ELSE NULL END,auto_error=CASE WHEN calendar_id IS ? THEN auto_error ELSE NULL END,calendar_id=?,calendar_name=?,last_sync=?,range_from=?,range_to=? WHERE id=1 AND generation=?').bind(calendar.id,calendar.id,calendar.id,calendar.id,calendar.name,Date.now(),from,to,generation)
    ]);
    if(result[2].meta.changes!==1)return err('Друга синхронизация приключи преди тази. Натиснете отново „Синхронизирай“.',409);
    const existing=await env.DB.prepare("SELECT date,time,kind,duration_minutes FROM slots WHERE kind='booked' AND date BETWEEN ? AND ?").bind(from,to).all();
    const visible=(await env.DB.prepare('SELECT event_id,date,time,duration_minutes FROM dany_google_busy').all()).results;
    const conflicts=existing.results.filter(b=>visible.some(g=>g.date===b.date&&overlaps(b.time,g,durationOf(b)))).length;
    return json({ok:true,segments:visible.length,events:new Set(visible.map(r=>r.event_id)).size,conflicts,calendarName:calendar.name,from,to,last_sync:Date.now()});
  }catch(e){if(e.googleStatus)return err(e.message,e.googleStatus);return err('Синхронизацията не завърши. Опитайте отново.',502);}
}

// Server-side offline OAuth. Refresh tokens and PKCE verifiers are AES-GCM encrypted.
const GOOGLE_REDIRECT_URI='https://dany-style.danystyle.workers.dev/api/google/callback';
const googleB64url=bytes=>b64(bytes).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
async function googleCrypt(env,value,decode=false){
 if(!env.SESSION_SECRET)throw googleFailure('Липсва ключ за защита на Google връзката.',503);
 const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('dany-google-oauth-v2:'+env.SESSION_SECRET));
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 if(!decode){const iv=crypto.getRandomValues(new Uint8Array(12));const bytes=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(value)));return b64(iv)+'.'+b64(bytes);}
 const [iv,data]=value.split('.');const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
 return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv)},key,bytes(data)));
}
async function googleTokenRequest(env,params){
 if(!env.GOOGLE_CALENDAR_CLIENT_ID||!env.GOOGLE_CALENDAR_CLIENT_SECRET)throw googleFailure('Добавете GOOGLE_CALENDAR_CLIENT_SECRET в Cloudflare, за да запомним Google връзката.',503);
 let r;try{r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CALENDAR_CLIENT_ID,client_secret:env.GOOGLE_CALENDAR_CLIENT_SECRET,...params}),signal:AbortSignal.timeout(20000)});}catch{throw googleFailure('Няма връзка с Google. Опитайте отново.',502)}
 const data=await r.json().catch(()=>({}));
 if(!r.ok||!data.access_token){if(data.error==='invalid_grant')throw Object.assign(googleFailure('Google разрешението е изтекло или отнето. Свържете Google календара отново.',400),{googleExpired:true});throw googleFailure('Google отказа свързването. Проверете Client secret и разрешения адрес за връщане.',400);}
 return data;
}
async function googleAccessToken(env,legacyToken){
 const c=await env.DB.prepare('SELECT refresh_token,connection_version FROM dany_google_state WHERE id=1').first();
 // Version 1 pages remain usable during a staged deployment, but never override a stored connection.
 if(!c?.refresh_token){if(typeof legacyToken==='string'&&legacyToken.length>=10&&legacyToken.length<=4096&&!/\s/.test(legacyToken))return legacyToken;throw googleFailure('Свържете Google календара, за да продължите.');}
 let refreshToken;try{refreshToken=await googleCrypt(env,c.refresh_token,true)}catch{throw googleFailure('Запазената Google връзка не може да се отвори. Свържете календара отново.');}
 let data;try{data=await googleTokenRequest(env,{grant_type:'refresh_token',refresh_token:refreshToken});}catch(e){if(e.googleExpired)await env.DB.prepare('UPDATE dany_google_state SET refresh_token=NULL,connection_version=connection_version+1,generation=generation+1 WHERE id=1 AND connection_version=?').bind(c.connection_version).run();throw e;}
 const current=await env.DB.prepare('SELECT connection_version FROM dany_google_state WHERE id=1').first();
 if(current.connection_version!==c.connection_version)throw googleFailure('Google връзката е променена. Опитайте отново.',409);
 if(data.refresh_token)await env.DB.prepare('UPDATE dany_google_state SET refresh_token=? WHERE id=1 AND connection_version=?').bind(await googleCrypt(env,data.refresh_token),c.connection_version).run();
 return data.access_token;
}
async function googleConnect(request,env){
 if(!env.GOOGLE_CALENDAR_CLIENT_ID||!env.GOOGLE_CALENDAR_CLIENT_SECRET)return err('Добавете GOOGLE_CALENDAR_CLIENT_SECRET в Cloudflare и разрешения redirect URI в Google Cloud.',503);
 const origin=request.headers.get('Origin')||'https://www.dany.style';
 if(!['https://www.dany.style','https://dany.style'].includes(origin))return err('Свържете календара от админ страницата на dany.style.',403);
 const connection=await env.DB.prepare('SELECT connection_version FROM dany_google_state WHERE id=1').first();
 const state=googleB64url(crypto.getRandomValues(new Uint8Array(32))),verifier=googleB64url(crypto.getRandomValues(new Uint8Array(32)));
 const challenge=googleB64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
 await env.DB.batch([env.DB.prepare('DELETE FROM dany_google_oauth'),env.DB.prepare('INSERT INTO dany_google_oauth(state,verifier,origin,expires,connection_version) VALUES(?,?,?,?,?)').bind(state,await googleCrypt(env,verifier),origin,Date.now()+600000,connection.connection_version)]);
 const params=new URLSearchParams({client_id:env.GOOGLE_CALENDAR_CLIENT_ID,redirect_uri:GOOGLE_REDIRECT_URI,response_type:'code',scope:'openid email https://www.googleapis.com/auth/calendar.readonly',access_type:'offline',prompt:'consent select_account',state,code_challenge:challenge,code_challenge_method:'S256'});
 return json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+params});
}
function googleCallbackPage(origin,ok,message){
 const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const nonce=crypto.randomUUID();
 return new Response('<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Google Calendar — Dany Style</title><p>'+escape(message)+'</p><p><a href="'+escape(origin)+'/admin.html">Върни се в админ панела</a></p><script nonce="'+nonce+'">if(window.opener){window.opener.postMessage({type:"dany-google-connected",ok:'+JSON.stringify(ok)+',message:'+JSON.stringify(message)+'},'+JSON.stringify(origin)+');window.close();}</script></html>',{status:ok?200:400,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; base-uri 'none'; frame-ancestors 'none'"}});
}
async function googleCallback(request,env){
 await ensureScheduleSchema(env.DB);
 const url=new URL(request.url),state=url.searchParams.get('state');
 if(!state||state.length>100)return googleCallbackPage('https://www.dany.style',false,'Невалидна Google заявка. Започнете свързването от админ панела.');
 const pending=await env.DB.prepare('DELETE FROM dany_google_oauth WHERE state=? RETURNING verifier,origin,expires,connection_version').bind(state).first();
 if(!pending||pending.expires<Date.now())return googleCallbackPage('https://www.dany.style',false,'Свързването е изтекло. Опитайте отново от админ панела.');
 const origin=pending.origin;
 try{
  if(url.searchParams.get('error'))throw googleFailure('Достъпът не е разрешен. Върнете се и свържете календара отново.');
  const code=url.searchParams.get('code');if(!code||code.length>4096)throw googleFailure('Липсва Google код за свързване.');
  const data=await googleTokenRequest(env,{grant_type:'authorization_code',code,redirect_uri:GOOGLE_REDIRECT_URI,code_verifier:await googleCrypt(env,pending.verifier,true)});
  if(!String(data.scope||'').split(' ').includes('https://www.googleapis.com/auth/calendar.readonly'))throw googleFailure('Разрешете четене на Google Calendar.');
  if(!data.refresh_token)throw googleFailure('Google не върна разрешение за запомнена връзка. Опитайте свързването отново.');
  const r=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+data.access_token},signal:AbortSignal.timeout(15000)});
  const profile=r.ok?await r.json():{};if(!profile.email||!profile.email_verified)throw googleFailure('Не можем да потвърдим Google акаунта. Свържете отново.');
  const updated=await env.DB.prepare('UPDATE dany_google_state SET refresh_token=?,account_email=?,auto_last_attempt=NULL,auto_last_success=NULL,auto_error=NULL,connection_version=connection_version+1,generation=generation+1 WHERE id=1 AND connection_version=?').bind(await googleCrypt(env,data.refresh_token),safe(profile.email,250),pending.connection_version).run();
  if(!updated.meta.changes)throw googleFailure('Връзката е променена в друг прозорец. Свържете отново.');
  return googleCallbackPage(origin,true,'Google акаунтът е свързан и запомнен. Върнете се в админ панела и изберете календар.');
 }catch(e){return googleCallbackPage(origin,false,e.googleStatus?e.message:'Свързването не завърши. Опитайте отново от админ панела.');}
}
async function googleLogout(env){
 const connection=await env.DB.prepare('SELECT refresh_token FROM dany_google_state WHERE id=1').first();
 await env.DB.batch([env.DB.prepare('DELETE FROM dany_google_oauth'),env.DB.prepare('UPDATE dany_google_state SET refresh_token=NULL,account_email=NULL,auto_last_attempt=NULL,auto_last_success=NULL,auto_error=NULL,connection_version=connection_version+1,generation=generation+1 WHERE id=1')]);
 let revoked=false;
 if(connection?.refresh_token){try{const token=await googleCrypt(env,connection.refresh_token,true);const r=await fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token}),signal:AbortSignal.timeout(10000)});revoked=r.ok;}catch{}}
 return json({ok:true,revoked,importsPreserved:true});
}
async function cancelGoogleBooking(env,b){
 if(typeof b.eventId!=='string'||b.eventId.length>1024||typeof b.calendarId!=='string'||b.calendarId.length>1024)return null;
 const booking=await env.DB.prepare('SELECT * FROM dany_google_busy WHERE event_id=? AND COALESCE(calendar_id,(SELECT calendar_id FROM dany_google_state WHERE id=1))=? ORDER BY date,time LIMIT 1').bind(b.eventId,b.calendarId).first();
 if(!booking)return null;
 const result=await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO dany_google_excluded(calendar_id,event_id,cancelled_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM dany_google_busy WHERE event_id=? AND COALESCE(calendar_id,(SELECT calendar_id FROM dany_google_state WHERE id=1))=?)').bind(b.calendarId,b.eventId,Date.now(),b.eventId,b.calendarId),
  env.DB.prepare('DELETE FROM dany_google_busy WHERE event_id=? AND COALESCE(calendar_id,(SELECT calendar_id FROM dany_google_state WHERE id=1))=?').bind(b.eventId,b.calendarId),
  env.DB.prepare('UPDATE dany_google_state SET generation=generation+1 WHERE id=1')
 ]);
 if(!result[0].meta.changes)return null;
 const smsId=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(b.calendarId+'\n'+b.eventId))),x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);
 return {id:'g-'+smsId,date:booking.date,time:booking.time,name:booking.title,service:'Google Calendar',duration_minutes:booking.duration_minutes,email:'',phone:''};
}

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


async function handle(request, env) {
  const url = new URL(request.url), path = url.pathname, method = request.method, ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!env.DB) return err("\u041B\u0438\u043F\u0441\u0432\u0430 D1 \u0431\u0430\u0437\u0430 \u0434\u0430\u043D\u043D\u0438", 503);
  if(method==="GET"&&path==="/api/google/callback")return googleCallback(request,env);
  if(method==="POST"&&path==="/api/analytics/event")return collectAnalytics(request,env);
  if (method === "GET" && path === "/api/schedule") {await ensureAnalyticsReady(env.DB);return json({...scheduleInfo,smsVersion:3,analyticsVisitVersion:7,analyticsVisitorGroupingVersion:1,analyticsDayTimeZone:"Europe/Sofia",analyticsReset:ANALYTICS_RESET,smsEnabled:smsConfigured(env),smsLimit:smsLimit(env)});}
  if (method === "GET" && path === "/api/calendar") {
    await ensureScheduleSchema(env.DB);
    const from = url.searchParams.get("from"), to = url.searchParams.get("to");
    if (!validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) > 35 * 864e5) return err("\u041D\u0435\u0432\u0430\u043B\u0438\u0434\u0435\u043D \u043F\u0435\u0440\u0438\u043E\u0434");
    const rows = await env.DB.prepare("SELECT date,time,kind,duration_minutes FROM slots WHERE date BETWEEN ? AND ?").bind(from, to).all();
    const combined=[...rows.results,...await googleBusyRows(env.DB,from,to),...await dayBlockRows(env.DB,from,to)];
    return json({ ...scheduleInfo, occupied: expandSlots(combined), availability:publicAvailability(combined,from,to) });
  }
  if (method === "POST" && path === "/api/book") {
    const b = await request.json();
    const date = safe(b.date, 10), time = safe(b.time, 5), name = safe(b.name, 100), phone = safe(b.phone, 30), email = safe(b.email, 160), service = safe(b.service, 1e3);
    if (!future(date) || !validTime(time) || !name || !phone || !validEmail(email) || b.privacy !== true) return err("\u041F\u0440\u043E\u0432\u0435\u0440\u0435\u0442\u0435 \u043F\u043E\u043F\u044A\u043B\u043D\u0435\u043D\u0438\u0442\u0435 \u0434\u0430\u043D\u043D\u0438 \u0438 \u0441\u044A\u0433\u043B\u0430\u0441\u0438\u0435\u0442\u043E.");
    const selected=selection(b);
    if(!selected)return err("Изберете валидна услуга и брой.");
    const id = crypto.randomUUID();
    try {
      await ensureScheduleSchema(env.DB);
      if (!await insertBooking(env,date,time,{id,name,phone,email,...selected})) return err("Този час вече е зает. Моля, изберете друг.",409);
    } catch {
      return err("\u0422\u043E\u0437\u0438 \u0447\u0430\u0441 \u0432\u0435\u0447\u0435 \u0435 \u0437\u0430\u0435\u0442. \u041C\u043E\u043B\u044F, \u0438\u0437\u0431\u0435\u0440\u0435\u0442\u0435 \u0434\u0440\u0443\u0433.", 409);
    }
    const sent = await sendMail(env, "\u0420\u0435\u0437\u0435\u0440\u0432\u0430\u0446\u0438\u044F Dany Style \u2014 " + date + " " + time, `\u041D\u043E\u043C\u0435\u0440: ${id}
\u0418\u043C\u0435: ${name}
\u0422\u0435\u043B\u0435\u0444\u043E\u043D: ${phone}
\u0418\u043C\u0435\u0439\u043B: ${email}
\u0414\u0430\u0442\u0430: ${date}
\u0427\u0430\u0441: ${time}
\u0423\u0441\u043B\u0443\u0433\u0430: ${selected.service}
Продължителност: ${selected.duration} мин.`, email);
    const sms=await notifySms(env,"booked",{id,date,time,phone});
    return json({ id, emailSent: sent, sms }, 201);
  }
  if (method === "POST" && path === "/api/home-request") {
    const fd = await request.formData();
    const name = safe(fd.get("name"), 100), phone = safe(fd.get("phone"), 30), email = safe(fd.get("email"), 160), address = safe(fd.get("address"), 250), date = safe(fd.get("date"), 10), details = safe(fd.get("details"), 2e3);
    if (!name || !phone || !address || !future(date) || !validEmail(email) || fd.get("privacy") !== "yes") return err("\u041F\u043E\u043F\u044A\u043B\u043D\u0435\u0442\u0435 \u0437\u0430\u0434\u044A\u043B\u0436\u0438\u0442\u0435\u043B\u043D\u0438\u0442\u0435 \u043F\u043E\u043B\u0435\u0442\u0430 \u0438 \u0441\u044A\u0433\u043B\u0430\u0441\u0438\u0435\u0442\u043E.");
    const photo = fd.get("photo"), attachments = [];
    if (photo && typeof photo === "object" && photo.size) {
      if (photo.size > 5 * 1024 * 1024) return err("\u0421\u043D\u0438\u043C\u043A\u0430\u0442\u0430 \u0442\u0440\u044F\u0431\u0432\u0430 \u0434\u0430 \u0435 \u0434\u043E 5 MB.");
      if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) return err("\u0414\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u0438 \u0444\u043E\u0440\u043C\u0430\u0442\u0438: JPG, PNG \u0438 WEBP.");
      const bytes = new Uint8Array(await photo.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      attachments.push({ filename: photo.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100) || "photo.jpg", content: btoa(binary) });
    }
    if (!env.RESEND_API_KEY || !env.MAIL_FROM) return err("\u0418\u0437\u043F\u0440\u0430\u0449\u0430\u043D\u0435\u0442\u043E \u043D\u0430 \u0438\u043C\u0435\u0439\u043B\u0438 \u043E\u0449\u0435 \u043D\u0435 \u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D\u043E. \u041E\u043F\u0438\u0442\u0430\u0439\u0442\u0435 \u043F\u043E-\u043A\u044A\u0441\u043D\u043E.", 503);
    const delivery={};
    const sent = await sendMail(env, "\u0417\u0430\u044F\u0432\u043A\u0430 \u0437\u0430 \u0434\u043E\u043C\u0430\u0448\u043D\u043E \u043F\u043E\u0441\u0435\u0449\u0435\u043D\u0438\u0435 Dany Style", `\u0418\u043C\u0435: ${name}
\u0422\u0435\u043B\u0435\u0444\u043E\u043D: ${phone}
\u0418\u043C\u0435\u0439\u043B: ${email}
\u0410\u0434\u0440\u0435\u0441: ${address}
\u041F\u0440\u0435\u0434\u043F\u043E\u0447\u0438\u0442\u0430\u043D\u0430 \u0434\u0430\u0442\u0430: ${date}
\u041E\u043F\u0438\u0441\u0430\u043D\u0438\u0435: ${details}
\u0421\u043D\u0438\u043C\u043A\u0438: ${attachments.length}`, email, attachments, null, delivery);
    if (!sent) {
      const failure=delivery.failures.find(x=>x.role!=="client")||delivery.failures[0];
      let message=homeMailError(delivery);
      if(delivery.adminAccepted>0)message="Част от известията са приети за изпращане, но не всички са потвърдени. Преди да повторите заявката, свържете се на 0897 001 475. "+message;
      return json({error:message,code:failure?.code||"provider_rejected",partial:delivery.adminAccepted>0},503);
    }
    // Same request data within a day shares a key: retries cannot spend SMS twice.
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([name,smsPhone(phone)||phone,email,address,date,details,new Date().toISOString().slice(0,10)])));
    const id="request-"+Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
    const sms=await notifySms(env,"request",{id,date,phone});
    return json({ ok: true, sms });
  }
  if (path === "/api/admin/login" && method === "POST") {
    const attempt = await env.DB.prepare("SELECT failures,last_failure FROM login_attempts WHERE ip=?").bind(ip).first();
    const now = Math.floor(Date.now() / 1e3);
    if (attempt && attempt.failures >= 5 && now - attempt.last_failure < 900) return err("\u0422\u0432\u044A\u0440\u0434\u0435 \u043C\u043D\u043E\u0433\u043E \u043E\u043F\u0438\u0442\u0438. \u041E\u043F\u0438\u0442\u0430\u0439\u0442\u0435 \u0441\u043B\u0435\u0434 15 \u043C\u0438\u043D\u0443\u0442\u0438.", 429);
    const body = await request.json();
    if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return err("\u0410\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0441\u043A\u0438\u044F\u0442 \u0434\u043E\u0441\u0442\u044A\u043F \u043D\u0435 \u0435 \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043D", 503);
    if (body.password !== env.ADMIN_PASSWORD) {
      await env.DB.prepare("INSERT INTO login_attempts(ip,failures,last_failure) VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET failures=CASE WHEN ?-last_failure>900 THEN 1 ELSE failures+1 END,last_failure=?").bind(ip, now, now, now).run();
      return err("\u041D\u0435\u0432\u0430\u043B\u0438\u0434\u043D\u0430 \u043F\u0430\u0440\u043E\u043B\u0430", 401);
    }
    await env.DB.prepare("DELETE FROM login_attempts WHERE ip=?").bind(ip).run();
    return json({ token: await sign({ exp: Date.now() + 8 * 36e5, nonce: crypto.randomUUID() }, env.SESSION_SECRET) });
  }
  if (path.startsWith("/api/admin/")) {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!env.SESSION_SECRET || !await verify(token, env.SESSION_SECRET)) return err("\u041C\u043E\u043B\u044F, \u0432\u043B\u0435\u0437\u0442\u0435 \u043E\u0442\u043D\u043E\u0432\u043E \u0432 \u0430\u0434\u043C\u0438\u043D\u0438\u0441\u0442\u0440\u0430\u0442\u043E\u0440\u0441\u043A\u0438\u044F \u043F\u0430\u043D\u0435\u043B.", 401);
    if(method==="GET"&&path==="/api/admin/visits")return visitReport(url,env);
    if(method==="GET"&&path==="/api/admin/visit-details")return visitDetails(url,env);
    if(method==="GET"&&path==="/api/admin/analytics")return analyticsReport(url,env);
    await ensureScheduleSchema(env.DB);
    if(path.startsWith("/api/admin/google/"))return googleRoutes(request,env,path,method);
    if(method==="GET"&&path==="/api/admin/sms-status")return json(await smsOverview(env));
    if (method === "GET" && path === "/api/admin/calendar") {
      const from = url.searchParams.get("from"), to = url.searchParams.get("to");
      if (!validDate(from) || !validDate(to) || from > to || Date.parse(to) - Date.parse(from) > 35 * 864e5) return err("\u041D\u0435\u0432\u0430\u043B\u0438\u0434\u0435\u043D \u043F\u0435\u0440\u0438\u043E\u0434");
      const rows = await env.DB.prepare("SELECT date,time,kind,id,name,phone,email,service,duration_minutes,created_at,source FROM slots WHERE date BETWEEN ? AND ? ORDER BY date,time").bind(from, to).all();
      const combined=[...rows.results,...await googleBusyRows(env.DB,from,to,true),...await dayBlockRows(env.DB,from,to)].sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
      return json({ ...scheduleInfo, googleCalendarVersion:2,allCancellationVersion:2,dayReviewVersion:1,items: combined.map(row=>({...row,duration_minutes:durationOf(row)})), occupied:expandSlots(combined) });
    }
    if (method === "POST") {
      const b = await request.json(), date = safe(b.date, 10), time = safe(b.time, 5);
      if (path === "/api/admin/cancel") {
        if (!b.id && b.source!=="google") return err("\u041B\u0438\u043F\u0441\u0432\u0430 \u043D\u043E\u043C\u0435\u0440");
        if (b.reason !== undefined && (typeof b.reason !== "string" || b.reason.length > 2000)) return err("Причината трябва да е текст до 2000 знака.");
        const reason = safe(b.reason,2000);
        // Delete and return the original booking in one atomic statement. A repeated
        // or concurrent cancellation cannot delete a new booking or send twice.
        if(b.email!==undefined&&(typeof b.email!=='string'||b.email.length>160||!validEmail(b.email.trim())))return err('Невалиден клиентски имейл.');
        if(b.phone!==undefined&&(typeof b.phone!=='string'||b.phone.length>30))return err('Невалиден клиентски телефон.');
        const booking = b.source==='google'?await cancelGoogleBooking(env,b):await env.DB.prepare("DELETE FROM slots WHERE id=? AND kind='booked' RETURNING id,date,time,name,phone,email,service,duration_minutes").bind(safe(b.id,100)).first();
        if (!booking) return err("Резервацията вече е отменена или не съществува.",404);
        if(b.email!==undefined)booking.email=b.email.trim();
        if(b.phone!==undefined)booking.phone=b.phone.trim();
        let clientEmailStatus = "not_provided";
        if (booking.email) {
          let sent=false;try{sent = await sendMail(env,"Отменена резервация Dany Style — "+booking.date+" "+booking.time,
            `Име: ${booking.name || ""}\nДата: ${booking.date}\nЧас: ${booking.time}\nПродължителност: ${durationOf(booking)} мин.\nУслуга: ${booking.service || ""}`,booking.email,[],{reason},{});}catch{}
          clientEmailStatus = sent ? "sent" : "failed";
        }
        let sms;try{sms=await notifySms(env,"cancelled",booking)}catch{sms={enabled:true,client:'unconfirmed'}};
        return json({ ok: true, cancelled:true, clientEmailStatus, sms });
      }
      if (!validDate(date)) return err("\u041D\u0435\u0432\u0430\u043B\u0438\u0434\u043D\u0430 \u0434\u0430\u0442\u0430");
      if (path === "/api/admin/slot") {
        if (!validTime(time) && !(b.action === "unblock" && /^1[0-8]:[03]0$/.test(time))) return err("\u041D\u0435\u0432\u0430\u043B\u0438\u0434\u0435\u043D \u0447\u0430\u0441");
        if (b.action === "block") {
          const duration=Number(b.duration_minutes ?? 90);
          if(![30,40,60,80,90,120,150,165,180].includes(duration))return err("Невалидна продължителност.");
          const result = await blockStatement(env.DB,date,time,duration).run();
          if (!result.meta.changes) return err("Периодът вече е зает. Обновете календара.",409);
          return json({ ok: true });
        }
        if (b.action === "unblock") {
          await env.DB.prepare("DELETE FROM slots WHERE date=? AND time=? AND kind='blocked'").bind(date, time).run();
          return json({ ok: true });
        }
      }
      if (path === "/api/admin/day") {
        if (b.action === "block") {
          await closeAdminDay(env.DB,date);
          return json({ ok: true });
        }
        if (b.action === "unblock") {
          await releaseAdminDay(env.DB,date);
          return json({ ok: true });
        }
      }
      if (path === "/api/admin/book") {
        const name = safe(b.name, 100), phone = safe(b.phone, 30), service = safe(b.service, 1e3);
        const selected=selection(b);
        if(!selected)return err("Изберете валидна услуга и брой.");
        if (!validTime(time) || !name) return err("\u041B\u0438\u043F\u0441\u0432\u0430\u0442 \u0434\u0430\u043D\u043D\u0438");
        try {
          const id=crypto.randomUUID();
          if (!await insertBooking(env,date,time,{id,name,phone,...selected,source:"admin"})) return err("Този час вече е зает.",409);
          // Manual admin bookings do not send SMS or consume the SMS quota.
          const sms={enabled:false,reason:"manual_admin_booking"};
          return json({ ok: true, sms });
        } catch {
          return err("\u0427\u0430\u0441\u044A\u0442 \u0435 \u0437\u0430\u0435\u0442", 409);
        }
      }
    }
    return err("\u041D\u0435\u043F\u043E\u0437\u043D\u0430\u0442\u0430 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044F", 404);
  }
  return err("\u041D\u0435\u043F\u043E\u0437\u043D\u0430\u0442\u0430 \u043E\u043F\u0435\u0440\u0430\u0446\u0438\u044F", 404);
}
__name(handle, "handle");
const ALLOWED_ORIGINS = new Set([
  "https://www.dany.style", "https://dany.style",
  "https://dany-style.danystyle.workers.dev"
]);
function corsResponse(response, origin) {
  const headers = new Headers(response.headers);
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    headers.set("Access-Control-Max-Age", "600");
  }
  return new Response(response.body, {status: response.status, headers});
}
export default {
  async scheduled(controller,env,ctx){ctx.waitUntil(runGoogleAutoSync(env));},
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    if (!url.pathname.startsWith("/api/")) {
      return Response.redirect("https://www.dany.style/", 302);
    }
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return err("Origin not allowed", 403);
    }
    if (request.method === "OPTIONS") {
      return corsResponse(new Response(null, {status: 204}), origin);
    }
    let response;
    try {
      if (url.pathname === "/api/admin/session" && request.method === "GET") {
        const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
        const authenticated = !!env.SESSION_SECRET && await verify(token, env.SESSION_SECRET);
        response = authenticated ? json({ok: true}) : err("Моля, влезте в администраторския панел.", 401);
      } else {
        response = await handle(request, env);
      }
    } catch (e) {
      console.error("DanyStyle request failed", e?.name || "Error");
      response = err("Възникна технически проблем. Опитайте отново.", 500);
    }
    return corsResponse(response, origin);
  }
};

