const $ = id => document.getElementById(id);
const KEY_SHIFTS='salaryApp.shifts.v1', KEY_SETTINGS='salaryApp.settings.v1', KEY_PAYSLIPS='salaryApp.payslips.v1';
const KEY_DD_TABLES='salaryApp.ddTables.v1';
const KEY_DD_TABLES_PREV='salaryApp.ddTablesPrev.v1';
const KEY_DD_SERVER_VERSION='salaryApp.ddServerVersion.v1';
const DD_SERVER_URL='./dd.json';
const DD_REMOTE_SERVER_URL='https://firasnajjar59.github.io/Salary-app/dd.json';
const APP_VERSION=137;
const APP_VERSION_LABEL='2.7.3';
window.APP_VERSION=APP_VERSION;
window.APP_VERSION_LABEL=APP_VERSION_LABEL;

/* ---------------- נעילת האפליקציה: חסימת הדף ---------------- */
// ראשון בקובץ, כדי שהדף ייחסם לפני כל רינדור וגם אם הטעינה נכשלת בהמשך. האימות עצמו: authenticateBiometricUnlock.
const BIOMETRIC_LOCK_KEY='salaryApp.biometricLock.v1';
const APP_UNLOCK_SESSION_KEY='salaryApp.unlockUntil.v1';
const APP_UNLOCK_WINDOW_MS=5*60*1000;
const APP_UNLOCK_ACTIVITY_STEP_MS=60*1000;
let biometricSessionUnlocked=false;
let biometricUnlockInProgress=false;
let biometricAutoAttempted=false;
let focusBeforeLock=null;

function isAppLocked(){ return biometricLockEnabled() && !appUnlockSessionActive(); }

// מסך הנעילה הוא הדבר היחיד שאפשר להגיע אליו בזמן נעילה. inert חוסם מקלדת, מגע וקורא מסך;
// המחלקה app-locked מסתירה את התוכן גם בדפדפן בלי inert ובהדפסה.
function setPageLocked(locked){
  const overlay=$('appLockOverlay');
  if(!overlay) return;
  const was=!overlay.classList.contains('hidden');
  if(!locked && !was) return;
  const focused=document.activeElement;
  if(locked && focused && focused!==document.body && !overlay.contains(focused)) focusBeforeLock=focused;
  overlay.classList.toggle('hidden',!locked);
  overlay.setAttribute('aria-hidden',locked?'false':'true');
  document.documentElement.classList.toggle('app-locked',locked);
  [...document.body.children].forEach(el=>{ if(el!==overlay) el.inert=locked; });
  if(!focusBeforeLock) return;
  if(locked){ if(!was) $('unlockAppBtn')?.focus({preventScroll:true}); return; }
  if(focusBeforeLock.isConnected) focusBeforeLock.focus({preventScroll:true});
  focusBeforeLock=null;
}

function relockApp(){
  biometricAutoAttempted=false;
  showAppLockIfNeeded({autoAttempt:true});
}

// לפעולות רגישות: נבדק ברגע הביצוע, גם אם מסך הנעילה עוד לא הספיק לעלות.
function requireUnlocked(){
  if(!isAppLocked()) return true;
  relockApp();
  return false;
}
function confirmUnlocked(message){ return requireUnlocked() && confirm(message) && requireUnlocked(); }

// התוקף יכול לפוג לפני הבדיקה המחזורית. הפעולה הראשונה של המשתמש אז נועלת, ולא מגיעה לאפליקציה.
// רק אירועים של המשתמש: פעולות מהתראות ומהווידג'ט ממשיכות לעבוד כמו קודם.
function guardLockedEvent(e){
  if(!e.isTrusted || !isAppLocked()) return;
  const overlay=$('appLockOverlay');
  if(!overlay || overlay.contains(e.target)) return;
  const shown=!overlay.classList.contains('hidden');
  e.stopImmediatePropagation();
  // כשהמסך מוצג והפוקוס על הדף עצמו, Tab חייב להמשיך לעבוד כדי להגיע לכפתור האימות
  if(!shown || (e.target!==document.body && e.target!==document.documentElement)) e.preventDefault();
  if(!shown) relockApp();
}
['pointerdown','click','keydown','beforeinput'].forEach(type=>window.addEventListener(type,guardLockedEvent,true));

if(isAppLocked()) setPageLocked(true);

/* ---------------- החלפת נתונים "הכול או כלום" ---------------- */
// לפני כל קריאת נתונים: אם האפליקציה נסגרה באמצע שחזור, המצב הקודם מוחזר כאן.
// היומן שומר את הערכים הקודמים של כל מה שעומד להשתנות. הוא נכתב לפני השינוי הראשון ונמחק אחרי האחרון,
// ולכן כל עוד הוא קיים אפשר (ומותר, גם פעמיים) לחזור למצב הקודם.
const RESTORE_JOURNAL_KEY='salaryApp.restoreJournal.v1';
let replacingData=false; // החסימה על נתונים פגומים לא חלה על ההחלפה המבוקרת
const RESTORE_BUSY_MS=3000; // שחזור חי נמשך הרבה פחות; יומן ישן יותר נשאר מתהליך שנסגר
const interruptedRestore=resumeInterruptedRestore();

function readRestoreJournal(){
  try{
    const journal=JSON.parse(localStorage.getItem(RESTORE_JOURNAL_KEY)||'null');
    return journal?.before && typeof journal.before==='object' ? journal : null;
  }catch(_){ return null; }
}

// 'none' אין מה להחזיר, 'undone' הוחזר, 'failed' היומן נשאר וננסה שוב בפתיחה הבאה,
// 'busy' ייתכן שלשונית אחרת משחזרת ברגע זה: לא נוגעים בנתונים ונטענים מחדש מיד אחרי
function resumeInterruptedRestore(){
  const journal=readRestoreJournal();
  if(!journal) return 'none';
  const wait=RESTORE_BUSY_MS-(Date.now()-journal.at);
  if(wait>0 && wait<=RESTORE_BUSY_MS){
    setTimeout(()=>location.reload(),wait+50);
    return 'busy';
  }
  return undoInterruptedRestore();
}

// אפשר לקטוע ולהריץ שוב בכל נקודה: היומן נמחק רק אחרי שכל הערכים הקודמים אומתו.
function undoInterruptedRestore(){
  const journal=readRestoreJournal();
  if(!journal) return 'none';
  try{
    const before={...journal.before};
    // נתוני משמרות פגומים לא נשמרים פעמיים: היומן מפנה לעותק שלהם
    if(journal.copyKey){
      const original=localStorage.getItem(journal.copyKey);
      if(original!==null) before[journal.copyOf]=original;
    }
    const pending=()=>Object.keys(before).filter(k=>localStorage.getItem(k)!==before[k]);
    const put=()=>pending().forEach(k=>{
      try{ if(before[k]===null) localStorage.removeItem(k); else localStorage.setItem(k,before[k]); }catch(_){}
    });
    put(); // ישירות מעל הערך החדש, כדי שלשונית אחרת לא תראה מפתח חסר
    if(pending().length){
      // אין מקום: מפנים את הערכים החדשים. הקודמים נכנסו יחד עם היומן לפני השחזור, ולכן ייכנסו גם עכשיו.
      pending().forEach(k=>localStorage.removeItem(k));
      put();
    }
    if(pending().length) return 'failed';
    localStorage.removeItem(RESTORE_JOURNAL_KEY);
    if(journal.copyKey) localStorage.removeItem(journal.copyKey);
    return 'undone';
  }catch(e){
    console.error('Restore undo failed',e);
    return 'failed';
  }
}

const APP_MODE_KEY='salaryApp.appMode.v1';
function getStoredAppModeRaw(){
  try{ return localStorage.getItem(APP_MODE_KEY)||''; }catch(_){ return ''; }
}
function getAppMode(){
  return getStoredAppModeRaw()==='salary' ? 'salary' : 'full';
}
function applyAppMode(mode){
  const m=mode==='salary' ? 'salary' : 'full';
  document.documentElement.dataset.appMode=m;
  const isSalary=m==='salary';
  const sel=$('shiftSpecialFilter');
  if(sel){
    sel.querySelectorAll('option[data-feature="docs"]').forEach(opt=>{
      opt.hidden=isSalary;
      opt.disabled=isSalary;
    });
    if(isSalary && (sel.value==='hasReport' || sel.value==='hasApproval')){
      sel.value='all';
    }
  }
  document.querySelectorAll('[data-app-mode-choice]').forEach(btn=>{
    const active=btn.dataset.appModeChoice===m;
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-checked',active?'true':'false');
  });
  if(isSalary && $('todayDashboard') && !$('todayDashboard').classList.contains('hidden') && typeof window.showAppTab==='function'){
    window.showAppTab('mainDashboard',{historyMode:'replace'});
  }
}
function setAppMode(mode,{silent=false}={}){
  const m=mode==='salary' ? 'salary' : 'full';
  try{ localStorage.setItem(APP_MODE_KEY,m); }catch(_){}
  applyAppMode(m);
  if(!silent){
    if(typeof hapticFeedback==='function') hapticFeedback('tap');
    try{ window.dispatchEvent(new CustomEvent('salary-notification-settings-changed')); }catch(_){}
  }
}
window.getAppMode=getAppMode;
window.setAppMode=setAppMode;
applyAppMode(getAppMode());
if($('aboutVersionLabel')) $('aboutVersionLabel').textContent=APP_VERSION_LABEL;
function formatDateInputValue(value){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||''));
  return m?`${m[3]}/${m[2]}/${m[1]}`:'';
}
function refreshDateInputDisplays(){
  document.querySelectorAll('.ios-date-shell').forEach(shell=>{
    const input=shell.querySelector('input[type="date"]');
    const display=shell.querySelector('.ios-date-display');
    if(!input||!display) return;
    display.textContent=formatDateInputValue(input.value)||'בחר תאריך';
    display.classList.toggle('placeholder',!input.value);
  });
}
function enhanceDateInputs(){
  document.querySelectorAll('input[type="date"]').forEach(input=>{
    if(input.closest('.ios-date-shell')) return;
    input.setAttribute('lang','he-IL');
    const shell=document.createElement('span');
    shell.className='ios-date-shell';
    input.parentNode.insertBefore(shell,input);
    shell.appendChild(input);
    const display=document.createElement('span');
    display.className='ios-date-display';
    display.setAttribute('aria-hidden','true');
    shell.appendChild(display);
    input.addEventListener('input',refreshDateInputDisplays);
    input.addEventListener('change',refreshDateInputDisplays);
  });
  refreshDateInputDisplays();
}
document.addEventListener('DOMContentLoaded',enhanceDateInputs);

let settingsDirty=false;
function markSettingsDirty(){
  settingsDirty=true;
  $('floatingSaveSettings')?.classList.remove('hidden');
}
function clearSettingsDirty(){
  settingsDirty=false;
  $('floatingSaveSettings')?.classList.add('hidden');
}
function saveAllGeneralSettings(){
  saveSettings();
  clearSettingsDirty();
  renderShifts();
  renderSummary();
  renderTodayDashboard();
}
function bindSettingsDirtyTracking(){
  const root=$('settings'); if(!root || root.dataset.dirtyBound==='1') return;
  root.dataset.dirtyBound='1';
  root.addEventListener('input',e=>{
    if(e.target.matches('[data-line-op-planned],[data-line-op-tolerance],[data-line-point],#baseRate,#travelPerDay,#travelMonthlyCap,#perDiemPerDay,#nightPct,#holidayPct,#nightStart,#nightEnd,#regularDailyHours,#ot125Hours,#halfLoopAmount,#fullLoopAmount,#nightLine2Amount,#nightLine3Amount,#nightLineOver3Amount,#tax10UpTo,#tax14UpTo,#tax20UpTo,#tax31UpTo,#tax35UpTo,#tax47UpTo,#niReducedUpTo,#niMaxIncome,#niLowPct,#niHighPct,#healthLowPct,#healthHighPct,#creditPoints,#creditPointValue,#pensionPct,#pensionBaseHours,#studyFundPct,#studyFundBaseMode,#otherDeductPct')){
      markSettingsDirty();
    }
  });
  root.addEventListener('change',e=>{
    if(e.target.matches('[data-line-op-planned],[data-line-op-tolerance],[data-line-point],#baseRate,#travelPerDay,#travelMonthlyCap,#perDiemPerDay,#nightPct,#holidayPct,#nightStart,#nightEnd,#regularDailyHours,#ot125Hours,#halfLoopAmount,#fullLoopAmount,#nightLine2Amount,#nightLine3Amount,#nightLineOver3Amount,#tax10UpTo,#tax14UpTo,#tax20UpTo,#tax31UpTo,#tax35UpTo,#tax47UpTo,#niReducedUpTo,#niMaxIncome,#niLowPct,#niHighPct,#healthLowPct,#healthHighPct,#creditPoints,#creditPointValue,#pensionPct,#pensionBaseHours,#studyFundPct,#studyFundBaseMode,#otherDeductPct')){
      markSettingsDirty();
    }
  });
}
document.addEventListener('DOMContentLoaded',bindSettingsDirtyTracking);


const CALENDAR_PREFS_KEY='salaryApp.calendarPrefs.v1';
function getCalendarPrefs(){
  try{
    return Object.assign(
      {jewish:true,muslim:true,christian:true,national:true,special:true},
      JSON.parse(localStorage.getItem(CALENDAR_PREFS_KEY)||'{}')
    );
  }catch(_){
    return {jewish:true,muslim:true,christian:true,national:true,special:true};
  }
}
function setCalendarPref(key,value){
  const p=getCalendarPrefs(); p[key]=!!value;
  localStorage.setItem(CALENDAR_PREFS_KEY,JSON.stringify(p));
  applyCalendarPrefsUi();
  renderDashboardCalendar();
  if(currentDayDetailsDate) openDayDetails(currentDayDetailsDate,{historyMode:'pop'});
}
function applyCalendarPrefsUi(){
  const p=getCalendarPrefs();
  document.querySelectorAll('[data-calendar-pref]').forEach(el=>{
    el.checked=!!p[el.dataset.calendarPref];
  });
}
document.addEventListener('DOMContentLoaded',applyCalendarPrefsUi);

function hebrewDateParts(date){
  try{
    const f=new Intl.DateTimeFormat('en-US-u-ca-hebrew',{day:'numeric',month:'long',year:'numeric'});
    const parts=f.formatToParts(new Date(date+'T12:00:00'));
    const out={};
    for(const x of parts){
      if(x.type==='day'||x.type==='year') out[x.type]=Number(x.value);
      if(x.type==='month') out.month=String(x.value||'').trim().toLowerCase();
    }
    if(!out.day||!out.month) return null;
    const aliases={
      'tishrei':'tishri','tishri':'tishri',
      'heshvan':'heshvan','cheshvan':'heshvan','marheshvan':'heshvan',
      'kislev':'kislev','tevet':'tevet','shevat':'shevat','shvat':'shevat',
      'adar':'adar','adar i':'adar i','adar 1':'adar i','adar ii':'adar ii','adar 2':'adar ii',
      'nisan':'nisan','iyar':'iyar','iyyar':'iyar','sivan':'sivan',
      'tamuz':'tamuz','tammuz':'tamuz','av':'av','elul':'elul'
    };
    out.monthKey=aliases[out.month]||out.month;
    return out;
  }catch(_){ return null; }
}
function datePartsInCalendar(date,calendar){
  try{
    const f=new Intl.DateTimeFormat('en-US-u-ca-'+calendar,{day:'numeric',month:'numeric',year:'numeric'});
    const parts=f.formatToParts(new Date(date+'T12:00:00'));
    const out={};
    for(const x of parts) if(x.type==='day'||x.type==='month'||x.type==='year') out[x.type]=Number(x.value);
    return out;
  }catch(_){ return null; }
}
function jewishEvent(date){
  const h=hebrewDateParts(date); if(!h) return [];
  const purimMonth=(h.monthKey==='adar'||h.monthKey==='adar ii');
  if(purimMonth && h.day===14) return [{date,name:'פורים',kind:'jewish'}];
  const key=`${h.monthKey}-${h.day}`;
  const map={
    'tishri-1':['ראש השנה','jewish'],'tishri-2':['ראש השנה','jewish'],
    'tishri-10':['יום כיפור','jewish'],'tishri-15':['סוכות','jewish'],'tishri-22':['שמיני עצרת / שמחת תורה','jewish'],
    'kislev-25':['חנוכה','jewish'],'shevat-15':['ט״ו בשבט','jewish'],
    'nisan-15':['פסח','jewish'],'nisan-21':['שביעי של פסח','jewish'],
    'sivan-6':['שבועות','jewish']
  };
  const v=map[key]; return v?[{date,name:v[0],kind:v[1]}]:[];
}
function muslimEvent(date){
  const h=datePartsInCalendar(date,'islamic'); if(!h) return [];
  const key=`${h.month}-${h.day}`;
  const map={
    '9-1':['תחילת רמדאן','muslim'],
    '10-1':['עיד אל־פיטר','muslim'],
    '12-10':['עיד אל־אדחא','muslim'],
    '1-1':['ראש השנה ההיג׳רית','muslim']
  };
  const v=map[key];
  return v?[{date,name:v[0],kind:v[1],note:'מועד מוסלמי מחושב לפי הלוח ההיג׳רי; ייתכן שינוי של יום לפי קביעת החודש.'}]:[];
}
function easterWestern(year){
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
  const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451);
  const month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;
  return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}
function easterOrthodox(year){
  const a=year%4,b=year%7,c=year%19,d=(19*c+15)%30,e=(2*a+4*b-d+34)%7;
  let month=Math.floor((d+e+114)/31),day=((d+e+114)%31)+1;
  const julian=new Date(Date.UTC(year,month-1,day));
  julian.setUTCDate(julian.getUTCDate()+13);
  return `${julian.getUTCFullYear()}-${String(julian.getUTCMonth()+1).padStart(2,'0')}-${String(julian.getUTCDate()).padStart(2,'0')}`;
}
function christianEvent(date){
  const y=Number(date.slice(0,4));
  const ev=[];
  if(date.endsWith('-12-25')) ev.push({date,name:'חג המולד',kind:'christian'});
  if(date.endsWith('-01-07')) ev.push({date,name:'חג המולד האורתודוקסי',kind:'christian'});
  if(date===easterWestern(y)) ev.push({date,name:'פסחא קתולית / פרוטסטנטית',kind:'christian'});
  if(date===easterOrthodox(y)) ev.push({date,name:'פסחא אורתודוקסית',kind:'christian'});
  return ev;
}
function nationalEvent(date){
  const h=hebrewDateParts(date); if(!h) return [];
  const wd=new Date(date+'T12:00:00').getDay(); // 0=Sun..6=Sat
  const out=[];
  // Yom HaShoah: 27 Nisan (shifted from Fri to Thu 26, or from Sun to Mon 28)
  if(h.monthKey==='nisan'){
    if((h.day===27 && wd!==5 && wd!==0) || (h.day===26 && wd===4) || (h.day===28 && wd===1)){
      out.push({date,name:'יום הזיכרון לשואה ולגבורה',kind:'national'});
    }
  }
  if(h.monthKey==='iyar'){
    // Yom HaAtzmaut (base 5 Iyar) & Yom HaZikaron (day before):
    // If 5 Iyar is Fri -> Thu 4 / Wed 3; if Sat -> Thu 3 / Wed 2; if Mon -> Tue 6 / Mon 5.
    const isIndep=(h.day===5 && wd!==5 && wd!==6 && wd!==1) || (h.day===4 && wd===4) || (h.day===3 && wd===4) || (h.day===6 && wd===2);
    const isMem=(h.day===4 && wd!==4 && wd!==5 && wd!==0) || (h.day===3 && wd===3) || (h.day===2 && wd===3) || (h.day===5 && wd===1);
    if(isMem) out.push({date,name:'יום הזיכרון לחללי מערכות ישראל',kind:'national'});
    if(isIndep) out.push({date,name:'יום העצמאות',kind:'national'});
    if(h.day===28) out.push({date,name:'יום ירושלים',kind:'national'});
  }
  return out;
}
const SPECIAL_EVENTS={
  '2026-10-27':[{date:'2026-10-27',name:'בחירות לכנסת ה־26',kind:'special',note:'אירוע חד־פעמי שמתעדכן עם גרסת האפליקציה.'}]
};
function calendarEventsForDate(date){
  const p=getCalendarPrefs();
  const out=[];
  if(p.jewish) out.push(...jewishEvent(date));
  if(p.muslim) out.push(...muslimEvent(date));
  if(p.christian) out.push(...christianEvent(date));
  if(p.national) out.push(...nationalEvent(date));
  if(p.special && SPECIAL_EVENTS[date]) out.push(...SPECIAL_EVENTS[date]);
  out.push(...personalEventsForDate(date).map(ev=>({
    date:ev.date,name:ev.title,kind:'personal',personalType:ev.type,
    note:[ev.startTime&&ev.endTime?`${ev.startTime}–${ev.endTime}`:(ev.startTime?`מ־${ev.startTime}`:(ev.endTime?`עד ${ev.endTime}`:'')),ev.notes].filter(Boolean).join(' · '),
    personalEventId:ev.id
  })));
  return out;
}
function calendarEventKindLabel(kind){
  return ({jewish:'חג יהודי',muslim:'חג מוסלמי',christian:'חג נוצרי',national:'יום ממלכתי',special:'אירוע מיוחד',personal:'אירוע אישי'})[kind]||'אירוע';
}
function calendarEventIcon(kind){
  return ({jewish:'✡',muslim:'☾',christian:'✦',national:'◆',special:'●',personal:'●'})[kind]||'•';
}
let currentDayDetailsDate=null;
const PERSONAL_EVENTS_KEY='salaryApp.personalCalendarEvents.v1';
function loadPersonalEvents(){
  try{
    const a=JSON.parse(localStorage.getItem(PERSONAL_EVENTS_KEY)||'[]');
    return Array.isArray(a)?a:[];
  }catch(_){return []}
}
function savePersonalEvents(arr){
  localStorage.setItem(PERSONAL_EVENTS_KEY,JSON.stringify(arr));
}
function personalEventsForDate(date){
  return loadPersonalEvents().filter(x=>x.date===date);
}
function personalEventTypeLabel(t){
  return ({personal:'אישי',sick:'מחלה',exam:'מבחן',vacation:'חופשה',appointment:'תור / פגישה',other:'אחר'})[t]||'אישי';
}
function personalEventIcon(t){
  return ({personal:'●',sick:'✚',exam:'✎',vacation:'☀',appointment:'◷',other:'•'})[t]||'●';
}
function openPersonalEventModal(date,id=null){
  const all=loadPersonalEvents();
  const ev=id?all.find(x=>x.id===id):null;
  $('personalEventId').value=ev?.id||'';
  $('personalEventDate').value=ev?.date||date||localDateIso();
  $('personalEventType').value=ev?.type||'personal';
  $('personalEventTitle').value=ev?.title||'';
  $('personalEventStart').value=ev?.startTime||'';
  $('personalEventEnd').value=ev?.endTime||'';
  $('personalEventNotes').value=ev?.notes||'';
  $('personalEventModalTitle').textContent=ev?'עריכת אירוע אישי':'אירוע אישי חדש';
  $('deletePersonalEventBtn').classList.toggle('hidden',!ev);
  $('personalEventModal').classList.remove('hidden');
  $('personalEventModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
}

function bindPersonalEventModalUi(){
  const modal=$('personalEventModal');
  const backdrop=$('personalEventBackdrop');
  if(!modal || modal.dataset.bound==='1') return;
  modal.dataset.bound='1';
  if(backdrop) backdrop.addEventListener('click',closePersonalEventModal);
}
document.addEventListener('DOMContentLoaded',bindPersonalEventModalUi);
function closePersonalEventModal(){
  $('personalEventModal').classList.add('hidden');
  $('personalEventModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}
function savePersonalEvent(){
  const date=$('personalEventDate').value;
  const title=$('personalEventTitle').value.trim();
  if(!date){alert('בחר תאריך.');return}
  if(!title){alert('הזן כותרת לאירוע.');return}
  const all=loadPersonalEvents();
  const id=$('personalEventId').value||('pe_'+Date.now()+'_'+Math.random().toString(36).slice(2,7));
  const old=all.find(x=>x.id===id);
  const ev={
    ...(old||{}),id,date,
    type:$('personalEventType').value||'personal',
    title,
    startTime:$('personalEventStart').value||'',
    endTime:$('personalEventEnd').value||'',
    notes:$('personalEventNotes').value.trim(),
    updatedAt:new Date().toISOString(),
    createdAt:old?.createdAt||new Date().toISOString()
  };
  const next=old?all.map(x=>x.id===id?ev:x):[...all,ev];
  savePersonalEvents(next);
  closePersonalEventModal();
  renderDashboardCalendar();
  if(currentDayDetailsDate===date) openDayDetails(date,{historyMode:'pop'});
}
function deletePersonalEventFromModal(){
  const id=$('personalEventId').value;
  if(!id) return;
  const all=loadPersonalEvents();
  const ev=all.find(x=>x.id===id);
  if(!ev) return;
  if(!confirm(`בטוח למחוק את האירוע "${ev.title}"?`)) return;
  savePersonalEvents(all.filter(x=>x.id!==id));
  const date=ev.date;
  closePersonalEventModal();
  renderDashboardCalendar();
  if(currentDayDetailsDate===date) openDayDetails(date,{historyMode:'pop'});
}



function dayShiftSummary(sh){
  const c=calcShift(sh);
  const leave=isLeaveShift(sh);
  const title=leave ? leaveTypeLabel(sh.dayType) : ((sh.ddType&&sh.ddNumber!=='')?displayShiftDd(sh):'משמרת');
  const sub=leave ? `תשלום ${c.leavePayPct}% · ${fmtMin(c.grossMinutes)} שע׳` : `${sh.start||'—'}–${sh.end||'—'}`;
  return `<button type="button" class="day-shift-card" onclick="openShiftDetails('${sh.id}')">
    <div class="day-shift-icon">${materialIcon('shifts')}</div>
    <div class="day-shift-main">
      <strong>${escapeHtml(title)}</strong>
      <span>${escapeHtml(sub)}</span>
    </div>
    <div class="day-shift-pay">${currency(c.pay)}</div>
    <span class="day-shift-chevron">‹</span>
  </button>`;
}

function openDayDetails(date,{historyMode='push'}={}){
  setTimeout(refreshDateInputDisplays,0);
  currentDayDetailsDate=date;
  const d=new Date(date+'T12:00:00');
  const title=new Intl.DateTimeFormat('he-IL',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(d);
  $('dayDetailsTitle').textContent=title;

  const events=calendarEventsForDate(date);
  const dayShifts=shifts.filter(s=>s.date===date).sort((a,b)=>(a.start||'').localeCompare(b.start||''));

  const eventsHtml=events.length
    ? events.map(ev=>`<div class="day-event-card event-${ev.kind}${ev.personalEventId?' personal-clickable':''}" ${ev.personalEventId?`role="button" tabindex="0" onclick="openPersonalEventModal('${date}','${ev.personalEventId}')"`:''}>
        <div class="day-event-icon">${ev.kind==='personal'?personalEventIcon(ev.personalType):calendarEventIcon(ev.kind)}</div>
        <div class="day-event-copy">
          <strong>${escapeHtml(ev.name)}</strong>
          <span>${ev.kind==='personal'?personalEventTypeLabel(ev.personalType):calendarEventKindLabel(ev.kind)}</span>
          ${ev.note?`<small>${escapeHtml(ev.note)}</small>`:''}
        </div>
      </div>`).join('')
    : `<div class="day-empty"><strong>יום רגיל</strong><span>אין אירוע מיוחד ביום הזה.</span></div>`;

  const shiftsHtml=dayShifts.length
    ? dayShifts.map(dayShiftSummary).join('')
    : `<div class="day-empty"><strong>אין משמרת</strong><span>אפשר להוסיף משמרת לתאריך הזה.</span></div>`;

  $('dayDetailsContent').innerHTML=`
    <div class="day-hero-card">
      <div class="day-big-number">${d.getDate()}</div>
      <div class="day-hero-copy">
        <strong>${title}</strong>
        <span>${events.length?events.map(x=>x.name).join(' · '):'יום רגיל'}${dayShifts.length?` · ${dayShifts.length} משמרת${dayShifts.length>1?'ות':''}`:''}</span>
      </div>
    </div>

    <section class="day-section">
      <div class="day-section-head">
  <h3>אירועים ביום</h3>
  <button type="button" class="secondary compact-day-add" onclick="openPersonalEventModal('${date}')">${materialIcon('add')}<span>אירוע</span></button>
</div>
      <div class="day-events-list">${eventsHtml}</div>
    </section>

    <section class="day-section">
      <div class="day-section-head">
        <h3>משמרות</h3>
        <button type="button" class="secondary compact-day-add" onclick="openAddShiftForDate('${date}')">${materialIcon('add')}<span>הוסף</span></button>
      </div>
      <div class="day-shifts-list">${shiftsHtml}</div>
    </section>`;

  showAppTab('dayDetailsPage',{remember:false,historyMode,dayDate:date});
  window.scrollTo({top:0,behavior:'instant'});
}
function closeDayDetails(){
  if(history.length>1) history.back();
  else showAppTab('mainDashboard',{remember:true,historyMode:'pop'});
}
function openAddShiftForDate(date){
  if(typeof resetShiftModalForm==='function') resetShiftModalForm(date);
  openShiftModal(false);
  setTimeout(()=>{
    if($('date')) $('date').value=date;
    if(typeof refreshDdPresetOptions==='function') refreshDdPresetOptions();
    if(typeof updateSplitShiftUi==='function') updateSplitShiftUi();
  },0);
}

const MATERIAL_ICONS={
  home:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.8 12 3.8l8.5 7v9.4H14.8v-5.7H9.2v5.7H3.5z"/></svg>',
  today:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14" rx="3"/><path d="M8 3.5v4M16 3.5v4M4 9.5h16"/><circle cx="12" cy="14.2" r="2.3"/></svg>',
  compare:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/></svg>',
  shifts:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 8h7M8.5 12h7M8.5 16h5"/></svg>',
  summary:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19V11M12 19V5M19 19v-8"/><path d="M3.5 19.5h17"/></svg>',
  add:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  trip:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16.5h14M7 16.5l1-7.2c.15-1.1 1.1-1.9 2.2-1.9h3.6c1.1 0 2.05.8 2.2 1.9l1 7.2"/><circle cx="8" cy="18.5" r="1.4"/><circle cx="16" cy="18.5" r="1.4"/><path d="M8.2 12h7.6"/></svg>',
  report:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 12h6M9 16h4"/></svg>',
  approval:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.2 2.4 2.4 5.2-5.4"/></svg>',
  calendar:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 9.5h17"/></svg>',
  edit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  trash:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V7m2 0-.8 12.2a2 2 0 0 1-2 1.8H9.8a2 2 0 0 1-2-1.8L7 7"/></svg>',
  pdf:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3.5H7a2.5 2.5 0 0 0-2.5 2.5v12A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5V9z"/><path d="M14 3.5V9h5.5"/></svg>',
  chevronDown:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
};
function materialIcon(name,cls='modern-icon'){return `<span class="${cls}">${MATERIAL_ICONS[name]||''}</span>`}
function upgradeModernIcons(){
  const navMap={mainDashboard:'home',todayDashboard:'today',companyComparePage:'compare',shifts:'shifts',summary:'summary'};
  document.querySelectorAll('.tab[data-tab]').forEach(btn=>{
    const name=navMap[btn.dataset.tab];
    const el=btn.querySelector('.tab-icon');
    if(name&&el) el.innerHTML=MATERIAL_ICONS[name];
  });
  const add=document.querySelector('.nav-add-inner');
  if(add) add.innerHTML=MATERIAL_ICONS.add;
}
document.addEventListener('DOMContentLoaded',upgradeModernIcons);

const APP_THEME_KEY='salaryApp.theme.v1';
const APP_ANIM_KEY='salaryApp.animSpeed.v1';
function getAppAnimSpeed(){
  try{
    const v=String(localStorage.getItem(APP_ANIM_KEY)||'fast').trim();
    return ['off','fast','normal','slow'].includes(v)?v:'fast';
  }catch(_){ return 'fast'; }
}
function applyAppAnimSpeed(){
  const speed=getAppAnimSpeed();
  document.documentElement.dataset.animSpeed=speed;
  document.querySelectorAll('[data-anim-speed]').forEach(b=>b.classList.toggle('selected',b.dataset.animSpeed===speed));
}
function setAppAnimSpeed(speed){
  const clean=['off','fast','normal','slow'].includes(speed)?speed:'fast';
  try{ localStorage.setItem(APP_ANIM_KEY,clean); }catch(_){}
  applyAppAnimSpeed();
  if(typeof hapticFeedback==='function') hapticFeedback('tick');
}
window.setAppAnimSpeed=setAppAnimSpeed;

function getAppAnimDurationMs(kind='panel'){
  const speed=getAppAnimSpeed();
  if(speed==='off') return 0;
  const table={
    fast:   { panel: 180, modalOut: 155 },
    normal: { panel: 250, modalOut: 210 },
    slow:   { panel: 360, modalOut: 290 }
  };
  return (table[speed] || table.fast)[kind] || 180;
}

/* Universal smooth open/close height animation for EVERY <details> accordion (iOS Safari + Android) */
(function initUniversalAccordionMotion(){
  if(typeof document==='undefined' || document.__m3AccordionBound) return;
  document.__m3AccordionBound=true;
  document.addEventListener('click', (e)=>{
    const summary=e.target?.closest?.('summary');
    if(!summary) return;
    const details=summary.parentElement;
    if(!details || details.tagName!=='DETAILS') return;
    // Do not intercept nested interactive buttons/inputs inside a summary
    if(e.target.closest('button, a, input, select, textarea')) return;
    const dur=getAppAnimDurationMs('panel');
    if(dur<=0 || typeof details.animate!=='function') return;

    e.preventDefault();
    if(details._m3Anim){
      try{ details._m3Anim.cancel(); }catch(_){}
      details._m3Anim=null;
    }

    const cs=getComputedStyle(details);
    const padBorderV=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0)+(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0);
    const isClosing=details.open && !details.dataset.m3Closing;

    if(isClosing){
      const startH=details.offsetHeight;
      const endH=Math.max(summary.offsetHeight+padBorderV, summary.getBoundingClientRect().height+padBorderV);
      details.dataset.m3Closing='1';
      details.style.overflow='hidden';
      const anim=details.animate(
        [{ height: `${startH}px` }, { height: `${endH}px` }],
        { duration: Math.max(110, Math.round(dur*0.85)), easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)' }
      );
      details._m3Anim=anim;
      const finishClose=(applyClosed)=>{
        if(details._m3Anim!==anim) return;
        details._m3Anim=null;
        delete details.dataset.m3Closing;
        if(applyClosed) details.open=false;
        details.style.height='';
        details.style.overflow='';
      };
      anim.onfinish=()=>finishClose(true);
      anim.oncancel=()=>finishClose(false);
    }else{
      delete details.dataset.m3Closing;
      const startH=details.offsetHeight;
      details.style.overflow='hidden';
      details.open=true;
      const endH=details.offsetHeight;
      if(endH<=startH+1){
        details.style.overflow='';
        return;
      }
      const anim=details.animate(
        [{ height: `${startH}px` }, { height: `${endH}px` }],
        { duration: dur, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' }
      );
      details._m3Anim=anim;
      const finishOpen=()=>{
        if(details._m3Anim!==anim) return;
        details._m3Anim=null;
        details.style.height='';
        details.style.overflow='';
      };
      anim.onfinish=finishOpen;
      anim.oncancel=finishOpen;
    }
  });
})();

/* Universal smooth slide-down + fade-out exit animation for ALL modals & bottom sheets */
(function initUniversalModalExitMotion(){
  if(typeof document==='undefined' || document.__m3ModalExitBound) return;
  document.__m3ModalExitBound=true;
  document.addEventListener('click', (e)=>{
    const trigger=e.target?.closest?.('.modal-close, .modal-backdrop');
    if(!trigger || trigger._m3BypassClose) return;
    const modal=trigger.closest('.modal');
    if(!modal || modal.classList.contains('hidden')) return;
    const dur=getAppAnimDurationMs('modalOut');
    if(dur<=0) return;
    if(modal.classList.contains('m3-closing')){
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    modal.classList.add('m3-closing');
    setTimeout(()=>{
      modal.classList.remove('m3-closing');
      if(modal.classList.contains('hidden')) return;
      trigger._m3BypassClose=true;
      try{ trigger.click(); }finally{ trigger._m3BypassClose=false; }
    }, dur);
  }, true);
})();
function getAppThemePrefs(){try{return Object.assign({mode:'light',color:'blue'},JSON.parse(localStorage.getItem(APP_THEME_KEY)||'{}'))}catch(_){return {mode:'light',color:'blue'}}}
function resolvedAppTheme(m){return m==='system'&&window.matchMedia? (matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):m}
function applyAppTheme(){
  const p=getAppThemePrefs();
  const theme=resolvedAppTheme(p.mode);
  document.documentElement.dataset.theme=theme;
  document.documentElement.dataset.appColor=p.color;
  const metaTheme=document.querySelector('meta[name="theme-color"]');
  if(metaTheme) metaTheme.setAttribute('content',theme==='dark'?'#0F141E':'#F4F7FC');
  document.querySelectorAll('[data-theme-mode]').forEach(b=>b.classList.toggle('selected',b.dataset.themeMode===p.mode));
  document.querySelectorAll('[data-app-color]').forEach(b=>b.classList.toggle('selected',b.dataset.appColor===p.color));
  applyAppAnimSpeed();
}
function setAppThemeMode(mode){const p=getAppThemePrefs();p.mode=mode;localStorage.setItem(APP_THEME_KEY,JSON.stringify(p));applyAppTheme()}
function setAppAccentColor(color){const p=getAppThemePrefs();p.color=color;localStorage.setItem(APP_THEME_KEY,JSON.stringify(p));applyAppTheme()}
if(window.matchMedia){const mq=matchMedia('(prefers-color-scheme: dark)');const f=()=>{if(getAppThemePrefs().mode==='system')applyAppTheme()};mq.addEventListener?mq.addEventListener('change',f):mq.addListener(f)}
document.addEventListener('DOMContentLoaded',applyAppTheme);applyAppTheme();

const APP_FONT_KEY='salaryApp.fonts.v1';
const DEFAULT_APP_FONTS={heading:16,value:13.5,number:15,label:11.5};
const APP_FONT_LIMITS={heading:[13,22],value:[11,18],number:[12,22],label:[9.5,15]};
function clampFontSize(key,val){
  const [min,max]=APP_FONT_LIMITS[key]||[10,24];
  const n=Number(val);
  if(!Number.isFinite(n)) return DEFAULT_APP_FONTS[key];
  const clamped=Math.min(max,Math.max(min,n));
  return Math.round(clamped*2)/2;
}
function getAppFontPrefs(){
  let raw={};
  try{ raw=JSON.parse(localStorage.getItem(APP_FONT_KEY)||'{}')||{}; }catch(_){ raw={}; }
  return {
    heading:clampFontSize('heading',raw.heading??DEFAULT_APP_FONTS.heading),
    value:clampFontSize('value',raw.value??DEFAULT_APP_FONTS.value),
    number:clampFontSize('number',raw.number??DEFAULT_APP_FONTS.number),
    label:clampFontSize('label',raw.label??DEFAULT_APP_FONTS.label)
  };
}
function applyAppFonts(){
  const p=getAppFontPrefs();
  const root=document.documentElement.style;
  root.setProperty('--fs-heading',`${p.heading}px`);
  root.setProperty('--fs-value',`${p.value}px`);
  root.setProperty('--fs-number',`${p.number}px`);
  root.setProperty('--fs-label',`${p.label}px`);
  Object.keys(p).forEach(k=>{
    const inp=document.querySelector(`[data-font-range="${k}"]`);
    if(inp) inp.value=String(p[k]);
    const out=document.querySelector(`[data-font-val="${k}"]`);
    if(out) out.textContent=`${p[k]}px`;
  });
}
function setAppFontSize(key,val){
  if(!(key in DEFAULT_APP_FONTS)) return;
  const p=getAppFontPrefs();
  p[key]=clampFontSize(key,val);
  localStorage.setItem(APP_FONT_KEY,JSON.stringify(p));
  applyAppFonts();
}
function stepAppFontSize(key,delta){
  if(!(key in DEFAULT_APP_FONTS)) return;
  const p=getAppFontPrefs();
  setAppFontSize(key,p[key]+Number(delta||0));
}
function resetAppFontSizes(){
  localStorage.removeItem(APP_FONT_KEY);
  applyAppFonts();
}
document.addEventListener('DOMContentLoaded',applyAppFonts);applyAppFonts();

const VERSION_URL='./version.json';
const GOOGLE_CLIENT_ID='671607022405-ctegk4jl7koo9elm30odvsb1binp49cb.apps.googleusercontent.com';
const DRIVE_SCOPE='https://www.googleapis.com/auth/drive.appdata';
const DRIVE_BACKUP_FILE='salary-app-backup.json';
const KEY_DRIVE_BACKUP='salaryApp.driveBackup.v1';
let driveTokenClient=null;
let driveAccessToken='';
let driveTokenExpiresAt=0;
let drivePendingAction=null;

const HOME_WIDGETS=[
  {id:'forecast',label:'תחזית שכר'},
  {id:'netGoal',label:'יעד שכר נטו'},
  {id:'calendar',label:'לוח שנה'},
  {id:'analytics',label:'השוואה וגרפים'},
  {id:'shiftValue',label:'כמה שווה לי משמרת?'},
  {id:'leaveBalance',label:'יתרת ימי מחלה וחופשה'},
  {id:'ddStats',label:'איזה DD הכי משתלם?'}
];
let homeLayoutDraft=[];

const APP_GOAL_KEY='salaryApp.netGoal.v1';
function getMonthlyNetGoal(){
  try{
    const n=Number(JSON.parse(localStorage.getItem(APP_GOAL_KEY)||'0'));
    return Number.isFinite(n) && n>0 ? n : 0;
  }catch(_){ return 0; }
}
function setMonthlyNetGoal(val){
  const n=Number(val);
  const clean=(Number.isFinite(n) && n>0) ? Math.round(n) : 0;
  localStorage.setItem(APP_GOAL_KEY,JSON.stringify(clean));
  renderTodayDashboard();
}

const APP_LEAVE_BAL_KEY='salaryApp.leaveBalance.v1';
const DEFAULT_LEAVE_BAL_CFG={
  asOfDate:'',
  sickOpening:0,
  vacationOpening:0,
  sickMonthlyRate:1.5,
  vacationMonthlyRate:1.0,
  fullTimeHours:182,
  capAt100Pct:true
};
function getLeaveBalanceConfig(){
  let raw={};
  try{ raw=JSON.parse(localStorage.getItem(APP_LEAVE_BAL_KEY)||'{}')||{}; }catch(_){ raw={}; }
  const num=(v,def,min=0)=>{
    const n=Number(v);
    return Number.isFinite(n) && n>=min ? n : def;
  };
  return {
    asOfDate:/^\d{4}-\d{2}-\d{2}$/.test(String(raw.asOfDate||'')) ? String(raw.asOfDate) : '',
    sickOpening:num(raw.sickOpening,0,-999),
    vacationOpening:num(raw.vacationOpening,0,-999),
    sickMonthlyRate:num(raw.sickMonthlyRate,1.5,0),
    vacationMonthlyRate:num(raw.vacationMonthlyRate,1.0,0),
    fullTimeHours:Math.max(1,num(raw.fullTimeHours,182,1)),
    capAt100Pct:raw.capAt100Pct!==false
  };
}
function saveLeaveBalanceConfig(patch){
  const next=Object.assign(getLeaveBalanceConfig(),patch||{});
  localStorage.setItem(APP_LEAVE_BAL_KEY,JSON.stringify(next));
  renderLeaveBalanceUi();
}
function fmtDaysNum(n){
  const v=Math.round(Number(n||0)*100)/100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/,'');
}
function calcLeaveBalances(targetYm=''){
  const cfg=getLeaveBalanceConfig();
  const cutoff=cfg.asOfDate || '';
  const relevant=shifts.filter(sh=>sh && sh.date && (!cutoff || sh.date>cutoff));

  const regMinByMonth={};
  let sickUsed=0, vacUsed=0;
  relevant.forEach(sh=>{
    const c=calcShift(sh);
    if(sh.dayType==='sick') sickUsed+=1;
    else if(sh.dayType==='vacation') vacUsed+=1;

    // Job percentage uses regular hours (excluding Saturday 225% shifts)
    if(c.type!=='saturday' && (c.regMin||0)>0){
      const ym=sh.date.slice(0,7);
      regMinByMonth[ym]=(regMinByMonth[ym]||0)+(c.regMin||0);
    }
  });

  let sickAccrued=0, vacAccrued=0;
  const monthBreakdown={};
  Object.entries(regMinByMonth).forEach(([ym,regMin])=>{
    const regHours=regMin/60;
    const rawPct=regHours/cfg.fullTimeHours;
    const jobPct=cfg.capAt100Pct ? Math.min(1,rawPct) : rawPct;
    const mSick=jobPct*cfg.sickMonthlyRate;
    const mVac=jobPct*cfg.vacationMonthlyRate;
    sickAccrued+=mSick;
    vacAccrued+=mVac;
    monthBreakdown[ym]={regHours,jobPct,mSick,mVac};
  });

  const activeYm=targetYm || localDateIso().slice(0,7);
  const currentMonthInfo=monthBreakdown[activeYm] || {regHours:0,jobPct:0,mSick:0,mVac:0};
  return {
    cfg,
    sickOpening:cfg.sickOpening,
    vacOpening:cfg.vacationOpening,
    sickAccrued,
    vacAccrued,
    sickUsed,
    vacUsed,
    currentSick:cfg.sickOpening+sickAccrued-sickUsed,
    currentVac:cfg.vacationOpening+vacAccrued-vacUsed,
    monthsCount:Object.keys(regMinByMonth).length,
    currentMonthInfo,
    activeYm
  };
}
function renderLeaveBalanceUi(){
  const targetYm=$('monthFilter')?.value || localDateIso().slice(0,7);
  const b=calcLeaveBalances(targetYm);
  const cfg=b.cfg;
  const asOfText=cfg.asOfDate ? `נכון ל־${formatDateHe(cfg.asOfDate)}` : 'ללא תאריך פתיחה (מחושב על כל המשמרות)';
  const pctDisplay=Math.round((b.currentMonthInfo.jobPct||0)*100);
  const regHDisplay=Math.round((b.currentMonthInfo.regHours||0)*10)/10;

  const summaryBody=$('leaveBalanceSummaryBody');
  if(summaryBody){
    const barPct=Math.max(0,Math.min(100,pctDisplay));
    const SICK_SVG='<svg class="leave-bal-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
    const VAC_SVG='<svg class="leave-bal-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9z"/><path d="M12 12v8a2 2 0 0 1-4 0"/></svg>';
    const INFO_SVG='<svg class="leave-bal-info-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>';
    summaryBody.innerHTML=`
      <div class="leave-bal-grid">
        <div class="leave-bal-tile sick">
          <div class="leave-bal-tile-top">
            ${SICK_SVG}
            <span class="leave-bal-tile-lbl">יתרת ימי מחלה</span>
          </div>
          <div class="leave-bal-tile-num">
            <strong class="leave-bal-tile-val">${fmtDaysNum(b.currentSick)}</strong>
            <span class="leave-bal-tile-unit">ימים</span>
          </div>
          <p class="leave-bal-tile-sub">פתיחה ${fmtDaysNum(b.sickOpening)} · צבירה +${fmtDaysNum(b.sickAccrued)} · נוצלו −${b.sickUsed}</p>
        </div>
        <div class="leave-bal-tile vacation">
          <div class="leave-bal-tile-top">
            ${VAC_SVG}
            <span class="leave-bal-tile-lbl">יתרת ימי חופשה</span>
          </div>
          <div class="leave-bal-tile-num">
            <strong class="leave-bal-tile-val">${fmtDaysNum(b.currentVac)}</strong>
            <span class="leave-bal-tile-unit">ימים</span>
          </div>
          <p class="leave-bal-tile-sub">פתיחה ${fmtDaysNum(b.vacOpening)} · צבירה +${fmtDaysNum(b.vacAccrued)} · נוצלו −${b.vacUsed}</p>
        </div>
      </div>
      <div class="leave-bal-accrual">
        <div class="leave-bal-accrual-head">
          <span class="leave-bal-accrual-month">חודש ${escapeHtml(monthLabelHe(b.activeYm))}</span>
          <span class="leave-bal-pct-pill">${pctDisplay}% משרה</span>
        </div>
        <div class="leave-bal-bar-block">
          <div class="leave-bal-bar-track" role="progressbar" aria-valuenow="${barPct}" aria-valuemin="0" aria-valuemax="100">
            <div class="leave-bal-bar-fill" style="width:${barPct}%"></div>
          </div>
          <span class="leave-bal-hours-sub">${regHDisplay} / ${cfg.fullTimeHours} שע׳ רגילות</span>
        </div>
        <div class="leave-bal-accrual-chips">
          <span class="leave-bal-chip is-sick">+${fmtDaysNum(b.currentMonthInfo.mSick)} מחלה</span>
          <span class="leave-bal-chip is-vacation">+${fmtDaysNum(b.currentMonthInfo.mVac)} חופשה</span>
        </div>
      </div>
      <footer class="leave-bal-footnote">
        ${INFO_SVG}
        <p>יתרת פתיחה: ${escapeHtml(asOfText)} · רק משמרות וימים שאחרי תאריך זה נכללים בחישוב</p>
      </footer>`;
  }

  // Sync Settings inputs & preview
  if($('leaveBalAsOfDate') && document.activeElement!==$('leaveBalAsOfDate')) $('leaveBalAsOfDate').value=cfg.asOfDate;
  if($('leaveBalSickOpen') && document.activeElement!==$('leaveBalSickOpen')) $('leaveBalSickOpen').value=String(cfg.sickOpening);
  if($('leaveBalVacOpen') && document.activeElement!==$('leaveBalVacOpen')) $('leaveBalVacOpen').value=String(cfg.vacationOpening);
  if($('leaveBalSickRate') && document.activeElement!==$('leaveBalSickRate')) $('leaveBalSickRate').value=String(cfg.sickMonthlyRate);
  if($('leaveBalVacRate') && document.activeElement!==$('leaveBalVacRate')) $('leaveBalVacRate').value=String(cfg.vacationMonthlyRate);
  if($('leaveBalFullHours') && document.activeElement!==$('leaveBalFullHours')) $('leaveBalFullHours').value=String(cfg.fullTimeHours);
  if($('leaveBalCap100')) $('leaveBalCap100').checked=!!cfg.capAt100Pct;

  const preview=$('leaveBalSettingsPreview');
  if(preview){
    preview.innerHTML=`<strong>יתרה משוערת נוכחית:</strong> מחלה <strong>${fmtDaysNum(b.currentSick)}</strong> ימים · חופשה <strong>${fmtDaysNum(b.currentVac)}</strong> ימים<br><span class="muted">נוסחה: (שעות רגילות ÷ ${cfg.fullTimeHours})${cfg.capAt100Pct?' עד 100%':''} × ${cfg.sickMonthlyRate} מחלה / × ${cfg.vacationMonthlyRate} חופשה · ${escapeHtml(asOfText)}</span>`;
  }
  refreshDateInputDisplays();
}

function renderNetGoalWidget(accruedGross, forecastGross, payCheck=''){
  const body=$('netGoalBody');
  const toggleBtn=$('toggleNetGoalEditBtn');
  if(!body) return;
  const goal=getMonthlyNetGoal();
  if(toggleBtn) toggleBtn.textContent=goal>0?'ערוך יעד':'הגדר יעד';

  if(!goal){
    body.innerHTML=`<p class="note" style="margin:0">הגדר יעד נטו חודשי (למשל ₪14,000) כדי לראות פס התקדמות וכמה משמרות נשארו להגיע אליו.</p>`;
    return;
  }

  const accNet=estimateNetDetails(accruedGross).net;
  const fcNet=estimateNetDetails(forecastGross).net;
  const accPct=Math.max(0,Math.min(100,Math.round((accNet/goal)*100)));
  const fcPct=Math.max(0,Math.min(100,Math.round((fcNet/goal)*100)));
  const gap=Math.max(0,goal-fcNet);

  let insightHtml='';
  if(gap<=0){
    const surplus=Math.round(fcNet-goal);
    insightHtml=`<div class="goal-insight-pill done">🎉 הצפי החודשי עומד ביעד!${surplus>0?` (+${currency(surplus)} מעל היעד)`:''}</div>`;
  }else{
    const s=getSettings();
    const base=Number(s.baseRate||55);
    const regH=Math.max(1,Number(s.regularDailyHours||8.4));
    const oneRegGross=regH*base + Number(s.perDiemPerDay||0);
    const oneSatGross=regH*base*2.25 + Number(s.perDiemPerDay||0);
    const margRegNet=Math.max(1,estimateNetDetails(forecastGross+oneRegGross).net - fcNet);
    const margSatNet=Math.max(1,estimateNetDetails(forecastGross+oneSatGross).net - fcNet);
    const regNeed=Math.max(1,Math.ceil(gap/margRegNet));
    const satNeed=Math.max(1,Math.ceil(gap/margSatNet));
    insightHtml=`<div class="goal-insight-pill">חסרים עוד <strong>${currency(gap)}</strong> ליעד — בערך <strong>${regNeed}</strong> ${regNeed===1?'משמרת רגילה':'משמרות רגילות'} או <strong>${satNeed}</strong> ${satNeed===1?'משמרת שבת':'משמרות שבת'}.</div>`;
  }

  body.innerHTML=`
    <div class="goal-progress-wrap">
      <div class="goal-numbers-row">
        <strong class="goal-big-val">${currency(fcNet)}</strong>
        ${payCheck}<span class="goal-target-meta">יעד: ${currency(goal)} (${fcPct}%)</span>
      </div>
      <div class="goal-bar-track" role="progressbar" aria-valuenow="${fcPct}" aria-valuemin="0" aria-valuemax="100">
        <div class="goal-bar-forecast" style="width:${fcPct}%"></div>
        <div class="goal-bar-accrued" style="width:${accPct}%"></div>
      </div>
      <div class="goal-legend-row">
        <span>נצבר עד היום: <strong>${currency(accNet)}</strong> (${accPct}%)</span>
        <span>צפי חודש: <strong>${currency(fcNet)}</strong> (${fcPct}%)</span>
      </div>
      ${insightHtml}
    </div>`;
}

// 1.9.6 — DD Profitability Statistics ("איזה DD הכי משתלם?")
let ddStatsScope='month';
function jumpToDdFromStats(ddCode, useAllMonths){
  if($('shiftDdSearch')) $('shiftDdSearch').value=ddCode||'';
  if($('shiftSearchAllMonths')) $('shiftSearchAllMonths').checked=!!useAllMonths;
  if(!useAllMonths && $('monthFilter')?.value && $('shiftMonthFilter')){
    $('shiftMonthFilter').value=$('monthFilter').value;
  }
  showAppTab('shifts');
  renderShifts();
}
window.jumpToDdFromStats=jumpToDdFromStats;

function renderDdProfitabilityStats(){
  const body=$('ddStatsBody');
  const badge=$('ddStatsBadge');
  if(!body) return;
  const sortMode=$('ddStatsSort')?.value || 'hourly';
  const month=$('monthFilter')?.value || localDateIso().slice(0,7);
  const source=(ddStatsScope==='all' || !month)
    ? shifts.filter(sh=>sh && !isLeaveShift(sh))
    : shifts.filter(sh=>sh && !isLeaveShift(sh) && String(sh.date||'').startsWith(month));

  document.querySelectorAll('[data-dd-stats-scope]').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.ddStatsScope===ddStatsScope);
  });

  if(!source.length){
    if(badge) badge.textContent='אין נתונים';
    body.innerHTML=`<p class="note" style="margin:4px 0 0">אין משמרות עבודה בתקופה שנבחרה.</p>`;
    return;
  }

  let allPayNoTravel=0, allWorkedMin=0;
  const groups={};
  source.forEach(sh=>{
    const c=calcShift(sh);
    const workedMin=Math.max(0,Number(c.workedMinutes||c.grossMinutes||0));
    const shiftPay=Math.max(0,Number(c.pay||0)-Number(c.travel||0));
    allPayNoTravel+=shiftPay;
    allWorkedMin+=workedMin;

    if(!sh.ddType || sh.ddNumber==='' || sh.ddNumber===null || sh.ddNumber===undefined) return;
    const lineKey=shiftLine(sh);
    const code=displayDdNumber(sh.ddType,sh.ddNumber);
    const gKey=`${lineKey}::${code}`;
    if(!groups[gKey]){
      groups[gKey]={
        code,
        lineKey,
        lineName:lineLabel(lineKey),
        count:0,
        totalPay:0,
        totalWorkedMin:0,
        totalExtraMin:0,
        satCount:0
      };
    }
    const g=groups[gKey];
    g.count++;
    g.totalPay+=shiftPay;
    g.totalWorkedMin+=workedMin;
    g.totalExtraMin+=Number(c.ot1Min||0)+Number(c.ot2Min||0)+Number(c.nightMin||0);
    if(c.type==='saturday') g.satCount++;
  });

  const travelInfo=monthlyTravelForShifts(source);
  const totalGross=allPayNoTravel+(ddStatsScope==='month'?travelInfo.paid:0);
  const effGrossHour=allWorkedMin>0 ? (totalGross/(allWorkedMin/60)) : 0;
  const effNetHour=(ddStatsScope==='month' && allWorkedMin>0)
    ? (estimateNetDetails(totalGross).net/(allWorkedMin/60))
    : 0;

  const list=Object.values(groups).map(g=>{
    const avgPay=g.totalPay/g.count;
    const avgWorkedMin=g.totalWorkedMin/g.count;
    const avgExtraMin=g.totalExtraMin/g.count;
    const payPerHour=g.totalWorkedMin>0 ? (g.totalPay/(g.totalWorkedMin/60)) : 0;
    return {...g,avgPay,avgWorkedMin,avgExtraMin,payPerHour};
  });

  list.sort((a,b)=>{
    if(sortMode==='avgPay') return b.avgPay-a.avgPay || b.payPerHour-a.payPerHour;
    if(sortMode==='extraMin') return b.avgExtraMin-a.avgExtraMin || b.payPerHour-a.payPerHour;
    if(sortMode==='count') return b.count-a.count || b.payPerHour-a.payPerHour;
    return b.payPerHour-a.payPerHour || b.avgPay-a.avgPay;
  });

  if(badge){
    badge.textContent=list.length
      ? `${list[0].code} · ${currency(list[0].payPerHour)}/ש׳`
      : `${currency(effGrossHour)}/ש׳`;
  }

  const hourlyHtml=`<div class="dd-stats-hourly-bar">
    <div class="dd-stats-hourly-box">
      <span>שכר אפקטיבי (ברוטו לשעה) ${payCheckHtml(source)}</span>
      <strong>${currency(effGrossHour)} / ש׳</strong>
    </div>
    <div class="dd-stats-hourly-box">
      <span>${ddStatsScope==='month'?'נטו משוער לשעת עבודה':'סה״כ שעות בתקופה'}</span>
      <strong>${ddStatsScope==='month'?`${currency(effNetHour)} / ש׳`:fmtMin(allWorkedMin)}</strong>
    </div>
  </div>`;

  if(!list.length){
    body.innerHTML=`${hourlyHtml}<p class="note" style="margin:4px 0 0">לא הוזנו מספרי DD במשמרות בתקופה זו.</p>`;
    return;
  }

  const useAll=ddStatsScope==='all';
  const rowsHtml=list.slice(0,15).map((g,idx)=>{
    const metricMain=sortMode==='avgPay'
      ? `${currency(g.avgPay)} / משמ׳`
      : (sortMode==='extraMin'
        ? `${fmtMin(Math.round(g.avgExtraMin))} נוס׳/לילה`
        : (sortMode==='count'
          ? `${g.count} משמ׳`
          : `${currency(g.payPerHour)} / ש׳`));
    return `<div class="dd-stat-row${idx===0?' is-top':''}" role="button" tabindex="0" onclick="jumpToDdFromStats('${escapeHtml(g.code)}',${useAll?'true':'false'})">
      <div class="dd-stat-head">
        <div class="dd-stat-title">
          <strong>${escapeHtml(g.code)}</strong>
          <span class="shift-hero-line-badge">קו ${escapeHtml(g.lineName)}</span>
          ${idx===0?'<span class="dd-stat-rank-pill">🏆 #1 הכי משתלם</span>':''}
        </div>
        <span class="dd-stat-rate">${escapeHtml(metricMain)}</span>
      </div>
      <div class="dd-stat-meta">
        <span>×${g.count} ${g.count===1?'משמרת':'משמרות'} · ממוצע ${currency(g.avgPay)} (${currency(g.payPerHour)}/ש׳)</span>
        <span>משך ${fmtMin(Math.round(g.avgWorkedMin))}${g.avgExtraMin>0?` · נוס׳/לילה ${fmtMin(Math.round(g.avgExtraMin))}`:''}</span>
      </div>
    </div>`;
  }).join('');

  body.innerHTML=`${hourlyHtml}<div class="dd-stats-list">${rowsHtml}</div><p class="note" style="margin:8px 0 0">לחיצה על כל DD תציג את כל המשמרות שלו. החישוב לא כולל נסיעות חודשיות כדי להשוות נטו את שווי ה־DD.</p>`;
}

// 1.9.6 — Smart ICS Calendar Export (stable UID + incrementing SEQUENCE for in-place updates)
function icsEscape(str){
  return String(str||'')
    .replace(/\\/g,'\\\\')
    .replace(/\r?\n/g,'\\n')
    .replace(/,/g,'\\,')
    .replace(/;/g,'\\;');
}
function icsDateOnly(dateIso, addDay=0){
  const iso=addDay ? addDaysIso(dateIso,addDay) : dateIso;
  return String(iso||'').replace(/-/g,'');
}
function icsLocalDateTime(dateIso, hm, addDay=0){
  const d=icsDateOnly(dateIso,addDay);
  const [h,m]=String(hm||'00:00').split(':');
  return `${d}T${String(h||'00').padStart(2,'0')}${String(m||'00').padStart(2,'0')}00`;
}
function icsUtcStampNow(){
  return new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
}
function shiftToVevent(sh){
  if(!sh || !sh.id || !sh.date) return '';
  const uid=`shift-${sh.id}@salary-app.local`;
  const seq=Math.max(0,Number(sh.icsSeq||0));
  const dtstamp=icsUtcStampNow();
  const isLeave=isLeaveShift(sh);
  const c=calcShift(sh);

  let summary='', location='', dtLines=[], descLines=[];
  if(isLeave){
    const lbl=leaveTypeLabel(sh.dayType);
    summary=`${lbl} (${c.leavePayPct}%)`;
    dtLines=[
      `DTSTART;VALUE=DATE:${icsDateOnly(sh.date,0)}`,
      `DTEND;VALUE=DATE:${icsDateOnly(sh.date,1)}`
    ];
    descLines.push(`סוג: ${lbl} · תשלום ${c.leavePayPct}%`);
    if(sh.notes) descLines.push(`הערות: ${sh.notes}`);
  }else{
    const dd=(sh.ddType && sh.ddNumber!=='') ? displayDdNumber(sh.ddType,sh.ddNumber) : '';
    const lineName=lineLabel(shiftLine(sh));
    summary=dd ? `משמרת ${dd} (קו ${lineName})` : `משמרת · קו ${lineName}`;
    const route=shiftRouteEndpoints(sh);
    if(route.start && route.end) location=`${route.start} ← ${route.end}`;
    else location=route.start || route.end || '';

    const startHm=sh.start || '08:00';
    const endHm=(sh.dayType==='split' && sh.splitEnd2 && !sh.splitDidNotReturn)
      ? sh.splitEnd2
      : (sh.end || startHm);
    const sMin=toMin(startHm);
    const eMin=toMin(endHm);
    const endsNextDay=(eMin<=sMin);
    dtLines=[
      `DTSTART:${icsLocalDateTime(sh.date,startHm,0)}`,
      `DTEND:${icsLocalDateTime(sh.date,endHm,endsNextDay?1:0)}`
    ];
    if(dd) descLines.push(`סידור: ${dd} (קו ${lineName})`);
    if(sh.dayType==='split'){
      const p1=`${sh.start||'—'}–${sh.splitEnd1||sh.end||'—'}`;
      const p2=(sh.splitStart2&&sh.splitEnd2&&!sh.splitDidNotReturn)?` / ${sh.splitStart2}–${sh.splitEnd2}`:'';
      descLines.push(`משמרת פיצול: ${p1}${p2}`);
    }else{
      descLines.push(`שעות: ${startHm}–${endHm}`);
    }
    if(location) descLines.push(`מסלול: ${location}`);
    if(sh.notes) descLines.push(`הערות: ${sh.notes}`);
  }

  const lines=[
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `SEQUENCE:${seq}`,
    `DTSTAMP:${dtstamp}`,
    ...dtLines,
    `SUMMARY:${icsEscape(summary)}`,
    location ? `LOCATION:${icsEscape(location)}` : '',
    descLines.length ? `DESCRIPTION:${icsEscape(descLines.join('\n'))}` : '',
    'STATUS:CONFIRMED',
    ...(!isLeave ? [
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape(summary)}`,
      'TRIGGER:-PT60M',
      'END:VALARM'
    ] : []),
    'END:VEVENT'
  ].filter(Boolean);
  return lines.join('\r\n');
}
function downloadIcsEvents(filename, events){
  const body=[
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SalaryApp//Hebrew Driver Schedule//HE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events,
    'END:VCALENDAR'
  ].join('\r\n')+'\r\n';
  if(window.SalaryNativeBridge?.isNative() && typeof window.SalaryNativeBridge.saveAndShareFile==='function'){
    window.SalaryNativeBridge.saveAndShareFile(filename,body,'text/calendar',{share:true,saveToDownloads:true}).then(res=>{
      if(res?.ok) hapticFeedback('success');
    });
    return;
  }
  const blob=new Blob([body],{type:'text/calendar;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function exportMonthShiftsToIcs(){
  const month=$('shiftMonthFilter')?.value || '';
  const list=month ? shifts.filter(sh=>sh && String(sh.date||'').startsWith(month)) : shifts.slice();
  if(!list.length){
    alert('אין משמרות בחודש שנבחר לייצוא ליומן.');
    return;
  }
  const events=list.map(shiftToVevent).filter(Boolean);
  if(!events.length) return;
  list.forEach(sh=>{ sh.icsExportedSeq=Math.max(0,Number(sh.icsSeq||0)); });
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  downloadIcsEvents(`shifts-${month||'all'}.ics`,events);
}
function exportSingleShiftToIcs(shiftId){
  const sh=shifts.find(x=>x.id===shiftId);
  if(!sh) return;
  const ev=shiftToVevent(sh);
  if(!ev) return;
  sh.icsExportedSeq=Math.max(0,Number(sh.icsSeq||0));
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  const dd=(sh.ddType&&sh.ddNumber!=='')?`-${sh.ddType}${sh.ddNumber}`:'';
  downloadIcsEvents(`shift-${sh.date}${dd}.ics`,[ev]);
  if(!$('shiftDetailsPage')?.classList.contains('hidden') && currentShiftDetailsId===shiftId){
    openShiftDetails(shiftId,{historyMode:'pop'});
  }
}
window.exportSingleShiftToIcs=exportSingleShiftToIcs;

const ANALYTICS_CHARTS=[
  {id:'gross',label:'ברוטו'},
  {id:'net',label:'נטו משוער'},
  {id:'hours',label:'שעות עבודה'},
  {id:'regular',label:'שעות רגילות'},
  {id:'ot125',label:'שעות 125%'},
  {id:'ot150',label:'שעות 150%'},
  {id:'saturday',label:'שעות שבת 225%'},
  {id:'night',label:'שעות לילה'}
];
let analyticsChartLayoutDraft=[];
function defaultAnalyticsChartLayout(){ return ANALYTICS_CHARTS.map((c,i)=>({id:c.id,visible:i<3})); }
function normalizeAnalyticsChartLayout(value){
  const incoming=Array.isArray(value)?value:[];
  const result=[]; const seen=new Set();
  incoming.forEach(item=>{
    const id=typeof item==='string'?item:item?.id;
    if(!ANALYTICS_CHARTS.some(c=>c.id===id) || seen.has(id)) return;
    result.push({id,visible:typeof item==='string'?true:item.visible!==false});
    seen.add(id);
  });
  ANALYTICS_CHARTS.forEach((c,i)=>{ if(!seen.has(c.id)) result.push({id:c.id,visible:incoming.length?false:i<3}); });
  return result;
}
function getSavedAnalyticsChartLayout(){
  const s=readStoredSettings();
  return s.analyticsChartLayout===undefined?defaultAnalyticsChartLayout():normalizeAnalyticsChartLayout(s.analyticsChartLayout);
}
function applyAnalyticsChartLayout(layout=getSavedAnalyticsChartLayout()){
  const container=$('analyticsChartsContainer'); if(!container) return;
  const normalized=normalizeAnalyticsChartLayout(layout);
  normalized.forEach(item=>{
    const el=container.querySelector(`[data-analytics-chart="${item.id}"]`);
    if(!el) return;
    el.classList.toggle('analytics-chart-hidden',!item.visible);
    container.appendChild(el);
  });
}
function renderAnalyticsChartLayoutEditor(){
  const list=$('analyticsChartLayoutList'); if(!list) return;
  if(!analyticsChartLayoutDraft.length) analyticsChartLayoutDraft=getSavedAnalyticsChartLayout();
  list.innerHTML=analyticsChartLayoutDraft.map((item,index)=>{
    const def=ANALYTICS_CHARTS.find(c=>c.id===item.id);
    return `<div class="analytics-chart-row">
      <label class="analytics-chart-main"><input type="checkbox" data-chart-visible="${item.id}" ${item.visible?'checked':''}><span>${escapeHtml(def?.label||item.id)}</span></label>
      <div class="analytics-chart-actions">
        <button type="button" class="analytics-chart-move" data-chart-move="up" data-chart-id="${item.id}" ${index===0?'disabled':''}>↑</button>
        <button type="button" class="analytics-chart-move" data-chart-move="down" data-chart-id="${item.id}" ${index===analyticsChartLayoutDraft.length-1?'disabled':''}>↓</button>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('[data-chart-visible]').forEach(cb=>cb.onchange=()=>{
    const item=analyticsChartLayoutDraft.find(x=>x.id===cb.dataset.chartVisible);
    if(item) item.visible=cb.checked;
    applyAnalyticsChartLayout(analyticsChartLayoutDraft);
  });
  list.querySelectorAll('[data-chart-move]').forEach(btn=>btn.onclick=()=>{
    const i=analyticsChartLayoutDraft.findIndex(x=>x.id===btn.dataset.chartId);
    const target=btn.dataset.chartMove==='up'?i-1:i+1;
    if(i<0 || target<0 || target>=analyticsChartLayoutDraft.length) return;
    [analyticsChartLayoutDraft[i],analyticsChartLayoutDraft[target]]=[analyticsChartLayoutDraft[target],analyticsChartLayoutDraft[i]];
    renderAnalyticsChartLayoutEditor();
    applyAnalyticsChartLayout(analyticsChartLayoutDraft);
  });
}
function saveAnalyticsChartLayout(){
  const current=readStoredSettings();
  current.analyticsChartLayout=normalizeAnalyticsChartLayout(analyticsChartLayoutDraft.length?analyticsChartLayoutDraft:getSavedAnalyticsChartLayout());
  localStorage.setItem(KEY_SETTINGS,JSON.stringify(current));
  analyticsChartLayoutDraft=current.analyticsChartLayout.map(x=>({...x}));
  applyAnalyticsChartLayout(analyticsChartLayoutDraft);
}

function defaultHomeLayout(){ return HOME_WIDGETS.map(w=>({id:w.id,visible:true})); }
function normalizeHomeLayout(value){
  const incoming=Array.isArray(value)?value:[];
  const result=[];
  const seen=new Set();
  incoming.forEach(item=>{
    const id=typeof item==='string'?item:item?.id;
    if(!HOME_WIDGETS.some(w=>w.id===id) || seen.has(id)) return;
    result.push({id,visible:typeof item==='string'?true:item.visible!==false});
    seen.add(id);
  });
  HOME_WIDGETS.forEach(w=>{ if(!seen.has(w.id)) result.push({id:w.id,visible:true}); });
  return result;
}
let _settingsCacheRaw=null;
let _settingsCacheObj=null;
function readStoredSettings(){
  try{
    const raw=localStorage.getItem(KEY_SETTINGS)||'{}';
    if(raw!==_settingsCacheRaw){
      const parsed=JSON.parse(raw);
      _settingsCacheRaw=raw;
      _settingsCacheObj=(parsed && typeof parsed==='object' && !Array.isArray(parsed)) ? parsed : {};
    }
    return {..._settingsCacheObj};
  }catch(e){ return {}; }
}
function getSavedHomeLayout(){ return normalizeHomeLayout(readStoredSettings().homeLayout); }
function applyHomeLayout(layout=getSavedHomeLayout()){
  const normalized=normalizeHomeLayout(layout);
  const section=$('mainDashboard');
  if(!section) return;
  let visibleCount=0;
  normalized.forEach(item=>{
    const el=section.querySelector(`[data-home-widget="${item.id}"]`);
    if(!el) return;
    el.classList.toggle('hidden',!item.visible);
    if(item.visible) visibleCount++;
    section.appendChild(el);
  });
  const empty=$('dashboardEmptyState');
  if(empty){
    empty.classList.toggle('hidden',visibleCount>0);
    section.appendChild(empty);
  }
}
function renderHomeLayoutEditor(){
  const list=$('homeLayoutList');
  if(!list) return;
  if(!homeLayoutDraft.length) homeLayoutDraft=getSavedHomeLayout();
  list.innerHTML=homeLayoutDraft.map((item,index)=>{
    const def=HOME_WIDGETS.find(w=>w.id===item.id);
    return `<div class="home-layout-row">
      <label class="home-layout-main"><input type="checkbox" data-home-visible="${item.id}" ${item.visible?'checked':''}><span>${escapeHtml(def?.label||item.id)}</span></label>
      <div class="home-layout-actions">
        <button type="button" class="home-layout-move" data-home-move="up" data-home-id="${item.id}" ${index===0?'disabled':''} aria-label="העבר למעלה">↑</button>
        <button type="button" class="home-layout-move" data-home-move="down" data-home-id="${item.id}" ${index===homeLayoutDraft.length-1?'disabled':''} aria-label="העבר למטה">↓</button>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('[data-home-visible]').forEach(cb=>cb.onchange=()=>{
    const item=homeLayoutDraft.find(x=>x.id===cb.dataset.homeVisible);
    if(item) item.visible=cb.checked;
    applyHomeLayout(homeLayoutDraft);
  });
  list.querySelectorAll('[data-home-move]').forEach(btn=>btn.onclick=()=>{
    const i=homeLayoutDraft.findIndex(x=>x.id===btn.dataset.homeId);
    if(i<0) return;
    const target=btn.dataset.homeMove==='up'?i-1:i+1;
    if(target<0 || target>=homeLayoutDraft.length) return;
    [homeLayoutDraft[i],homeLayoutDraft[target]]=[homeLayoutDraft[target],homeLayoutDraft[i]];
    renderHomeLayoutEditor();
    applyHomeLayout(homeLayoutDraft);
  });
}
function saveHomeLayout(){
  const current=readStoredSettings();
  current.homeLayout=normalizeHomeLayout(homeLayoutDraft.length?homeLayoutDraft:getSavedHomeLayout());
  localStorage.setItem(KEY_SETTINGS,JSON.stringify(current));
  homeLayoutDraft=current.homeLayout.map(x=>({...x}));
  applyHomeLayout(homeLayoutDraft);
}

// אותו תאריך, שעות, הערות ותוספות. אינו מעיד שהסיבובים, הדיווחים או שאר השדות זהים (ראו dedupeShifts).
function shiftSignature(sh){
  return JSON.stringify([
    sh.date||'', sh.start||'', sh.end||'', String(sh.breakMin||0), String(sh.notes||''),
    sh.dayType||'auto', String(sh.leavePayPct??''), sh.splitEnd1||'', sh.splitStart2||'', sh.splitEnd2||'', !!sh.splitDidNotReturn, String(sh.bonus||0),
    sh.extraLoopType||'none', sh.nightLineType||'none',
    shiftLine(sh), sh.ddType||'', String(sh.ddNumber||'')
  ]);
}
const SHIFT_SIGNATURE_FIELDS=['date','start','end','breakMin','notes','dayType','leavePayPct','splitEnd1','splitStart2','splitEnd2','splitDidNotReturn','bonus','extraLoopType','nightLineType','line','ddType','ddNumber'];
// מזהים, מונים וזמני יצירה שהאפליקציה מייצרת לבד ואינם מידע של המשתמש. בדיווחים ובאישורים הכול נחשב מידע.
const TECHNICAL_FIELDS={shift:['id','icsSeq','icsExportedSeq'],trips:['id','createdAt'],plannedEvents:['id'],ddPlanSnapshot:['copiedAt']};
const DEDUPE_IGNORED=[...TECHNICAL_FIELDS.shift,...SHIFT_SIGNATURE_FIELDS];

function isBlankValue(v,key){
  if(v===undefined || v===null || v==='' || v===false || v===0 || v==='0') return true;
  if(key==='timingStatus') return v==='planned';
  return typeof v==='object' && Object.values(v).every(x=>isBlankValue(x));
}

// האם כל המידע שב-other כבר נמצא ב-kept. שדה לא מוכר נחשב מידע.
function hasAllInfoOf(kept,other,ignored=[]){
  return Object.keys(other).every(key=>{
    const a=kept?.[key], b=other[key];
    if(ignored.includes(key) || a===b || isBlankValue(b,key)) return true;
    if(!a || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
    const technical=TECHNICAL_FIELDS[key]||[];
    return Array.isArray(b) && technical.length
      ? b.every((x,i)=>!!x && typeof x==='object' ? hasAllInfoOf(a[i],x,technical) : a[i]===x)
      : hasAllInfoOf(a,b,technical);
  });
}

// מזהה של משמרת או סיבוב שנמחקו ככפילות -> המזהה שנשאר. הווידג'ט, התזכורות וההתראות עוד מחזיקים את הישן.
const mergedIds=new Map();
function currentId(id,exists){
  for(let i=0;i<20 && !exists(id) && mergedIds.has(id);i++) id=mergedIds.get(id);
  return id;
}
const currentShiftId=id=>currentId(id,x=>shifts.some(sh=>sh?.id===x));
const currentTripId=(sh,id)=>currentId(id,x=>!!tripById(sh,x));
window.currentShiftRef=(shiftId,tripId='')=>{
  const id=currentShiftId(shiftId), sh=shifts.find(x=>x?.id===id);
  return {shiftId:id,tripId:sh && tripId ? currentTripId(sh,tripId) : tripId};
};
// משמרות שנמחקו ככפילות ושהתזכורת שלהן בשרת עוד לא בוטלה (push.js)
window.mergedShiftIds=()=>[...mergedIds.keys()].filter(id=>!shifts.some(sh=>sh?.id===id));

// full מכילה את כל המידע של poor. הזהות היא של הראשונה, אלא אם רק השנייה כבר יוצאה ליומן.
function mergeDuplicate(first,second,full,links=mergedIds){
  const poor=full===first?second:first;
  const exported=sh=>sh.icsExportedSeq!==undefined && sh.icsExportedSeq!==null;
  const keep=!first.id || (second.id && exported(second) && !exported(first)) ? second : first;
  const drop=keep===first?second:first;
  const link=(from,to)=>{ if(from && to && from!==to) links.set(from,to); };
  link(drop.id,keep.id);
  if(Array.isArray(poor.trips) && Array.isArray(full.trips)) poor.trips.forEach((t,i)=>link(t?.id,full.trips[i]?.id));
  if(keep===full) return full;
  const out={...full};
  ['id','icsSeq','icsExportedSeq'].forEach(k=>{ if(keep[k]===undefined) delete out[k]; else out[k]=keep[k]; });
  // האירוע שביומן מסומן לעדכון רק אם נוסף לו מידע
  if(exported(keep) && !hasAllInfoOf(keep,full,DEDUPE_IGNORED)) out.icsSeq=Number(keep.icsSeq||0)+1;
  return out;
}

// מוחק רק רשומה שכל המידע שלה נמצא ברשומה שנשארת. כששתיהן מכילות מידע שונה, שתיהן נשארות.
function dedupeShifts(list,links=mergedIds){
  const kept=[], bySignature=new Map();
  (Array.isArray(list)?list:[]).forEach(sh=>{
    const sig=shiftSignature(sh);
    const same=(bySignature.get(sig)||[]).filter(i=>kept[i]);
    bySignature.set(sig,same);
    const fuller=same.find(i=>hasAllInfoOf(kept[i],sh,DEDUPE_IGNORED));
    if(fuller!==undefined){ kept[fuller]=mergeDuplicate(kept[fuller],sh,kept[fuller],links); return; }
    const poorer=same.filter(i=>hasAllInfoOf(sh,kept[i],DEDUPE_IGNORED));
    if(!poorer.length){ same.push(kept.push(sh)-1); return; }
    const merged=poorer.reduceRight((full,i)=>mergeDuplicate(kept[i],full,full,links),sh);
    poorer.forEach(i=>{ kept[i]=null; });
    kept[poorer[0]]=merged;
  });
  return kept.filter(Boolean);
}

// נתוני משמרות שאי אפשר לקרוא אינם "רשימה ריקה": המקור נשאר במקומו, וכל כתיבה
// אליו נחסמת עד שהמשתמש בוחר איך להתאושש (ראו updateShiftsRecovery).
function readStoredShifts(){
  let raw=null;
  try{
    raw=localStorage.getItem(KEY_SHIFTS);
    const list=JSON.parse(raw||'[]');
    if(list===null || Array.isArray(list)) return {ok:true,list,raw};
  }catch(_){}
  return {ok:false,list:[],raw};
}
// אם ההחזרה משחזור שנקטע לא הושלמה, מה ששמור כרגע אינו הנתונים של המשתמש ואסור לכתוב עליו
const restoreUnsettled=interruptedRestore==='failed' || interruptedRestore==='busy';
const storedShiftsAtLoad=restoreUnsettled ? {ok:false,list:[],raw:shiftsBeforeInterruptedRestore()} : readStoredShifts();
const shiftsStorageBroken=!storedShiftsAtLoad.ok;
// גם בזמן שלשונית אחרת משחזרת (או נסגרה באמצע) אסור לסנכרן ולגבות: הנתונים השמורים חלקיים
function isShiftsStorageBroken(){ return shiftsStorageBroken || !!readRestoreJournal(); }
function shiftsBeforeInterruptedRestore(){
  const journal=readRestoreJournal();
  try{
    if(journal?.copyKey) return localStorage.getItem(journal.copyKey);
    return journal && KEY_SHIFTS in journal.before ? journal.before[KEY_SHIFTS] : localStorage.getItem(KEY_SHIFTS);
  }catch(_){ return null; }
}
// לשונית אחרת החליפה את הנתונים: מה שבזיכרון כאן ישן, ושמירה ממנו הייתה דורסת אותם
if(!shiftsStorageBroken) window.addEventListener('storage',e=>{
  if(e.storageArea===window.localStorage && e.key===RESTORE_JOURNAL_KEY) location.reload();
});
if(shiftsStorageBroken){
  const originalSetItem=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
    if(this===window.localStorage && key===KEY_SHIFTS && !replacingData) return;
    return originalSetItem.call(this,key,value);
  };
}
let rawShifts=storedShiftsAtLoad.list;
let shifts=dedupeShifts(rawShifts);

// If old buggy versions created duplicates, clean them once on load.
if(shifts.length !== (Array.isArray(rawShifts)?rawShifts.length:0)){
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
}

/* ---------------- התאוששות מנתוני משמרות פגומים ---------------- */
const DAMAGED_SHIFTS_PREFIX=KEY_SHIFTS+'.damaged-';

const RECOVERY_UNCHANGED='נתוני המשמרות במכשיר לא שונו.';
function recoveryError(message){ return Object.assign(new Error(message),{recovery:true}); }

// כל פעולת התאוששות עוברת כאן, גם אם מסך הנעילה עוד לא הספיק לעלות.
function assertUnlocked(){
  if(requireUnlocked()) return;
  throw recoveryError('האפליקציה נעולה. יש לאמת זהות ולנסות שוב. '+RECOVERY_UNCHANGED);
}

// הדרך היחידה לכתוב מעל נתונים פגומים: בלי עותק מאומת של המקור לא כותבים דבר.
function replaceDamagedShifts(changes){
  assertNoPendingRestore();
  const raw=storedShiftsAtLoad.raw;
  if(raw===null) throw recoveryError('אי אפשר לגשת לאחסון של האפליקציה, ולכן הפעולה לא בוצעה.');
  if(readStoredShifts().raw!==raw) throw recoveryError('הנתונים השתנו בינתיים בלשונית אחרת, ולכן הפעולה לא בוצעה. לחץ על "נסה לטעון שוב".');
  const copyKey=DAMAGED_SHIFTS_PREFIX+Date.now();
  try{
    localStorage.setItem(copyKey,raw);
    if(localStorage.getItem(copyKey)!==raw) throw new Error('copy mismatch');
  }catch(_){
    localStorage.removeItem(copyKey);
    throw recoveryError('אין מספיק מקום באחסון האפליקציה לשמירת עותק של הנתונים המקוריים, ולכן הפעולה לא בוצעה. שום דבר לא שונה. כדאי להוריד את הנתונים הפגומים.');
  }
  writeAllOrNothing(changes,copyKey);
}

// יומן ממתין הוא העותק היחיד של הנתונים הקודמים: אסור להתחיל החלפה חדשה מעליו.
function assertNoPendingRestore(){
  if(!readRestoreJournal()) return;
  setTimeout(()=>location.reload(),0);
  throw recoveryError('שחזור קודם עדיין לא הסתיים, ולכן הפעולה לא בוצעה. האפליקציה תיטען מחדש, ואז אפשר לנסות שוב.');
}

// changes: מפתח → ערך חדש, או null למחיקה. כל הערכים מוכנים מראש; כאן רק כותבים.
// סגירה פתאומית באמצע מטופלת בפתיחה הבאה (undoInterruptedRestore).
function writeAllOrNothing(changes,copyKey=''){
  assertNoPendingRestore();
  const keys=Object.keys(changes).filter(k=>localStorage.getItem(k)!==changes[k]);
  const before=Object.fromEntries(keys.filter(k=>!(copyKey && k===KEY_SHIFTS)).map(k=>[k,localStorage.getItem(k)]));
  const journal=JSON.stringify({at:Date.now(),before,...(copyKey?{copyKey,copyOf:KEY_SHIFTS}:{})});
  try{
    localStorage.setItem(RESTORE_JOURNAL_KEY,journal);
    if(localStorage.getItem(RESTORE_JOURNAL_KEY)!==journal) throw new Error('journal mismatch');
  }catch(_){
    localStorage.removeItem(RESTORE_JOURNAL_KEY);
    if(copyKey) localStorage.removeItem(copyKey);
    throw recoveryError('אין מספיק מקום באחסון האפליקציה כדי לבצע את הפעולה בבטחה, ולכן היא לא בוצעה. שום דבר לא שונה.');
  }
  replacingData=true;
  try{
    keys.forEach(k=>{ if(changes[k]===null) localStorage.removeItem(k); else localStorage.setItem(k,changes[k]); });
    // גם כתיבה שנכשלה בשקט, או לשונית אחרת שהחזירה את המצב הקודם באמצע, הן כישלון
    if(keys.some(k=>localStorage.getItem(k)!==changes[k]) || localStorage.getItem(RESTORE_JOURNAL_KEY)!==journal) throw new Error('write mismatch');
    localStorage.removeItem(RESTORE_JOURNAL_KEY);
  }catch(e){
    console.error('Data replacement failed',e);
    try{ if(localStorage.getItem(RESTORE_JOURNAL_KEY)!==journal) localStorage.setItem(RESTORE_JOURNAL_KEY,journal); }catch(_){}
    const undone=undoInterruptedRestore()==='undone';
    // לא ממשיכים לעבוד על נתונים חלקיים: הטעינה הבאה מנסה שוב, או חוסמת את המסך
    if(!undone) setTimeout(()=>location.reload(),0);
    const reason=e?.name==='QuotaExceededError' ? 'אין מספיק מקום באחסון האפליקציה' : 'שמירת הנתונים נכשלה';
    throw recoveryError(`הפעולה נכשלה באמצע: ${reason}. ${undone ? 'כל הנתונים הוחזרו למצבם הקודם.' : 'הנתונים הקודמים שמורים במכשיר, והאפליקציה תיטען מחדש כדי להחזיר אותם.'}`);
  }finally{
    replacingData=false;
  }
}

if(interruptedRestore==='undone') window.addEventListener('load',()=>setTimeout(()=>{
  alert('השחזור הקודם לא הושלם. הנתונים שהיו לפניו הוחזרו במלואם. אפשר לנסות לשחזר שוב.');
},600));

function downloadDamagedShifts(){
  assertUnlocked();
  const raw=storedShiftsAtLoad.raw;
  if(raw===null) return;
  const filename=`salary-app-damaged-shifts-${new Date().toISOString().slice(0,10)}.txt`;
  if(window.SalaryNativeBridge?.isNative() && typeof window.SalaryNativeBridge.saveAndShareFile==='function'){
    window.SalaryNativeBridge.saveAndShareFile(filename,raw,'text/plain',{share:true,saveToDownloads:true}).then(res=>{
      if(!res?.ok) alert('לא ניתן היה לשמור את הקובץ. נסה שוב.');
    });
    return;
  }
  const url=URL.createObjectURL(new Blob([raw],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;
  a.download=filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function startEmptyAfterDamagedShifts(){
  const driveOn=getDriveBackupMeta().connected;
  if(!confirm('להתחיל עם רשימת משמרות ריקה?\nעותק של הנתונים הפגומים יישמר במכשיר.'+(driveOn?'\n\nהגיבוי האוטומטי ל-Google Drive יכובה, כדי שלא ידרוס את הגיבוי הקיים.':''))) return;
  assertUnlocked();
  replaceDamagedShifts({...forgetCloudBackupChange(driveOn?{autoBackup:false}:{}),[KEY_SHIFTS]:'[]'});
  location.reload();
}

function setRecoveryStatus(text){
  const el=$('shiftsRecoveryStatus');
  if(!el) return;
  el.textContent=text||'';
  el.style.marginTop=text?'12px':'0';
}

const RECOVERY_ACTIONS={
  download:downloadDamagedShifts,
  file:()=>$('restoreFile').click(),
  drive:()=>requestDriveAccess('restore',true),
  retry:()=>location.reload(),
  empty:startEmptyAfterDamagedShifts
};

async function runRecoveryAction(action){
  try{
    assertUnlocked();
    setRecoveryStatus('');
    await RECOVERY_ACTIONS[action]();
  }catch(e){
    const message=e?.message||('הפעולה נכשלה. '+RECOVERY_UNCHANGED);
    setRecoveryStatus(message);
    alert(message);
  }
}

const RECOVERY_TEXT={
  damaged:['לא ניתן לקרוא את המשמרות','נתוני המשמרות השמורים במכשיר פגומים. הם לא נמחקו ולא שונו.<br>עד שתבחר איך להמשיך, לא יישמרו משמרות ולא ייווצר גיבוי.'],
  failed:['הנתונים הקודמים עדיין לא הוחזרו','שחזור קודם נקטע באמצע, והחזרת הנתונים שהיו לפניו לא הושלמה, כנראה כי אין מקום באחסון. הנתונים הקודמים שמורים במכשיר.<br>פנה מקום במכשיר ונסה לטעון שוב. עד אז לא יישמרו משמרות ולא ייווצר גיבוי.'],
  busy:['שחזור נתונים מתבצע','האפליקציה תיטען מחדש לבד בעוד רגע.']
};

function buildShiftsRecovery(){
  const box=document.createElement('div');
  box.id='shiftsRecoveryOverlay';
  box.className='app-lock-overlay hidden';
  box.style.zIndex='9999'; // מתחת למסך הנעילה
  box.setAttribute('role','alertdialog');
  box.setAttribute('aria-modal','true');
  box.setAttribute('aria-labelledby','shiftsRecoveryTitle');
  const [title,text]=RECOVERY_TEXT[interruptedRestore]||RECOVERY_TEXT.damaged;
  box.innerHTML=`<div class="app-lock-card" style="max-height:100%;overflow:auto">
    <div class="app-lock-icon">⚠️</div>
    <h2 id="shiftsRecoveryTitle">${title}</h2>
    <p>${text}</p>
    <div style="display:grid;gap:10px">
      <button type="button" class="primary" data-recover="download">הורד את הנתונים הפגומים</button>
      <button type="button" class="secondary" data-recover="file">שחזר מקובץ גיבוי</button>
      <button type="button" class="secondary" data-recover="drive">שחזר מ-Google Drive</button>
      <button type="button" class="secondary" data-recover="retry">נסה לטעון שוב</button>
      <button type="button" class="danger" data-recover="empty">התחל עם רשימה ריקה</button>
    </div>
    <div id="shiftsRecoveryStatus" class="note" role="status"></div>
  </div>`;
  // בהחזרה שלא הושלמה אין מה להחליף: רק להוריד את המשמרות הקודמות ולנסות שוב
  if(restoreUnsettled) box.querySelectorAll('[data-recover]').forEach(b=>{
    if(interruptedRestore==='busy' || !['download','retry'].includes(b.dataset.recover)) b.remove();
    else if(b.dataset.recover==='download') b.textContent='הורד את המשמרות הקודמות';
  });
  if(!getDriveBackupMeta().connected) box.querySelector('[data-recover="drive"]')?.remove();
  if(storedShiftsAtLoad.raw===null) box.querySelector('[data-recover="download"]')?.remove();
  box.addEventListener('click',e=>{
    const action=e.target.closest('[data-recover]')?.dataset.recover;
    if(action) runRecoveryAction(action);
  });
  document.body.appendChild(box);
  return box;
}

// נקרא בכל נעילה ופתיחה. בזמן נעילה המסך מוסתר לגמרי (גם ממקלדת), והרקע חסום כל עוד הנתונים פגומים.
function updateShiftsRecovery(){
  if(!shiftsStorageBroken) return;
  const box=$('shiftsRecoveryOverlay')||buildShiftsRecovery();
  const locked=isAppLocked();
  box.classList.toggle('hidden',locked);
  box.inert=locked;
  [...document.body.children].forEach(el=>{ if(el!==box && el.id!=='appLockOverlay') el.inert=true; });
}

let editingShiftId = null;

const DEFAULT_REPORT_TYPES=[
  'סיגנל סגור',
  'בקרה לא ענו',
  'איחור',
  'תקלה ברכבת',
  'אירוע עם נוסע',
  'אירוע בטיחותי',
  'הנחיה תפעולית',
  'אחר'
];
let reportShiftId=null;
let editingReportId=null;
let pendingReportCreatedAt=null;

function getReportTypes(){
  const s=readStoredSettings();
  const raw=Array.isArray(s.reportTypes)?s.reportTypes:[];
  const cleaned=[...new Set(raw.map(v=>String(v||'').trim()).filter(Boolean))];
  return cleaned.length?cleaned:[...DEFAULT_REPORT_TYPES];
}
function saveReportTypes(types){
  const current=readStoredSettings();
  current.reportTypes=[...new Set((types||[]).map(v=>String(v||'').trim()).filter(Boolean))];
  if(!current.reportTypes.length) current.reportTypes=[...DEFAULT_REPORT_TYPES];
  localStorage.setItem(KEY_SETTINGS,JSON.stringify(current));
  renderReportTypesSettings();
  renderLineOperationalSettings();
  if(typeof renderShiftReportTypeFilter==='function') renderShiftReportTypeFilter();
  clearSettingsDirty();
}
function renderReportTypesSettings(){
  const list=$('reportTypesList');
  if(!list) return;
  const types=getReportTypes();
  list.innerHTML=types.map((type,i)=>`
    <span class="report-type-chip">
      <span>${escapeHtml(type)}</span>
      <button type="button" data-remove-report-type="${i}" aria-label="מחק סוג">×</button>
    </span>`).join('');
  list.querySelectorAll('[data-remove-report-type]').forEach(btn=>btn.onclick=()=>{
    const arr=getReportTypes();
    const i=Number(btn.dataset.removeReportType);
    if(!Number.isInteger(i) || i<0 || i>=arr.length) return;
    const removed=arr[i];
    if(!confirm(`להסיר את "${removed}" מרשימת סוגי הדוחות? דוחות קיימים לא יימחקו.`)) return;
    arr.splice(i,1);
    saveReportTypes(arr);
  });
}
function addReportType(){
  const input=$('newReportType');
  const value=String(input?.value||'').trim();
  if(!value) return;
  const arr=getReportTypes();
  if(arr.some(x=>x.toLocaleLowerCase('he')===value.toLocaleLowerCase('he'))){
    alert('סוג האירוע כבר קיים ברשימה.');
    return;
  }
  arr.push(value);
  saveReportTypes(arr);
  if(input) input.value='';
}
function localTimeHm(date=new Date()){
  return `${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}`;
}
function formatDateTimeHe(value){
  const d=new Date(value);
  if(Number.isNaN(d.getTime())) return '';
  try{return new Intl.DateTimeFormat('he-IL',{dateStyle:'short',timeStyle:'short'}).format(d);}
  catch(e){return d.toLocaleString('he-IL');}
}
function normalizedReports(sh){
  return Array.isArray(sh?.reports)?sh.reports:[];
}
function reportById(sh,id){
  return normalizedReports(sh).find(r=>r.id===id);
}
function populateReportTypeSelect(selected=''){
  const select=$('reportType');
  if(!select) return;
  const types=getReportTypes();
  if(selected && !types.includes(selected)) types.push(selected);
  select.innerHTML=types.map(t=>`<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
  select.value=selected && types.includes(selected)?selected:types[0];
}
const APP_REPORT_TPL_KEY='salaryApp.reportTemplates.v1';
const DEFAULT_REPORT_TEMPLATES=[
  {id:'tpl_light',title:'איחור רמזור',typeHint:'איחור',text:'עיכוב עקב תקלת רמזור/תיעדוף — איחור בנסיעה.'},
  {id:'tpl_doors',title:'תקלת דלתות',typeHint:'תקלה',text:'תקלה בפתיחה/סגירת דלתות ברכבת — דווח לחדר בקרה.'},
  {id:'tpl_passenger',title:'אירוע נוסע',typeHint:'נוסע',text:'אירוע חריג עם נוסע בתחנה/ברכבת — טופל ודווח לבקרה.'},
  {id:'tpl_late_dep',title:'איחור יציאה',typeHint:'איחור',text:'איחור ביציאה מתחנת מוצא — דווח לסדרן/בקרה.'},
  {id:'tpl_train',title:'תקלה ברכבת',typeHint:'תקלה',text:'תקלה טכנית ברכבת — בוצע דיווח לבקרה והמתנה להנחיות.'}
];
function getCustomReportTemplates(){
  try{
    const arr=JSON.parse(localStorage.getItem(APP_REPORT_TPL_KEY)||'[]');
    if(!Array.isArray(arr)) return [];
    return arr.filter(x=>x && x.title && x.text).map(x=>({
      id:String(x.id||`ctpl_${Math.random().toString(36).slice(2,8)}`),
      title:String(x.title).trim(),
      type:String(x.type||'').trim(),
      text:String(x.text).trim(),
      custom:true
    }));
  }catch(_){ return []; }
}
function saveCustomReportTemplates(list){
  localStorage.setItem(APP_REPORT_TPL_KEY,JSON.stringify(Array.isArray(list)?list:[]));
}
function getAllReportTemplates(){
  return [...getCustomReportTemplates(), ...DEFAULT_REPORT_TEMPLATES];
}
function renderReportQuickTemplates(){
  const host=$('reportQuickTemplatesChips');
  if(!host) return;
  const list=getAllReportTemplates();
  host.innerHTML=list.map(t=>`
    <button type="button" class="quick-tpl-chip" data-report-tpl="${escapeHtml(t.id)}">
      <span>${escapeHtml(t.title)}</span>
      ${t.custom?`<span class="quick-tpl-del" data-del-report-tpl="${escapeHtml(t.id)}" title="מחק טמפלט" aria-label="מחק טמפלט">×</span>`:''}
    </button>`).join('');
  host.querySelectorAll('[data-del-report-tpl]').forEach(delBtn=>{
    delBtn.addEventListener('click',e=>{
      e.stopPropagation();
      const id=delBtn.dataset.delReportTpl;
      saveCustomReportTemplates(getCustomReportTemplates().filter(x=>x.id!==id));
      renderReportQuickTemplates();
    });
  });
  host.querySelectorAll('[data-report-tpl]').forEach(btn=>{
    btn.addEventListener('click',()=>applyReportTemplate(btn.dataset.reportTpl));
  });
}
function applyReportTemplate(tplId){
  const tpl=getAllReportTemplates().find(x=>x.id===tplId);
  if(!tpl) return;
  if(!editingReportId && $('reportEventTime')) $('reportEventTime').value=localTimeHm();
  const typeSel=$('reportType');
  if(typeSel){
    const opts=[...typeSel.options].map(o=>o.value);
    const exact=tpl.type && opts.includes(tpl.type) ? tpl.type : '';
    const hint=!exact && tpl.typeHint ? opts.find(v=>v.includes(tpl.typeHint)) : '';
    if(exact || hint) typeSel.value=exact || hint;
  }
  let text=tpl.text;
  const sh=shifts.find(x=>x.id===reportShiftId);
  if(sh){
    const active=activeTripForShift(sh);
    if(active){
      if($('reportTrip') && !$('reportTrip').value) $('reportTrip').value=active.id;
      if(active.trainNumber && !text.includes(String(active.trainNumber))){
        text=`רכבת ${active.trainNumber}: ${text}`;
      }
    }
  }
  const desc=$('reportDescription');
  if(desc){
    const cur=String(desc.value||'').trim();
    const isPrevTemplate=getAllReportTemplates().some(t=>cur===t.text || cur.endsWith(t.text));
    desc.value=(!cur || isPrevTemplate) ? text : `${cur}\n${text}`;
    desc.focus();
  }
}
function saveCurrentReportAsTemplate(){
  const text=String($('reportDescription')?.value||'').trim();
  if(!text){ alert('כתוב קודם טקסט בתיאור האירוע כדי לשמור אותו כטמפלט.'); return; }
  const title=String(prompt('שם קצר לטמפלט המהיר (למשל: תקלת כרטיסן):','')||'').trim();
  if(!title) return;
  const type=String($('reportType')?.value||'').trim();
  const list=getCustomReportTemplates();
  list.unshift({id:`ctpl_${Date.now()}`,title,type,text,custom:true});
  saveCustomReportTemplates(list.slice(0,20));
  renderReportQuickTemplates();
}
function copyTextToClipboard(text, btnEl=null){
  const finish=()=>{
    if(btnEl){
      const orig=btnEl.dataset.origLabel || btnEl.textContent;
      btnEl.dataset.origLabel=orig;
      btnEl.classList.add('copied');
      btnEl.textContent='✓ הועתק!';
      setTimeout(()=>{
        btnEl.classList.remove('copied');
        btnEl.textContent=orig;
      },1800);
    }
  };
  if(navigator.clipboard && typeof navigator.clipboard.writeText==='function'){
    navigator.clipboard.writeText(text).then(finish).catch(()=>{
      fallbackCopyText(text);
      finish();
    });
  }else{
    fallbackCopyText(text);
    finish();
  }
}
function fallbackCopyText(text){
  const ta=document.createElement('textarea');
  ta.value=text;
  ta.setAttribute('readonly','');
  ta.style.position='fixed';
  ta.style.opacity='0';
  document.body.appendChild(ta);
  ta.select();
  try{ document.execCommand('copy'); }catch(_){}
  ta.remove();
}
function copyShiftReportsToWhatsApp(shiftId, reportId='', btnEl=null){
  const sh=shifts.find(x=>x.id===shiftId);
  if(!sh) return;
  const all=normalizedReports(sh);
  const items=reportId ? all.filter(r=>r.id===reportId) : all;
  if(!items.length){ alert('אין דוחות להעתקה במשמרת זו.'); return; }
  const dd=(sh.ddType&&sh.ddNumber!=='')?displayShiftDd(sh):lineLabel(shiftLine(sh));
  const header=`📋 דוח נהג — ${formatDateHe(sh.date)} (${dayNameHe(sh.date)}) · ${dd}`;
  const lines=items.map(r=>{
    const trip=r.tripId ? tripById(sh,r.tripId) : null;
    const trainPart=trip?.trainNumber ? ` | רכבת ${trip.trainNumber}` : '';
    const routePart=trip?.startPoint ? ` (${trip.startPoint}${trip.endPoint?` ← ${trip.endPoint}`:''})` : '';
    return `• ${r.eventTime||'—'} | ${r.type||'דוח'}${trainPart}${routePart}\n  ${r.description||''}`;
  });
  copyTextToClipboard(`${header}\n${lines.join('\n')}`, btnEl);
}
window.copyShiftReportsToWhatsApp=copyShiftReportsToWhatsApp;

function openReportModal(shiftId,reportId='',defaultTripId=''){
  const sh=shifts.find(x=>x.id===shiftId);
  if(!sh) return;
  reportShiftId=shiftId;
  editingReportId=reportId||null;
  const existing=editingReportId?reportById(sh,editingReportId):null;
  pendingReportCreatedAt=existing?.createdAt || new Date().toISOString();

  $('reportModalTitle').textContent=existing?'עריכת דוח נהג':'הוספת דוח נהג';
  const dd=(sh.ddType && sh.ddNumber!=='')?displayShiftDd(sh):lineLabel(shiftLine(sh));
  $('reportShiftInfo').textContent=isLeaveShift(sh)
    ? `${leaveTypeLabel(sh.dayType)} ${formatDateHe(sh.date)} · ${calcShift(sh).leavePayPct}%`
    : `משמרת ${formatDateHe(sh.date)} · ${dd} · ${sh.dayType==='split'?`${sh.start}–${sh.splitEnd1||sh.end}${sh.splitStart2&&sh.splitEnd2?` / ${sh.splitStart2}–${sh.splitEnd2}`:''}`:`${sh.start}–${sh.end}`}`;
  $('reportCreatedAtLabel').textContent=formatDateTimeHe(pendingReportCreatedAt);
  $('reportEventTime').value=existing?.eventTime || localTimeHm();
  populateReportTypeSelect(existing?.type||'');
  const tripSelect=$('reportTrip');
  const trips=normalizedTrips(sh);
  const autoActiveTrip=!existing ? (trips.find(t=>t && t.active && !t.endTime) || null) : null;
  const resolvedTripId=existing?.tripId || defaultTripId || autoActiveTrip?.id || '';
  if(tripSelect){
    tripSelect.innerHTML=`<option value="">ללא קישור לנסיעה</option>`+trips.map((t,i)=>`<option value="${escapeHtml(t.id)}">חצי ${i+1} · ${escapeHtml(tripLabel(t))}</option>`).join('');
    tripSelect.value=resolvedTripId;
  }
  $('reportDescription').value=existing?.description||'';
  $('saveReportBtn').textContent=existing?'שמור שינויים':'שמור דוח';
  renderReportQuickTemplates();

  $('reportModal').classList.remove('hidden');
  $('reportModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
}
window.openReportModal=openReportModal;
function closeReportModal(){
  $('reportModal').classList.add('hidden');
  $('reportModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
  reportShiftId=null;
  editingReportId=null;
  pendingReportCreatedAt=null;
}
function saveDriverReport(){
  const sh=shifts.find(x=>x.id===reportShiftId);
  if(!sh) return;
  const eventTime=String($('reportEventTime').value||'').trim();
  const type=String($('reportType').value||'').trim();
  const description=String($('reportDescription').value||'').trim();
  const tripId=String($('reportTrip')?.value||'');
  if(!eventTime){ alert('בחר זמן אירוע.'); return; }
  if(!type){ alert('בחר סוג אירוע.'); return; }
  if(!description){ alert('כתוב תיאור לדוח.'); return; }

  const isEdit=!!editingReportId;
  const prevReports=sh.reports;
  const reports=normalizedReports(sh).map(r=>({...r}));
  if(editingReportId){
    const i=reports.findIndex(r=>r.id===editingReportId);
    if(i<0) return;
    reports[i]={...reports[i],eventTime,type,description,tripId,updatedAt:new Date().toISOString()};
  }else{
    reports.push({
      id:crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`,
      createdAt:pendingReportCreatedAt || new Date().toISOString(),
      eventTime,
      type,
      description,
      tripId
    });
  }
  sh.reports=reports;
  if(!persistShiftsSafely(()=>{ sh.reports=prevReports; })) return;
  const shiftId=sh.id;
  closeReportModal();
  refreshShiftViewsInPlace(shiftId);
  showActionToast(isEdit ? 'הדוח עודכן בהצלחה' : 'הדוח נשמר בהצלחה');
}
function deleteDriverReport(shiftId,reportId){
  const sh=shifts.find(x=>x.id===shiftId);
  if(!sh) return;
  const report=reportById(sh,reportId);
  if(!report) return;
  if(!confirm(`למחוק את הדוח מסוג "${report.type}"?`)) return;
  const prevReports=sh.reports;
  sh.reports=normalizedReports(sh).filter(r=>r.id!==reportId);
  if(!persistShiftsSafely(()=>{ sh.reports=prevReports; })) return;
  refreshShiftViewsInPlace(shiftId);
  showActionToast('הדוח נמחק');
}
function reportsHtmlForShift(sh){
  const reports=normalizedReports(sh).slice().sort((a,b)=>{
    const ta=String(a.eventTime||'');
    const tb=String(b.eventTime||'');
    if(ta!==tb) return ta.localeCompare(tb);
    return String(a.createdAt||'').localeCompare(String(b.createdAt||''));
  });
  if(!reports.length) return `<div class="sd-empty-box"><svg class="sd-ic sd-ic-md" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg><p class="sd-empty-text">אין דוחות מקושרים למשמרת הזו.</p></div>`;
  const icWarn='<svg class="sd-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
  const icChev='<svg class="sd-ic sd-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const icCopy='<svg class="sd-ic sd-ic-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const icEdit='<svg class="sd-ic sd-ic-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';
  const icDel='<svg class="sd-ic sd-ic-sm" viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
  return `<div class="report-list">${reports.map(r=>`
    <details class="report-accordion" data-report-id="${escapeHtml(r.id)}">
      <summary>
        <span class="rep-sum-start">
          <span class="rep-sum-ic" aria-hidden="true">${icWarn}</span>
          <span class="report-accordion-type">${escapeHtml(r.type||'ללא סוג')}</span>
        </span>
        <span class="rep-sum-end">
          <span class="report-accordion-time" dir="ltr">${escapeHtml(r.eventTime||'—')}</span>
          ${icChev}
        </span>
      </summary>
      <div class="report-accordion-body">
        <div class="rep-meta-chips">
          <span class="rep-meta-chip">נוצר: <span dir="ltr">${escapeHtml(formatDateTimeHe(r.createdAt)||'—')}</span></span>
          ${r.tripId&&tripById(sh,r.tripId)?`<span class="rep-meta-chip rep-meta-chip-trip">נסיעה: ${escapeHtml(tripLabel(tripById(sh,r.tripId)))}</span>`:''}
        </div>
        <div class="report-text">${escapeHtml(r.description||'')}</div>
        <div class="report-actions sd-card-actions">
          <button type="button" class="wa-copy-btn sd-act-btn sd-act-copy" onclick="copyShiftReportsToWhatsApp('${sh.id}','${r.id}',this)">${icCopy}<span>העתק</span></button>
          <button type="button" class="secondary sd-act-btn sd-act-edit" onclick="openReportModal('${sh.id}','${r.id}')">${icEdit}<span>ערוך</span></button>
          <button type="button" class="danger sd-act-btn sd-act-del" onclick="deleteDriverReport('${sh.id}','${r.id}')">${icDel}<span>מחק</span></button>
        </div>
      </div>
    </details>`).join('')}</div>`;
}
window.openReportModal=openReportModal;
window.deleteDriverReport=deleteDriverReport;


let tripShiftId=null,editingTripId=null;
let tripReturnView='';

function normalizedTrips(sh){return Array.isArray(sh?.trips)?sh.trips:[]}
function tripById(sh,id){return normalizedTrips(sh).find(t=>t.id===id)}

function hmToMinutes(hm){
  const m=String(hm||'').match(/^(\d{1,2}):(\d{2})$/);
  if(!m) return null;
  return Number(m[1])*60+Number(m[2]);
}
function durationBetweenHm(start,end){
  const s=hmToMinutes(start),e=hmToMinutes(end);
  if(s===null||e===null) return 0;
  let d=e-s;
  if(d<0)d+=1440;
  return d;
}
function hmAddMinutes(hm,mins){
  const m=String(hm||'').match(/^(\d{1,2}):(\d{2})$/);
  if(!m)return'';
  let x=(+m[1]*60 + +m[2]+mins)%1440;
  if(x<0)x+=1440;
  return `${String(Math.floor(x/60)).padStart(2,'0')}:${String(x%60).padStart(2,'0')}`;
}

function tripTypeOf(t){ return t?.tripType==='empty'?'empty':'commercial'; }
function isEmptyTrip(t){ return tripTypeOf(t)==='empty'; }
function updateTripTypeUi(){
  const empty=$('tripType')?.value==='empty';
  $('tripTimingControls')?.classList.toggle('hidden',empty);
  $('tripTimingNote')?.classList.toggle('hidden',empty);
  if($('tripTypeHint')){
    $('tripTypeHint').textContent=empty
      ? 'ריק / חזרה לדיפו: נשמרות שעות מתוכננות ובפועל, ללא חישוב הקדמה או איחור.'
      : 'נסיעה מסחרית: מחושב בזמן / איחור / הקדמה לפי אורך הסיבוב והטולרנס של הקו.';
  }
  updateTripDurationUi();
}
function tripTimingFromDuration(startTime,endTime,line='red'){
  const actual=durationBetweenHm(startTime,endTime);
  const cfg=lineOperationalConfig(line);
  if(!endTime || !actual) return {status:'active',minutes:0,actual:0,planned:cfg.plannedTripMinutes,tolerance:cfg.onTimeToleranceMinutes};
  const diff=actual-cfg.plannedTripMinutes;
  if(Math.abs(diff)<=cfg.onTimeToleranceMinutes) return {status:'on_time',minutes:0,actual,planned:cfg.plannedTripMinutes,tolerance:cfg.onTimeToleranceMinutes};
  if(diff>cfg.onTimeToleranceMinutes) return {status:'late',minutes:diff,actual,planned:cfg.plannedTripMinutes,tolerance:cfg.onTimeToleranceMinutes};
  return {status:'early',minutes:Math.abs(diff),actual,planned:cfg.plannedTripMinutes,tolerance:cfg.onTimeToleranceMinutes};
}
function tripTimingAgainstPlannedEnd(t,sh=null,endTime=null){
  const actual=endTime||t?.endTime||'';
  if(!t?.plannedEnd || !actual) return null;
  const base=sh?.start||t?.plannedStart||'00:00';
  const planned=timelineSortMinute(t.plannedEnd,base);
  let ended=timelineSortMinute(actual,base);
  if(ended<planned-720) ended+=1440;
  const diff=ended-planned;
  if(diff===0) return {status:'on_time',minutes:0};
  return diff>0?{status:'late',minutes:diff}:{status:'early',minutes:Math.abs(diff)};
}
function tripTimingText(t,sh=null){
  if(t?.active && !t?.endTime) return isEmptyTrip(t)?'ריק · בנסיעה':'בנסיעה';
  if(isEmptyTrip(t)) return 'ריק / חזרה לדיפו';
  if(t?.plannedEnd && !t?.endTime) return 'מתוכנן';
  const x=tripTimingAgainstPlannedEnd(t,sh)||tripTimingFromDuration(t?.startTime,t?.endTime,shiftLine(sh));
  if(x.status==='late') return `איחור ${x.minutes} דק׳`;
  if(x.status==='early') return `הקדמה ${x.minutes} דק׳`;
  return 'בזמן';
}
function inferTripTiming(t,sh=null){
  if(isEmptyTrip(t)) return {status:'on_time',minutes:0};
  if(t?.endTime){
    const x=tripTimingAgainstPlannedEnd(t,sh)||tripTimingFromDuration(t.startTime,t.endTime,shiftLine(sh));
    return {status:x.status==='active'?'on_time':x.status,minutes:x.minutes||0};
  }
  if(t?.timingStatus && t.timingStatus!=='active') return {status:t.timingStatus,minutes:Math.max(0,Number(t.varianceMinutes||0))};
  return {status:'on_time',minutes:0};
}
function tripLabel(t){
  return [isEmptyTrip(t)?'ריק': '',t.startPoint,t.rb,t.trainNumber?`רכבת ${t.trainNumber}`:'',t.startTime&&t.endTime?`${t.startTime}–${t.endTime}`:''].filter(Boolean).join(' · ')||'חצי סיבוב';
}
function updateTripDurationUi({syncEnd=false,syncPlannedEnd=false}={}){
  const start=$('tripStartTime')?.value||'';
  const plannedStart=$('tripPlannedStartTime')?.value||'';
  const empty=$('tripType')?.value==='empty';
  const status=$('tripTimingStatus')?.value||'on_time';
  let variance=Math.max(0,Number($('tripTimingMinutes')?.value||0));
  if(status==='on_time') variance=0;

  const sh=shifts.find(x=>x.id===tripShiftId);
  const cfg=lineOperationalConfig(shiftLine(sh));

  if(syncPlannedEnd && plannedStart && !empty && $('tripPlannedEndTime') && !$('tripPlannedEndTime').value){
    $('tripPlannedEndTime').value=hmAddMinutes(plannedStart,cfg.plannedTripMinutes);
  }

  if($('tripTimingMinutes')){
    $('tripTimingMinutes').disabled=status==='on_time';
    if(status==='on_time') $('tripTimingMinutes').value='0';
  }

  const plannedEndVal=$('tripPlannedEndTime')?.value||'';
  if(syncEnd && start && !empty){
    const baseEnd=plannedEndVal || hmAddMinutes(start,cfg.plannedTripMinutes);
    const delta=status==='late'?variance:status==='early'?-variance:0;
    $('tripEndTime').value=plannedEndVal
      ? hmAddMinutes(baseEnd,delta)
      : hmAddMinutes(start,Math.max(0,cfg.plannedTripMinutes+delta));
  }

  const plannedDur=durationBetweenHm(plannedStart,plannedEndVal);
  const actualDuration=durationBetweenHm(start,$('tripEndTime')?.value||'');
  const summary=$('tripDurationSummary');
  if(summary){
    summary.innerHTML=empty
      ? `<div class="trip-duration-box"><span>משך מתוכנן</span><strong>${plannedDur?fmtMin(plannedDur):'—'}</strong></div>
         <div class="trip-duration-box"><span>משך ריק בפועל</span><strong>${actualDuration?fmtMin(actualDuration):'—'}</strong></div>`
      : `<div class="trip-duration-box"><span>זמן מתוכנן</span><strong>${plannedDur?fmtMin(plannedDur):fmtMin(cfg.plannedTripMinutes)}</strong></div>
         <div class="trip-duration-box"><span>זמן נהיגה בפועל</span><strong>${actualDuration?fmtMin(actualDuration):'—'}</strong></div>`;
  }
}
function syncTimingFromActualEnd(){
  if($('tripType')?.value==='empty'){ updateTripDurationUi(); return; }
  const sh=shifts.find(x=>x.id===tripShiftId);
  const start=$('tripStartTime')?.value||'';
  const end=$('tripEndTime')?.value||'';
  const plannedStart=$('tripPlannedStartTime')?.value||'';
  const plannedEnd=$('tripPlannedEndTime')?.value||'';
  if(!end){ updateTripDurationUi(); return; }
  const x=(plannedEnd ? tripTimingAgainstPlannedEnd({plannedStart,plannedEnd,endTime:end},sh,end) : null)
    || tripTimingFromDuration(start,end,shiftLine(sh));
  if(x.status==='late'){
    $('tripTimingStatus').value='late';
    $('tripTimingMinutes').value=String(x.minutes);
  }else if(x.status==='early'){
    $('tripTimingStatus').value='early';
    $('tripTimingMinutes').value=String(x.minutes);
  }else{
    $('tripTimingStatus').value='on_time';
    $('tripTimingMinutes').value='0';
  }
  updateTripDurationUi();
}
function activeTripRecord(){
  for(const sh of shifts){
    const t=normalizedTrips(sh).find(x=>x?.active && !x?.endTime);
    if(t) return {shift:sh,trip:t};
  }
  return null;
}
function activeTripForShift(sh){
  return normalizedTrips(sh).find(t=>t?.active && !t?.endTime)||null;
}
function nextUnstartedPlannedTrip(sh){
  return normalizedTrips(sh).filter(t=>t.plannedStart&&!t.startTime&&!t.endTime)
    .sort((a,b)=>timelineSortMinute(a.plannedStart,sh.start)-timelineSortMinute(b.plannedStart,sh.start))[0]||null;
}
function tripElapsedMinutes(sh,t,now=new Date()){
  if(!sh||!t?.startTime) return 0;
  const [y,m,d]=String(sh.date||'').split('-').map(Number);
  const [hh,mm]=String(t.startTime).split(':').map(Number);
  if(!y||!m||!d||Number.isNaN(hh)||Number.isNaN(mm)) return 0;
  const start=new Date(y,m-1,d,hh,mm,0,0);
  const shiftStartMin=hmToMinutes(sh.start), tripStartMin=hmToMinutes(t.startTime);
  if(shiftStartMin!==null && tripStartMin!==null && tripStartMin<shiftStartMin){
    start.setDate(start.getDate()+1);
  }
  if(now<start) return 0;
  return Math.max(0,Math.floor((now-start)/60000));
}
function startPlannedTripNow(shiftId,tripId){
  const sh=shifts.find(x=>x.id===shiftId); if(!sh) return;
  const t=tripById(sh,tripId); if(!t) return;
  const current=activeTripRecord();
  if(current){alert(`כבר קיים סיבוב פעיל שהתחיל ב־${current.trip.startTime}. יש לסיים אותו קודם.`);return;}
  if(t.endTime){openTripModal(shiftId,tripId);return;}
  const snap={startTime:t.startTime,active:t.active,timingStatus:t.timingStatus,updatedAt:t.updatedAt};
  t.startTime=localTimeHm(); t.active=true; t.timingStatus='active'; t.updatedAt=new Date().toISOString();
  if(!persistShiftsSafely(()=>{ Object.assign(t,snap); })) return;
  hapticFeedback('success');
  refreshShiftViewsInPlace(shiftId);
  syncActiveTripNotification();
  showActionToast('הסיבוב התחיל');
}
window.startPlannedTripNow=startPlannedTripNow;
function finishActiveTripNow(shiftId,tripId){
  const sh=shifts.find(x=>x.id===shiftId); if(!sh) return;
  const t=tripById(sh,tripId); if(!t) return;
  if(!t.active || t.endTime){ openTripModal(shiftId,tripId); return; }
  const endTime=localTimeHm();
  const empty=isEmptyTrip(t);
  const timing=empty?null:(tripTimingAgainstPlannedEnd(t,sh,endTime)||tripTimingFromDuration(t.startTime,endTime,shiftLine(sh)));
  const snap={endTime:t.endTime,active:t.active,timingStatus:t.timingStatus,varianceMinutes:t.varianceMinutes,updatedAt:t.updatedAt};
  t.endTime=endTime;
  t.active=false;
  t.timingStatus=empty?'not_applicable':(timing.status==='active'?'on_time':timing.status);
  t.varianceMinutes=empty?0:(timing.minutes||0);
  t.updatedAt=new Date().toISOString();
  if(!persistShiftsSafely(()=>{ Object.assign(t,snap); })) return;
  hapticFeedback('success');
  refreshShiftViewsInPlace(shiftId);
  syncActiveTripNotification();
  showActionToast('הסיבוב הסתיים');
}
window.finishActiveTripNow=finishActiveTripNow;

function applyNativeWidgetMutations(mutations){
  if(!Array.isArray(mutations) || !mutations.length) return false;
  let changed=false;
  const isoNow=new Date().toISOString();
  const touchedShiftIds=new Set();

  for(const mut of mutations){
    if(!mut || typeof mut!=='object') continue;
    const type=String(mut.type||'').trim();
    const shiftId=currentShiftId(String(mut.shiftId||'').trim());
    const sh=shifts.find(x=>x && x.id===shiftId);
    if(!sh) continue;
    const tripId=currentTripId(sh,String(mut.tripId||'').trim());
    if(!Array.isArray(sh.trips)) sh.trips=[];

    if(type==='start-trip'){
      const startHm=String(mut.timeHm||localTimeHm()).trim();
      // Silently close any stale active trip so replay never triggers an alert popup
      const existingActive=activeTripRecord();
      if(existingActive && existingActive.trip && existingActive.trip.id!==tripId){
        const prevT=existingActive.trip;
        const prevSh=existingActive.shift;
        const prevEmpty=isEmptyTrip(prevT);
        const prevTiming=prevEmpty?null:(tripTimingAgainstPlannedEnd(prevT,prevSh,startHm)||tripTimingFromDuration(prevT.startTime,startHm,shiftLine(prevSh)));
        prevT.endTime=startHm;
        prevT.active=false;
        prevT.timingStatus=prevEmpty?'not_applicable':(prevTiming?.status==='active'?'on_time':(prevTiming?.status||'on_time'));
        prevT.varianceMinutes=prevEmpty?0:(prevTiming?.minutes||0);
        prevT.updatedAt=isoNow;
        if(prevSh?.id) touchedShiftIds.add(prevSh.id);
      }

      let t=tripId ? tripById(sh,tripId) : null;
      if(!t && (mut.isFree || tripId.startsWith('wt_'))){
        t={
          id: tripId || `wt_${Date.now()}`,
          plannedStart:'',
          plannedEnd:'',
          startTime: startHm,
          endTime:'',
          startPoint:'',
          endPoint:'',
          rb:'',
          plannedRb:'',
          trainNumber:'',
          active:true,
          timingStatus:'active',
          varianceMinutes:0,
          updatedAt: isoNow
        };
        sh.trips.push(t);
        changed=true;
        touchedShiftIds.add(sh.id);
      }else if(t && !t.endTime){
        t.startTime=startHm;
        t.active=true;
        t.timingStatus='active';
        t.updatedAt=isoNow;
        changed=true;
        touchedShiftIds.add(sh.id);
      }
    }else if(type==='finish-trip'){
      const endHm=String(mut.timeHm||localTimeHm()).trim();
      const t=(tripId ? tripById(sh,tripId) : null) || sh.trips.find(x=>x && x.active && !x.endTime);
      if(t && !t.endTime){
        const empty=isEmptyTrip(t);
        const timing=empty?null:(tripTimingAgainstPlannedEnd(t,sh,endHm)||tripTimingFromDuration(t.startTime||endHm,endHm,shiftLine(sh)));
        t.endTime=endHm;
        t.active=false;
        t.timingStatus=empty?'not_applicable':(timing?.status==='active'?'on_time':(timing?.status||'on_time'));
        t.varianceMinutes=empty?0:(timing?.minutes||0);
        t.updatedAt=isoNow;
        changed=true;
        touchedShiftIds.add(sh.id);
      }
    }else if(type==='set-train-number' || type==='set-trip-meta'){
      const t=(tripId ? tripById(sh,tripId) : null) || sh.trips.find(x=>x && x.active && !x.endTime) || nextUnstartedPlannedTrip(sh);
      if(t){
        if(typeof mut.trainNumber==='string') t.trainNumber=mut.trainNumber.trim();
        if(type==='set-trip-meta' && typeof mut.rb==='string') t.rb=mut.rb.trim();
        t.updatedAt=isoNow;
        changed=true;
        touchedShiftIds.add(sh.id);
      }
    }else if(type==='set-extra-loop'){
      if(!isLeaveShift(sh)){
        const val=String(mut.value||'none');
        sh.extraLoopType=(val==='half'||val==='full')?val:'none';
        delete sh.extraLoop;
        changed=true;
        touchedShiftIds.add(sh.id);
      }
    }else if(type==='set-night-line'){
      if(!isLeaveShift(sh)){
        const val=String(mut.value||'none');
        sh.nightLineType=(val==='to2'||val==='to3'||val==='over3')?val:'none';
        delete sh.nightLine2;
        delete sh.nightLine3;
        changed=true;
        touchedShiftIds.add(sh.id);
      }
    }
  }

  if(changed){
    localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
    renderTodayDashboard();
    renderShifts();
    renderSummary();
    refreshLiveQuickActions();
    if(typeof renderPayslipComparison==='function') renderPayslipComparison();
    if(!$('shiftDetailsPage')?.classList.contains('hidden') && currentShiftDetailsId && touchedShiftIds.has(currentShiftDetailsId)){
      openShiftDetails(currentShiftDetailsId,{historyMode:'pop'});
    }
    syncActiveTripNotification();
  }
  return changed;
}
window.applyNativeWidgetMutations=applyNativeWidgetMutations;

function getWidgetTileStats(){
  try{
    const now=new Date();
    const todayIso=localDateIso(now);
    const tomorrowIso=localDateIso(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1));
    const curMonth=todayIso.slice(0,7);

    // 1. Current month accumulated salary (net estimate) & worked hours
    const monthShifts=shifts.filter(s=>s && String(s.date||'').startsWith(curMonth));
    const travelInfo=monthlyTravelForShifts(monthShifts);
    let grossPay=0, totalWorkedMin=0;
    for(const sh of monthShifts){
      const c=calcShift(sh);
      grossPay += (c.pay || 0) - (c.travel || 0);
      totalWorkedMin += (c.workedMinutes || c.grossMinutes || 0);
    }
    grossPay += (travelInfo?.total || 0);
    const netEst=Math.round(estimateNetDetails(grossPay).net || 0);
    const hoursNum=Math.round((totalWorkedMin/60)*10)/10;
    const hoursDisplay=Number.isInteger(hoursNum)?String(hoursNum):hoursNum.toFixed(1);
    const monthlyProgressPct=Math.max(0,Math.min(100,Math.round((totalWorkedMin/(182*60))*100)));

    // 2. Next upcoming shift (after current live/active shift, or later today / tomorrow / future)
    const nowMin=now.getHours()*60+now.getMinutes();
    const activeRec=activeTripRecord();
    const liveSh=activeRec?.shift || currentLiveShift();
    const upcomingShifts=shifts
      .filter(s=>{
        if(!s || !s.date || isLeaveShift(s)) return false;
        if(liveSh && s.id===liveSh.id) return false;
        if(s.date > todayIso) return true;
        if(s.date === todayIso){
          const sm=hmToMinutes(s.start);
          return sm !== null && sm > nowMin;
        }
        return false;
      })
      .sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')) || String(a.start||'').localeCompare(String(b.start||'')));

    const nextSh=upcomingShifts[0] || null;
    let nextShiftDd='', nextShiftTimes='', nextShiftSub='';
    if(nextSh){
      nextShiftDd=(nextSh.ddType && nextSh.ddNumber!=='')
        ? `${String(nextSh.ddType||'DD').toUpperCase()} ${nextSh.ddNumber}`
        : (lineLabel(shiftLine(nextSh)) || 'משמרת');
      nextShiftTimes=(nextSh.start && nextSh.end) ? `\u2066${nextSh.start} – ${nextSh.end}\u2069` : (nextSh.start || '');
      const dayLbl=nextSh.date===todayIso
        ? 'היום'
        : (nextSh.date===tomorrowIso ? 'מחר' : `${dayNameHe(nextSh.date)} ${formatDateHe(nextSh.date).slice(0,5)}`);
      const lLbl=lineLabel(shiftLine(nextSh));
      nextShiftSub=[dayLbl, lLbl ? `קו ${lLbl}` : ''].filter(Boolean).join(' · ');
    }

    return {
      monthlyTitle: 'שכר מצטבר החודש',
      monthlyNetText: `₪${netEst.toLocaleString('he-IL')}`,
      monthlyHoursText: `${hoursDisplay} שעות עבודה`,
      monthlyProgressPct,
      nextShiftDd,
      nextShiftTimes,
      nextShiftSub
    };
  }catch(_){
    return {
      monthlyTitle: 'שכר מצטבר החודש',
      monthlyNetText: '₪0',
      monthlyHoursText: '0 שעות עבודה',
      monthlyProgressPct: 0,
      nextShiftDd: '',
      nextShiftTimes: '',
      nextShiftSub: ''
    };
  }
}
window.getWidgetTileStats=getWidgetTileStats;

/* ---------------- Haptics & Active-Trip Persistent Notification ---------------- */
function isHapticsEnabled(){
  const el=$('hapticsEnabled');
  if(el) return !!el.checked;
  const stored=readStoredSettings();
  return stored.hapticsEnabled!==false;
}
function isHapticsAllClicksEnabled(){
  if(!isHapticsEnabled()) return false;
  const el=$('hapticsAllClicks');
  if(el) return !!el.checked;
  const stored=readStoredSettings();
  return stored.hapticsAllClicks===true;
}
function getHapticsStrength(){
  const el=$('hapticsStrength');
  const raw=el ? el.value : readStoredSettings().hapticsStrength;
  const n=Number(raw);
  return Number.isFinite(n) && n>=1 && n<=10 ? Math.round(n) : 3;
}
function hapticsStrengthText(v){
  if(v<=2) return `עדין מאוד (${v}/10)`;
  if(v<=4) return `עדין (${v}/10)`;
  if(v<=7) return `בינוני (${v}/10)`;
  return `חזק (${v}/10)`;
}
let _lastHapticAt=0;
let _lastExplicitHapticAt=0;
function hapticFeedback(kind='tap'){
  if(!isHapticsEnabled()) return;
  if(kind==='tick' && !isHapticsAllClicksEnabled()) return;
  if(navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  const now=Date.now();
  if(kind==='tick'){
    if(now-_lastExplicitHapticAt<90 || now-_lastHapticAt<45) return;
  }else{
    _lastExplicitHapticAt=now;
  }
  _lastHapticAt=now;
  const strength=getHapticsStrength();
  if(window.SalaryNativeBridge?.haptic(kind,strength)) return;
  if(typeof navigator==='undefined' || typeof navigator.vibrate!=='function') return;
  const scale=Math.max(0.5, strength/5);
  const pattern=kind==='tick'
    ? Math.max(3, Math.round(5*scale))
    : (kind==='success'
      ? [Math.round(10*scale),26,Math.round(10*scale)]
      : (kind==='delete' || kind==='warn' ? [Math.round(15*scale),32,Math.round(15*scale)] : Math.round(8*scale)));
  try{ navigator.vibrate(pattern); }catch(_){}
}
window.hapticFeedback=hapticFeedback;

const HAPTIC_TAP_SELECTOR='button:not(:disabled),summary,[role="button"],a[href],.today-shift-open,.cal-day,.day-shift-row,.live-trip-tap,.roster-row';
document.addEventListener('click',e=>{
  const t=e.target;
  if(!t || typeof t.closest!=='function') return;
  if(t.closest(HAPTIC_TAP_SELECTOR)){
    hapticFeedback('tick');
  }
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(!t) return;
  if(t.matches && t.matches('input[type="checkbox"],input[type="radio"],select')){
    hapticFeedback('tick');
  }
});

function isActiveTripNotifEnabled(){
  const el=$('activeTripNotifEnabled');
  if(el) return !!el.checked;
  const stored=readStoredSettings();
  return stored.activeTripNotifEnabled!==false;
}
function isPreTripNotifEnabled(){
  const el=$('preTripNotifEnabled');
  if(el) return !!el.checked;
  const stored=readStoredSettings();
  return stored.preTripNotifEnabled!==false;
}

const ACTIVE_TRIP_NOTIF_TAG='salary-active-trip';
const PRE_TRIP_NOTIF_SENT_KEY='salaryApp.preTripNotifSent.v1';
let lastActiveTripNotifId='';

function readPreTripSentMap(){
  try{
    const raw=JSON.parse(localStorage.getItem(PRE_TRIP_NOTIF_SENT_KEY)||'{}');
    return (raw && typeof raw==='object') ? raw : {};
  }catch(_){ return {}; }
}
function writePreTripSentMap(map){
  try{
    const now=Date.now();
    const cleaned={};
    Object.entries(map||{}).forEach(([k,ts])=>{
      if(now-Number(ts||0) < 36*3600*1000) cleaned[k]=ts;
    });
    localStorage.setItem(PRE_TRIP_NOTIF_SENT_KEY,JSON.stringify(cleaned));
  }catch(_){}
}

function plannedTripDateObj(sh,plannedHm){
  if(!sh?.date || !plannedHm) return null;
  const [y,m,d]=String(sh.date).split('-').map(Number);
  const [hh,mm]=String(plannedHm).split(':').map(Number);
  if(!y||!m||!d||Number.isNaN(hh)||Number.isNaN(mm)) return null;
  const dt=new Date(y,m-1,d,0,0,0,0);
  const totalMin=hh*60+mm;
  dt.setMinutes(totalMin);
  const shiftStartMin=hmToMinutes(sh.start);
  if(shiftStartMin!==null && totalMin < shiftStartMin && hh < 12){
    dt.setDate(dt.getDate()+1);
  }
  return Number.isNaN(dt.getTime()) ? null : dt;
}

async function closePreTripNotification(tripId=''){
  try{
    if(!('serviceWorker' in navigator)) return;
    const reg=await navigator.serviceWorker.ready;
    if(!reg || typeof reg.getNotifications!=='function') return;
    const list=await reg.getNotifications();
    list.forEach(n=>{
      const tag=String(n.tag||'');
      if(tripId ? tag===`salary-pre-trip-${tripId}` : tag.startsWith('salary-pre-trip-')){
        try{ n.close(); }catch(_){}
      }
    });
  }catch(_){}
}

async function syncActiveTripNotification({alertOnNew=true,forceSilent=false}={}){
  if(window.SalaryNativeBridge?.isNative()){
    window.SalaryNativeBridge.syncAll(true);
    return;
  }
  try{
    if(typeof Notification==='undefined' || Notification.permission!=='granted') return;
    if(!('serviceWorker' in navigator)) return;
    const reg=await navigator.serviceWorker.ready;
    if(!reg) return;

    const rec=activeTripRecord();
    if(!rec || !isActiveTripNotifEnabled()){
      lastActiveTripNotifId='';
      if(typeof reg.getNotifications==='function'){
        const existing=await reg.getNotifications({tag:ACTIVE_TRIP_NOTIF_TAG});
        existing.forEach(n=>{ try{ n.close(); }catch(_){} });
      }
      return;
    }

    const {shift:sh, trip:t}=rec;
    closePreTripNotification(t.id);
    const isFreshTrip=!forceSilent && alertOnNew && lastActiveTripNotifId!==t.id;
    lastActiveTripNotifId=t.id;

    const empty=isEmptyTrip(t);
    const title=`${empty?'🚆 נסיעה ריקה פעילה':'🚆 סיבוב פעיל'} · ${t.startTime||localTimeHm()}`;
    const routeText=[t.startPoint,t.endPoint].filter(Boolean).join(' ← ');
    const rbVal=t.rb||t.plannedRb||'';
    const parts=[];
    if(routeText) parts.push(routeText);
    if(t.plannedEnd) parts.push(`עד ${t.plannedEnd}`);
    if(rbVal) parts.push(rbVal);
    if(t.trainNumber) parts.push(`רכבת ${t.trainNumber}`);
    const body=parts.join(' · ') || 'הקש לסיום סיבוב או עריכה';

    await reg.showNotification(title,{
      body,
      icon:'./icon-192.png',
      badge:'./badge-mono-96.png',
      tag:ACTIVE_TRIP_NOTIF_TAG,
      renotify:isFreshTrip,
      silent:!isFreshTrip,
      requireInteraction:true,
      data:{
        kind:'active-trip',
        shiftId:sh.id,
        tripId:t.id,
        repostCount:0,
        url:'./index.html#today'
      },
      actions:[
        {action:'finish-trip',title:'⏹ סיום סיבוב'},
        {action:'edit-trip',title:'✏️ עריכה'}
      ]
    });
  }catch(err){
    console.warn('Active trip notification sync skipped:',err?.message||err);
  }
}
window.syncActiveTripNotification=syncActiveTripNotification;

async function checkPreTripNotification(){
  if(window.SalaryNativeBridge?.isNative()){
    window.SalaryNativeBridge.syncAlarms();
    return;
  }
  try{
    if(!isPreTripNotifEnabled()) return;
    if(typeof Notification==='undefined' || Notification.permission!=='granted') return;
    if(!('serviceWorker' in navigator)) return;
    if(activeTripRecord()) return;
    const reg=await navigator.serviceWorker.ready;
    if(!reg) return;

    const now=new Date();
    const todayIso=localDateIso(now);
    const yesterdayDate=new Date(now.getTime()-86400000);
    const yesterdayIso=localDateIso(yesterdayDate);
    const candidateShifts=shifts.filter(sh=>sh && !isLeaveShift(sh) && (sh.date===todayIso || sh.date===yesterdayIso));
    if(!candidateShifts.length) return;

    const sentMap=readPreTripSentMap();
    for(const sh of candidateShifts){
      const next=nextUnstartedPlannedTrip(sh);
      if(!next || !next.plannedStart) continue;
      const startDt=plannedTripDateObj(sh,next.plannedStart);
      if(!startDt) continue;
      const diffMin=Math.round((startDt.getTime()-now.getTime())/60000);
      if(diffMin>10 || diffMin<-2) continue;

      const sentKey=`${sh.id}|${next.id}`;
      if(sentMap[sentKey]) continue;

      const routeText=[next.startPoint,next.endPoint].filter(Boolean).join(' ← ');
      const rbVal=next.rb||next.plannedRb||'';
      const title=diffMin>0
        ? `🚆 סיבוב מתחיל בעוד ${diffMin} דק׳ (${next.plannedStart})`
        : `🚆 הגיע זמן הסיבוב (${next.plannedStart})`;
      const parts=[];
      if(routeText) parts.push(routeText);
      if(next.plannedEnd) parts.push(`עד ${next.plannedEnd}`);
      if(rbVal) parts.push(rbVal);
      const body=parts.join(' · ') || 'הקש כדי להתחיל את הסיבוב המתוכנן';

      await reg.showNotification(title,{
        body,
        icon:'./icon-192.png',
        badge:'./badge-mono-96.png',
        tag:`salary-pre-trip-${next.id}`,
        renotify:true,
        silent:false,
        requireInteraction:true,
        data:{
          kind:'pre-trip',
          shiftId:sh.id,
          tripId:next.id,
          url:'./index.html#today'
        },
        actions:[
          {action:'start-trip',title:'▶ התחל סיבוב'},
          {action:'open-today',title:'📋 פתח משמרת'}
        ]
      });

      sentMap[sentKey]=Date.now();
      writePreTripSentMap(sentMap);
      break;
    }
  }catch(err){
    console.warn('Pre-trip notification check skipped:',err?.message||err);
  }
}
window.checkPreTripNotification=checkPreTripNotification;

if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('message',event=>{
    const msg=event.data;
    if(!msg) return;
    if(msg.type==='ACTIVE_TRIP_DISMISSED'){
      if(activeTripRecord() && isActiveTripNotifEnabled()){
        setTimeout(()=>syncActiveTripNotification({alertOnNew:false,forceSilent:true}),300);
      }
      return;
    }
    if(msg.type!=='ACTIVE_TRIP_ACTION') return;
    const {action}=msg, {shiftId,tripId}=window.currentShiftRef(msg.shiftId,msg.tripId);
    if(action==='finish-trip' && shiftId && tripId){
      finishActiveTripNow(shiftId,tripId);
    }else if(action==='start-trip' && shiftId && tripId){
      startPlannedTripNow(shiftId,tripId);
    }else if(action==='edit-trip' && shiftId && tripId){
      showAppTab('todayDashboard');
      openTripModal(shiftId,tripId);
    }else{
      showAppTab('todayDashboard');
    }
  });
}

document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'){
    if(activeTripRecord()) syncActiveTripNotification({alertOnNew:false,forceSilent:true});
    checkPreTripNotification();
  }
});
function currentVisibleAppView(){
  if(!$('shiftDetailsPage')?.classList.contains('hidden')) return 'shiftDetails';
  if(!$('todayDashboard')?.classList.contains('hidden')) return 'today';
  if(!$('dayDetailsPage')?.classList.contains('hidden')) return 'day';
  if(!$('shifts')?.classList.contains('hidden')) return 'shifts';
  if(!$('mainDashboard')?.classList.contains('hidden')) return 'main';
  return '';
}
function returnAfterTripAction(shiftId){
  refreshShiftViewsInPlace(shiftId);
}
let _actionToastTimer=null;
function showActionToast(message,tone='success'){
  if(!message || typeof document==='undefined') return;
  let el=document.getElementById('appActionToast');
  if(!el){
    el=document.createElement('div');
    el.id='appActionToast';
    el.className='app-action-toast hidden';
    el.setAttribute('role','status');
    el.setAttribute('aria-live','polite');
    document.body.appendChild(el);
  }
  el.textContent=String(message);
  el.classList.remove('hidden','is-error','is-success');
  el.classList.add(tone==='error' ? 'is-error' : 'is-success');
  clearTimeout(_actionToastTimer);
  _actionToastTimer=setTimeout(()=>{ el?.classList.add('hidden'); },tone==='error' ? 4200 : 2600);
}
function persistShiftsSafely(rollbackFn){
  if(typeof isShiftsStorageBroken==='function' && isShiftsStorageBroken()){
    if(typeof rollbackFn==='function') rollbackFn();
    showActionToast('לא ניתן לשמור כרגע — אחסון המשמרות חסום להתאוששות.','error');
    return false;
  }
  try{
    localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
    return true;
  }catch(_err){
    if(typeof rollbackFn==='function') rollbackFn();
    showActionToast('שמירה נכשלה — האחסון מלא או אינו זמין. הנתונים שהוזנו נשמרו.','error');
    return false;
  }
}
function detailsStateKey(d,idx){
  if(d.id) return `id:${d.id}`;
  if(d.dataset?.reportId) return `report:${d.dataset.reportId}`;
  const stableTokens=['sd-brk-hours','sd-brk-pay','shift-timeline-accordion','shift-trips-accordion','ddv-acts-accordion'];
  const hit=stableTokens.find(c=>d.classList.contains(c));
  if(hit) return `cls:${hit}`;
  return `idx:${idx}`;
}
function captureOpenDetailsState(root){
  if(!root) return null;
  const map=new Map();
  root.querySelectorAll('details').forEach((d,idx)=>{
    map.set(detailsStateKey(d,idx),!!d.open);
  });
  return map;
}
function restoreOpenDetailsState(root,stateMap){
  if(!root || !stateMap || !stateMap.size) return;
  root.querySelectorAll('details').forEach((d,idx)=>{
    const key=detailsStateKey(d,idx);
    if(stateMap.has(key)) d.open=stateMap.get(key);
  });
}
function refreshShiftViewsInPlace(shiftId){
  const scrollY=window.scrollY;
  const onShiftDetails=!$('shiftDetailsPage')?.classList.contains('hidden') && currentShiftDetailsId===shiftId;
  const onDayDetails=!$('dayDetailsPage')?.classList.contains('hidden') && !!currentDayDetailsDate;
  const todayState=captureOpenDetailsState($('todayDashboard'));
  const detailsState=onShiftDetails ? captureOpenDetailsState($('shiftDetailsPageContent')) : null;
  renderTodayDashboard();
  restoreOpenDetailsState($('todayDashboard'),todayState);
  renderShifts();
  refreshLiveQuickActions();
  if(onShiftDetails){
    openShiftDetails(shiftId,{historyMode:'pop'});
    restoreOpenDetailsState($('shiftDetailsPageContent'),detailsState);
  }else if(onDayDetails){
    openDayDetails(currentDayDetailsDate,{historyMode:'pop'});
  }
  if(typeof syncLiveQuickFabVisibility==='function') syncLiveQuickFabVisibility();
  window.scrollTo({top:scrollY,behavior:'instant'});
}
function syncTripCustomPointUi(selectId,customId){
  const sel=$(selectId), inp=$(customId);
  if(!sel || !inp) return;
  const isCustom=sel.value==='__custom__';
  inp.classList.toggle('hidden',!isCustom);
  if(!isCustom) inp.value='';
}
function readTripPointValue(selectId,customId){
  const sel=$(selectId), inp=$(customId);
  if(!sel) return '';
  if(sel.value==='__custom__') return (inp?.value||'').trim();
  return sel.value||'';
}
function openTripModal(shiftId,tripId=''){
  const sh=shifts.find(x=>x.id===shiftId);if(!sh)return;
  tripReturnView=currentVisibleAppView();
  tripShiftId=shiftId;editingTripId=tripId||null;
  const t=editingTripId?tripById(sh,editingTripId):null;
  const inferred=inferTripTiming(t,sh);

  $('tripModalTitle').textContent=t?'עריכת סיבוב':'הוספת סיבוב';
  $('tripShiftInfo').textContent=`משמרת ${formatDateHe(sh.date)} · ${sh.start||'—'}–${sh.end||'—'}`;

  populateTripPointSelect('tripStartPoint','tripStartPointCustom',sh,t?.startPoint||'',!t);
  populateTripPointSelect('tripEndPoint','tripEndPointCustom',sh,t?.endPoint||'',false);

  const smartPoint=!t?suggestedNextTripPoint(sh):'';
  if($('tripSmartHint')){
    $('tripSmartHint').textContent=smartPoint?`נקודת ההתחלה הוצעה אוטומטית: ${smartPoint}. אפשר לשנות או להשאיר ריק.`:'';
    $('tripSmartHint').classList.toggle('hidden',!smartPoint);
  }

  $('tripType').value=tripTypeOf(t);
  $('tripRb').value=t?.rb||t?.plannedRb||'';
  $('tripTrainNumber').value=t?.trainNumber||'';
  if($('tripPlannedStartTime')) $('tripPlannedStartTime').value=t?.plannedStart||'';
  if($('tripPlannedEndTime')) $('tripPlannedEndTime').value=t?.plannedEnd||'';
  $('tripStartTime').value=t?.startTime||'';
  $('tripEndTime').value=t?.endTime||'';
  $('tripTimingStatus').value=inferred.status;
  $('tripTimingMinutes').value=String(inferred.minutes||0);

  $('tripPlannedStartWrap')?.classList.remove('hidden');
  $('tripPostDriveFields')?.classList.remove('hidden');
  $('tripQuickHint')?.classList.add('hidden');
  $('saveTripBtn').textContent=t?'שמור שינויים':'הוסף סיבוב';
  $('saveAndStartTripBtn')?.classList.toggle('hidden',!!t);
  updateTripTypeUi();

  $('tripModal').classList.remove('hidden');
  $('tripModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
}
function closeTripModal(){
  $('tripModal').classList.add('hidden');
  $('tripModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
  tripShiftId=null;editingTripId=null;
}
function saveTrip({startNow=false}={}){
  const sh=shifts.find(x=>x.id===tripShiftId);if(!sh)return;
  const tripType=$('tripType')?.value==='empty'?'empty':'commercial';
  const startPoint=readTripPointValue('tripStartPoint','tripStartPointCustom');
  const endPoint=readTripPointValue('tripEndPoint','tripEndPointCustom');
  const rb=$('tripRb').value.trim();
  const trainNumber=$('tripTrainNumber').value.trim();
  let startTime=$('tripStartTime').value||'';
  let endTime=$('tripEndTime').value||'';
  const plannedStart=$('tripPlannedStartTime')?.value||'';
  const plannedEnd=$('tripPlannedEndTime')?.value||'';

  if(startNow){
    if(!startTime) startTime=localTimeHm();
    endTime='';
  }

  if(!startTime && !plannedStart){
    alert('יש להזין לפחות שעת התחלה מתוכננת או שעת התחלה בפועל.');
    return;
  }

  const isEdit=!!editingTripId;
  const prevTrips=sh.trips;
  const a=normalizedTrips(sh).map(t=>({...t}));
  const cfg=lineOperationalConfig(shiftLine(sh));
  const plannedMinutes=tripType==='empty'?null:cfg.plannedTripMinutes;

  const isPlannedOnly=!startTime && !endTime && !!plannedStart;
  let active=false;
  let timingStatus='on_time';
  let varianceMinutes=0;

  if(isPlannedOnly){
    active=false;
    timingStatus='planned';
    varianceMinutes=0;
  }else if(startTime && !endTime){
    active=true;
    timingStatus='active';
    varianceMinutes=0;
  }else{
    active=false;
    if(tripType==='empty'){
      timingStatus='not_applicable';
      varianceMinutes=0;
    }else{
      const timing=(plannedEnd?tripTimingAgainstPlannedEnd({plannedStart,plannedEnd,endTime},sh,endTime):null)
        || tripTimingFromDuration(startTime,endTime,shiftLine(sh));
      timingStatus=timing.status==='active'?'on_time':timing.status;
      varianceMinutes=timing.minutes||0;
    }
  }

  if(active){
    const other=activeTripRecord();
    if(other && !(editingTripId && other.shift.id===sh.id && other.trip.id===editingTripId)){
      alert(`כבר קיים סיבוב פעיל שהתחיל ב־${other.trip.startTime}. כדי להוסיף סיבוב מתוכנן נוסף, השאר את "התחלה בפועל" ריק ומלא רק "זמנים מתוכננים".`);
      return;
    }
  }

  if(editingTripId){
    const i=a.findIndex(t=>t.id===editingTripId);if(i<0)return;
    a[i]={
      ...a[i],
      tripType,
      startPoint,
      endPoint,
      rb,
      plannedRb:a[i].plannedRb || (isPlannedOnly ? rb : ''),
      trainNumber,
      startTime,
      endTime,
      plannedStart,
      plannedEnd,
      active,
      timingStatus,
      varianceMinutes,
      plannedMinutes,
      updatedAt:new Date().toISOString()
    };
  }else{
    a.push({
      id:crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`,
      createdAt:new Date().toISOString(),
      source:'manual',
      tripType,
      startPoint,
      endPoint,
      rb,
      plannedRb:isPlannedOnly ? rb : '',
      trainNumber,
      startTime,
      endTime,
      plannedStart,
      plannedEnd,
      active,
      timingStatus,
      varianceMinutes,
      plannedMinutes
    });
  }

  sh.trips=a;
  if(!persistShiftsSafely(()=>{ sh.trips=prevTrips; })) return;
  hapticFeedback('success');
  syncActiveTripNotification();
  const sid=sh.id;
  closeTripModal();
  refreshShiftViewsInPlace(sid);
  tripReturnView='';
  showActionToast(startNow ? 'הסיבוב התחיל' : (isEdit ? 'הסיבוב עודכן בהצלחה' : 'הסיבוב נשמר בהצלחה'));
}
function deleteTrip(shiftId,tripId){
  const sh=shifts.find(x=>x.id===shiftId);if(!sh)return;
  const t=tripById(sh,tripId);
  if(!t||!confirm(`למחוק את ${tripLabel(t)}?`))return;
  const prevTrips=sh.trips, prevReports=sh.reports;
  sh.trips=normalizedTrips(sh).filter(x=>x.id!==tripId);
  sh.reports=normalizedReports(sh).map(r=>r.tripId===tripId?{...r,tripId:''}:r);
  if(!persistShiftsSafely(()=>{ sh.trips=prevTrips; sh.reports=prevReports; })) return;
  hapticFeedback('delete');
  syncActiveTripNotification();
  refreshShiftViewsInPlace(shiftId);
  showActionToast('הסיבוב נמחק');
}
function tripStructuredCardContent(sh,t,idx){
  const empty=isEmptyTrip(t);
  const active=!!(t.active&&!t.endTime);
  const rbVal=t.rb||t.plannedRb||'';
  const showStart=t.startTime||t.plannedStart||'—';
  const showEnd=active?'פעיל':(t.endTime||t.plannedEnd||'—');
  const timingLabel=tripTimingText(t,sh);
  let statusCls='';
  if(active) statusCls='status-active';
  else if(!empty && t.endTime){
    const x=tripTimingAgainstPlannedEnd(t,sh)||tripTimingFromDuration(t.startTime,t.endTime,shiftLine(sh));
    if(x.status==='late') statusCls='status-late';
    else if(x.status==='early') statusCls='status-early';
    else statusCls='status-on_time';
  }
  const badges=[];
  if(rbVal) badges.push(`<span class="tl-badge rb">${escapeHtml(rbVal)}</span>`);
  if(t.trainNumber) badges.push(`<span class="tl-badge">רכבת ${escapeHtml(t.trainNumber)}</span>`);
  if(timingLabel && !(empty && !active)) badges.push(`<span class="tl-badge ${statusCls}">${escapeHtml(timingLabel)}</span>`);

  const subParts=[];
  if(t.plannedStart && t.startTime){
    subParts.push(`<span>תכנון: <span class="tl-time-range" dir="ltr">${escapeHtml(t.plannedStart)}–${escapeHtml(t.plannedEnd||'—')}</span></span>`);
    subParts.push(`<span>בפועל: <span class="tl-time-range" dir="ltr">${escapeHtml(t.startTime)}–${active?'עכשיו':escapeHtml(t.endTime||'—')}</span></span>`);
  }else if(!t.startTime && t.plannedStart){
    const pDur=durationBetweenHm(t.plannedStart,t.plannedEnd);
    subParts.push(`<span>מתוכנן · טרם התחיל${pDur?` · ${fmtMin(pDur)}`:''}</span>`);
  }else if(t.startTime && t.endTime){
    const aDur=durationBetweenHm(t.startTime,t.endTime);
    if(aDur) subParts.push(`<span>משך בפועל: ${fmtMin(aDur)}</span>`);
  }

  const bodyHtml=`
    <div class="tl-card-head">
      <div class="tl-title-wrap">
        <div class="timeline-title">${empty?'נסיעה ריקה':'סיבוב'} ${idx+1}</div>
        <span class="tl-type-sub">${empty?'ריק / דיפו':'מסחרית'}</span>
      </div>
      ${badges.length?`<div class="tl-badges">${badges.join('')}</div>`:''}
    </div>
    <div class="tl-route-box">
      <div class="tl-route-row">
        <div class="tl-route-place">
          <span class="tl-route-lbl">תחילת נסיעה</span>
          <strong class="tl-route-loc">${escapeHtml(t.startPoint||'—')}</strong>
        </div>
        <span class="tl-route-time">${escapeHtml(showStart)}</span>
      </div>
      <div class="tl-route-row">
        <div class="tl-route-place">
          <span class="tl-route-lbl">סיום נסיעה</span>
          <strong class="tl-route-loc">${escapeHtml(t.endPoint||'—')}</strong>
        </div>
        <span class="tl-route-time">${escapeHtml(showEnd)}</span>
      </div>
    </div>
    ${subParts.length?`<div class="tl-sub-meta">${subParts.join('')}</div>`:''}
  `;
  return {empty,active,bodyHtml};
}
function tripsHtmlForShift(sh){
  const a=normalizedTrips(sh).slice().sort((x,y)=>timelineSortMinute(x.plannedStart||x.startTime,sh.start)-timelineSortMinute(y.plannedStart||y.startTime,sh.start));
  if(!a.length)return `<div class="sd-empty-box"><svg class="sd-ic sd-ic-md" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg><p class="sd-empty-text">אין סיבובים מתוכננים או מתועדים למשמרת הזו.</p></div>`;
  const icPlay=`<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`;
  const icStop=`<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`;
  const icEdit=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
  const icDel=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>`;
  return `<div class="live-trip-list">${a.map((t,i)=>{
    const empty=isEmptyTrip(t);
    const active=!!(t.active&&!t.endTime);
    const planned=!!t.plannedStart;
    const isScheduled=planned&&!t.startTime&&!t.endTime&&!active;
    const rbVal=t.rb||t.plannedRb||'';
    const showStart=t.startTime||t.plannedStart||'—';
    const showEnd=active?'פעיל':(t.endTime||t.plannedEnd||'—');
    const timingLabel=tripTimingText(t,sh);
    let statusCls='';
    if(active) statusCls='status-active';
    else if(!empty && t.endTime){
      const x=tripTimingAgainstPlannedEnd(t,sh)||tripTimingFromDuration(t.startTime,t.endTime,shiftLine(sh));
      if(x.status==='late') statusCls='status-late';
      else if(x.status==='early') statusCls='status-early';
      else statusCls='status-on_time';
    }
    const titleTxt=empty?`נסיעה ריקה ${i+1} · ריק / דיפו`:(isScheduled?`סיבוב ${i+1} · מתוכנן`:`סיבוב ${i+1} · מסחרית`);
    const rbPill=rbVal?`<span class="sd-trip-pill ${empty?'is-rb-sec':'is-rb'}" dir="ltr">${escapeHtml(rbVal)}</span>`:'';
    const trainPill=t.trainNumber?`<span class="sd-trip-pill is-train">רכבת ${escapeHtml(t.trainNumber)}</span>`:'';
    let headBadge='';
    if(active) headBadge=`<span class="sd-trip-pill is-live"><i class="sd-pulse-dot" aria-hidden="true"></i>פעיל</span>`;
    else if(isScheduled) headBadge=`<span class="sd-trip-pill is-muted">טרם התחיל</span>`;
    else if(timingLabel && !empty) headBadge=`<span class="sd-trip-pill ${statusCls}">${escapeHtml(timingLabel)}</span>`;
    else if(empty && (rbPill || trainPill)) headBadge=`<div class="sd-trip-meta-pills">${rbPill}${trainPill}</div>`;
    const extraMeta=(!empty && (rbPill || trainPill))?`<div class="sd-trip-meta-pills">${rbPill}${trainPill}</div>`:'';
    let subHtml='';
    if(t.plannedStart && t.startTime){
      subHtml=`<p class="sd-trip-sub">תכנון: <span dir="ltr">${escapeHtml(t.plannedStart)}–${escapeHtml(t.plannedEnd||'—')}</span> · בפועל: <span dir="ltr">${escapeHtml(t.startTime)}–${active?'עכשיו':escapeHtml(t.endTime||'—')}</span></p>`;
    }else if(t.startTime && t.endTime){
      const aDur=durationBetweenHm(t.startTime,t.endTime);
      if(aDur) subHtml=`<p class="sd-trip-sub">משך בפועל: ${fmtMin(aDur)}</p>`;
    }
    const stateCls=`${empty?'is-empty':'is-commercial'}${active?' is-active':''}${isScheduled?' is-scheduled':''}`;
    return `<article class="live-trip-card sd-trip-card ${stateCls}">
      <div class="live-trip-tap" onclick="openTripModal('${sh.id}','${t.id}')" role="button" tabindex="0">
        <div class="sd-trip-head">
          <span class="sd-trip-title">${titleTxt}</span>
          ${headBadge}
        </div>
        ${extraMeta}
        <div class="sd-trip-route">
          <div class="sd-trip-rail" aria-hidden="true"><span class="sd-tr-dot is-start"></span><span class="sd-tr-line"></span><span class="sd-tr-dot is-end"></span></div>
          <div class="sd-trip-stops">
            <span>${escapeHtml(t.startPoint||'תחילת נסיעה')} · <b dir="ltr">${escapeHtml(showStart)}</b></span>
            <span>${escapeHtml(t.endPoint||'סיום נסיעה')} · ${active?'<b class="sd-tr-live-txt">פעיל</b>':`<b dir="ltr">${escapeHtml(showEnd)}</b>`}</span>
          </div>
        </div>
        ${subHtml}
      </div>
      <div class="trip-actions live-trip-actions sd-trip-actions${active?' is-active-actions':''}">
        ${isScheduled?`<button type="button" class="primary sd-trip-start-btn" onclick="startPlannedTripNow('${sh.id}','${t.id}')">${icPlay}<span>התחל סיבוב</span></button>`:''}
        ${active?`<button type="button" class="primary sd-trip-stop-btn" onclick="finishActiveTripNow('${sh.id}','${t.id}')">${icStop}<span>סיים סיבוב</span></button>`:''}
        <div class="sd-trip-end-btns">
          <button type="button" class="secondary" onclick="openTripModal('${sh.id}','${t.id}')">${icEdit}<span>ערוך</span></button>
          <button type="button" class="danger" onclick="deleteTrip('${sh.id}','${t.id}')">${icDel}<span>מחק</span></button>
        </div>
      </div>
    </article>`;
  }).join('')}</div>`;
}
window.openTripModal=openTripModal;
window.deleteTrip=deleteTrip;

let approvalShiftId=null;
let editingApprovalId=null;

function normalizedApprovals(sh){
  return Array.isArray(sh?.approvals)?sh.approvals:[];
}
function approvalById(sh,id){
  return normalizedApprovals(sh).find(a=>a.id===id);
}
const DEFAULT_APPROVAL_PRESETS=['הארכת משמרת','קיצור סיבוב','יציאה לדיפו','החלפת רכבת','שינוי סידור','חצי סיבוב נוסף'];
function getRecentApprovers(){
  const pairs=[];
  shifts.forEach(sh=>{
    normalizedApprovals(sh).forEach(a=>{
      const name=String(a?.approvedBy||'').trim();
      if(name) pairs.push({name,ts:String(a.createdAt||sh.date||'')});
    });
  });
  pairs.sort((a,b)=>b.ts.localeCompare(a.ts));
  const seen=new Set(), out=[];
  pairs.forEach(p=>{
    const key=p.name.toLowerCase();
    if(seen.has(key)) return;
    seen.add(key);
    out.push(p.name);
  });
  return out.slice(0,8);
}
function renderApprovalQuickChips(){
  const whatHost=$('approvalQuickWhatChips');
  if(whatHost){
    whatHost.innerHTML=DEFAULT_APPROVAL_PRESETS.map(lbl=>`<button type="button" class="quick-tpl-chip" data-approval-what="${escapeHtml(lbl)}">${escapeHtml(lbl)}</button>`).join('');
    whatHost.querySelectorAll('[data-approval-what]').forEach(btn=>{
      btn.addEventListener('click',()=>{
        const inp=$('approvalWhat');
        if(inp){ inp.value=btn.dataset.approvalWhat||''; inp.focus(); }
      });
    });
  }
  const byBox=$('approvalRecentByBox');
  const byHost=$('approvalRecentByChips');
  const recent=getRecentApprovers();
  if(byBox && byHost){
    byBox.classList.toggle('hidden',!recent.length);
    byHost.innerHTML=recent.map(name=>`<button type="button" class="quick-tpl-chip" data-approval-by="${escapeHtml(name)}">${escapeHtml(name)}</button>`).join('');
    byHost.querySelectorAll('[data-approval-by]').forEach(btn=>{
      btn.addEventListener('click',()=>{
        const inp=$('approvalBy');
        if(inp){ inp.value=btn.dataset.approvalBy||''; inp.focus(); }
      });
    });
  }
}
function copyShiftApprovalsToWhatsApp(shiftId, approvalId='', btnEl=null){
  const sh=shifts.find(x=>x.id===shiftId);
  if(!sh) return;
  const all=normalizedApprovals(sh);
  const items=approvalId ? all.filter(a=>a.id===approvalId) : all;
  if(!items.length){ alert('אין אישורים להעתקה במשמרת זו.'); return; }
  const dd=(sh.ddType&&sh.ddNumber!=='')?displayShiftDd(sh):lineLabel(shiftLine(sh));
  const header=`✅ אישור / שינוי משמרת — ${formatDateHe(sh.date)} (${dayNameHe(sh.date)}) · ${dd}`;
  const lines=items.map(a=>`• ${a.what||''} (באישור: ${a.approvedBy||'—'})${a.note?`\n  ${a.note}`:''}`);
  copyTextToClipboard(`${header}\n${lines.join('\n')}`, btnEl);
}
window.copyShiftApprovalsToWhatsApp=copyShiftApprovalsToWhatsApp;

let pendingApprovalTripId='';
function openApprovalModal(shiftId,approvalId='',defaultTripId=''){
  const sh=shifts.find(x=>x.id===shiftId);
  if(!sh) return;
  approvalShiftId=shiftId;
  editingApprovalId=approvalId||null;
  const existing=editingApprovalId?approvalById(sh,editingApprovalId):null;
  const trips=normalizedTrips(sh);
  const linkedTrip=existing?.tripId
    ? trips.find(t=>t && t.id===existing.tripId)
    : (defaultTripId ? trips.find(t=>t && t.id===defaultTripId) : trips.find(t=>t && t.active && !t.endTime));
  pendingApprovalTripId=linkedTrip?.id || '';

  const dd=(sh.ddType && sh.ddNumber!=='')?displayShiftDd(sh):lineLabel(shiftLine(sh));
  const tripSummary=linkedTrip ? ` · 🔗 ${tripLabel(linkedTrip)}` : '';
  $('approvalShiftInfo').textContent=`משמרת ${formatDateHe(sh.date)} · ${dd} · ${sh.start}–${sh.end}${tripSummary}`;
  $('approvalModalTitle').textContent=existing?'עריכת אישור / שינוי משמרת':'הוספת אישור / שינוי משמרת';
  $('approvalWhat').value=existing?.what||'';
  $('approvalBy').value=existing?.approvedBy||'';
  let defaultNote=existing?.note||'';
  if(!existing && linkedTrip){
    const parts=[];
    const route=[linkedTrip.startPoint,linkedTrip.endPoint].filter(Boolean).join(' ← ');
    if(linkedTrip.startTime) parts.push(`סיבוב ${linkedTrip.startTime}`);
    if(route) parts.push(route);
    if(linkedTrip.rb||linkedTrip.plannedRb) parts.push(linkedTrip.rb||linkedTrip.plannedRb);
    if(linkedTrip.trainNumber) parts.push(`רכבת ${linkedTrip.trainNumber}`);
    if(parts.length) defaultNote=`[${parts.join(' · ')}] `;
  }
  $('approvalNote').value=defaultNote;
  $('saveApprovalBtn').textContent=existing?'שמור שינויים':'שמור';
  renderApprovalQuickChips();
  $('approvalModal').classList.remove('hidden');
  $('approvalModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
}
window.openApprovalModal=openApprovalModal;
function closeApprovalModal(){
  $('approvalModal').classList.add('hidden');
  $('approvalModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
  approvalShiftId=null;
  editingApprovalId=null;
  pendingApprovalTripId='';
}
function saveShiftApproval(){
  const sh=shifts.find(x=>x.id===approvalShiftId);
  if(!sh) return;
  const what=String($('approvalWhat').value||'').trim();
  const approvedBy=String($('approvalBy').value||'').trim();
  const note=String($('approvalNote').value||'').trim();
  if(!what){ alert('כתוב מה קרה.'); return; }
  if(!approvedBy){ alert('כתוב באישור של מי.'); return; }

  const isEdit=!!editingApprovalId;
  const prevApprovals=sh.approvals;
  const approvals=normalizedApprovals(sh).map(a=>({...a}));
  if(editingApprovalId){
    const i=approvals.findIndex(a=>a.id===editingApprovalId);
    if(i<0) return;
    approvals[i]={...approvals[i],what,approvedBy,note,tripId:approvals[i].tripId||pendingApprovalTripId||'',updatedAt:new Date().toISOString()};
  }else{
    approvals.push({
      id:crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`,
      createdAt:new Date().toISOString(),
      what,approvedBy,note,
      tripId: pendingApprovalTripId || ''
    });
  }
  sh.approvals=approvals;
  if(!persistShiftsSafely(()=>{ sh.approvals=prevApprovals; })) return;
  const sid=sh.id;
  closeApprovalModal();
  refreshShiftViewsInPlace(sid);
  showActionToast(isEdit ? 'האישור עודכן בהצלחה' : 'האישור נשמר בהצלחה');
}
function deleteShiftApproval(shiftId,approvalId){
  const sh=shifts.find(x=>x.id===shiftId);
  if(!sh) return;
  const a=approvalById(sh,approvalId);
  if(!a) return;
  if(!confirm(`למחוק את הרישום "${a.what}"?`)) return;
  const prevApprovals=sh.approvals;
  sh.approvals=normalizedApprovals(sh).filter(x=>x.id!==approvalId);
  if(!persistShiftsSafely(()=>{ sh.approvals=prevApprovals; })) return;
  refreshShiftViewsInPlace(shiftId);
  showActionToast('האישור נמחק');
}
function approvalsHtmlForShift(sh){
  const items=normalizedApprovals(sh).slice().sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
  if(!items.length) return `<div class="sd-empty-box"><svg class="sd-ic sd-ic-md" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg><p class="sd-empty-text">אין אישורים או שינויים מתועדים למשמרת הזו.</p></div>`;
  const icCheck='<svg class="sd-ic sd-ic-sm" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  const icCopy='<svg class="sd-ic sd-ic-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const icEdit='<svg class="sd-ic sd-ic-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';
  const icDel='<svg class="sd-ic sd-ic-sm" viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
  return `<div class="approval-list">${items.map(a=>`
    <article class="approval-card">
      <div class="approval-card-head">
        <div class="approval-card-title">${escapeHtml(a.what||'')}</div>
        <span class="ap-verified-pill">${icCheck}<span>מאושר</span></span>
      </div>
      <div class="approval-card-meta">באישור: <strong>${escapeHtml(a.approvedBy||'—')}</strong> · נוצר: <span dir="ltr">${escapeHtml(formatDateTimeHe(a.createdAt)||'—')}</span></div>
      ${a.note?`<div class="approval-card-text">${escapeHtml(a.note)}</div>`:''}
      <div class="approval-actions sd-card-actions">
        <button type="button" class="wa-copy-btn sd-act-btn sd-act-copy-green" onclick="copyShiftApprovalsToWhatsApp('${sh.id}','${a.id}',this)">${icCopy}<span>העתק</span></button>
        <button type="button" class="secondary sd-act-btn sd-act-edit" onclick="openApprovalModal('${sh.id}','${a.id}')">${icEdit}<span>ערוך</span></button>
        <button type="button" class="danger sd-act-btn sd-act-del" onclick="deleteShiftApproval('${sh.id}','${a.id}')">${icDel}<span>מחק</span></button>
      </div>
    </article>`).join('')}</div>`;
}
window.openApprovalModal=openApprovalModal;
window.deleteShiftApproval=deleteShiftApproval;


const settingIds = ['baseRate','travelPerDay','travelMonthlyCap','perDiemPerDay','nightPct','holidayPct','nightStart','nightEnd',
'regularDailyHours','ot125Hours','halfLoopAmount','fullLoopAmount','nightLine2Amount','nightLine3Amount','nightLineOver3Amount',
'tax10UpTo','tax14UpTo','tax20UpTo','tax31UpTo','tax35UpTo','tax47UpTo',
'niReducedUpTo','niMaxIncome','niLowPct','niHighPct','healthLowPct','healthHighPct',
'creditPoints','creditPointValue','pensionPct','pensionBaseHours','studyFundPct','studyFundBaseMode','otherDeductPct','rosterDriverName','hapticsEnabled','hapticsAllClicks','hapticsStrength','activeTripNotifEnabled','preTripNotifEnabled'];

const DEFAULT_SALARY_RATE_VALUES = {
  baseRate: '55',
  travelPerDay: '16',
  travelMonthlyCap: '315',
  perDiemPerDay: '29.25',
  nightPct: '25',
  holidayPct: '150',
  nightStart: '22:00',
  nightEnd: '06:00',
  regularDailyHours: '8.4',
  ot125Hours: '2',
  halfLoopAmount: '80',
  fullLoopAmount: '200',
  nightLine2Amount: '118',
  nightLine3Amount: '236',
  nightLineOver3Amount: '295',
  tax10UpTo: '',
  tax14UpTo: '',
  tax20UpTo: '',
  tax31UpTo: '',
  tax35UpTo: '',
  tax47UpTo: '',
  niReducedUpTo: '',
  niMaxIncome: '',
  niLowPct: '',
  niHighPct: '',
  healthLowPct: '',
  healthHighPct: '',
  creditPoints: '2.25',
  creditPointValue: '',
  pensionPct: '6.5',
  pensionBaseHours: '182',
  studyFundPct: '2.5',
  studyFundBaseMode: 'base',
  otherDeductPct: '0.4'
};

const DEFAULT_GENERAL_PREF_VALUES = {
  rosterDriverName: '',
  hapticsEnabled: true,
  hapticsAllClicks: false,
  hapticsStrength: '3',
  activeTripNotifEnabled: true,
  preTripNotifEnabled: true
};

function defaultLinePoints(line){
  if(line==='red') return ['נווה יעקב','הדסה עין כרם'];
  if(line==='yellow') return ['טורים','מלחה'];
  return [];
}
function normalizeLinePoints(points,line=''){
  const source=Array.isArray(points)?points:defaultLinePoints(line);
  return [...new Set(source.map(x=>String(x||'').trim()).filter(Boolean))];
}
function getSettings(){
  let s={};
  settingIds.forEach(id=>{
    const el=$(id);
    if(!el) return;
    s[id]=el.type==='checkbox'?el.checked:el.value;
  });
  const current=readStoredSettings();
  const lineOperationalSettings={...(current.lineOperationalSettings||{})};
  document.querySelectorAll('[data-line-op-key]').forEach(card=>{
    const key=card.dataset.lineOpKey;
    const planned=Math.max(1,Math.round(Number(card.querySelector('[data-line-op-planned]')?.value||68)));
    const tolerance=Math.max(0,Math.round(Number(card.querySelector('[data-line-op-tolerance]')?.value||1)));
    const points=[...card.querySelectorAll('[data-line-point]')].map(el=>el.value.trim()).filter(Boolean);
    lineOperationalSettings[key]={
      ...(lineOperationalSettings[key]||{}),
      plannedTripMinutes:planned,
      onTimeToleranceMinutes:tolerance,
      points:normalizeLinePoints(points,key)
    };
  });
  s.lineOperationalSettings=lineOperationalSettings;
  return s;
}
function lineOperationalConfig(line='red'){
  const s=readStoredSettings();
  const x=s.lineOperationalSettings?.[line]||{};
  return {
    plannedTripMinutes:Math.max(1,Math.round(Number(x.plannedTripMinutes||68))),
    onTimeToleranceMinutes:Math.max(0,Math.round(Number(x.onTimeToleranceMinutes??1))),
    points:normalizeLinePoints(x.points,line)
  };
}
function linePoints(line='red'){ return lineOperationalConfig(line).points; }
function linePointRow(point=''){
  return `<div class="line-point-row">
    <input data-line-point type="text" maxlength="80" value="${escapeHtml(point)}" placeholder="שם נקודת קצה">
    <button type="button" class="line-point-remove" data-remove-line-point aria-label="הסר נקודה">×</button>
  </div>`;
}
function bindLineOperationalCard(card){
  card.querySelectorAll('[data-remove-line-point]').forEach(btn=>btn.onclick=()=>{
    btn.closest('.line-point-row')?.remove();
    markSettingsDirty();
  });
  card.querySelector('[data-add-line-point]')?.addEventListener('click',()=>{
    const list=card.querySelector('[data-line-points-list]');
    if(!list) return;
    list.insertAdjacentHTML('beforeend',linePointRow(''));
    bindLineOperationalCard(card);
    list.querySelector('.line-point-row:last-child input')?.focus();
    markSettingsDirty();
  },{once:true});
}
function renderLineOperationalSettings(){
  const host=$('lineOperationalSettingsList'); if(!host)return;
  const s=readStoredSettings();
  host.innerHTML=availableLines().map(({key,label})=>{
    const x=s.lineOperationalSettings?.[key]||{};
    const planned=Math.max(1,Math.round(Number(x.plannedTripMinutes||68)));
    const tolerance=Math.max(0,Math.round(Number(x.onTimeToleranceMinutes??1)));
    const points=normalizeLinePoints(x.points,key);
    return `<div class="line-op-card" data-line-op-key="${escapeHtml(key)}">
      <div class="line-op-title">קו ${escapeHtml(label)}</div>
      <div class="line-op-grid">
        <div><label>אורך חצי סיבוב מתוכנן (דקות)</label><input data-line-op-planned type="number" min="1" step="1" value="${planned}"></div>
        <div><label>טווח שנחשב בזמן ± (דקות)</label><input data-line-op-tolerance type="number" min="0" step="1" value="${tolerance}"></div>
      </div>
      <div class="line-points-head">
        <div><strong>נקודות קצה / תחילת סיבוב</strong><div class="note">הנהג יכול לבחור אחת מהן בתחילת סיבוב, או להשאיר ריק ולעדכן אחר כך.</div></div>
        <button type="button" class="secondary line-point-add" data-add-line-point>הוסף נקודה</button>
      </div>
      <div class="line-points-list" data-line-points-list>${points.map(linePointRow).join('')}</div>
      <div class="note" style="margin-top:8px">לדוגמה: ±1 אומר שסטייה של עד דקה מוקדם או מאוחר עדיין נחשבת בזמן.</div>
    </div>`;
  }).join('');
  host.querySelectorAll('[data-line-op-key]').forEach(bindLineOperationalCard);
}
function suggestedNextTripPoint(sh){
  const trips=normalizedTrips(sh).slice().sort((a,b)=>timelineSortMinute(a.plannedStart||a.startTime,sh.start)-timelineSortMinute(b.plannedStart||b.startTime,sh.start));
  const last=trips[trips.length-1];
  if(last && String(last.endPoint||'').trim()) return String(last.endPoint).trim();
  const points=linePoints(shiftLine(sh)); if(points.length<2) return '';
  const withStart=trips.filter(t=>String(t.startPoint||'').trim());
  if(!withStart.length) return '';
  const current=String(withStart[withStart.length-1].startPoint||'').trim();
  const i=points.indexOf(current); if(i<0) return '';
  return points[(i+1)%points.length]||'';
}
function availableTripPointsForShift(sh){
  const seen=new Set();
  const list=[];
  const add=v=>{
    const s=String(v||'').trim();
    if(!s || seen.has(s)) return;
    seen.add(s);
    list.push(s);
  };
  linePoints(shiftLine(sh)).forEach(add);
  normalizedTrips(sh).forEach(t=>{ add(t?.startPoint); add(t?.endPoint); });
  try{
    const tables=getDdTablesForDate(sh?.date||'', shiftLine(sh)).tables;
    const lineObj=tables?.lines?.[shiftLine(sh)];
    const sched0=lineObj?.schedules?.['0']||{};
    Object.values(sched0).forEach(duty=>{
      (duty?.activities||[]).forEach(a=>{ add(a?.from); add(a?.to); });
    });
  }catch(e){}
  return list;
}
function populateTripPointSelect(selectId,customId,sh,selected='',suggest=false){
  const el=$(selectId); if(!el) return;
  const values=availableTripPointsForShift(sh);
  const chosen=String(selected||((suggest)?suggestedNextTripPoint(sh):'')).trim();
  if(chosen && !values.includes(chosen)) values.push(chosen);
  el.innerHTML=`<option value="">לא חובה — אפשר לבחור אחר כך</option>`+
    values.map(x=>`<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('')+
    `<option value="__custom__">אחר (הקלדה חופשית)</option>`;
  el.value=chosen||'';
  syncTripCustomPointUi(selectId,customId);
}
function populateTripStartPoints(sh,selected='',suggest=false){
  populateTripPointSelect('tripStartPoint','tripStartPointCustom',sh,selected,suggest);
}
function saveSettings(){
  const current=readStoredSettings();
  const next={...current,...getSettings(),homeLayout:normalizeHomeLayout(homeLayoutDraft.length?homeLayoutDraft:current.homeLayout),analyticsChartLayout:normalizeAnalyticsChartLayout(analyticsChartLayoutDraft.length?analyticsChartLayoutDraft:(current.analyticsChartLayout===undefined?defaultAnalyticsChartLayout():current.analyticsChartLayout))};
  localStorage.setItem(KEY_SETTINGS, JSON.stringify(next));
  window.SalaryNativeBridge?.syncAll();
}
function loadSettings(){
  const s=readStoredSettings();
  settingIds.forEach(id=>{
    if(s[id]!==undefined){
      const el=$(id);
      if(!el) return;
      if(el.type==='checkbox') el.checked=!!s[id]; else el.value=s[id];
    }
  });
  homeLayoutDraft=normalizeHomeLayout(s.homeLayout);
  analyticsChartLayoutDraft=s.analyticsChartLayout===undefined?defaultAnalyticsChartLayout():normalizeAnalyticsChartLayout(s.analyticsChartLayout);
  applyHomeLayout(homeLayoutDraft);
  applyAnalyticsChartLayout(analyticsChartLayoutDraft);
  renderHomeLayoutEditor();
  renderAnalyticsChartLayoutEditor();
  renderReportTypesSettings();
  renderLineOperationalSettings();
}

const DEFAULT_NOTIFICATION_PREFERENCES={
  shift:{enabled:false,leadMinutes:60},
  monthly:{enabled:false,day:1,time:'14:00'},
  weekly:{enabled:false,day:0,time:'18:00'}
};

function getNotificationPreferences(){
  const s=readStoredSettings();
  const raw=s.notificationPreferences||{};
  return {
    shift:{
      enabled:!!raw.shift?.enabled,
      leadMinutes:Number(raw.shift?.leadMinutes||DEFAULT_NOTIFICATION_PREFERENCES.shift.leadMinutes)
    },
    monthly:{
      enabled:!!raw.monthly?.enabled,
      day:Math.min(28,Math.max(1,Number(raw.monthly?.day||DEFAULT_NOTIFICATION_PREFERENCES.monthly.day))),
      time:raw.monthly?.time||DEFAULT_NOTIFICATION_PREFERENCES.monthly.time
    },
    weekly:{
      enabled:!!raw.weekly?.enabled,
      day:Math.min(6,Math.max(0,Number(raw.weekly?.day??DEFAULT_NOTIFICATION_PREFERENCES.weekly.day))),
      time:raw.weekly?.time||DEFAULT_NOTIFICATION_PREFERENCES.weekly.time
    }
  };
}

function loadNotificationPreferences(){
  const p=getNotificationPreferences();
  if($('notifyShiftEnabled')) $('notifyShiftEnabled').checked=p.shift.enabled;
  if($('notifyShiftLead')) $('notifyShiftLead').value=String(p.shift.leadMinutes);
  if($('notifyMonthlyEnabled')) $('notifyMonthlyEnabled').checked=p.monthly.enabled;
  if($('notifyMonthlyDay')) $('notifyMonthlyDay').value=String(p.monthly.day);
  if($('notifyMonthlyTime')) $('notifyMonthlyTime').value=p.monthly.time;
  if($('notifyWeeklyEnabled')) $('notifyWeeklyEnabled').checked=p.weekly.enabled;
  if($('notifyWeeklyDay')) $('notifyWeeklyDay').value=String(p.weekly.day);
  if($('notifyWeeklyTime')) $('notifyWeeklyTime').value=p.weekly.time;
}

function saveNotificationPreferences(){
  const current=readStoredSettings();
  const next={
    ...current,
    notificationPreferences:{
      shift:{
        enabled:!!$('notifyShiftEnabled')?.checked,
        leadMinutes:Number($('notifyShiftLead')?.value||60)
      },
      monthly:{
        enabled:!!$('notifyMonthlyEnabled')?.checked,
        day:Math.min(28,Math.max(1,Number($('notifyMonthlyDay')?.value||1))),
        time:$('notifyMonthlyTime')?.value||'14:00'
      },
      weekly:{
        enabled:!!$('notifyWeeklyEnabled')?.checked,
        day:Math.min(6,Math.max(0,Number($('notifyWeeklyDay')?.value||0))),
        time:$('notifyWeeklyTime')?.value||'18:00'
      }
    }
  };
  localStorage.setItem(KEY_SETTINGS,JSON.stringify(next));
  loadNotificationPreferences();
}

function activateTabById(tabId){
  const btn=document.querySelector(`.tab[data-tab="${tabId}"]`);
  if(btn) btn.click();
}

function openDeepLinkFromUrl(){
  try{
    const u=new URL(location.href);
    const view=u.searchParams.get('view');
    const action=u.searchParams.get('action');
    const sharedRoster=u.searchParams.get('sharedRoster');
    if(!view && !action && !sharedRoster) return;

    if(sharedRoster==='1'){
      showAppTab('shifts',{historyMode:'replace'});
      setTimeout(()=>{
        if(typeof window.handleSharedRosterFromCache==='function'){
          window.handleSharedRosterFromCache();
        }
      },60);
    }else if(action==='addShift'){
      showAppTab('shifts',{historyMode:'replace'});
      setTimeout(()=>{
        if(typeof resetShiftModalForm==='function') resetShiftModalForm(localDateIso());
        openShiftModal(false);
      },40);
    }else if(action==='rosterImport'){
      showAppTab('shifts',{historyMode:'replace'});
      setTimeout(()=>{
        if(typeof window.openRosterImportModal==='function') window.openRosterImportModal();
      },40);
    }else if(action==='finishTrip'){
      const {shiftId:sid,tripId:tid}=window.currentShiftRef(u.searchParams.get('shiftId')||'',u.searchParams.get('tripId')||'');
      showAppTab('todayDashboard',{historyMode:'replace'});
      if(sid && tid) setTimeout(()=>finishActiveTripNow(sid,tid),40);
    }else if(action==='startTrip'){
      const {shiftId:sid,tripId:tid}=window.currentShiftRef(u.searchParams.get('shiftId')||'',u.searchParams.get('tripId')||'');
      showAppTab('todayDashboard',{historyMode:'replace'});
      if(sid && tid) setTimeout(()=>startPlannedTripNow(sid,tid),40);
    }else if(action==='editTrip'){
      const {shiftId:sid,tripId:tid}=window.currentShiftRef(u.searchParams.get('shiftId')||'',u.searchParams.get('tripId')||'');
      showAppTab('todayDashboard',{historyMode:'replace'});
      if(sid && tid) setTimeout(()=>openTripModal(sid,tid),40);
    }else if(view==='summary'){
      const month=u.searchParams.get('month');
      if(month && /^\d{4}-\d{2}$/.test(month) && typeof setActiveAppMonth==='function'){
        setActiveAppMonth(month);
      }
      showAppTab('summary',{historyMode:'replace'});
    }else if(view==='shift'){
      const id=currentShiftId(u.searchParams.get('id'));
      const sh=id ? shifts.find(x=>x.id===id) : null;
      if(sh){
        openShiftDetails(id,{historyMode:'replace'});
      }else{
        showAppTab('shifts',{historyMode:'replace'});
      }
    }

    // Keep clean URL without query params while preserving current hash & history state.
    u.search='';
    history.replaceState(history.state||{},'',u.pathname+u.hash);
  }catch(e){
    console.warn('Deep link handling failed',e);
  }
}


function toMin(t){ const [h,m]=t.split(':').map(Number); return h*60+m; }
function fmtMin(min){
  min=Math.max(0,Math.round(min)); const h=Math.floor(min/60), m=min%60;
  return `${h}:${String(m).padStart(2,'0')}`;
}
function currency(n){ return new Intl.NumberFormat('he-IL',{style:'currency',currency:'ILS',maximumFractionDigits:0}).format(n||0); }
function overlap(a1,a2,b1,b2){ return Math.max(0,Math.min(a2,b2)-Math.max(a1,b1)); }


function splitShiftInfo(sh){
  if(sh?.dayType!=='split') return {isSplit:false,returned:false,provisional:false,didNotReturn:false,gapMinutes:null,gapOk:true,workedMinutes:null,paidMinutes:null};

  const start1=sh.start||'', end1=sh.splitEnd1||sh.end||'', start2=sh.splitStart2||'', end2=sh.splitEnd2||'';
  const didNotReturn=!!sh.splitDidNotReturn;
  const hasSecond=!!(start2&&end2);

  // Planned split imported from DD but real split times are not known yet:
  // calculate provisionally from the DD start/end, without the +1 split hour.
  const provisional=!didNotReturn && !hasSecond && !sh.splitEnd1;
  if(provisional){
    const ddMinutes=durationBetweenHm(sh.start,sh.end);
    return {
      isSplit:true,returned:false,provisional:true,didNotReturn:false,
      gapMinutes:null,gapOk:true,start1:sh.start,end1:sh.end,start2:'',end2:'',
      seg1:ddMinutes,seg2:0,workedMinutes:ddMinutes,splitBonusMinutes:0,paidMinutes:ddMinutes
    };
  }

  const seg1=durationBetweenHm(start1,end1);
  const returned=hasSecond && !didNotReturn;
  const seg2=returned?durationBetweenHm(start2,end2):0;
  let gapMinutes=null;
  if(returned){
    let e1=toMin(end1), s2=toMin(start2);
    if(s2<e1) s2+=1440;
    gapMinutes=Math.max(0,s2-e1);
  }
  const workedMinutes=Math.max(0,seg1+seg2);
  const splitBonusMinutes=returned?60:0;
  return {
    isSplit:true,returned,provisional:false,didNotReturn,gapMinutes,gapOk:!returned||gapMinutes>=180,
    start1,end1,start2,end2,seg1,seg2,workedMinutes,
    splitBonusMinutes,paidMinutes:workedMinutes+splitBonusMinutes
  };
}
function splitGapText(info){
  if(!info?.returned) return 'חלק שני לא הוזן — אין תוספת שעת פיצול.';
  if(info.gapMinutes<180) return `⚠ הפיצול הוא ${fmtMin(info.gapMinutes)} בלבד — פחות מ־3 שעות. כדאי לדבר עם הסדרן ולסדר את זה.`;
  return `הפסקת פיצול: ${fmtMin(info.gapMinutes)} ✓`;
}
function isLeaveShift(sh){
  return sh?.dayType==='sick' || sh?.dayType==='vacation';
}
function leaveTypeLabel(type){
  if(type==='sick') return 'יום מחלה';
  if(type==='vacation') return 'יום חופש';
  return '';
}
function addDaysIso(dateStr, delta){
  const parts=String(dateStr||'').split('-').map(Number);
  if(parts.length!==3 || parts.some(Number.isNaN)) return '';
  const d=new Date(parts[0], parts[1]-1, parts[2] + Number(delta||0), 12, 0, 0, 0);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function consecutivePriorSickDays(dateStr, excludeId=null){
  if(!dateStr) return 0;
  const sickDates=new Set(
    shifts
      .filter(sh=>sh && sh.id!==excludeId && sh.dayType==='sick' && sh.date)
      .map(sh=>sh.date)
  );
  let count=0;
  let cursor=addDaysIso(dateStr,-1);
  while(cursor && sickDates.has(cursor) && count<60){
    count++;
    cursor=addDaysIso(cursor,-1);
  }
  return count;
}
function defaultSickPctForDayIndex(dayNumber){
  if(dayNumber<=1) return 0;
  if(dayNumber<=3) return 50;
  return 100;
}
let leavePctManuallyEdited=false;

function buildLeaveDayPlan(dayType, startDate, daysCount, rawPct, manualOverride, excludeId=null){
  const s=getSettings();
  const regHours=Math.max(0, Number(s.regularDailyHours||8.4));
  const base=Math.max(0, Number(s.baseRate||0));
  const count=Math.max(1, Math.min(30, Math.round(Number(daysCount||1))));
  const priorSick=dayType==='sick' ? consecutivePriorSickDays(startDate, excludeId) : 0;
  const parsedPct=rawPct!=='' && rawPct!==null && rawPct!==undefined && !Number.isNaN(Number(rawPct))
    ? Math.max(0, Number(rawPct))
    : null;
  const items=[];
  for(let i=0;i<count;i++){
    const date=addDaysIso(startDate,i);
    let pct;
    if(dayType==='sick'){
      if(manualOverride && parsedPct!==null) pct=parsedPct;
      else pct=defaultSickPctForDayIndex(priorSick + i + 1);
    }else{
      pct=parsedPct!==null ? parsedPct : 100;
    }
    const pay=regHours * base * (pct / 100);
    const paidMinutes=Math.round(regHours * 60 * (pct / 100));
    items.push({date, dayNumber: priorSick + i + 1, pct, pay, paidMinutes, regHours});
  }
  return items;
}

function updateLeaveShiftUi(){
  const dayType=$('dayType')?.value||'auto';
  const isLeave=dayType==='sick' || dayType==='vacation';
  const leaveBox=$('leaveShiftFields');
  leaveBox?.classList.toggle('hidden',!isLeave);
  if(leaveBox) leaveBox.setAttribute('aria-hidden',isLeave?'false':'true');

  ['shiftStartWrap','shiftEndWrap','shiftLineWrap','shiftDdWrap','shiftSpecialExtrasWrap'].forEach(id=>{
    const el=$(id);
    if(el) el.classList.toggle('hidden',isLeave);
  });

  const isEditing=!!editingShiftId;
  const daysWrap=$('leaveDaysCountWrap');
  if(daysWrap) daysWrap.classList.toggle('hidden',isEditing);

  if($('dateLabel')){
    $('dateLabel').textContent=(isLeave && !isEditing && Number($('leaveDaysCount')?.value||1)>1)
      ? 'תאריך התחלה'
      : 'תאריך';
  }

  if(!isLeave) return;

  const isSick=dayType==='sick';
  if($('leaveShiftTitle')){
    $('leaveShiftTitle').textContent=isSick ? 'פרטי יום מחלה' : 'פרטי יום חופש';
  }
  const autoLawBtn=$('leaveAutoLawBtn');
  if(autoLawBtn) autoLawBtn.classList.toggle('hidden',!isSick || isEditing);

  const pctInput=$('leavePayPct');
  const pctLabel=$('leavePayPctLabel');
  if(pctLabel){
    pctLabel.textContent='אחוז תשלום %';
  }
  if(pctInput && !leavePctManuallyEdited){
    if(isSick && !isEditing){
      pctInput.value='';
      pctInput.placeholder='לפי חוק';
    }else if(isSick && isEditing){
      const dStr=$('date')?.value||localDateIso();
      const defPct=defaultSickPctForDayIndex(consecutivePriorSickDays(dStr, editingShiftId)+1);
      if(pctInput.value==='') pctInput.value=String(defPct);
      pctInput.placeholder=String(defPct);
    }else{
      pctInput.value='100';
      pctInput.placeholder='100';
    }
  }

  document.querySelectorAll('.leave-pct-chip').forEach(btn=>{
    const val=btn.dataset.leavePct;
    const active=(val==='auto' && isSick && !isEditing && !leavePctManuallyEdited)
      || (val!=='auto' && pctInput && pctInput.value!=='' && Number(pctInput.value)===Number(val) && (leavePctManuallyEdited || !isSick || isEditing));
    btn.classList.toggle('active',!!active);
  });

  const preview=$('leavePreviewBox');
  if(!preview) return;
  const startDate=$('date')?.value||localDateIso();
  const daysCount=isEditing ? 1 : Math.max(1, Math.min(30, Math.round(Number($('leaveDaysCount')?.value||1))));
  const rawPct=pctInput?.value ?? '';
  const plan=buildLeaveDayPlan(dayType, startDate, daysCount, rawPct, leavePctManuallyEdited || isEditing, editingShiftId);
  const s=getSettings();
  const regHours=Number(s.regularDailyHours||8.4);
  const base=Number(s.baseRate||0);
  const fullDayPay=regHours*base;
  const totalPay=plan.reduce((acc,x)=>acc+x.pay,0);

  const rowsHtml=plan.slice(0,10).map((item,idx)=>{
    const dayTag=isSick ? `יום מחלה ${item.dayNumber}` : (plan.length>1 ? `יום חופש ${idx+1}` : 'יום חופש');
    return `<div class="leave-preview-row">
      <span>${escapeHtml(item.date?`${item.date.slice(8,10)}/${item.date.slice(5,7)} (${dayNameHe(item.date)})`:'—')} · ${dayTag}</span>
      <strong>${item.pct}% · ${currency(item.pay)}</strong>
    </div>`;
  }).join('');
  const extraCountHtml=plan.length>10
    ? `<div class="leave-preview-row"><span>ועוד ${plan.length-10} ימים נוספים...</span><strong>—</strong></div>`
    : '';

  preview.innerHTML=`
    <div class="leave-preview-row" style="margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid rgba(103,80,164,.14)">
      <span>בסיס מההגדרות: ${regHours} שע׳ × ${currency(base)}</span>
      <strong>יום מלא ${currency(fullDayPay)}</strong>
    </div>
    ${rowsHtml}${extraCountHtml}
    <div class="leave-preview-total">
      <span>סה״כ ${plan.length} ${plan.length===1?'יום':'ימים'} (ללא נסיעות ואש״ל)</span>
      <strong>${currency(totalPay)}</strong>
    </div>`;
}

function updateSplitShiftUi(){
  updateLeaveShiftUi();
  const dayType=$('dayType')?.value||'auto';
  const isLeave=dayType==='sick' || dayType==='vacation';
  const isSplit=dayType==='split';
  const splitBox=$('splitShiftFields');
  splitBox?.classList.toggle('hidden',!isSplit || isLeave);
  if(splitBox) splitBox.setAttribute('aria-hidden',isSplit && !isLeave?'false':'true');
  if($('startLabel')) $('startLabel').textContent=isSplit?'כניסה 1 / תחילת DD':'שעת התחלה';
  if($('endLabel')) $('endLabel').textContent=isSplit?'יציאה 1 / סוף DD זמני':'שעת סיום';

  const info=$('splitGapInfo');
  if(!info) return;
  if(!isSplit){
    info.className='split-gap-info';
    info.textContent='';
    if($('splitStart2')) $('splitStart2').value='';
    if($('splitEnd2')) $('splitEnd2').value='';
    if($('splitDidNotReturn')) $('splitDidNotReturn').checked=false;
    return;
  }

  const didNotReturn=!!$('splitDidNotReturn')?.checked;
  const end1=$('end')?.value||'', start2=$('splitStart2')?.value||'', end2=$('splitEnd2')?.value||'';

  if(didNotReturn){
    info.className='split-gap-info ok';
    info.textContent='סומן שלא חזרת לחלק השני — יחושב רק החלק הראשון וללא תוספת שעת פיצול.';
    return;
  }
  if(!start2 && !end2){
    info.className='split-gap-info';
    info.textContent='שעות הפיצול עדיין לא עודכנו — החישוב יכול להישאר זמני לפי שעות ה־DD.';
    return;
  }
  if(!start2 || !end2){
    info.className='split-gap-info warn';
    info.textContent='הוזן רק חלק מהחלק השני. אפשר לשמור ולעדכן בהמשך.';
    return;
  }
  if(!end1){
    info.className='split-gap-info';
    info.textContent='';
    return;
  }
  let e1=toMin(end1), s2=toMin(start2);
  if(s2<e1) s2+=1440;
  const gap=s2-e1;
  info.className=`split-gap-info ${gap<180?'warn':'ok'}`;
  info.textContent=gap<180
    ? `⚠ הפיצול הוא ${fmtMin(gap)} בלבד — פחות מ־3 שעות. דבר עם הסדרן כדי לסדר את זה.`
    : `הפסקת פיצול: ${fmtMin(gap)} ✓`;
}
function determineDayType(dateStr, forced){
  if(forced && forced!=='auto') return forced;
  const d=new Date(dateStr+'T12:00:00');
  const wd=d.getDay();
  if(wd===5) return 'friday';
  if(wd===6) return 'saturday';
  return 'regular';
}
function dayMultiplier(type,s){
  if(type==='holiday') return Number(s.holidayPct)/100;
  return 1;
}
function calcShift(sh){
  const s=getSettings();

  if(isLeaveShift(sh)){
    const base=Number(s.baseRate||0);
    const regHours=Math.max(0, Number(s.regularDailyHours||8.4));
    const defaultPct=sh.dayType==='vacation' ? 100 : 0;
    const rawPct=sh.leavePayPct;
    const leavePayPct=(rawPct!==undefined && rawPct!==null && rawPct!=='' && !Number.isNaN(Number(rawPct)))
      ? Math.max(0, Number(rawPct))
      : defaultPct;
    const paidMinutes=Math.round(regHours * 60 * (leavePayPct / 100));
    const regPay=regHours * base * (leavePayPct / 100);
    const bonus=Number(sh.bonus||0);
    const pay=regPay + bonus;
    return {
      grossMinutes:paidMinutes,workedMinutes:paidMinutes,splitBonusMinutes:0,splitReturned:false,
      splitGapMinutes:null,splitGapOk:true,isSplit:false,splitProvisional:false,provisional:false,didNotReturn:false,
      isLeave:true,leavePayPct,
      regMin:paidMinutes,ot1Min:0,ot2Min:0,nightMin:0,type:sh.dayType,
      regPay,ot1Pay:0,ot2Pay:0,nightExtra:0,travel:0,perDiem:0,bonus,
      extraLoopPay:0,nightLinePay:0,specialPay:0,pay
    };
  }

  if(!sh.extraLoopType){
    if(sh.extraLoop) sh.extraLoopType='full';
    else sh.extraLoopType='none';
  }
  if(!sh.nightLineType){
    if(sh.nightLine2) sh.nightLineType='to2';
    else if(sh.nightLine3) sh.nightLineType='to3';
    else sh.nightLineType='none';
  }

  const split=splitShiftInfo(sh);
  let start=toMin(sh.start), end=toMin(sh.end);
  if(end<=start) end+=1440;
  const breakMin=Number(sh.breakMin||0);

  let workedMinutes=0;
  let splitBonusMinutes=0;
  let grossMinutes=0;
  if(split.isSplit){
    workedMinutes=Math.max(0,split.workedMinutes-breakMin);
    splitBonusMinutes=split.returned?60:0;
    grossMinutes=workedMinutes+splitBonusMinutes;
  }else{
    workedMinutes=Math.max(0,end-start-breakMin);
    grossMinutes=workedMinutes;
  }

  const base=Number(s.baseRate);
  // Split is a payroll pattern, but the underlying rate logic is a regular workday.
  const type=split.isSplit?'regular':determineDayType(sh.date, sh.dayType);

  const regCap=Number(s.regularDailyHours)*60;
  const ot1Cap=Number(s.ot125Hours)*60;
  let regMin=0, ot1Min=0, ot2Min=0;
  let regPay=0, ot1Pay=0, ot2Pay=0, nightExtra=0;

  let ns=toMin(s.nightStart), ne=toMin(s.nightEnd);
  const nightOverlapFor=(a,b)=>{
    let aa=toMin(a),bb=toMin(b);
    if(bb<=aa)bb+=1440;
    if(ns<ne) return overlap(aa,bb,ns,ne)+overlap(aa,bb,ns+1440,ne+1440);
    return overlap(aa,bb,ns,1440)+overlap(aa,bb,0,ne)+overlap(aa,bb,1440,ne+1440);
  };
  let nightMin=0;
  if(split.isSplit){
    nightMin=nightOverlapFor(split.start1,split.end1);
    if(split.returned) nightMin+=nightOverlapFor(split.start2,split.end2);
    nightMin=Math.min(nightMin,workedMinutes);
  }else{
    if(ns<ne){
      nightMin=overlap(start,end,ns,ne)+overlap(start,end,ns+1440,ne+1440);
    }else{
      nightMin=overlap(start,end,ns,1440)+overlap(start,end,0,ne)+overlap(start,end,1440,ne+1440);
    }
    nightMin=Math.min(nightMin,grossMinutes);
  }

  if(type==='saturday'){
    nightMin=0;
    regMin=grossMinutes;
    regPay=grossMinutes/60*base*2.25;
    ot1Min=0; ot2Min=0; nightExtra=0;
  }else if(type==='friday'){
    ot1Min=Math.min(grossMinutes,120);
    ot2Min=Math.max(0,grossMinutes-120);
    ot1Pay=ot1Min/60*base*1.25;
    ot2Pay=ot2Min/60*base*1.50;
    regMin=0;
    nightExtra=0;
  }else{
    // The split bonus hour is added to the payable-hour total, so it can fall
    // into regular, 125% or 150% exactly according to the daily thresholds.
    regMin=Math.min(grossMinutes,regCap);
    ot1Min=Math.min(Math.max(0,grossMinutes-regCap),ot1Cap);
    ot2Min=Math.max(0,grossMinutes-regCap-ot1Cap);
    const dm=dayMultiplier(type,s);
    regPay=regMin/60*base*dm;
    ot1Pay=ot1Min/60*base*Math.max(dm,1.25);
    ot2Pay=ot2Min/60*base*Math.max(dm,1.50);
    nightExtra=nightMin/60*base*(Number(s.nightPct)/100);
  }

  const travel=Number(s.travelPerDay||0);
  const perDiem=Number(s.perDiemPerDay||0);
  const bonus=Number(sh.bonus||0);

  let extraLoopPay = 0;
  if(sh.extraLoopType==='half') extraLoopPay = Number(s.halfLoopAmount||0);
  if(sh.extraLoopType==='full') extraLoopPay = Number(s.fullLoopAmount||0);

  let nightLinePay = 0;
  if(sh.nightLineType==='to2') nightLinePay = Number(s.nightLine2Amount||0);
  if(sh.nightLineType==='to3') nightLinePay = Number(s.nightLine3Amount||0);
  if(sh.nightLineType==='over3') nightLinePay = Number(s.nightLineOver3Amount||0);

  const specialPay = extraLoopPay + nightLinePay;
  const pay=regPay+ot1Pay+ot2Pay+nightExtra+travel+perDiem+bonus+specialPay;

  return {
    grossMinutes,workedMinutes,splitBonusMinutes,splitReturned:split.returned,
    splitGapMinutes:split.gapMinutes,splitGapOk:split.gapOk,isSplit:split.isSplit,splitProvisional:split.provisional,provisional:split.provisional,didNotReturn:split.didNotReturn,
    isLeave:false,leavePayPct:null,
    regMin,ot1Min,ot2Min,nightMin,type,
    regPay,ot1Pay,ot2Pay,nightExtra,travel,perDiem,bonus,
    extraLoopPay,nightLinePay,specialPay,pay
  };
}

function shiftAbsoluteRange(sh){
  if(!sh || isLeaveShift(sh) || !sh.date || !sh.start || !sh.end) return null;
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(sh.date||'').trim());
  if(!m) return null;
  const sMin=hmToMinutes(sh.start);
  const eMinRaw=hmToMinutes(sh.end);
  if(sMin===null || eMinRaw===null) return null;
  const dayStart=Math.floor(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]))/60000);
  let endClock=eMinRaw<=sMin ? eMinRaw+1440 : eMinRaw;
  if(sh.dayType==='split'){
    const e1Raw=hmToMinutes(sh.splitEnd1||sh.end);
    const e1=e1Raw!==null ? (e1Raw<=sMin ? e1Raw+1440 : e1Raw) : endClock;
    if(sh.splitDidNotReturn){
      endClock=e1;
    }else if(sh.splitStart2 && sh.splitEnd2){
      const s2Raw=hmToMinutes(sh.splitStart2);
      const e2Raw=hmToMinutes(sh.splitEnd2);
      if(s2Raw!==null && e2Raw!==null){
        const s2=s2Raw<sMin ? s2Raw+1440 : s2Raw;
        const e2=e2Raw<=s2 ? e2Raw+1440 : e2Raw;
        endClock=e2;
      }
    }
  }
  const startAbs=dayStart+sMin;
  const endAbs=dayStart+endClock;
  return {startAbs,endAbs,durationMin:Math.max(0,endAbs-startAbs)};
}

function nextDayRestInfo(sh, allList=shifts){
  if(!sh || isLeaveShift(sh) || !sh.date || !sh.start || !sh.end) return null;
  const curRange=shiftAbsoluteRange(sh);
  if(!curRange) return null;
  const nextDate=addDaysIso(sh.date,1);
  if(!nextDate) return null;
  const nextDayShifts=(Array.isArray(allList)?allList:[])
    .filter(x=>x && x.id!==sh.id && x.date===nextDate && !isLeaveShift(x))
    .map(x=>({sh:x,range:shiftAbsoluteRange(x)}))
    .filter(x=>x.range)
    .sort((a,b)=>a.range.startAbs-b.range.startAbs);
  if(!nextDayShifts.length) return null;
  const next=nextDayShifts[0];
  const restMin=next.range.startAbs-curRange.endAbs;
  let status='ok';
  if(restMin<480) status='warn';
  else if(restMin<540) status='tight';
  const extendMin=Math.max(0,restMin-480);
  const label=restMin<0 ? 'חפיפה למחר' : `מנוחה ${fmtMin(restMin)}`;
  const title=restMin<0
    ? `חפיפה עם המשמרת של מחר (${next.sh.start||''})`
    : `זמן מנוחה עד המשמרת של מחר (${next.sh.start||''}): ${fmtMin(restMin)}${extendMin>0?` · מרווח להארכה: ${fmtMin(extendMin)}`:' · אין מרווח להארכה'}`;
  return {restMin,status,extendMin,label,title,nextShift:next.sh,nextStartAbs:next.range.startAbs};
}

function validateShiftCompliance(sh, allList=shifts, {includeNext=false}={}){
  if(!sh || isLeaveShift(sh) || !sh.date || !sh.start || !sh.end) return [];
  const warnings=[];
  const isSplit=sh.dayType==='split';

  // Rule 1: Non-split shift max 12 hours (720 min)
  if(!isSplit){
    const c=calcShift(sh);
    const workedMin=Number(c.workedMinutes||0);
    if(workedMin>720){
      warnings.push({
        code:'over_12h',
        badge:`⚠ חריגה מ־12 שע׳ (${fmtMin(workedMin)})`,
        detail:`חריגה מ־12 שעות עבודה — משך המשמרת ${fmtMin(workedMin)}`
      });
    }
  }

  // Rule 2: At least 8 hours (480 min) rest between consecutive work shifts
  const curRange=shiftAbsoluteRange(sh);
  if(curRange){
    const curId=sh.id || '__draft__';
    const ordered=(Array.isArray(allList)?allList:[])
      .filter(x=>x && x.id!==curId && !isLeaveShift(x))
      .map(x=>({id:x.id,sh:x,range:shiftAbsoluteRange(x)}))
      .filter(x=>x.range);
    ordered.push({id:curId,sh,range:curRange});
    ordered.sort((a,b)=>a.range.startAbs-b.range.startAbs || a.range.endAbs-b.range.endAbs || String(a.id||'').localeCompare(String(b.id||'')));
    const idx=ordered.findIndex(x=>x.id===curId);
    if(idx>0){
      const prev=ordered[idx-1];
      const restMin=curRange.startAbs-prev.range.endAbs;
      if(restMin<0){
        warnings.push({
          code:'rest_under_8h',
          badge:'⚠ חפיפה למשמרת קודמת',
          detail:`חפיפה בזמנים עם המשמרת הקודמת (${formatDateHe(prev.sh.date)} · ${prev.sh.start||''}–${prev.sh.end||''})`
        });
      }else if(restMin<480){
        warnings.push({
          code:'rest_under_8h',
          badge:`⚠ פחות מ־8 שע׳ מנוחה (${fmtMin(restMin)})`,
          detail:`אין 8 שעות מנוחה מהמשמרת הקודמת (${formatDateHe(prev.sh.date)}) — מנוחה של ${fmtMin(restMin)} בלבד`
        });
      }
    }
    if(includeNext && idx>=0 && idx<ordered.length-1){
      const next=ordered[idx+1];
      const nextRest=next.range.startAbs-curRange.endAbs;
      if(nextRest<0){
        warnings.push({
          code:'next_rest_under_8h',
          badge:'⚠ חפיפה למשמרת הבאה',
          detail:`חפיפה בזמנים עם המשמרת הבאה (${formatDateHe(next.sh.date)} · ${next.sh.start||''}–${next.sh.end||''})`
        });
      }else if(nextRest<480){
        warnings.push({
          code:'next_rest_under_8h',
          badge:`⚠ פחות מ־8 שע׳ לפני המשמרת הבאה (${fmtMin(nextRest)})`,
          detail:`פחות מ־8 שעות מנוחה עד המשמרת הבאה (${formatDateHe(next.sh.date)}) — ${fmtMin(nextRest)} בלבד`
        });
      }
    }
  }

  // Rule 3: Split shift gap at least 3 hours (180 min) between Part 1 end and Part 2 start
  if(isSplit){
    const sp=splitShiftInfo(sh);
    if(sp.returned && sp.gapMinutes!==null && !sp.gapOk){
      warnings.push({
        code:'split_under_3h',
        badge:`⚠ פיצול מתחת ל־3 שע׳ (${fmtMin(sp.gapMinutes)})`,
        detail:`הפסקת הפיצול בין יציאה 1 לכניסה 2 קצרה מ־3 שעות (${fmtMin(sp.gapMinutes)} בלבד)`
      });
    }
  }

  // Rule 4: Consecutive work days (>6 consecutive days without a weekly rest day)
  const curId=sh.id || '__draft__';
  const workDates=new Set();
  (Array.isArray(allList)?allList:[]).forEach(x=>{
    if(x && x.id!==curId && x.date && !isLeaveShift(x)) workDates.add(x.date);
  });
  workDates.add(sh.date);
  let streak=1;
  let probe=addDaysIso(sh.date,-1);
  while(probe && workDates.has(probe) && streak<31){
    streak++;
    probe=addDaysIso(probe,-1);
  }
  if(streak>6){
    warnings.push({
      code:'consecutive_days',
      badge:`⚠ רצף ${streak} ימי עבודה`,
      detail:`עבודה ב־${streak} ימים רצופים ללא יום מנוחה שבועי (מעל 6 ימים)`
    });
  }

  // Rule 5: Weekly hours (>58h) & weekly overtime (>16h) in Sun–Sat work week
  if(typeof weekStartSundayIso==='function'){
    const weekStart=weekStartSundayIso(sh.date);
    const weekEnd=addDaysIso(weekStart,6);
    if(weekStart && weekEnd){
      const weekShifts=(Array.isArray(allList)?allList:[])
        .filter(x=>x && x.id!==curId && x.date && x.date>=weekStart && x.date<=weekEnd && !isLeaveShift(x));
      weekShifts.push(sh);
      let weekWorkedMin=0, weekOtMin=0;
      weekShifts.forEach(ws=>{
        const wc=calcShift(ws);
        weekWorkedMin+=Number(wc.workedMinutes||0);
        weekOtMin+=Number(wc.ot1Min||0)+Number(wc.ot2Min||0);
      });
      if(weekWorkedMin>3480){
        warnings.push({
          code:'weekly_over_58h',
          badge:`⚠ שבוע ${fmtMin(weekWorkedMin)} (>58 שע׳)`,
          detail:`סה״כ שעות עבודה בשבוע (${formatDateHe(weekStart)}–${formatDateHe(weekEnd)}): ${fmtMin(weekWorkedMin)} — מעל תקרת 58 שעות`
        });
      }
      if(weekOtMin>960){
        warnings.push({
          code:'weekly_ot_over_16h',
          badge:`⚠ נוספות שבועיות ${fmtMin(weekOtMin)} (>16 שע׳)`,
          detail:`שעות נוספות בשבוע (${formatDateHe(weekStart)}–${formatDateHe(weekEnd)}): ${fmtMin(weekOtMin)} — מעל מכסת 16 שעות נוספות`
        });
      }
    }
  }

  // Rule 6: Regulation 168 — continuous driving >4h (240m) without >=30m break (from documented/planned trips)
  const rawTrips=normalizedTrips(sh);
  if(rawTrips.length){
    const segs=[];
    rawTrips.forEach(t=>{
      const sHm=t.startTime || t.plannedStart;
      const eHm=t.endTime || t.plannedEnd;
      if(!sHm || !eHm) return;
      const sRel=timelineSortMinute(sHm,sh.start);
      let eRel=timelineSortMinute(eHm,sh.start);
      if(eRel<sRel) eRel+=1440;
      const dur=eRel-sRel;
      if(dur>0 && dur<900) segs.push({s:sRel,e:eRel,dur});
    });
    segs.sort((a,b)=>a.s-b.s || a.e-b.e);
    let curDrive=0, maxDrive=0, prevEnd=null;
    segs.forEach(seg=>{
      if(prevEnd!==null && (seg.s - prevEnd) >= 30){
        curDrive=0;
      }
      curDrive+=seg.dur;
      if(curDrive>maxDrive) maxDrive=curDrive;
      prevEnd=Math.max(prevEnd===null?seg.e:prevEnd, seg.e);
    });
    if(maxDrive>240){
      warnings.push({
        code:'continuous_driving_4h',
        badge:`⚠ נהיגה רצופה ${fmtMin(maxDrive)} (>4 שע׳)`,
        detail:`תקנה 168: ${fmtMin(maxDrive)} נהיגה רצופה ללא הפסקה של 30 דק׳ לפחות`
      });
    }
  }

  return warnings;
}

/* ---------------- חשד לכפילות: אזהרה בלבד. לא מוחק, לא מאחד ולא משנה סכומים ---------------- */
// קטעי העבודה בפועל. במשמרת פיצול ההפסקה בין החלקים אינה חפיפה.
function shiftWorkParts(sh){
  const range=shiftAbsoluteRange(sh);
  if(!range) return [];
  const {startAbs,endAbs}=range;
  const e1=hmToMinutes(sh.splitEnd1), s2=hmToMinutes(sh.splitStart2), e2=hmToMinutes(sh.splitEnd2);
  if(sh.dayType!=='split' || sh.splitDidNotReturn || e1===null || s2===null || e2===null) return [[startAbs,endAbs]];
  const span=(from,to)=>((to-from+1440)%1440)||1440;
  return [[startAbs,startAbs+span(hmToMinutes(sh.start),e1)],[endAbs-span(s2,e2),endAbs]];
}
// קבוצות של משמרות עבודה ששעותיהן חופפות, או של רישומי מחלה/חופשה באותו תאריך
function suspectedDuplicateGroups(){
  const groups=[], leaves=new Map(), parts=[], groupOf=new Map();
  shifts.forEach(sh=>{
    if(!sh || !sh.date) return;
    if(isLeaveShift(sh)) leaves.set(sh.date,[...(leaves.get(sh.date)||[]),sh]);
    else shiftWorkParts(sh).forEach(([from,to])=>parts.push({sh,from,to}));
  });
  parts.sort((a,b)=>a.from-b.from || a.to-b.to);
  let longest=null; // הקטע שמסתיים הכי מאוחר עד כה: כל מי שמתחיל לפני סופו חופף לו
  parts.forEach(p=>{
    if(longest && p.from<longest.to && p.sh!==longest.sh){
      const a=groupOf.get(longest.sh)||new Set([longest.sh]), b=groupOf.get(p.sh)||new Set([p.sh]);
      b.forEach(x=>a.add(x));
      a.forEach(x=>groupOf.set(x,a));
    }
    if(!longest || p.to>longest.to) longest=p;
  });
  new Set(groupOf.values()).forEach(g=>groups.push([...g]));
  leaves.forEach(g=>{ if(g.length>1) groups.push(g); });
  return groups.sort((a,b)=>String(a[0].date).localeCompare(String(b[0].date)));
}
const suspectedDuplicates=()=>new Set(suspectedDuplicateGroups().flat());

// כמה ברוטו יירד אם רק אחת מהקבוצה נכונה. null כשהתשובה תלויה באיזו מהן נכונה, או כשחלק מהקבוצה מחוץ לרשימה.
function duplicateExcess(group,list){
  const same=sh=>JSON.stringify([sh.date,sh.dayType||'auto',shiftWorkParts(sh),Math.round(calcShift(sh).pay*100)]);
  if(!group.every(sh=>list.includes(sh) && same(sh)===same(group[0]))) return null;
  const extra=new Set(group.slice(1));
  const diff=dashboardTotalsForList(list).gross-dashboardTotalsForList(list.filter(sh=>!extra.has(sh))).gross;
  return Number.isFinite(diff) && diff>=0.5 ? diff : null;
}
// min=2 לרשימה חלקית (בחירה, חיפוש): כשרק אחת מהקבוצה ברשימה, הסכום שלה אינו כפול
const duplicateGroupsIn=(list,min=1)=>{ const inList=new Set(list); return suspectedDuplicateGroups().filter(g=>g.filter(sh=>inList.has(sh)).length>=min); };
const hasSuspectedDuplicates=(list,min)=>duplicateGroupsIn(list,min).length>0;

const PAY_CHECK_HTML='<span class="pill pill-warning pay-check">⚠ לבדיקה</span>';
const payCheckHtml=(list,min)=>hasSuspectedDuplicates(list,min)?PAY_CHECK_HTML:'';
function setPayCheck(key,list){
  const on=hasSuspectedDuplicates(list);
  document.querySelectorAll(`[data-pay-check="${key}"]`).forEach(el=>el.classList.toggle('hidden',!on));
}
function duplicateWarningLines(list,min){
  return duplicateGroupsIn(list,min).map(g=>{
    const dates=[...new Set(g.map(sh=>sh.date))].sort().map(d=>formatDateHe(d).slice(0,5));
    const two=g.length===2, leave=isLeaveShift(g[0]), excess=duplicateExcess(g,list);
    const what=leave ? `${two?'שני':g.length} רישומי מחלה או חופשה` : `${two?'שתי':g.length} משמרות עם שעות חופפות`;
    const counted=leave ? (two?'ושניהם נספרים':'וכולם נספרים') : (two?'ושתיהן נספרות':'וכולן נספרות');
    const duplicate=leave ? (two?'אם אחד מהם כפול':'אם רק אחד מהם נכון') : (two?'אם אחת מהן כפולה':'אם רק אחת מהן נכונה');
    return `ב-${dates.join(' וב-')} יש ${what}, ${counted} בשכר.${excess===null?'':` ${duplicate}, הברוטו גבוה ב-${currency(excess)}.`}`;
  });
}
function renderDuplicateBanner(id,list){
  const el=$(id);
  if(!el) return;
  const lines=duplicateWarningLines(list), shown=lines.slice(0,5);
  el.classList.toggle('hidden',!lines.length);
  el.innerHTML=lines.length ? `<strong>⚠ ייתכן שסכום השכר שגוי</strong>${shown.map(x=>`<div class="shift-warning-item">${escapeHtml(x)}</div>`).join('')}${lines.length>shown.length?`<div class="shift-warning-item">ועוד ${lines.length-shown.length} מקרים.</div>`:''}<button type="button" class="secondary" onclick="reviewSuspectedShifts()">בדוק את המשמרות</button>` : '';
}
function duplicatePdfNote(list,min){
  const lines=duplicateWarningLines(list,min);
  return lines.length ? `<div style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;padding:8px;margin-bottom:12px"><b>⚠ ייתכן שסכום השכר שגוי</b>${lines.map(x=>`<div>${escapeHtml(x)}</div>`).join('')}</div>` : '';
}
window.reviewSuspectedShifts=()=>{
  if($('shiftDdSearch')) $('shiftDdSearch').value='';
  if($('shiftSearchAllMonths')) $('shiftSearchAllMonths').checked=false;
  $('shiftSpecialFilter').value='suspectDup';
  showAppTab('shifts');
  renderShifts();
};
// אזהרות לתצוגה. החשד לכפילות מחליף את תג החפיפה, שאומר אותו דבר בלי להזכיר את השכר.
function shiftDisplayWarnings(sh,suspects=suspectedDuplicates()){
  const warnings=validateShiftCompliance(sh);
  if(!suspects.has(sh)) return warnings;
  const others=suspectedDuplicateGroups().find(g=>g.includes(sh)).filter(x=>x!==sh)
    .map(x=>`${formatDateHe(x.date)}${isLeaveShift(x)?` · ${leaveTypeLabel(x.dayType)}`:` · ${x.start||''}–${x.end||''}`}`).join(', ');
  return [{
    code:'suspect_dup',
    badge:'⚠ חשד לכפילות · נספרת בשכר',
    detail:`חשד לכפילות עם ${others}. כל הרישומים נספרים בשכר עד שתמחק או תתקן אחד מהם.`
  },...warnings.filter(w=>!(w.code==='rest_under_8h' && w.badge.includes('חפיפה')))];
}

function updateShiftValidationBanner(){
  const banner=$('shiftValidationBanner');
  if(!banner) return;
  const dayType=$('dayType')?.value||'auto';
  if(dayType==='sick' || dayType==='vacation'){
    banner.innerHTML='';
    banner.classList.add('hidden');
    return;
  }
  const date=$('date')?.value||'';
  const start=$('start')?.value||'';
  const end=$('end')?.value||'';
  if(!date || !start || !end){
    banner.innerHTML='';
    banner.classList.add('hidden');
    return;
  }
  const draft={
    id:editingShiftId||'__draft__',
    date,start,end,dayType,
    breakMin:Number($('breakMin')?.value||0),
    splitEnd1:dayType==='split'?end:'',
    splitStart2:dayType==='split'?($('splitStart2')?.value||''):'',
    splitEnd2:dayType==='split'?($('splitEnd2')?.value||''):'',
    splitDidNotReturn:dayType==='split'?!!$('splitDidNotReturn')?.checked:false
  };
  const warnings=validateShiftCompliance(draft,shifts,{includeNext:true});
  if(!warnings.length){
    banner.innerHTML='';
    banner.classList.add('hidden');
    return;
  }
  banner.innerHTML=`<strong>⚠ שים לב — חריגת זמנים במשמרת:</strong>${warnings.map(w=>`<div class="shift-warning-item">• ${escapeHtml(w.detail)}</div>`).join('')}`;
  banner.classList.remove('hidden');
}

function monthlyTravelForShifts(list){
  const s=getSettings();
  const perDay=Math.max(0,Number(s.travelPerDay||0));
  const cap=Math.max(0,Number(s.travelMonthlyCap||0));
  const workDays=new Set((Array.isArray(list)?list:[]).filter(sh=>!isLeaveShift(sh)).map(sh=>sh.date).filter(Boolean)).size;
  const uncapped=workDays*perDay;
  const paid=cap>0 ? Math.min(uncapped,cap) : uncapped;
  return {workDays,perDay,cap,uncapped,paid,capReached:cap>0 && uncapped>cap};
}

const selectedReportTypeFilters=new Set();

function normalizeReportTypeKey(value){
  return String(value||'').trim().toLocaleLowerCase('he');
}

function availableFilterReportTypes(){
  const list=[];
  const seen=new Set();
  const add=raw=>{
    const label=String(raw||'').trim();
    if(!label) return;
    const key=normalizeReportTypeKey(label);
    if(seen.has(key)) return;
    seen.add(key);
    list.push({key,label});
  };
  getReportTypes().forEach(add);
  shifts.forEach(sh=>{
    normalizedReports(sh).forEach(r=>add(r?.type));
  });
  return list;
}

function renderShiftReportTypeFilter(){
  const box=$('shiftReportTypesFilterBox');
  const chipsEl=$('shiftReportTypesChips');
  const countEl=$('shiftReportTypesCount');
  const clearBtn=$('clearReportTypeFilter');
  if(!box || !chipsEl) return;

  const isReportMode=$('shiftSpecialFilter')?.value==='hasReport';
  box.classList.toggle('hidden',!isReportMode);
  if(!isReportMode) return;

  const types=availableFilterReportTypes();
  const validKeys=new Set(types.map(t=>t.key));
  [...selectedReportTypeFilters].forEach(k=>{
    if(!validKeys.has(k)) selectedReportTypeFilters.delete(k);
  });

  if(countEl){
    countEl.textContent=selectedReportTypeFilters.size
      ? `(${selectedReportTypeFilters.size} נבחרו)`
      : '(הכול)';
  }
  if(clearBtn){
    clearBtn.classList.toggle('hidden',selectedReportTypeFilters.size===0);
  }

  chipsEl.innerHTML=types.map(t=>{
    const active=selectedReportTypeFilters.has(t.key);
    return `<button type="button" class="report-filter-chip${active?' selected':''}" data-report-filter-key="${escapeHtml(t.key)}" aria-pressed="${active?'true':'false'}">${active?'<span class="chip-check" aria-hidden="true">✓</span>':''}<span>${escapeHtml(t.label)}</span></button>`;
  }).join('');

  chipsEl.querySelectorAll('[data-report-filter-key]').forEach(btn=>{
    btn.onclick=()=>{
      const key=btn.dataset.reportFilterKey;
      if(!key) return;
      if(selectedReportTypeFilters.has(key)) selectedReportTypeFilters.delete(key);
      else selectedReportTypeFilters.add(key);
      renderShifts();
    };
  });
}

const SPECIAL_EXTRA_FILTER_OPTIONS=[
  {key:'half',label:'חצי סיבוב'},
  {key:'full',label:'סיבוב מלא'},
  {key:'to2',label:'קו לילה עד 02:00'},
  {key:'to3',label:'קו לילה עד 03:00'},
  {key:'over3',label:'קו לילה מעל 03:00'},
  {key:'bonus',label:'תוספת ידנית'},
  {key:'none',label:'ללא תוספת מיוחדת'}
];
const selectedSpecialExtraFilters=new Set();

function renderShiftSpecialExtrasFilter(){
  const box=$('shiftSpecialExtrasFilterBox');
  const chipsEl=$('shiftSpecialExtrasChips');
  const countEl=$('shiftSpecialExtrasCount');
  const clearBtn=$('clearSpecialExtrasFilter');
  if(!box || !chipsEl) return;

  const isMode=$('shiftSpecialFilter')?.value==='specialExtras';
  box.classList.toggle('hidden',!isMode);
  if(!isMode) return;

  if(countEl){
    countEl.textContent=selectedSpecialExtraFilters.size
      ? `(${selectedSpecialExtraFilters.size} נבחרו)`
      : '(כל התוספות)';
  }
  if(clearBtn){
    clearBtn.classList.toggle('hidden',selectedSpecialExtraFilters.size===0);
  }

  chipsEl.innerHTML=SPECIAL_EXTRA_FILTER_OPTIONS.map(opt=>{
    const active=selectedSpecialExtraFilters.has(opt.key);
    return `<button type="button" class="report-filter-chip${active?' selected':''}" data-extra-filter-key="${escapeHtml(opt.key)}" aria-pressed="${active?'true':'false'}">${active?'<span class="chip-check" aria-hidden="true">✓</span>':''}<span>${escapeHtml(opt.label)}</span></button>`;
  }).join('');

  chipsEl.querySelectorAll('[data-extra-filter-key]').forEach(btn=>{
    btn.onclick=()=>{
      const key=btn.dataset.extraFilterKey;
      if(!key) return;
      if(selectedSpecialExtraFilters.has(key)) selectedSpecialExtraFilters.delete(key);
      else selectedSpecialExtraFilters.add(key);
      renderShifts();
    };
  });
}

const selectedStartLocFilters=new Set();
const selectedEndLocFilters=new Set();
let startLocFilterMode='include';
let endLocFilterMode='include';
let selectedLocLineFilter='all';

function normalizeLocationKey(value){
  return String(value||'').trim().replace(/\s+/g,' ');
}

function availableShiftFilterLocations(){
  const month=$('shiftMonthFilter')?.value||'';
  const monthWorkShifts=(month?shifts.filter(s=>s.date&&s.date.startsWith(month)):shifts).filter(sh=>!isLeaveShift(sh));

  const linesMap=new Map();
  monthWorkShifts.forEach(sh=>{
    const ln=shiftLine(sh);
    if(ln && !linesMap.has(ln)) linesMap.set(ln,lineLabel(ln));
  });
  const lines=[...linesMap.entries()].map(([key,label])=>({key,label}));
  if(lines.length<=1 || !linesMap.has(selectedLocLineFilter)){
    selectedLocLineFilter='all';
  }

  const scoped=selectedLocLineFilter==='all'
    ? monthWorkShifts
    : monthWorkShifts.filter(sh=>shiftLine(sh)===selectedLocLineFilter);

  const startMap=new Map();
  const endMap=new Map();
  const addTo=(map,raw)=>{
    const label=normalizeLocationKey(raw);
    if(!label) return;
    const key=label.toLowerCase();
    if(!map.has(key)) map.set(key,{key,label});
  };
  scoped.forEach(sh=>{
    const r=shiftRouteEndpoints(sh);
    addTo(startMap,r.start);
    addTo(endMap,r.end);
  });

  const sortHe=arr=>arr.sort((a,b)=>a.label.localeCompare(b.label,'he'));
  return {
    lines,
    startLocs:sortHe([...startMap.values()]),
    endLocs:sortHe([...endMap.values()])
  };
}

function renderShiftLocationFilter(){
  const box=$('shiftLocationFilterBox');
  const lineBar=$('shiftLocLineBar');
  const startEl=$('shiftStartLocChips');
  const endEl=$('shiftEndLocChips');
  const countEl=$('shiftLocationFilterCount');
  const clearBtn=$('clearLocationFilter');
  if(!box || !startEl || !endEl) return;

  const isMode=$('shiftSpecialFilter')?.value==='location';
  box.classList.toggle('hidden',!isMode);
  if(!isMode) return;

  const {lines,startLocs,endLocs}=availableShiftFilterLocations();
  const validStart=new Set(startLocs.map(x=>x.key));
  const validEnd=new Set(endLocs.map(x=>x.key));
  [...selectedStartLocFilters].forEach(k=>{ if(!validStart.has(k)) selectedStartLocFilters.delete(k); });
  [...selectedEndLocFilters].forEach(k=>{ if(!validEnd.has(k)) selectedEndLocFilters.delete(k); });

  if(lineBar){
    const showLines=lines.length>1;
    lineBar.classList.toggle('hidden',!showLines);
    if(showLines){
      const allActive=selectedLocLineFilter==='all';
      lineBar.innerHTML=`<button type="button" class="report-filter-chip${allActive?' selected':''}" data-loc-line="all">${allActive?'<span class="chip-check" aria-hidden="true">✓</span>':''}<span>כל הקווים</span></button>`+
        lines.map(ln=>{
          const act=selectedLocLineFilter===ln.key;
          return `<button type="button" class="report-filter-chip${act?' selected':''}" data-loc-line="${escapeHtml(ln.key)}">${act?'<span class="chip-check" aria-hidden="true">✓</span>':''}<span>קו ${escapeHtml(ln.label)}</span></button>`;
        }).join('');
      lineBar.querySelectorAll('[data-loc-line]').forEach(btn=>{
        btn.onclick=()=>{
          selectedLocLineFilter=btn.dataset.locLine||'all';
          renderShifts();
        };
      });
    }else{
      lineBar.innerHTML='';
    }
  }

  const totalSel=selectedStartLocFilters.size+selectedEndLocFilters.size+(selectedLocLineFilter!=='all'?1:0);
  if(countEl){
    countEl.textContent=totalSel ? `(${totalSel} נבחרו)` : '(הכול)';
  }
  if(clearBtn){
    clearBtn.classList.toggle('hidden',totalSel===0);
  }

  box.querySelectorAll('[data-loc-side]').forEach(btn=>{
    const side=btn.dataset.locSide;
    const mode=btn.dataset.locMode;
    const current=side==='start'?startLocFilterMode:endLocFilterMode;
    btn.classList.toggle('active',mode===current);
    btn.setAttribute('aria-pressed',mode===current?'true':'false');
    btn.onclick=()=>{
      if(side==='start') startLocFilterMode=mode;
      else endLocFilterMode=mode;
      renderShifts();
    };
  });

  const renderSide=(el,locs,set,mode,side)=>{
    if(!locs.length){
      el.innerHTML=`<span class="note" style="margin:0">אין מיקומי ${side==='start'?'התחלה':'סיום'} בחודש שנבחר.</span>`;
      return;
    }
    const isExcl=mode==='exclude';
    el.innerHTML=locs.map(loc=>{
      const active=set.has(loc.key);
      const cls=`report-filter-chip${active?' selected':''}${active&&isExcl?' exclude-mode':''}`;
      const icon=active?(isExcl?'✕':'✓'):'';
      return `<button type="button" class="${cls}" data-loc-chip-side="${side}" data-loc-chip-key="${escapeHtml(loc.key)}" aria-pressed="${active?'true':'false'}">${icon?`<span class="chip-check" aria-hidden="true">${icon}</span>`:''}<span>${escapeHtml(loc.label)}</span></button>`;
    }).join('');
    el.querySelectorAll('[data-loc-chip-key]').forEach(btn=>{
      btn.onclick=()=>{
        const key=btn.dataset.locChipKey;
        if(!key) return;
        if(set.has(key)) set.delete(key);
        else set.add(key);
        renderShifts();
      };
    });
  };

  renderSide(startEl,startLocs,selectedStartLocFilters,startLocFilterMode,'start');
  renderSide(endEl,endLocs,selectedEndLocFilters,endLocFilterMode,'end');
}

function shiftMatchesSpecialFilter(sh, filter){
  if(!filter || filter==='all') return true;
  if(filter==='sick') return sh.dayType==='sick';
  if(filter==='vacation') return sh.dayType==='vacation';

  if(filter==='hasReport'){
    const reports=normalizedReports(sh);
    if(!reports.length) return false;
    if(selectedReportTypeFilters.size===0) return true;
    return reports.some(r=>selectedReportTypeFilters.has(normalizeReportTypeKey(r?.type)));
  }
  if(filter==='hasApproval'){
    return normalizedApprovals(sh).length>0;
  }
  if(filter==='suspectDup') return true; // הרשימה נקבעת פעם אחת ב-getFilteredShifts
  if(filter==='hasWarning'){
    return validateShiftCompliance(sh).length>0;
  }

  const extra = sh.extraLoopType || (sh.extraLoop ? 'full' : 'none');
  let night = sh.nightLineType;
  if(!night){
    if(sh.nightLine2) night='to2';
    else if(sh.nightLine3) night='to3';
    else night='none';
  }
  const hasBonus=Number(sh.bonus||0)>0;

  if(filter==='specialExtras'){
    if(selectedSpecialExtraFilters.size===0){
      return extra!=='none' || night!=='none' || hasBonus;
    }
    for(const key of selectedSpecialExtraFilters){
      if(key==='half' && extra==='half') return true;
      if(key==='full' && extra==='full') return true;
      if(key==='to2' && night==='to2') return true;
      if(key==='to3' && night==='to3') return true;
      if(key==='over3' && night==='over3') return true;
      if(key==='bonus' && hasBonus) return true;
      if(key==='none' && extra==='none' && night==='none' && !hasBonus) return true;
    }
    return false;
  }

  if(filter==='location'){
    const hasLine=selectedLocLineFilter!=='all';
    const hasStart=selectedStartLocFilters.size>0;
    const hasEnd=selectedEndLocFilters.size>0;
    if(!hasLine && !hasStart && !hasEnd) return true;
    if(isLeaveShift(sh)) return false;
    if(hasLine && shiftLine(sh)!==selectedLocLineFilter) return false;
    const route=shiftRouteEndpoints(sh);
    const startKey=normalizeLocationKey(route.start).toLowerCase();
    const endKey=normalizeLocationKey(route.end).toLowerCase();
    if(hasStart){
      if(startLocFilterMode==='include'){
        if(!startKey || !selectedStartLocFilters.has(startKey)) return false;
      }else{
        if(startKey && selectedStartLocFilters.has(startKey)) return false;
      }
    }
    if(hasEnd){
      if(endLocFilterMode==='include'){
        if(!endKey || !selectedEndLocFilters.has(endKey)) return false;
      }else{
        if(endKey && selectedEndLocFilters.has(endKey)) return false;
      }
    }
    return true;
  }

  const dayType = determineDayType(sh.date, sh.dayType);

  if(filter==='friday') return dayType==='friday';
  if(filter==='saturday') return dayType==='saturday';
  if(filter==='half') return extra==='half';
  if(filter==='full') return extra==='full';
  if(filter==='nightAny') return night!=='none';
  if(filter==='to2') return night==='to2';
  if(filter==='to3') return night==='to3';
  if(filter==='over3') return night==='over3';
  if(filter==='none') return extra==='none' && night==='none';
  return true;
}

function normalizeDdSearch(value){
  return String(value||'').toUpperCase().replace(/\s+/g,'').trim();
}

function shiftSearchHaystack(sh){
  if(!sh) return '';
  const parts=[];
  if(sh.ddType && sh.ddNumber!=='' && sh.ddNumber!=null){
    parts.push(`${sh.ddType}${sh.ddNumber}`,`${sh.ddType} ${sh.ddNumber}`,String(sh.ddNumber));
  }
  if(sh.line) parts.push(sh.line, lineLabel(sh.line));
  if(sh.date){
    const dHe=formatDateHe(sh.date);
    parts.push(sh.date, dHe, dHe.slice(0,5), dayNameHe(sh.date));
  }
  const typeWords={
    sick:'מחלה יום מחלה',
    vacation:'חופש חופשה יום חופש',
    split:'פיצול',
    friday:'שישי',
    saturday:'שבת',
    holiday:'חג'
  };
  if(sh.dayType && typeWords[sh.dayType]) parts.push(typeWords[sh.dayType]);
  if(sh.start) parts.push(sh.start);
  if(sh.end) parts.push(sh.end);
  if(sh.notes) parts.push(sh.notes);
  if(!isLeaveShift(sh)){
    const ep=shiftRouteEndpoints(sh);
    if(ep.start) parts.push(ep.start);
    if(ep.end) parts.push(ep.end);
  }
  normalizedTrips(sh).forEach(t=>{
    if(t.startPoint) parts.push(t.startPoint);
    if(t.endPoint) parts.push(t.endPoint);
    if(t.rb) parts.push(t.rb);
    if(t.plannedRb) parts.push(t.plannedRb);
    if(t.trainNumber) parts.push(String(t.trainNumber), `רכבת ${t.trainNumber}`);
    if(t.notes) parts.push(t.notes);
  });
  (Array.isArray(sh.reports)?sh.reports:[]).forEach(r=>{
    if(r.type) parts.push(r.type);
    if(r.description) parts.push(r.description);
    if(r.eventTime) parts.push(r.eventTime);
    if(r.location) parts.push(r.location);
    if(r.trainNumber) parts.push(String(r.trainNumber), `רכבת ${r.trainNumber}`);
  });
  (Array.isArray(sh.approvals)?sh.approvals:[]).forEach(a=>{
    if(a.what) parts.push(a.what);
    if(a.approvedBy) parts.push(a.approvedBy);
    if(a.note) parts.push(a.note);
    if(a.approvalTime) parts.push(a.approvalTime);
  });
  return parts.join(' ').toLowerCase();
}

const VIOLATION_LABELS={
  over_12h:'מעל 12 שע׳',
  rest_under_8h:'מנוחה מתחת ל־8 שע׳',
  split_under_3h:'פיצול מתחת ל־3 שע׳',
  consecutive_days:'מעל 6 ימים רצופים',
  weekly_over_58h:'שבוע מעל 58 שע׳',
  weekly_ot_over_16h:'נוספות שבועיות מעל 16 שע׳',
  continuous_driving_4h:'נהיגה רצופה מעל 4 שע׳'
};
const selectedViolationFilters=new Set();

function shiftViolationCodes(sh){
  return [...new Set(validateShiftCompliance(sh).map(w=>w.code))];
}

function renderShiftViolationFilter(){
  const box=$('shiftViolationFilterBox');
  const chipsEl=$('shiftViolationChips');
  const clearBtn=$('clearViolationFilter');
  if(!box || !chipsEl) return;
  if($('shiftSpecialFilter')?.value!=='hasWarning'){
    box.classList.add('hidden');
    return;
  }
  const month=$('shiftMonthFilter')?.value || '';
  const counts={};
  let anyCount=0;
  shifts.forEach(sh=>{
    if(month && !String(sh.date||'').startsWith(month)) return;
    const codes=shiftViolationCodes(sh);
    if(codes.length) anyCount++;
    codes.forEach(c=>{counts[c]=(counts[c]||0)+1;});
  });
  [...selectedViolationFilters].forEach(k=>{
    if(k!=='any' && !VIOLATION_LABELS[k]) selectedViolationFilters.delete(k);
  });
  const items=Object.keys(VIOLATION_LABELS).map(k=>({key:k,label:VIOLATION_LABELS[k],n:counts[k]||0}))
    .filter(it=>it.n>0 || selectedViolationFilters.has(it.key));
  box.classList.remove('hidden');
  const cnt=$('shiftViolationCount');
  if(cnt) cnt.textContent=selectedViolationFilters.size?`(${selectedViolationFilters.size} נבחרו)`:`(הכול · ${anyCount})`;
  if(clearBtn) clearBtn.classList.toggle('hidden',selectedViolationFilters.size===0);
  chipsEl.innerHTML=items.map(it=>{
    const active=selectedViolationFilters.has(it.key);
    return `<button type="button" class="report-filter-chip${active?' selected':''}" data-vio-key="${escapeHtml(it.key)}" aria-pressed="${active?'true':'false'}">${active?'<span class="chip-check" aria-hidden="true">✓</span>':''}<span>${escapeHtml(it.label)} (${it.n})</span></button>`;
  }).join('');
  chipsEl.querySelectorAll('[data-vio-key]').forEach(btn=>{
    btn.onclick=()=>{
      const k=btn.dataset.vioKey;
      if(selectedViolationFilters.has(k)) selectedViolationFilters.delete(k);
      else selectedViolationFilters.add(k);
      renderShifts();
    };
  });
}

function getFilteredShifts(){
  const month=$('shiftMonthFilter')?.value || '';
  const special=$('shiftSpecialFilter')?.value || 'all';
  const rawQuery=String($('shiftDdSearch')?.value || '').trim();
  const searchAllMonths=!!$('shiftSearchAllMonths')?.checked;
  const ignoreMonth=!!(searchAllMonths && rawQuery);
  const tokens=rawQuery ? rawQuery.toLowerCase().split(/\s+/).filter(Boolean) : [];

  // כפילות שחוצה חודשים מוצגת במלואה בשני החודשים
  const suspects=special==='suspectDup'
    ? new Set(suspectedDuplicateGroups().filter(g=>!month || g.some(sh=>sh.date.startsWith(month))).flat())
    : null;

  return shifts.filter(sh=>{
    if(suspects && !suspects.has(sh)) return false;
    const monthOk=suspects || ignoreMonth || !month || sh.date.startsWith(month);
    if(!monthOk || !shiftMatchesSpecialFilter(sh,special)) return false;
    if(special==='hasWarning' && selectedViolationFilters.size){
      const codes=shiftViolationCodes(sh);
      const ok=[...selectedViolationFilters].some(k=>codes.includes(k));
      if(!ok) return false;
    }

    if(tokens.length){
      const hay=shiftSearchHaystack(sh);
      const shiftDd=normalizeDdSearch(
        (sh.ddType && sh.ddNumber!=='') ? `${sh.ddType}${sh.ddNumber}` : ''
      );
      const matched=tokens.every(tok=>{
        if(hay.includes(tok)) return true;
        const normTok=normalizeDdSearch(tok);
        return !!(shiftDd && normTok && shiftDd.includes(normTok));
      });
      if(!matched) return false;
    }
    return true;
  });
}

const selectedShiftIds=new Set();

function positionBulkTopBar(){
  const top=$('bulkTopBar');
  if(!top || top.classList.contains('hidden')) return;
  const hdr=document.querySelector('header');
  const hBottom=hdr ? hdr.getBoundingClientRect().bottom : 0;
  top.style.top=`${Math.max(8, Math.round(hBottom + 8))}px`;
}

function updateBulkDeleteBar(){
  // remove IDs that no longer exist
  const existingIds=new Set(shifts.map(sh=>sh.id));
  [...selectedShiftIds].forEach(id=>{
    if(!existingIds.has(id)) selectedShiftIds.delete(id);
  });

  const count=selectedShiftIds.size;
  const onShiftsTab=!!($('shifts') && !$('shifts').classList.contains('hidden'));
  const showBars=count>0 && onShiftsTab;
  $('bulkDeleteCount').textContent=String(count);
  $('bulkDeleteBar').classList.toggle('hidden',!showBars);
  const top=$('bulkTopBar');
  if(top){
    top.classList.toggle('hidden',!showBars);
    const tc=$('bulkTopCount'); if(tc) tc.textContent=String(count);
    const visible=getFilteredShifts();
    const allSel=visible.length>0 && visible.every(sh=>selectedShiftIds.has(sh.id));
    const sa=$('bulkTopSelectAll'); if(sa) sa.textContent=allSel?'בטל סימון מוצגות':'☑ סמן הכול';
    if(showBars) positionBulkTopBar();
  }
  if(typeof syncLiveQuickFabVisibility==='function') syncLiveQuickFabVisibility();
}
window.addEventListener('resize',positionBulkTopBar);
function clearShiftSelection(){
  selectedShiftIds.clear();
  renderShifts();
}

function toggleShiftSelection(id,checked){
  if(checked) selectedShiftIds.add(id);
  else selectedShiftIds.delete(id);

  updateBulkDeleteBar();
}

function deleteSelectedShifts(){
  const count=selectedShiftIds.size;
  if(!count) return;

  if(!confirm(`למחוק ${count} ${count===1?'משמרת מסומנת':'משמרות מסומנות'}?`)) return;

  const deletedIds=[...selectedShiftIds];
  shifts=shifts.filter(sh=>!selectedShiftIds.has(sh.id));
  selectedShiftIds.clear();
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  deletedIds.forEach(shiftId=>{
    window.dispatchEvent(new CustomEvent('salary-shift-changed',{
      detail:{action:'delete',shiftId}
    }));
  });

  renderShifts();
  renderSummary();
  renderTodayDashboard();
  if(typeof renderPayslipComparison==='function') renderPayslipComparison();
}

function selectAllFilteredShifts(){
  const list=getFilteredShifts();
  if(!list.length) return;
  const allSelected=list.every(sh=>selectedShiftIds.has(sh.id));
  list.forEach(sh=>{ if(allSelected) selectedShiftIds.delete(sh.id); else selectedShiftIds.add(sh.id); });
  renderShifts();
}

function exportSelectedShiftsSummary(){
  const list=shifts.filter(sh=>selectedShiftIds.has(sh.id))
    .slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.start||'').localeCompare(String(b.start||'')));
  if(!list.length){ alert('לא סומנו משמרות.'); return; }
  const t={grossMinutes:0,workedMinutes:0,ot1Min:0,ot2Min:0,nightMin:0,pay:0};
  const vioCounts={}, suspects=suspectedDuplicates();
  let vioShifts=0;
  const rows=list.map(sh=>{
    const c=calcShift(sh);
    const warns=validateShiftCompliance(sh);
    t.grossMinutes+=Number(c.grossMinutes||0);
    t.ot1Min+=Number(c.ot1Min||0);
    t.ot2Min+=Number(c.ot2Min||0);
    t.nightMin+=Number(c.nightMin||0);
    t.pay+=Number(c.pay||0)-Number(c.travel||0);
    if(warns.length) vioShifts++;
    [...new Set(warns.map(w=>w.code))].forEach(k=>{vioCounts[k]=(vioCounts[k]||0)+1;});
    const title=c.isLeave
      ? `${escapeHtml(leaveTypeLabel(c.type))} (${c.leavePayPct}%)`
      : `${escapeHtml(sh.start||'—')}-${escapeHtml(sh.end||'—')}`;
    const dd=(!c.isLeave && sh.ddType && sh.ddNumber!=='') ? escapeHtml(displayShiftDd(sh)) : '';
    return `<tr${warns.length?' class="vio"':''}>
      <td>${escapeHtml(formatDateHe(sh.date))}</td>
      <td>${escapeHtml(dayNameHe(sh.date))}</td>
      <td>${title}</td>
      <td>${dd}</td>
      <td>${fmtMin(c.grossMinutes)}</td>
      <td>${fmtMin(Number(c.ot1Min||0)+Number(c.ot2Min||0))}</td>
      <td>${currency(Number(c.pay||0)-Number(c.travel||0))}</td>
      <td class="warns">${suspects.has(sh)?'<div>• חשד לכפילות · נספרת בשכר</div>':''}${warns.length?warns.map(w=>`<div>• ${escapeHtml(w.detail)}</div>`).join(''):(suspects.has(sh)?'':'—')}</td>
    </tr>`;
  }).join('');
  const vioSummary=Object.keys(vioCounts).length
    ? Object.keys(vioCounts).map(k=>`<li>${escapeHtml(VIOLATION_LABELS[k]||k)} — ${vioCounts[k]} ${vioCounts[k]===1?'משמרת':'משמרות'}</li>`).join('')
    : '<li>לא נמצאו חריגות</li>';
  const range=`${formatDateHe(list[0].date)} – ${formatDateHe(list[list.length-1].date)}`;
  const html=`<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>סיכום משמרות נבחרות</title>
<style>
  @page{size:A4 landscape;margin:9mm}
  *{box-sizing:border-box}
  body{font-family:Arial,"Segoe UI",sans-serif;color:#111;margin:0;direction:rtl;font-size:10px}
  h1{font-size:20px;margin:0 0 4px}
  h2{font-size:13px;margin:14px 0 6px}
  .sub{color:#555;margin-bottom:12px;font-size:11px}
  .summary{display:grid;grid-template-columns:repeat(5,1fr);gap:7px;margin-bottom:10px}
  .box{border:1px solid #d8dbe2;border-radius:8px;padding:8px}
  .box b{display:block;font-size:14px;margin-top:3px}
  table{width:100%;border-collapse:collapse}
  th,td{border:1px solid #d8dbe2;padding:5px 4px;text-align:center;vertical-align:middle}
  th{background:#f1f3f6}
  td.warns{text-align:right;font-size:9px;color:#9a3412}
  tr.vio{background:#fff7ed}
  ul{margin:4px 0 0;padding-right:18px}
  .note{margin-top:10px;font-size:8.5px;color:#666}
  @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<h1>סיכום משמרות נבחרות</h1>
<div class="sub">${escapeHtml(range)} · ${list.length} משמרות · נוצר ${escapeHtml(formatDateHe(new Date().toISOString().slice(0,10)))}</div>
${duplicatePdfNote(list,2)}<div class="summary">
  <div class="box">משמרות<b>${list.length}</b></div>
  <div class="box">סה"כ שעות<b>${fmtMin(t.grossMinutes)}</b></div>
  <div class="box">שעות נוספות<b>${fmtMin(t.ot1Min+t.ot2Min)}</b></div>
  <div class="box">שכר ברוטו (ללא נסיעות)${hasSuspectedDuplicates(list,2)?' · לבדיקה':''}<b>${currency(t.pay)}</b></div>
  <div class="box">משמרות עם חריגה<b>${vioShifts}</b></div>
</div>
<table><thead><tr><th>תאריך</th><th>יום</th><th>משמרת</th><th>DD</th><th>שעות</th><th>נוספות</th><th>שכר</th><th>חריגות</th></tr></thead>
<tbody>${rows}</tbody></table>
<h2>סיכום חריגות</h2><ul>${vioSummary}</ul>
<div class="note">הסיכום מבוסס על הנתונים שהוזנו באפליקציה. חריגות הן התראות בלבד ואינן ייעוץ משפטי.</div>
<script>window.onload=()=>{setTimeout(()=>window.print(),250);};<\/script>
</body></html>`;
  if(typeof openPdfReportPreview==='function'){ openPdfReportPreview(html,'סיכום משמרות'); return; }
  if(window.SalaryNativeBridge?.printHtml && window.SalaryNativeBridge.printHtml(html,'סיכום משמרות')) return;
  const w=window.open('','_blank');
  if(!w){ alert('הדפדפן חסם את חלון הסיכום. יש לאפשר חלונות קופצים ולנסות שוב.'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}

let shiftSortOrder='desc';

function updateShiftSortUi(){
  const icon=$('shiftSortIcon');
  const label=$('shiftSortLabel');
  const btn=$('shiftSortToggle');
  const isAsc=shiftSortOrder==='asc';
  if(icon) icon.textContent=isAsc?'↑':'↓';
  if(label) label.textContent=isAsc?'מהקרוב לרחוק':'מהרחוק לקרוב';
  if(btn) btn.setAttribute('aria-pressed',isAsc?'true':'false');
}

function toggleShiftSortOrder(){
  shiftSortOrder=shiftSortOrder==='desc'?'asc':'desc';
  updateShiftSortUi();
  renderShifts();
}

const SHIFTS_VIEW_KEY='salaryApp.shiftsViewMode.v1';
const expandedShiftCardIds=new Set();
const expandedShiftTableRowIds=new Set();
function getShiftsViewMode(){
  try{
    return localStorage.getItem(SHIFTS_VIEW_KEY)==='table' ? 'table' : 'cards';
  }catch(_){ return 'cards'; }
}
function syncShiftsViewToggleUi(){
  const mode=getShiftsViewMode();
  document.querySelectorAll('[data-shifts-view]').forEach(btn=>{
    const active=btn.dataset.shiftsView===mode;
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-selected',active?'true':'false');
  });
}
function setShiftsViewMode(mode){
  const clean=mode==='table'?'table':'cards';
  if(clean===getShiftsViewMode()){
    syncShiftsViewToggleUi();
    return;
  }
  try{ localStorage.setItem(SHIFTS_VIEW_KEY,clean); }catch(_){}
  syncShiftsViewToggleUi();
  renderShifts();
  const list=$('shiftList');
  if(list){
    list.classList.remove('m3-view-enter');
    void list.offsetWidth;
    list.classList.add('m3-view-enter');
  }
  if(typeof hapticFeedback==='function') hapticFeedback('tick');
}
window.setShiftsViewMode=setShiftsViewMode;

function toggleShiftTableRow(id){
  if(!id) return;
  const opening=!expandedShiftTableRowIds.has(id);
  if(opening) expandedShiftTableRowIds.add(id);
  else expandedShiftTableRowIds.delete(id);
  const row=document.querySelector(`.shift-table-item[data-shift-id="${CSS.escape(String(id))}"]`);
  if(row){
    row.classList.toggle('is-expanded',opening);
    row.classList.toggle('is-collapsed',!opening);
    const main=row.querySelector('.shift-table-row');
    if(main) main.setAttribute('aria-expanded',opening?'true':'false');
    const drawer=row.querySelector('.shift-table-drawer');
    if(drawer) drawer.setAttribute('aria-hidden',opening?'false':'true');
  }
  if(typeof hapticFeedback==='function') hapticFeedback('tick');
}
window.toggleShiftTableRow=toggleShiftTableRow;

function toggleAllFilteredTableShifts(checked){
  const list=getFilteredShifts();
  list.forEach(sh=>{
    if(!sh || !sh.id) return;
    if(checked) selectedShiftIds.add(sh.id);
    else selectedShiftIds.delete(sh.id);
  });
  document.querySelectorAll('#shiftList .shift-select').forEach(cb=>{
    cb.checked=!!checked;
  });
  updateBulkDeleteBar();
  if(typeof hapticFeedback==='function') hapticFeedback('tick');
}
window.toggleAllFilteredTableShifts=toggleAllFilteredTableShifts;

function renderShiftsTable(filtered, isSalaryMode){
  const allSelected=filtered.length>0 && filtered.every(sh=>selectedShiftIds.has(sh.id));
  let totalGrossMin=0, totalPay=0;

  const suspects=suspectedDuplicates();
  const rowsHtml=filtered.map(sh=>{
    const c=calcShift(sh);
    totalGrossMin+=Number(c.grossMinutes||0);
    totalPay+=Number(c.pay||0);

    const isLeave=!!c.isLeave;
    const route=isLeave?{start:'',end:''}:shiftRouteEndpoints(sh);
    const label=isLeave
      ? leaveTypeLabel(c.type)
      : (sh.dayType==='split'?'פיצול':({regular:'רגיל',friday:'שישי',saturday:'שבת',holiday:'חג'}[c.type]));
    const selected=selectedShiftIds.has(sh.id);
    const isExpanded=expandedShiftTableRowIds.has(sh.id);
    const reports=normalizedReports(sh);
    const approvals=normalizedApprovals(sh);
    const complianceWarnings=shiftDisplayWarnings(sh,suspects);
    const hasDd=!isLeave && (sh.ddType && sh.ddNumber!=='');
    const ddCode=hasDd?displayDdNumber(sh.ddType,sh.ddNumber):'';
    const lineKey=shiftLine(sh);
    const lineName=lineLabel(lineKey);
    const shortWeekday=String(dayNameHe(sh.date)||'').replace(/^יום\s+/,'');

    const dots=[];
    const hasRedTag=complianceWarnings.length>0 || (!isSalaryMode && reports.length>0) || c.type==='sick';
    const hasGreenTag=(!isSalaryMode && approvals.length>0) || c.type==='vacation';
    const hasLoopExtra=Boolean(sh.extraLoopType && sh.extraLoopType!=='none');
    const hasNightLineExtra=Boolean(sh.nightLineType && sh.nightLineType!=='none');
    const hasAmberTag=isLeave
      ? Number(c.bonus||0)>0
      : Boolean(hasLoopExtra || hasNightLineExtra || c.splitBonusMinutes>0 || c.nightMin>0 || c.type==='saturday');
    const hasBlueNote=Boolean(String(sh.notes||'').trim());
    if(hasRedTag) dots.push('<span class="st-dot dot-red" title="חריגה / דוח / מחלה"></span>');
    if(hasGreenTag) dots.push('<span class="st-dot dot-green" title="אישור / חופש"></span>');
    if(hasAmberTag) dots.push('<span class="st-dot dot-amber" title="תוספות / לילה / שבת / פיצול"></span>');
    if(hasBlueNote) dots.push('<span class="st-dot dot-blue" title="יש הערה למשמרת"></span>');

    let pillHtml='';
    if(isLeave){
      const leaveCls=c.type==='sick'?'st-pill-sick':'st-pill-vacation';
      const shortLeave=c.type==='sick'?'מחלה':'חופש';
      pillHtml=`<span class="st-pill ${leaveCls}">${shortLeave} ${c.leavePayPct}%</span>`;
    }else if(sh.dayType==='split'){
      const splitLabel=ddCode ? `${escapeHtml(ddCode)} פיצול` : 'פיצול';
      pillHtml=`<span class="st-pill st-pill-split"><span class="st-line-dot line-${escapeHtml(lineKey)}"></span><span>${splitLabel}</span></span>`;
    }else{
      const codeText=ddCode || label;
      pillHtml=`<span class="st-pill"><span class="st-line-dot line-${escapeHtml(lineKey)}"></span><span>${escapeHtml(codeText)}</span></span>`;
    }

    const timeHtml=isLeave
      ? `<span class="st-time st-time-muted" dir="ltr">08:00–09:00</span>${c.grossMinutes?`<span class="st-dur">${fmtMin(c.grossMinutes)} שע׳</span>`:`<span class="st-dur">ללא תשלום</span>`}`
      : `<span class="st-time" dir="ltr">${escapeHtml(sh.start||'—')}–${escapeHtml(sh.end||'—')}</span><span class="st-dur">${fmtMin(c.grossMinutes)} שע׳</span>`;

    const routeSummary=isLeave
      ? `${escapeHtml(label)} · תשלום ${c.leavePayPct}%`
      : ((route.start || route.end)
        ? `${route.start?`מתחיל: ${escapeHtml(route.start)}`:''}${route.start&&route.end?' · ':''}${route.end?`מסיים: ${escapeHtml(route.end)}`:''}`
        : (sh.dayType==='split'
          ? `פיצול: ${escapeHtml(sh.start||'—')}–${escapeHtml(sh.splitEnd1||sh.end||'—')}${sh.splitStart2&&sh.splitEnd2?` / ${escapeHtml(sh.splitStart2)}–${escapeHtml(sh.splitEnd2)}`:''}`
          : `${escapeHtml(label)} · ${fmtMin(c.grossMinutes)} שעות לתשלום`));

    const extraBadges=[];
    if(!isLeave && c.type==='saturday') extraBadges.push('<span class="pill">שבת 225%</span>');
    if(!isLeave && c.nightMin) extraBadges.push(`<span class="pill">${fmtMin(c.nightMin)} לילה</span>`);
    if(hasLoopExtra) extraBadges.push(`<span class="pill">${sh.extraLoopType==='half'?'חצי סיבוב':'סיבוב'}</span>`);
    if(hasNightLineExtra) extraBadges.push(`<span class="pill">${sh.nightLineType==='to2'?'קווי לילה עד 02:00':(sh.nightLineType==='to3'?'קווי לילה עד 03:00':'קווי לילה מעל 03:00')}</span>`);
    complianceWarnings.forEach(w=>extraBadges.push(`<span class="pill pill-warning">${escapeHtml(w.badge)}</span>`));
    if(!isSalaryMode && reports.length) extraBadges.push(`<span class="pill pill-report">${reports.length===1?'דוח נהג':`${reports.length} דוחות`}</span>`);
    if(!isSalaryMode && approvals.length) extraBadges.push(`<span class="pill pill-approval">${approvals.length===1?'אישור / שינוי':`${approvals.length} אישורים`}</span>`);

    return `<div class="shift-table-item${isExpanded?' is-expanded':' is-collapsed'}" data-shift-id="${escapeHtml(sh.id)}">
      <div class="shift-table-row" role="button" tabindex="0" aria-expanded="${isExpanded?'true':'false'}" onclick="toggleShiftTableRow('${sh.id}')">
        <input
          type="checkbox"
          class="shift-select st-check"
          aria-label="בחר משמרת ${escapeHtml(formatDateHe(sh.date))}"
          ${selected?'checked':''}
          onclick="event.stopPropagation()"
          onchange="toggleShiftSelection('${sh.id}',this.checked)"
        >
        <div class="st-col-date">
          <strong>${sh.date.slice(8,10)}/${sh.date.slice(5,7)}</strong>
          <span>${escapeHtml(shortWeekday)}</span>
        </div>
        <div class="st-col-dd">${pillHtml}</div>
        <div class="st-col-time">${timeHtml}</div>
        <div class="st-col-pay">
          <strong>${currency(c.pay)}</strong>
          ${suspects.has(sh)?PAY_CHECK_HTML:''}
          ${dots.length?`<div class="st-dots" aria-hidden="true">${dots.join('')}</div>`:''}
        </div>
      </div>

      <div class="shift-table-drawer" aria-hidden="${isExpanded?'false':'true'}">
        <div class="shift-table-drawer-inner">
          <div class="st-drawer-box">
            <div class="st-drawer-head">
              <span class="st-drawer-route">${routeSummary}</span>
              ${!isLeave && lineName?`<span class="st-drawer-line">קו ${escapeHtml(lineName)}</span>`:''}
            </div>
            ${extraBadges.length?`<div class="st-drawer-pills">${extraBadges.join('')}</div>`:''}
            ${sh.notes?`<div class="st-drawer-note">${escapeHtml(sh.notes)}</div>`:''}
            <div class="st-drawer-actions">
              <button type="button" class="st-act-btn st-act-primary m3-btn-icon" onclick="event.stopPropagation();openShiftDetails('${sh.id}')"><svg class="m3-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-7 7"/><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/></svg><span>פרטים</span></button>
              <button type="button" class="st-act-btn st-act-neutral m3-btn-icon" onclick="event.stopPropagation();editShift('${sh.id}')">${materialIcon('edit','m3-ic-wrap')}<span>ערוך</span></button>
              <button type="button" class="st-act-btn st-act-danger m3-btn-icon" onclick="event.stopPropagation();deleteShift('${sh.id}')">${materialIcon('trash','m3-ic-wrap')}<span>מחק</span></button>
            </div>
          </div>
        </div>
      </div>
    </div>`;
  }).join('');

  return `<section class="shift-table-card" aria-label="טבלת משמרות">
    <div class="shift-table-head">
      <input type="checkbox" id="shiftTableSelectAll" class="st-check" aria-label="בחר הכול" ${allSelected?'checked':''} onchange="toggleAllFilteredTableShifts(this.checked)">
      <span>תאריך</span>
      <span>סידור / קו</span>
      <span>שעות</span>
      <span class="st-head-pay">שכר</span>
    </div>
    <div class="shift-table-body">${rowsHtml}</div>
    <footer class="shift-table-footer">
      <span>סה״כ מוצגות: ${filtered.length} ${filtered.length===1?'משמרת':'משמרות'} · ${fmtMin(totalGrossMin)} שע׳</span>
      <strong>${payCheckHtml(filtered,2)}${currency(totalPay)}</strong>
    </footer>
  </section>`;
}

function renderShifts(){
  updateShiftSortUi();
  syncShiftsViewToggleUi();
  renderShiftReportTypeFilter();
  renderShiftSpecialExtrasFilter();
  renderShiftLocationFilter();
  renderShiftViolationFilter();
  const dir=shiftSortOrder==='asc'?1:-1;
  const filtered=getFilteredShifts().slice().sort((a,b)=>{
    const byDate=String(a.date||'').localeCompare(String(b.date||''));
    if(byDate!==0) return byDate*dir;
    return String(a.start||'').localeCompare(String(b.start||''))*dir;
  });

  const searchHasText=!!String($('shiftDdSearch')?.value||'').trim();
  const filterIsActive=($('shiftSpecialFilter')?.value||'all')!=='all';
  $('shiftSearchActiveDot')?.classList.toggle('hidden',!searchHasText);
  $('toggleShiftSearchBtn')?.classList.toggle('has-active',searchHasText);
  $('shiftFilterActiveDot')?.classList.toggle('hidden',!filterIsActive);
  $('toggleShiftFilterBtn')?.classList.toggle('has-active',filterIsActive);
  const clearAllBtn=$('clearAllShiftFiltersBtn');
  if(clearAllBtn){
    const anyActive=searchHasText || filterIsActive;
    clearAllBtn.classList.toggle('hidden',!anyActive);
    if(anyActive){
      clearAllBtn.textContent=(searchHasText && filterIsActive)
        ? '✕ נקה חיפוש וסינון'
        : (searchHasText ? '✕ נקה חיפוש' : '✕ נקה סינון');
    }
  }

  const allMonthsActive=!!($('shiftSearchAllMonths')?.checked && searchHasText);
  if($('shiftFilterCount')){
    $('shiftFilterCount').textContent=`${filtered.length} ${filtered.length===1?'משמרת':'משמרות'}${allMonthsActive?' (כל החודשים)':''}`;
  }

  if(!filtered.length){
    $('shiftList').innerHTML=`<div class="card muted">${allMonthsActive?'אין משמרות שמתאימות לחיפוש ולסינון שנבחרו.':'אין משמרות שמתאימות לחודש ולסינון שנבחרו.'}</div>`;
    updateBulkDeleteBar();
    return;
  }

  const isSalaryMode=getAppMode()==='salary';
  if(getShiftsViewMode()==='table'){
    $('shiftList').innerHTML=renderShiftsTable(filtered,isSalaryMode);
    updateBulkDeleteBar();
    return;
  }

  const suspects=suspectedDuplicates();
  $('shiftList').innerHTML=filtered.map(sh=>{
    const c=calcShift(sh);
    const isLeave=!!c.isLeave;
    const route=isLeave?{start:'',end:''}:shiftRouteEndpoints(sh);
    const label=isLeave
      ? leaveTypeLabel(c.type)
      : (sh.dayType==='split'?'פיצול':({regular:'רגיל',friday:'שישי',saturday:'שבת',holiday:'חג'}[c.type]));
    const selected=selectedShiftIds.has(sh.id);
    const isExpanded=expandedShiftCardIds.has(sh.id);
    const reports=normalizedReports(sh);
    const approvals=normalizedApprovals(sh);
    const complianceWarnings=shiftDisplayWarnings(sh,suspects);
    const reportTypes=[...new Set(reports.map(r=>String(r?.type||'').trim()).filter(Boolean))];
    const reportBadgeText=reports.length===1
      ? (reportTypes.length ? `דוח · ${reportTypes[0]}` : 'דוח נהג')
      : (reportTypes.length ? `${reports.length} דוחות · ${reportTypes.slice(0,2).join(', ')}${reportTypes.length>2?'…':''}` : `${reports.length} דוחות`);
    const approvalBadgeText=approvals.length===1 ? 'אישור / שינוי' : `${approvals.length} אישורים / שינויים`;
    const hasDd=!isLeave && (sh.ddType && sh.ddNumber!=='');
    const ddCode=hasDd?displayDdNumber(sh.ddType,sh.ddNumber):'';
    const lineName=lineLabel(shiftLine(sh));
    const nextRest=isLeave?null:nextDayRestInfo(sh);
    const regHours=Number(getSettings().regularDailyHours||8.4);

    // Colored status dots shown when collapsed (reflecting hidden tags/badges/notes)
    const statusDots=[];
    const hasRedTag=complianceWarnings.length>0 || (!isSalaryMode && reports.length>0) || c.type==='sick';
    const hasGreenTag=(!isSalaryMode && approvals.length>0) || c.type==='vacation';
    const hasLoopExtra=Boolean(sh.extraLoopType && sh.extraLoopType!=='none');
    const hasNightLineExtra=Boolean(sh.nightLineType && sh.nightLineType!=='none');
    const hasAmberTag=isLeave
      ? Number(c.bonus||0)>0
      : Boolean(hasLoopExtra || hasNightLineExtra || c.splitBonusMinutes>0 || c.nightMin>0 || c.type==='saturday');
    const hasBlueNote=Boolean(String(sh.notes||'').trim());
    if(hasRedTag){
      const redTip=[
        suspects.has(sh)?'חשד לכפילות':'',
        complianceWarnings.some(w=>w.code!=='suspect_dup')?'חריגת זמנים':'',
        (!isSalaryMode && reports.length)?reportBadgeText:'',
        c.type==='sick'?'יום מחלה':''
      ].filter(Boolean).join(' · ');
      statusDots.push(`<span class="shift-status-dot dot-red" title="${escapeHtml(redTip)}"></span>`);
    }
    if(hasGreenTag){
      const greenTip=[
        (!isSalaryMode && approvals.length)?approvalBadgeText:'',
        c.type==='vacation'?'יום חופש':''
      ].filter(Boolean).join(' · ');
      statusDots.push(`<span class="shift-status-dot dot-green" title="${escapeHtml(greenTip)}"></span>`);
    }
    if(hasAmberTag){
      statusDots.push(`<span class="shift-status-dot dot-amber" title="תוספות / לילה / שבת / פיצול"></span>`);
    }
    if(hasBlueNote){
      statusDots.push(`<span class="shift-status-dot dot-blue" title="יש הערה למשמרת"></span>`);
    }

    return `<article class="shift shift-card${isExpanded?' is-expanded':' is-collapsed'}" data-shift-id="${escapeHtml(sh.id)}">
      <div class="shift-card-top">
        <input
          type="checkbox"
          class="shift-select"
          aria-label="בחר משמרת ${escapeHtml(formatDateHe(sh.date))}"
          ${selected?'checked':''}
          onchange="toggleShiftSelection('${sh.id}',this.checked)"
        >
        <div class="shift-card-title-row">
          <button type="button" class="shift-date-link" onclick="openShiftDetails('${sh.id}')">${sh.date.slice(8,10)}/${sh.date.slice(5,7)} · ${escapeHtml(dayNameHe(sh.date))}</button>
          ${complianceWarnings.filter(w=>w.code==='suspect_dup').map(w=>`<span class="pill pill-warning pay-check" title="${escapeHtml(w.detail)}">${escapeHtml(w.badge)}</span>`).join('')}
          ${isLeave
            ? `<span class="shift-leave-badge ${c.type}">${escapeHtml(label)} · ${c.leavePayPct}%</span>`
            : `${hasDd?`<span class="shift-dd-badge">${escapeHtml(ddCode)}${lineName?`<small> · ${escapeHtml(lineName)}</small>`:''}</span>`:''}${nextRest?`<span class="shift-rest-badge ${nextRest.status}" title="${escapeHtml(nextRest.title)}">${escapeHtml(nextRest.label)}</span>`:''}`}
        </div>
        <div class="shift-card-top-end">
          ${statusDots.length?`<span class="shift-card-status-dots" aria-hidden="true">${statusDots.join('')}</span>`:''}
          <button type="button" class="shift-card-expand-btn" aria-expanded="${isExpanded?'true':'false'}" aria-label="הרחב או כווץ משמרת" onclick="event.stopPropagation();toggleShiftCardExpand('${sh.id}')">
            ${MATERIAL_ICONS.chevronDown}
          </button>
        </div>
      </div>

      ${isLeave
        ? `<div class="shift-leave-summary" role="button" tabindex="0" onclick="openShiftDetails('${sh.id}')">
            <div>
              <strong>${escapeHtml(label)} · תשלום ${c.leavePayPct}%</strong>
              <small>יום עבודה ${regHours} שע׳${c.grossMinutes?` · ${fmtMin(c.grossMinutes)} שעות לתשלום`:' · ללא תשלום (0%)'}</small>
            </div>
            <strong>${currency(c.pay)}</strong>
          </div>`
        : `<div class="shift-schedule-box" role="button" tabindex="0" onclick="openShiftDetails('${sh.id}')">
            <div class="shift-schedule-row">
              <div class="shift-leg-place">
                ${route.start
                  ? `<span class="shift-leg-label">מתחיל</span><strong class="shift-leg-loc">${escapeHtml(route.start)}</strong>`
                  : `<span class="shift-leg-label">התחלה</span>`}
              </div>
              <div class="shift-leg-time">
                <span class="shift-leg-at">בשעה</span>
                <strong class="shift-time-big">${escapeHtml(sh.start||'—')}</strong>
              </div>
            </div>
            <div class="shift-schedule-row">
              <div class="shift-leg-place">
                ${route.end
                  ? `<span class="shift-leg-label">מסיים</span><strong class="shift-leg-loc">${escapeHtml(route.end)}</strong>`
                  : `<span class="shift-leg-label">סיום</span>`}
              </div>
              <div class="shift-leg-time">
                <span class="shift-leg-at">בשעה</span>
                <strong class="shift-time-big">${escapeHtml(sh.end||'—')}</strong>
              </div>
            </div>
          </div>`}

      <div class="shift-card-collapsible" aria-hidden="${isExpanded?'false':'true'}">
        <div class="shift-card-collapsible-inner">
          ${!isLeave && sh.dayType==='split'?`<div class="shift-split-meta">${escapeHtml(sh.start||'—')}–${escapeHtml(sh.splitEnd1||sh.end||'—')}${sh.splitStart2&&sh.splitEnd2?` · ${escapeHtml(sh.splitStart2)}–${escapeHtml(sh.splitEnd2)}`:(sh.splitDidNotReturn?' · לא חזר לחלק שני':' · זמני לפי DD')}</div>`:''}

          <div class="shift-card-pills">
            ${isLeave
              ? `<span class="pill pill-${c.type}">${escapeHtml(label)} ${c.leavePayPct}%</span>
                 ${c.grossMinutes?`<span class="pill">${fmtMin(c.grossMinutes)} שעות לתשלום</span>`:`<span class="pill">0% · ללא תשלום</span>`}
                 ${c.bonus>0?`<span class="pill">תוספת ${currency(c.bonus)}</span>`:''}`
              : `<span class="pill">${label}</span>
                 ${c.type==='saturday'?`<span class="pill">225%</span>`:''}
                 <span class="pill">${fmtMin(c.grossMinutes)} שעות לתשלום</span>
                 ${c.isSplit?`<span class="pill">עבודה בפועל ${fmtMin(c.workedMinutes)}</span>`:''}
                 ${c.splitBonusMinutes?`<span class="pill">+1:00 פיצול</span>`:''}
                 ${c.nightMin?`<span class="pill">${fmtMin(c.nightMin)} לילה</span>`:''}
                 ${sh.extraLoopType==='half'?`<span class="pill">חצי סיבוב</span>`:''}
                 ${sh.extraLoopType==='full'?`<span class="pill">סיבוב</span>`:''}
                 ${sh.nightLineType==='to2'?`<span class="pill">קווי לילה עד 02:00</span>`:''}
                 ${sh.nightLineType==='to3'?`<span class="pill">קווי לילה עד 03:00</span>`:''}
                 ${sh.nightLineType==='over3'?`<span class="pill">קווי לילה מעל 03:00</span>`:''}`}
            ${complianceWarnings.filter(w=>w.code!=='suspect_dup').map(w=>`<span class="pill pill-warning" title="${escapeHtml(w.detail)}">${escapeHtml(w.badge)}</span>`).join('')}
            ${reports.length?`<span class="pill pill-report" data-feature="docs">${escapeHtml(reportBadgeText)}</span>`:''}
            ${approvals.length?`<span class="pill pill-approval" data-feature="docs">${escapeHtml(approvalBadgeText)}</span>`:''}
          </div>

          ${sh.notes?`<div class="muted" style="font-size:12.5px;margin-top:6px">${escapeHtml(sh.notes)}</div>`:''}

          <div class="shift-card-pay muted">${isLeave?'תשלום ליום: ':'שכר למשמרת: '}<strong>${currency(c.pay)}</strong></div>

          <div class="shift-card-actions">
            <button type="button" class="secondary m3-btn-icon" onclick="editShift('${sh.id}')">${materialIcon('edit','m3-ic-wrap')}<span>ערוך</span></button>
            <button type="button" class="danger m3-btn-icon" onclick="deleteShift('${sh.id}')">${materialIcon('trash','m3-ic-wrap')}<span>מחק</span></button>
          </div>
        </div>
      </div>
    </article>`;
  }).join('');

  updateBulkDeleteBar();
}

function toggleShiftCardExpand(id){
  if(!id) return;
  const opening=!expandedShiftCardIds.has(id);
  if(opening) expandedShiftCardIds.add(id);
  else expandedShiftCardIds.delete(id);
  const card=document.querySelector(`.shift-card[data-shift-id="${CSS.escape(String(id))}"]`);
  if(card){
    card.classList.toggle('is-expanded',opening);
    card.classList.toggle('is-collapsed',!opening);
    const btn=card.querySelector('.shift-card-expand-btn');
    if(btn) btn.setAttribute('aria-expanded',opening?'true':'false');
    const col=card.querySelector('.shift-card-collapsible');
    if(col) col.setAttribute('aria-hidden',opening?'false':'true');
  }
  if(typeof hapticFeedback==='function') hapticFeedback('tick');
}
window.toggleShiftCardExpand=toggleShiftCardExpand;

window.toggleShiftSelection=toggleShiftSelection;
window.deleteSelectedShifts=deleteSelectedShifts;

function detailMoney(n){ return currency(Number(n||0)); }

function timelineClockFromIso(iso){
  if(!iso) return '';
  const d=new Date(iso); if(Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}
function timelineSortMinute(hm,shiftStart){
  const m=hmToMinutes(hm), s=hmToMinutes(shiftStart);
  if(m===null) return 99999;
  if(s===null) return m;
  return m<s ? m+1440 : m;
}
function normalizedPlannedEvents(sh){return Array.isArray(sh?.plannedEvents)?sh.plannedEvents:[]}
function shiftClockByMinutes(hm,delta){return hmAddMinutes(hm,delta)}
function effectivePlannedEvent(sh,e){
  let delta=0;
  const prev=normalizedTrips(sh).filter(t=>Number.isFinite(Number(t.sourceIndex))&&Number(t.sourceIndex)<Number(e.sourceIndex)&&t.plannedEnd&&t.endTime)
    .sort((a,b)=>Number(b.sourceIndex)-Number(a.sourceIndex))[0];
  if(prev){
    const p=timelineSortMinute(prev.plannedEnd,sh.start), a=timelineSortMinute(prev.endTime,sh.start);
    delta=a-p;
  }
  return {...e,effectiveStart:shiftClockByMinutes(e.plannedStart,delta),effectiveEnd:shiftClockByMinutes(e.plannedEnd,delta),delayMinutes:delta};
}
function shiftBreakInfo(sh){
  const plannedTrips=normalizedTrips(sh).filter(t=>t.plannedStart).slice().sort((a,b)=>timelineSortMinute(a.plannedStart,sh.start)-timelineSortMinute(b.plannedStart,sh.start));
  const scans=normalizedPlannedEvents(sh).filter(e=>e.type==='סריקה ביטחונית').map(e=>effectivePlannedEvent(sh,e)).sort((a,b)=>timelineSortMinute(a.effectiveStart,sh.start)-timelineSortMinute(b.effectiveStart,sh.start));
  if(plannedTrips.length && scans.length){
    const gaps=[];
    scans.forEach(scan=>{
      const scanEnd=timelineSortMinute(scan.effectiveEnd,sh.start);
      const next=plannedTrips.filter(t=>Number(t.sourceIndex)>Number(scan.sourceIndex)).sort((a,b)=>Number(a.sourceIndex)-Number(b.sourceIndex))[0];
      if(!next) return;
      let nextStart=timelineSortMinute(next.plannedStart,sh.start);
      if(nextStart<timelineSortMinute(scan.plannedEnd,sh.start)) nextStart+=1440;
      const minutes=Math.max(0,nextStart-scanEnd);
      if(minutes>0) gaps.push({time:scan.effectiveEnd,endTime:next.plannedStart,minutes,afterScan:true});
    });
    return {known:true,minutes:gaps.reduce((n,g)=>n+g.minutes,0),gaps};
  }
  const trips=normalizedTrips(sh).filter(t=>t.startTime).slice().sort((a,b)=>timelineSortMinute(a.startTime,sh.start)-timelineSortMinute(b.startTime,sh.start));
  if(!trips.length) return {known:false,minutes:0,gaps:[],reason:'לא הוכנסו סיבובים'};
  if(trips.length===1) return {known:true,minutes:0,gaps:[]};
  const gaps=[];
  for(let i=0;i<trips.length-1;i++){
    const a=trips[i], b=trips[i+1];
    if(!a.endTime || !b.startTime) return {known:false,minutes:0,gaps:[],reason:'חסרות שעות בסיבובים'};
    let end=timelineSortMinute(a.endTime,sh.start), start=timelineSortMinute(b.startTime,sh.start);
    if(start<end) start+=1440;
    let minutes=Math.max(0,start-end);
    // A split-shift gap is tracked separately and is not counted as an ordinary break.
    if(sh.dayType==='split' && sh.splitEnd1 && sh.splitStart2){
      let gs=timelineSortMinute(sh.splitEnd1,sh.start), ge=timelineSortMinute(sh.splitStart2,sh.start);
      if(ge<gs) ge+=1440;
      const overlap=Math.max(0,Math.min(start,ge)-Math.max(end,gs));
      minutes=Math.max(0,minutes-overlap);
    }
    if(minutes>0) gaps.push({after:i+1,before:i+2,time:a.endTime,endTime:b.startTime,minutes});
  }
  return {known:true,minutes:gaps.reduce((n,g)=>n+g.minutes,0),gaps};
}
function totalDrivingMinutes(sh,{live=false}={}){
  let total=0;
  normalizedTrips(sh).forEach(t=>{
    if(t?.active&&!t?.endTime){
      if(live) total+=tripElapsedMinutes(sh,t);
    }else if(t?.startTime&&t?.endTime){
      total+=durationBetweenHm(t.startTime,t.endTime);
    }
  });
  return total;
}
function elapsedWorkedMinutes(sh,now=new Date()){
  if(!sh?.date||!sh?.start) return 0;
  const [y,m,d]=sh.date.split('-').map(Number);
  const dateBase=(hm,minAfter=null)=>{
    if(!hm) return null;
    const [hh,mm]=hm.split(':').map(Number);
    if(Number.isNaN(hh)||Number.isNaN(mm)) return null;
    const dt=new Date(y,m-1,d,hh,mm,0,0);
    if(minAfter && dt<=minAfter) dt.setDate(dt.getDate()+1);
    return dt;
  };
  const elapsedRange=(a,b)=>{
    if(!a||!b||now<=a) return 0;
    const stop=now<b?now:b;
    return Math.max(0,Math.floor((stop-a)/60000));
  };
  if(sh.dayType==='split' && sh.splitEnd1){
    const s1=dateBase(sh.start);
    const e1=dateBase(sh.splitEnd1,s1);
    let x=elapsedRange(s1,e1);
    if(sh.splitStart2&&sh.splitEnd2){
      const s2=dateBase(sh.splitStart2,e1);
      const e2=dateBase(sh.splitEnd2,s2);
      x+=elapsedRange(s2,e2);
    }
    return x;
  }
  const s=dateBase(sh.start);
  const e=dateBase(sh.end,s);
  return elapsedRange(s,e);
}
function shiftOperationalMetrics(sh,{live=false}={}){
  const c=calcShift(sh);
  const breaks=shiftBreakInfo(sh);
  const driving=totalDrivingMinutes(sh,{live});
  const baseWork=live?elapsedWorkedMinutes(sh):Number(c.workedMinutes??c.grossMinutes??0);
  const breakMinutes=breaks.known?breaks.minutes:0;
  const undocumented=breaks.known?Math.max(0,baseWork-driving-breakMinutes):null;
  return {driving,breaksKnown:breaks.known,breakMinutes,undocumented,baseWork};
}
function operationalMetricsHtml(sh,{live=false}={}){
  const m=shiftOperationalMetrics(sh,{live});
  const split=splitShiftInfo(sh);
  const drv=Math.max(0,Number(m.driving)||0);
  const brk=m.breaksKnown?Math.max(0,Number(m.breakMinutes)||0):0;
  const und=m.undocumented===null?0:Math.max(0,Number(m.undocumented)||0);
  const total=drv+brk+und;
  const allKnown=m.breaksKnown && m.undocumented!==null && total>0;
  const pDrv=total>0?Math.round((drv/total)*100):0;
  const pBrk=allKnown?Math.round((brk/total)*100):0;
  const pUnd=allKnown?Math.max(0,100-pDrv-pBrk):(total>0?Math.max(0,100-pDrv):0);
  const statusText=allKnown?`מתועד ${Math.min(100,pDrv+pBrk)}%`:'תיעוד חלקי';
  const statusCls=allKnown?'sd-ops-pill-ok':'sd-ops-pill-warn';
  const hasSplitGap=split.returned && split.gapMinutes!==null;
  return `<div class="sd-ops-wrap">
    <div class="sd-ops-head">
      <div class="sd-ops-title-wrap">
        <span class="sd-ops-head-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3 2 6M22 6l-3-3M10 2h4"/></svg></span>
        <h3>זמני נהיגה והפסקות</h3>
      </div>
      <span class="sd-ops-pill ${statusCls}">${statusText}</span>
    </div>
    ${total>0?`<div class="sd-ops-bar-wrap">
      <div class="sd-ops-bar" role="img" aria-label="חלוקת זמן משמרת">
        ${pDrv>0?`<span class="sd-seg-drv" style="width:${pDrv}%"></span>`:''}
        ${allKnown && pBrk>0?`<span class="sd-seg-brk" style="width:${pBrk}%"></span>`:''}
        ${pUnd>0?`<span class="${allKnown?'sd-seg-und':'sd-seg-unk'}" style="width:${pUnd}%"></span>`:''}
      </div>
      <div class="sd-ops-legend">
        <span>${pDrv}% נהיגה</span>
        ${allKnown?`<span>${pBrk}% הפסקות</span><span>${pUnd}% לא מתועד</span>`:`<span>${pUnd}% טרם תועד</span>`}
      </div>
    </div>`:''}
    <div class="ops-metrics ${hasSplitGap?'ops-metrics-4':'ops-metrics-3'}">
      <div class="ops-metric ops-m-drv">
        <svg class="ops-m-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 18l-2 3M16 18l2 3"/></svg>
        <strong dir="ltr">${fmtMin(m.driving)}</strong>
        <span>נהיגה מתועדת</span>
      </div>
      <div class="ops-metric ${m.breaksKnown?'ops-m-brk':'ops-m-unk'}">
        <svg class="ops-m-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><path d="M6 2v2M10 2v2M14 2v2"/></svg>
        <strong ${m.breaksKnown?'dir="ltr"':''}>${m.breaksKnown?fmtMin(m.breakMinutes):'לא ידוע'}</strong>
        <span>הפסקות בין סיבובים</span>
      </div>
      ${hasSplitGap?`<div class="ops-metric ops-m-split">
        <svg class="ops-m-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg>
        <strong dir="ltr">${fmtMin(split.gapMinutes)}</strong>
        <span>הפסקת פיצול</span>
      </div>`:''}
      <div class="ops-metric ${m.undocumented===null?'ops-m-unk-warn':'ops-m-und'}">
        <svg class="ops-m-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5M12 16h.01"/></svg>
        <strong ${m.undocumented!==null?'dir="ltr"':''}>${m.undocumented===null?'לא ידוע':fmtMin(m.undocumented)}</strong>
        <span>זמן לא מתועד</span>
      </div>
    </div>
    <div class="sd-ops-foot">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>
      <span>מחושב אוטומטית מהסיבובים והסריקות המתועדים במשמרת.</span>
    </div>
  </div>`;
}
function shiftLiveState(sh,now=new Date()){
  if(!sh?.date||!sh?.start||isLeaveShift(sh)) return {visible:false,state:'none'};
  const [y,m,d]=String(sh.date).split('-').map(Number);
  if(!y||!m||!d) return {visible:false,state:'none'};
  const mk=(hm,minAfter=null)=>{
    if(!hm) return null;
    const [hh,mm]=String(hm).split(':').map(Number);
    if(Number.isNaN(hh)||Number.isNaN(mm)) return null;
    const dt=new Date(y,m-1,d,hh,mm,0,0);
    if(minAfter && dt<=minAfter) dt.setDate(dt.getDate()+1);
    return dt;
  };
  const inRange=(a,b)=>!!(a && b && now>=a && now<=b);

  if(sh.dayType==='split'){
    const s=splitShiftInfo(sh);
    if(s.returned){
      const s1=mk(s.start1), e1=mk(s.end1,s1);
      const s2=mk(s.start2,e1), e2=mk(s.end2,s2);
      if(inRange(s1,e1) || inRange(s2,e2)) return {visible:true,state:'working'};
      if(e1 && s2 && now>e1 && now<s2) return {visible:true,state:'split_break'};
      return {visible:false,state:'outside'};
    }
    // Provisional DD split or actual no-return: use currently known outer times.
    const a=mk(sh.start), b=mk(sh.end,a);
    return {visible:inRange(a,b),state:inRange(a,b)?'working':'outside'};
  }

  const a=mk(sh.start), b=mk(sh.end,a);
  return {visible:inRange(a,b),state:inRange(a,b)?'working':'outside'};
}

function currentLiveShift(now=new Date()){
  const today=localDateIso(now);
  const yesterday=addDaysIso(today,-1);
  const candidates=shifts
    .filter(sh=>sh && (sh.date===today || sh.date===yesterday))
    .sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.start||'').localeCompare(String(b.start||'')));
  return candidates.find(sh=>shiftLiveState(sh,now).visible)||null;
}
function hasOpenOverlayOrModal(){
  if(document.querySelector('.modal:not(.hidden), .app-lock-overlay:not(.hidden)')) return true;
  const dialogs=document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
  for(const el of dialogs){
    if(el.id==='liveQuickMenu' || el.closest('#liveQuickFabWrap')) continue;
    if(!el.closest('.hidden')) return true;
  }
  return false;
}
function shouldSuppressLiveQuickFab(){
  const onSettings=!!($('settings') && !$('settings').classList.contains('hidden'));
  const onCompare=document.body.classList.contains('on-compare-page') || !!($('companyComparePage') && !$('companyComparePage').classList.contains('hidden'));
  const hasSelection=typeof selectedShiftIds!=='undefined' && selectedShiftIds.size>0;
  return onSettings || onCompare || hasSelection || hasOpenOverlayOrModal();
}
function syncLiveQuickFabVisibility(){
  const wrap=$('liveQuickFabWrap');
  if(!wrap) return;
  const suppress=shouldSuppressLiveQuickFab();
  wrap.classList.toggle('live-fab-suppressed',suppress);
  if(suppress) closeLiveQuickMenu();
}
function closeLiveQuickMenu(){
  $('liveQuickMenu')?.classList.add('hidden');
  $('liveQuickMenu')?.setAttribute('aria-hidden','true');
  $('liveQuickFab')?.setAttribute('aria-expanded','false');
}
function liveQuickAction(kind,shiftId,tripId=''){
  closeLiveQuickMenu();
  if(kind==='trip') openTripModal(shiftId);
  else if(kind==='finish') finishActiveTripNow(shiftId,tripId);
  else if(kind==='report') openReportModal(shiftId);
  else if(kind==='approval') openApprovalModal(shiftId);
  else if(kind==='edit') editShift(shiftId);
}
function refreshLiveQuickActions(){
  const wrap=$('liveQuickFabWrap'),menu=$('liveQuickMenu'); if(!wrap||!menu)return;
  const sh=currentLiveShift();
  if(!sh){wrap.classList.add('hidden');closeLiveQuickMenu();return;}
  wrap.classList.remove('hidden');
  syncLiveQuickFabVisibility();
  const trips=normalizedTrips(sh);
  const active=activeTripForShift(sh), nextPlanned=nextUnstartedPlannedTrip(sh);
  const activeIdx=active ? trips.findIndex(t=>t.id===active.id) : -1;
  const tripOnclick=(!active && nextPlanned)
    ? `startPlannedTripNow('${sh.id}','${nextPlanned.id}');closeLiveQuickMenu()`
    : `liveQuickAction('trip','${sh.id}')`;
  const tripLabel=(!active && nextPlanned)?`התחל סיבוב ${escapeHtml(nextPlanned.plannedStart)}`:'התחל / הוסף סיבוב';
  menu.innerHTML=`
    <div class="lqm-card">
      <div class="lqm-head">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>
        <span>פעולות מהירות ותוספות</span>
      </div>
      <div class="lqm-grid">
        <button type="button" class="lqm-tile lqm-t-pri" onclick="${tripOnclick}">
          <span class="lqm-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 18l-2 3M16 18l2 3M8.5 14.5h.01M15.5 14.5h.01"/></svg></span>
          <span class="lqm-lbl">${tripLabel}</span>
        </button>
        <button type="button" class="lqm-tile lqm-t-warn" onclick="liveQuickAction('report','${sh.id}')">
          <span class="lqm-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 9v4M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg></span>
          <span class="lqm-lbl">דוח נהג</span>
        </button>
        <button type="button" class="lqm-tile lqm-t-suc" onclick="liveQuickAction('approval','${sh.id}')">
          <span class="lqm-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/></svg></span>
          <span class="lqm-lbl">אישור / שינוי</span>
        </button>
        <button type="button" class="lqm-tile lqm-t-sec" onclick="liveQuickAction('edit','${sh.id}')">
          <span class="lqm-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg></span>
          <span class="lqm-lbl">תוספות ובונוס</span>
        </button>
      </div>
      ${active?`<div class="lqm-active-strip">
        <div class="lqm-active-info">
          <span class="lqm-pulse-dot" aria-hidden="true"></span>
          <span>סיבוב ${activeIdx>=0?activeIdx+1:''} פעיל · <b dir="ltr">${escapeHtml(active.startTime||'—')}</b></span>
        </div>
        <button type="button" class="lqm-stop-btn" onclick="liveQuickAction('finish','${sh.id}','${active.id}')">סיים סיבוב</button>
      </div>`:''}
    </div>`;
}
function toggleLiveQuickMenu(){
  refreshLiveQuickActions();
  const menu=$('liveQuickMenu'),fab=$('liveQuickFab'),wrap=$('liveQuickFabWrap');
  if(!menu||!wrap||wrap.classList.contains('hidden')||wrap.classList.contains('live-fab-suppressed'))return;
  const open=menu.classList.contains('hidden');
  menu.classList.toggle('hidden',!open);menu.setAttribute('aria-hidden',open?'false':'true');
  fab?.setAttribute('aria-expanded',open?'true':'false');
}
window.liveQuickAction=liveQuickAction;
window.syncLiveQuickFabVisibility=syncLiveQuickFabVisibility;
(function initLiveQuickFabObserver(){
  if(typeof MutationObserver==='undefined') return;
  let scheduled=false;
  const schedule=()=>{
    if(scheduled) return;
    scheduled=true;
    queueMicrotask(()=>{ scheduled=false; syncLiveQuickFabVisibility(); });
  };
  const attrObs=new MutationObserver(schedule);
  const attach=node=>{
    if(!(node instanceof Element)) return;
    if(node.matches('.modal, .app-lock-overlay, [role="dialog"], [role="alertdialog"], #settings, #companyComparePage')){
      if(node.id!=='liveQuickMenu' && !node.closest('#liveQuickFabWrap')){
        attrObs.observe(node,{attributes:true,attributeFilter:['class','hidden','aria-hidden']});
      }
    }
  };
  const bindAll=()=>{
    document.querySelectorAll('.modal, .app-lock-overlay, [role="dialog"], [role="alertdialog"], #settings, #companyComparePage').forEach(attach);
    const bodyObs=new MutationObserver(muts=>{
      let hit=false;
      for(const m of muts){
        m.addedNodes.forEach(n=>{
          if(n instanceof Element){
            attach(n);
            if(n.matches('.modal, .app-lock-overlay, [role="dialog"], [role="alertdialog"]')) hit=true;
          }
        });
        if(m.removedNodes.length) hit=true;
      }
      if(hit) schedule();
    });
    if(document.body) bodyObs.observe(document.body,{childList:true});
    syncLiveQuickFabVisibility();
  };
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',bindAll,{once:true});
  else bindAll();
})();
function clockFromAbsMin(absMin){
  const m=((Math.round(absMin)%1440)+1440)%1440;
  return `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
}

function liveShiftExtensionInfo(sh){
  if(!sh || isLeaveShift(sh) || !sh.date || !sh.start || !sh.end) return null;
  const range=shiftAbsoluteRange(sh);
  if(!range) return null;
  const isSplit=sh.dayType==='split';
  const breakMin=Number(sh.breakMin||0);

  let maxBy12h=null;
  if(!isSplit) maxBy12h=range.startAbs+720+breakMin;

  let maxByRest=null;
  let nextStartStr='';
  const nextRest=nextDayRestInfo(sh);
  if(nextRest && Number.isFinite(nextRest.nextStartAbs)){
    maxByRest=nextRest.nextStartAbs-480;
    nextStartStr=nextRest.nextShift?.start || '';
  }

  if(maxBy12h===null && maxByRest===null) return null;

  let limitAbs, reason;
  if(maxBy12h!==null && maxByRest!==null){
    if(maxByRest < maxBy12h){
      limitAbs=maxByRest;
      reason=`8 שע׳ מנוחה לפני מחר (${nextStartStr})`;
    }else if(maxBy12h < maxByRest){
      limitAbs=maxBy12h;
      reason='תקרת 12 שע׳ עבודה';
    }else{
      limitAbs=maxBy12h;
      reason=`תקרת 12 שע׳ ומנוחה למחר (${nextStartStr})`;
    }
  }else if(maxByRest!==null){
    limitAbs=maxByRest;
    reason=`8 שע׳ מנוחה לפני מחר (${nextStartStr})`;
  }else{
    limitAbs=maxBy12h;
    reason='תקרת 12 שע׳ עבודה';
  }

  const startClockMin=toMin(sh.start);
  const dayStart=range.startAbs-startClockMin;
  const nowRel=timelineSortMinute(localTimeHm(),sh.start);
  const nowAbs=dayStart+nowRel;
  const limitClock=clockFromAbsMin(limitAbs);
  const extraFromEnd=limitAbs-range.endAbs;

  if(nowAbs>limitAbs){
    return {
      cls:'ext-warn',
      left:`⚠ עברת את שעת הגבול (${limitClock})`,
      right:reason
    };
  }
  if(extraFromEnd<0){
    return {
      cls:'ext-warn',
      left:`⚠ המשמרת חורגת ב־${fmtMin(Math.abs(extraFromEnd))} מהמותר (עד ${limitClock})`,
      right:reason
    };
  }
  if(extraFromEnd===0){
    return {
      cls:'ext-tight',
      left:`⏱ אפשר למשוך עד ${limitClock} (אין מרווח הארכה)`,
      right:reason
    };
  }
  if(extraFromEnd<60){
    return {
      cls:'ext-tight',
      left:`⏱ אפשר להאריך היום עד ${limitClock} (+${fmtMin(extraFromEnd)})`,
      right:reason
    };
  }
  return {
    cls:'ext-ok',
    left:`✅ אפשר להאריך היום עד ${limitClock} (+${fmtMin(extraFromEnd)})`,
    right:reason
  };
}

function liveNextTripCountdownInfo(sh, active){
  if(!sh || !sh.start) return null;
  const nowMin=timelineSortMinute(localTimeHm(),sh.start);
  if(active){
    if(!active.plannedEnd) return null;
    let pe=timelineSortMinute(active.plannedEnd,sh.start);
    if(active.startTime && pe<timelineSortMinute(active.startTime,sh.start)) pe+=1440;
    const diff=pe-nowMin;
    const dest=active.endPoint?` · ${active.endPoint}`:'';
    if(diff>0) return {overdue:false, left:`🚆 סיבוב פעיל מסתיים בעוד ${fmtMin(diff)}`, right:`מתוכנן ${active.plannedEnd}${dest}`};
    if(diff===0) return {overdue:false, left:'🚆 סיום סיבוב מתוכנן עכשיו', right:`${active.plannedEnd}${dest}`};
    return {overdue:true, left:`⏰ סיבוב פעיל באיחור של ${fmtMin(Math.abs(diff))}`, right:`מתוכנן ${active.plannedEnd}${dest}`};
  }
  const next=nextUnstartedPlannedTrip(sh);
  if(!next || !next.plannedStart) return null;
  const ps=timelineSortMinute(next.plannedStart,sh.start);
  const diff=ps-nowMin;
  const route=next.startPoint ? `${next.startPoint}${next.endPoint?` ← ${next.endPoint}`:''}` : '';
  const right=`${next.plannedStart}${route?` · ${route}`:''}`;
  if(diff>0) return {overdue:false, left:`⏳ סיבוב הבא בעוד ${fmtMin(diff)}`, right};
  if(diff===0) return {overdue:false, left:'⏳ הסיבוב הבא יוצא עכשיו', right};
  return {overdue:true, left:`⏰ יציאה מתוכננת עברה לפני ${fmtMin(Math.abs(diff))}`, right};
}

function liveShiftPanelHtml(sh){
  const live=shiftLiveState(sh);
  if(!live.visible) return '';

  const active=activeTripForShift(sh);
  const m=shiftOperationalMetrics(sh,{live:true});
  const isSplitBreak=live.state==='split_break';
  const statusText=isSplitBreak?'בהפסקת פיצול':'במשמרת';
  const tripCd=liveNextTripCountdownInfo(sh,active);
  const extInfo=liveShiftExtensionInfo(sh);
  const intelPills=[];
  if(tripCd){
    intelPills.push(`<div class="live-intel-pill next-trip${tripCd.overdue?' overdue':''}"><span>${escapeHtml(tripCd.left)}</span><span class="td-intel-sub">${escapeHtml(tripCd.right)}</span></div>`);
  }
  if(extInfo){
    intelPills.push(`<div class="live-intel-pill ${extInfo.cls}"><span>${escapeHtml(extInfo.left)}</span><span class="td-intel-sub">${escapeHtml(extInfo.right)}</span></div>`);
  }

  const nextPlan=nextUnstartedPlannedTrip(sh);
  return `<section class="live-shift-panel td-live-card" aria-label="סטטוס משמרת חי">
    <div class="live-shift-head td-live-head">
      <div class="td-live-head-start">
        <span class="td-live-dot${isSplitBreak?' is-split':''}" aria-hidden="true"></span>
        <div class="td-live-title-wrap">
          <strong>סטטוס משמרת חי</strong>
          <span class="td-live-status-pill ${isSplitBreak?'is-split':'is-ok'}">${statusText}</span>
        </div>
      </div>
      <span class="filter-count td-clock-pill" dir="ltr">${escapeHtml(localTimeHm())}</span>
    </div>
    <div class="live-shift-grid td-stats-grid">
      <div class="live-stat td-stat-tile">
        <span class="td-stat-lbl"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>זמן במשמרת עד עכשיו</span></span>
        <strong dir="ltr">${fmtMin(m.baseWork)}</strong>
      </div>
      <div class="live-stat td-stat-tile">
        <span class="td-stat-lbl"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 11h16M8 17l-2 4M16 17l2 4M9 14h.01M15 14h.01"/></svg><span>סיבובים</span></span>
        <strong dir="ltr">${normalizedTrips(sh).length}</strong>
      </div>
      <div class="live-stat td-stat-tile">
        <span class="td-stat-lbl"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l2.5 1.5"/></svg><span>נהיגה מתועדת</span></span>
        <strong dir="ltr">${fmtMin(m.driving)}</strong>
      </div>
      <div class="live-stat td-stat-tile">
        <span class="td-stat-lbl"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/></svg><span>הפסקות</span></span>
        <strong ${m.breaksKnown?'dir="ltr"':''} class="${m.breaksKnown?'':'is-muted'}">${m.breaksKnown?fmtMin(m.breakMinutes):'לא ידוע'}</strong>
      </div>
    </div>
    ${intelPills.length?`<div class="live-intel-stack td-intel-stack">${intelPills.join('')}</div>`:''}
    ${active?`<div class="active-trip-card td-trip-action-card is-running">
      <div class="active-trip-title td-running-title"><span class="td-live-dot td-dot-sm" aria-hidden="true"></span><span>סיבוב פעיל · ${escapeHtml(active.startPoint||'')}</span></div>
      <div class="active-trip-meta">התחיל <span dir="ltr">${escapeHtml(active.startTime||'—')}</span> · זמן שחלף <span dir="ltr">${fmtMin(tripElapsedMinutes(sh,active))}</span>${active.rb?` · ${escapeHtml(active.rb)}`:''}${active.trainNumber?` · רכבת ${escapeHtml(active.trainNumber)}`:''}</div>
      <div class="active-trip-actions td-running-actions">
        <button type="button" class="primary td-stop-trip-btn" onclick="finishActiveTripNow('${sh.id}','${active.id}')"><svg class="td-ic-fill" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg><span>סיים סיבוב עכשיו</span></button>
        <button type="button" class="secondary td-edit-trip-btn" onclick="openTripModal('${sh.id}','${active.id}')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span>עריכה</span></button>
      </div>
    </div>`:`<div class="active-trip-card td-trip-action-card is-idle">
      <div class="active-trip-title">אין סיבוב פעיל כרגע</div>
      <div class="active-trip-meta">${isSplitBreak?'אתה כרגע בהפסקת פיצול. אפשר להתחיל את החצי סיבוב הבא בלחיצה אחת.':'אפשר להתחיל את החצי סיבוב הבא בלחיצה אחת.'}</div>
      ${nextPlan?`<button type="button" class="primary td-start-trip-btn" onclick="startPlannedTripNow('${sh.id}','${nextPlan.id}')"><svg class="td-ic-fill" viewBox="0 0 24 24" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>התחל סיבוב מתוכנן ${escapeHtml(nextPlan.plannedStart)}</span></button>`:`<button type="button" class="primary td-start-trip-btn" onclick="openTripModal('${sh.id}')"><svg class="td-ic-fill" viewBox="0 0 24 24" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>התחל סיבוב</span></button>`}
    </div>`}
  </section>`;
}

function liveShiftQuickBarHtml(sh, isLeave=false){
  if(!sh) return '';
  if(isLeave){
    return `<div class="live-quick-bar live-quick-bar-slim">
      <button type="button" class="secondary live-quick-edit-btn m3-btn-icon" style="width:100%" onclick="editShift('${sh.id}')">${materialIcon('edit','m3-ic-wrap')}<span>עריכת משמרת</span></button>
    </div>`;
  }
  const loop=sh.extraLoopType||(sh.extraLoop?'full':'none');
  const night=sh.nightLineType||(sh.nightLine2?'to2':(sh.nightLine3?'to3':'none'));
  const chip=(field,val,label,active)=>`<button type="button" class="live-quick-chip${active?' active':''}" aria-pressed="${active?'true':'false'}" onclick="toggleLiveShiftExtra('${sh.id}','${field}','${val}')">${active?'✓ ':''}${label}</button>`;
  return `<div class="live-quick-bar">
    <div class="live-quick-bar-head">
      <span class="live-quick-bar-title">תוספות ועריכה מהירה</span>
      <button type="button" class="secondary live-quick-edit-btn m3-btn-icon" onclick="editShift('${sh.id}')">${materialIcon('edit','m3-ic-wrap')}<span>עריכת משמרת</span></button>
    </div>
    <div class="live-quick-bar-row">
      <span class="live-quick-row-label">תוספת סיבוב</span>
      <div class="live-quick-chips live-quick-chips-2">
        ${chip('extraLoopType','half','חצי סיבוב',loop==='half')}
        ${chip('extraLoopType','full','סיבוב מלא',loop==='full')}
      </div>
    </div>
    <div class="live-quick-bar-row">
      <span class="live-quick-row-label">קווי לילה</span>
      <div class="live-quick-chips live-quick-chips-3">
        ${chip('nightLineType','to2','עד 02:00',night==='to2')}
        ${chip('nightLineType','to3','עד 03:00',night==='to3')}
        ${chip('nightLineType','over3','מעל 03:00',night==='over3')}
      </div>
    </div>
  </div>`;
}

window.toggleLiveShiftExtra=(shiftId,field,value)=>{
  const sh=shifts.find(x=>x.id===shiftId);
  if(!sh || isLeaveShift(sh)) return;
  if(field!=='extraLoopType' && field!=='nightLineType') return;
  const cur=field==='extraLoopType'
    ? (sh.extraLoopType||(sh.extraLoop?'full':'none'))
    : (sh.nightLineType||(sh.nightLine2?'to2':(sh.nightLine3?'to3':'none')));
  const snap={extraLoopType:sh.extraLoopType,extraLoop:sh.extraLoop,nightLineType:sh.nightLineType,nightLine2:sh.nightLine2,nightLine3:sh.nightLine3};
  sh[field]=(cur===value)?'none':value;
  if(field==='extraLoopType') delete sh.extraLoop;
  if(field==='nightLineType'){ delete sh.nightLine2; delete sh.nightLine3; }
  if(!persistShiftsSafely(()=>{
    Object.keys(snap).forEach(k=>{
      if(snap[k]===undefined) delete sh[k];
      else sh[k]=snap[k];
    });
  })) return;
  hapticFeedback('tap');
  renderSummary();
  if(typeof renderPayslipComparison==='function') renderPayslipComparison();
  refreshShiftViewsInPlace(sh.id);
  window.dispatchEvent(new CustomEvent('salary-shift-changed',{
    detail:{action:'upsert',shiftId:sh.id}
  }));
};

function quickActionsHtml(sh){
  return `<div class="shift-quick-actions">
    <button type="button" class="primary" onclick="openTripModal('${sh.id}')">${materialIcon("trip")}<span>סיבוב</span></button>
    <button type="button" class="primary" onclick="openReportModal('${sh.id}')">${materialIcon("report")}<span>דוח</span></button>
    <button type="button" class="secondary" onclick="openApprovalModal('${sh.id}')">${materialIcon("approval")}<span>אישור / שינוי</span></button>
  </div>`;
}
function shiftTimelineHtml(sh, {forPrint=false}={}){
  const c=calcShift(sh), items=[];
  const push=(time,title,meta='',kind='event',onclick='',bodyHtml='')=>{
    if(!time) return;
    items.push({time,title,meta,kind,onclick,bodyHtml,sort:timelineSortMinute(time,sh.start)});
  };

  if(sh.dayType==='split' && !c.provisional){
    push(sh.start,'כניסה 1','תחילת החלק הראשון','start');
    push(sh.splitEnd1||sh.end,'יציאה 1','סיום החלק הראשון','end');
    if(c.splitReturned){
      const gapMeta=`הפסקת פיצול ${fmtMin(c.splitGapMinutes)}${c.splitGapOk?'':' · פחות מ־3 שעות — לבדוק מול הסדרן'}`;
      push(sh.splitEnd1||sh.end,'הפסקת פיצול',gapMeta,c.splitGapOk?'gap':'warning');
      push(sh.splitStart2,'כניסה 2','חזרה לחלק השני','start');
      push(sh.splitEnd2,'יציאה 2',`סיום המשמרת · +1:00 שעת פיצול לתשלום`,'end');
    }else if(c.didNotReturn){
      push(sh.splitEnd1||sh.end,'סיום בפועל','לא חזר לחלק השני · ללא תוספת שעת פיצול','end');
    }
  }else{
    push(sh.start,sh.dayType==='split'?'תחילת DD':'תחילת משמרת',c.provisional?'שעות הפיצול טרם עודכנו — חישוב זמני לפי DD':'','start');
    push(sh.end,sh.dayType==='split'?'סוף DD מתוכנן':'סיום משמרת',c.provisional?'יש לעדכן את שעות הפיצול ביום המשמרת':'','end');
  }

  normalizedTrips(sh).slice().sort((a,b)=>timelineSortMinute(a.plannedStart||a.startTime,sh.start)-timelineSortMinute(b.plannedStart||b.startTime,sh.start)).forEach((t,i)=>{
    const time=t.startTime||t.plannedStart;
    const {empty,bodyHtml}=tripStructuredCardContent(sh,t,i);
    push(time,`${empty?'נסיעה ריקה':'סיבוב'} ${i+1}`,'',empty?'empty':'commercial',`openTripModal('${sh.id}','${t.id}')`,bodyHtml);
  });
  normalizedPlannedEvents(sh).forEach(e=>{
    const x=effectivePlannedEvent(sh,e);
    const moved=x.delayMinutes?` · הוזז ${x.delayMinutes>0?'+':''}${x.delayMinutes} דק׳ בעקבות סיום הנסיעה בפועל`:'';
    push(x.effectiveStart,e.type,`${x.effectiveStart}–${x.effectiveEnd}${moved}`,'event','');
  });
  const breakInfo=shiftBreakInfo(sh);
  if(breakInfo.known){
    breakInfo.gaps.forEach(g=>push(g.time,g.afterScan?'הפסקה אחרי סריקה':'הפסקה בין סיבובים',`${fmtMin(g.minutes)} · עד ${g.endTime}`,'gap'));
  }
  normalizedReports(sh).forEach(r=>{
    const trip=r.tripId&&tripById(sh,r.tripId);
    const meta=[r.type||'דוח נהג',trip?tripLabel(trip):'',r.description||''].filter(Boolean).join(' · ');
    push(r.eventTime,'דוח נהג',meta,'report',`openReportModal('${sh.id}','${r.id}')`);
  });
  normalizedApprovals(sh).forEach(a=>{
    const time=timelineClockFromIso(a.createdAt);
    const meta=[a.what||'',a.approvedBy?`באישור ${a.approvedBy}`:'',a.note||''].filter(Boolean).join(' · ');
    push(time,'אישור / שינוי',meta,'approval',`openApprovalModal('${sh.id}','${a.id}')`);
  });

  items.sort((a,b)=>a.sort-b.sort || a.title.localeCompare(b.title,'he'));
  if(forPrint){
    if(!items.length) return `<p class="print-tl-empty">אין עדיין אירועים להצגה בציר הזמן.</p>`;
    return `<div class="print-timeline">${items.map(x=>`<div class="print-tl-item print-tl-kind-${escapeHtml(x.kind||'event')}">
      <span class="print-tl-dot" aria-hidden="true"></span>
      <div class="print-tl-time" dir="ltr">${escapeHtml(x.time)}</div>
      <div class="print-tl-card">
        ${x.bodyHtml || `<div class="print-tl-title">${escapeHtml(x.title)}</div>${x.meta?`<div class="print-tl-meta">${escapeHtml(x.meta)}</div>`:''}`}
      </div>
    </div>`).join('')}</div>`;
  }
  if(!items.length) return `<div class="tl-empty-card"><span class="tl-empty-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg></span><p class="tl-empty-text">אין עדיין אירועים להצגה בציר הזמן.</p></div>`;
  const tlIcons={
    event:'<svg class="tl-kind-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    report:'<svg class="tl-kind-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    approval:'<svg class="tl-kind-ic tl-kind-ic-lg" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    chevron:'<svg class="tl-chevron-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>'
  };
  const renderCardBody=x=>{
    if(x.bodyHtml) return x.bodyHtml;
    const t=escapeHtml(x.title), m=x.meta?escapeHtml(x.meta):'', tm=escapeHtml(x.time);
    if(x.kind==='start'||x.kind==='end'){
      return `<div class="tl-milestone-row"><div class="tl-milestone-main"><div class="timeline-title">${t}</div>${m?`<div class="timeline-meta">${m}</div>`:''}</div><span class="tl-time-pill" dir="ltr">${tm}</span></div>`;
    }
    if(x.kind==='gap'){
      return `<div class="tl-gap-row"><div class="timeline-title">${t}</div>${m?`<div class="timeline-meta" dir="ltr">${m}</div>`:''}</div>`;
    }
    if(x.kind==='event'){
      return `<div class="tl-event-head"><div class="timeline-title">${t}</div>${tlIcons.event}</div>${m?`<div class="timeline-meta">${m}</div>`:''}`;
    }
    if(x.kind==='report'){
      return `<div class="tl-action-row"><div class="tl-action-main"><div class="tl-icon-title">${tlIcons.report}<div class="timeline-title">${t}</div></div>${m?`<div class="timeline-meta">${m}</div>`:''}</div>${x.onclick?tlIcons.chevron:''}</div>`;
    }
    if(x.kind==='approval'){
      return `<div class="tl-action-row"><div class="tl-action-main"><div class="timeline-title">${t}</div>${m?`<div class="timeline-meta">${m}</div>`:''}</div>${tlIcons.approval}</div>`;
    }
    return `<div class="timeline-title">${t}</div>${m?`<div class="timeline-meta">${m}</div>`:''}`;
  };
  return `<div class="shift-timeline">${items.map((x,idx)=>`<div class="timeline-item timeline-${escapeHtml(x.kind||'event')}" style="--tl-idx:${Math.min(idx,10)}">
    <div class="timeline-time" dir="ltr">${escapeHtml(x.time)}</div>
    <div class="timeline-rail" aria-hidden="true"><span class="timeline-dot"></span><span class="timeline-line"></span></div>
    <div class="timeline-card ${x.onclick?'clickable':''}" ${x.onclick?`onclick="${x.onclick}" role="button" tabindex="0"`:''}>
      ${renderCardBody(x)}
    </div>
  </div>`).join('')}</div>`;
}

function shiftRouteEndpoints(sh){
  const ovStart=String(sh?.customStartLocation||'').trim();
  const ovEnd=String(sh?.customEndLocation||'').trim();
  let start=sh?.dispatcherLocationOverride ? ovStart : '';
  let end=sh?.dispatcherLocationOverride ? ovEnd : '';
  if(start && end) return {start,end};

  const trips=normalizedTrips(sh).filter(t=>t && (t.startPoint||t.endPoint));
  if(trips.length){
    const sorted=trips.slice().sort((a,b)=>{
      const at=a.plannedStart||a.startTime||'';
      const bt=b.plannedStart||b.startTime||'';
      return timelineSortMinute(at,sh.start)-timelineSortMinute(bt,sh.start);
    });
    const first=sorted.find(t=>t.startPoint)||sorted[0];
    const last=[...sorted].reverse().find(t=>t.endPoint)||sorted[sorted.length-1];
    if(!start) start=first?.startPoint||'';
    if(!end) end=last?.endPoint||'';
  }
  if((!start || !end) && sh?.ddType && sh?.ddNumber!==undefined && sh?.ddNumber!==''){
    const duty=resolveDdSchedule(sh.date,sh.ddType,sh.ddNumber,shiftLine(sh));
    const acts=Array.isArray(duty?.activities)?duty.activities:[];
    const driveActs=acts.filter(a=>a && (a.type==='נסיעה מסחרית'||a.type==='נסיעה ריקה') && (a.from||a.to));
    const pool=driveActs.length?driveActs:acts.filter(a=>a && (a.from||a.to));
    if(pool.length){
      if(!start) start=(pool.find(a=>a.from)||pool[0])?.from||'';
      if(!end) end=([...pool].reverse().find(a=>a.to)||pool[pool.length-1])?.to||'';
    }
  }
  if(!start && ovStart) start=ovStart;
  if(!end && ovEnd) end=ovEnd;
  return {start,end};
}

function openShiftDetails(id,{historyMode='push'}={}){
  const sh=shifts.find(x=>x.id===id);
  if(!sh) return;
  const c=calcShift(sh);
  const isLeave=!!c.isLeave;
  const breakInfo=isLeave?{known:false,minutes:0}:shiftBreakInfo(sh);
  const routeEndpoints=isLeave?{start:'',end:''}:shiftRouteEndpoints(sh);
  const dayLabel=isLeave
    ? leaveTypeLabel(c.type)
    : (sh.dayType==='split'?'פיצול':({regular:'רגיל',friday:'שישי',saturday:'שבת',holiday:'חג'}[c.type]||''));
  const isSaturday=c.type==='saturday';
  const hasDd=!isLeave && sh.ddType && sh.ddNumber!=='';
  const ddCode=hasDd?displayDdNumber(sh.ddType,sh.ddNumber):'';
  const lineName=lineLabel(shiftLine(sh));

  // Header: date + weekday + instant Edit & PDF buttons (no scrolling needed)
  if($('shiftDetailsPageEyebrow')){
    $('shiftDetailsPageEyebrow').textContent=`פרטי משמרת · ${dayNameHe(sh.date)}`;
  }
  $('shiftDetailsPageTitle').textContent=formatDateHe(sh.date);
  if($('shiftDetailsTopActions')){
    const icsDirty=(sh.icsExportedSeq!==undefined && Number(sh.icsSeq||0)>Number(sh.icsExportedSeq||0));
    const icsLabel=icsDirty ? 'עדכן יומן' : 'יומן';
    $('shiftDetailsTopActions').innerHTML=`
      <button type="button" class="shift-top-btn m3-btn-icon sd-top-cal${icsDirty?' ics-dirty':''}" onclick="exportSingleShiftToIcs('${sh.id}')" title="ייצוא או עדכון משמרת זו בלבד ביומן (.ics)">${materialIcon('calendar','m3-ic-wrap')}<span>${icsLabel}</span></button>
      <button type="button" class="shift-top-btn m3-btn-icon sd-top-edit" onclick="editShiftFromDetails('${sh.id}')">${materialIcon('edit','m3-ic-wrap')}<span>עריכה</span></button>
      <button type="button" class="shift-top-btn m3-btn-icon sd-top-pdf" onclick="exportShiftPdf('${sh.id}')">${materialIcon('pdf','m3-ic-wrap')}<span dir="ltr">PDF</span></button>
    `;
  }

  // Dynamic Hours breakdown rows (only non-zero items)
  const hourRows=[];
  if(isLeave){
    const regHours=Number(getSettings().regularDailyHours||8.4);
    hourRows.push(['יום עבודה בהגדרות',`${regHours} שע׳`]);
    hourRows.push(['אחוז תשלום',`${c.leavePayPct}%`]);
    hourRows.push(['שעות לתשלום',fmtMin(c.grossMinutes)]);
  }else{
    if(!isSaturday && c.regMin>0) hourRows.push(['שעות רגילות',fmtMin(c.regMin)]);
    if(isSaturday && c.grossMinutes>0) hourRows.push(['שבת 225%',fmtMin(c.grossMinutes)]);
    if(c.ot1Min>0) hourRows.push(['שעות נוספות 125%',fmtMin(c.ot1Min)]);
    if(c.ot2Min>0) hourRows.push(['שעות נוספות 150%',fmtMin(c.ot2Min)]);
    if(c.nightMin>0) hourRows.push(['שעות לילה',fmtMin(c.nightMin)]);
    if(c.isSplit) hourRows.push(['עבודה בפועל',fmtMin(c.workedMinutes)]);
    if(c.splitBonusMinutes>0) hourRows.push(['תוספת שעת פיצול','+1:00']);
    if(c.isSplit && c.splitReturned){
      hourRows.push(['הפסקת פיצול',`${fmtMin(c.splitGapMinutes)}${c.splitGapOk?' ✓':' ⚠'}`]);
    }
    if(!hourRows.length) hourRows.push(['סה״כ לתשלום',fmtMin(c.grossMinutes)]);
  }

  // Dynamic Pay breakdown rows (only non-zero items — adapts per shift!)
  const payRows=[];
  if(isLeave){
    if((c.regPay||0)>0) payRows.push([`${dayLabel} (${c.leavePayPct}%)`,detailMoney(c.regPay)]);
  }else{
    if(!isSaturday && (c.regPay||0)>0) payRows.push(['שעות רגילות',detailMoney(c.regPay)]);
    if(isSaturday && (c.regPay||0)>0) payRows.push(['שבת 225%',detailMoney(c.regPay)]);
    if((c.ot1Pay||0)>0) payRows.push(['שעות נוספות 125%',detailMoney(c.ot1Pay)]);
    if((c.ot2Pay||0)>0) payRows.push(['שעות נוספות 150%',detailMoney(c.ot2Pay)]);
    if((c.nightExtra||0)>0) payRows.push(['תוספת לילה',detailMoney(c.nightExtra)]);
  }
  if((c.travel||0)>0) payRows.push(['נסיעות',detailMoney(c.travel)]);
  if((c.perDiem||0)>0) payRows.push(['אש״ל',detailMoney(c.perDiem)]);
  if((c.extraLoopPay||0)>0){
    payRows.push([sh.extraLoopType==='half'?'חצי סיבוב':'סיבוב מלא',detailMoney(c.extraLoopPay)]);
  }
  if((c.nightLinePay||0)>0){
    const nlLabel=sh.nightLineType==='to2'?'קו לילה עד 02:00':(sh.nightLineType==='to3'?'קו לילה עד 03:00':'קו לילה מעל 03:00');
    payRows.push([nlLabel,detailMoney(c.nightLinePay)]);
  }
  if((c.bonus||0)>0) payRows.push(['תוספת ידנית',detailMoney(c.bonus)]);
  if(!payRows.length) payRows.push(['ללא תשלום למשמרת זו',detailMoney(0)]);

  const heroTitle=isLeave
    ? escapeHtml(dayLabel)
    : (hasDd ? `משמרת ${escapeHtml(ddCode)}` : 'משמרת');

  const splitSubline=!isLeave && sh.dayType==='split'
    ? `<div class="shift-split-meta sd-split-pill"><span>חלקי פיצול</span><b dir="ltr">${escapeHtml(sh.start||'—')}–${escapeHtml(sh.splitEnd1||sh.end||'—')}${sh.splitStart2&&sh.splitEnd2?` · ${escapeHtml(sh.splitStart2)}–${escapeHtml(sh.splitEnd2)}`:(sh.splitDidNotReturn?' · לא חזר לחלק שני':' · זמני לפי DD')}</b></div>`
    : '';
  const complianceWarnings=shiftDisplayWarnings(sh);
  const nextRest=isLeave?null:nextDayRestInfo(sh);
  const complianceWarningsHtml=complianceWarnings.length
    ? `<div class="shift-warnings-box" role="alert">${complianceWarnings.map(w=>`<div class="shift-warning-item"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg><span>${escapeHtml(w.detail)}</span></div>`).join('')}</div>`
    : '';
  const shLineKey=shiftLine(sh);

  $('shiftDetailsPageContent').innerHTML=`
    <div class="shift-page-hero shift-hero-v2 ${isLeave?'shift-hero-leave':''}">
      ${isLeave
        ? `<div class="shift-hero-head">
            <div class="sd-leave-title-wrap">
              <span class="sd-leave-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4"/></svg></span>
              <strong class="shift-hero-title">${heroTitle} · <span dir="ltr">${c.leavePayPct}%</span></strong>
            </div>
            <span class="shift-hero-day-badge">${escapeHtml(dayLabel)}</span>
          </div>
          <div class="shift-schedule-box shift-hero-schedule sd-leave-box">
            <div class="shift-schedule-row">
              <div class="shift-leg-place">
                <strong class="shift-leg-loc">שעות משולמות</strong>
                <span class="shift-leg-label">${escapeHtml(dayLabel)} · תשלום ${c.leavePayPct}%</span>
              </div>
              <div class="shift-leg-time sd-leave-hrs">
                <strong class="shift-time-big" dir="ltr">${fmtMin(c.grossMinutes)}</strong>
                <span class="shift-leg-at">שע׳</span>
              </div>
            </div>
          </div>`
        : `<div class="shift-hero-head">
            <div class="shift-hero-title-group">
              <strong class="shift-hero-title">${heroTitle}</strong>
              <div class="sd-hero-badges">
                ${lineName?`<span class="shift-hero-line-badge sd-line-${escapeHtml(shLineKey)}"><i class="sd-line-dot" aria-hidden="true"></i>קו ${escapeHtml(lineName)}</span>`:''}
                ${nextRest?`<span class="shift-rest-badge ${nextRest.status}" title="${escapeHtml(nextRest.title)}">${escapeHtml(nextRest.label)}</span>`:''}
              </div>
            </div>
            ${dayLabel?`<span class="shift-hero-day-badge">${escapeHtml(dayLabel)}</span>`:''}
          </div>
          <div class="shift-schedule-box shift-hero-schedule">
            <div class="sd-hero-rail" aria-hidden="true"><span class="sd-dot-start"></span><span class="sd-dot-line"></span><span class="sd-dot-end"></span></div>
            <div class="sd-hero-rows">
              <div class="shift-schedule-row">
                <div class="shift-leg-place">
                  ${routeEndpoints.start
                    ? `<span class="shift-leg-label">מתחיל</span><strong class="shift-leg-loc">${escapeHtml(routeEndpoints.start)}</strong>`
                    : `<span class="shift-leg-label">התחלה</span><strong class="shift-leg-loc">—</strong>`}
                </div>
                <div class="shift-leg-time">
                  <span class="shift-leg-at">בשעה</span>
                  <strong class="shift-time-big sd-time-start" dir="ltr">${escapeHtml(sh.start||'—')}</strong>
                </div>
              </div>
              <div class="shift-schedule-row">
                <div class="shift-leg-place">
                  ${routeEndpoints.end
                    ? `<span class="shift-leg-label">מסיים</span><strong class="shift-leg-loc">${escapeHtml(routeEndpoints.end)}</strong>`
                    : `<span class="shift-leg-label">סיום</span><strong class="shift-leg-loc">—</strong>`}
                </div>
                <div class="shift-leg-time">
                  <span class="shift-leg-at">בשעה</span>
                  <strong class="shift-time-big" dir="ltr">${escapeHtml(sh.end||'—')}</strong>
                </div>
              </div>
            </div>
          </div>`}
      ${splitSubline}
      ${complianceWarningsHtml}
    </div>

    ${liveShiftQuickBarHtml(sh,isLeave)}

    <div class="shift-detail-cards">
      <details class="shift-detail-accordion sd-brk-card sd-brk-hours">
        <summary>
          <span class="sd-brk-head-start">
            <span class="sd-brk-ic sd-brk-ic-pri" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span>
            <span class="shift-acc-title">${isLeave?'פירוט יום':'פירוט שעות'}</span>
          </span>
          <span class="shift-acc-end">
            <strong class="shift-acc-val sd-brk-pill-pri" dir="ltr">${fmtMin(c.grossMinutes)}</strong>
            <span class="shift-acc-chevron" aria-hidden="true"></span>
          </span>
        </summary>
        <div class="shift-breakdown-list">
          ${hourRows.map(([k,v])=>`<div class="shift-breakdown-row ${String(k).includes('נוספות')?'is-ot':''}"><span>${escapeHtml(k)}</span><strong dir="ltr">${escapeHtml(v)}</strong></div>`).join('')}
          ${c.isSplit&&c.provisional?`<div class="shift-detail-card-sub">חישוב זמני לפי שעות ה־DD — שעות הפיצול טרם עודכנו</div>`:''}
          ${c.isSplit&&c.didNotReturn?`<div class="shift-detail-card-sub">לא חזר לחלק השני — ללא תוספת שעה</div>`:''}
          ${c.isSplit&&c.splitReturned&&!c.splitGapOk?`<div class="split-detail-warning">⚠ הפסקת פיצול קצרה מ־3 שעות — לבדוק מול הסדרן</div>`:''}
        </div>
      </details>

      <details class="shift-detail-accordion sd-brk-card sd-brk-pay">
        <summary>
          <span class="sd-brk-head-start">
            <span class="sd-brk-ic sd-brk-ic-suc" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M16 12h.01M2 10h20"/></svg></span>
            <span class="shift-acc-title">פירוט שכר</span>
          </span>
          <span class="shift-acc-end">
            <strong class="shift-acc-val sd-brk-pill-suc" dir="ltr">${detailMoney(c.pay||0)}</strong>
            <span class="shift-acc-chevron" aria-hidden="true"></span>
          </span>
        </summary>
        <div class="shift-breakdown-list">
          ${payRows.map(([k,v])=>`<div class="shift-breakdown-row ${String(k).includes('נוספות')?'is-ot-pay':(String(k).includes('ידנית')?'is-bonus-pay':'')}"><span>${escapeHtml(k)}</span><strong dir="ltr">${escapeHtml(v)}</strong></div>`).join('')}
        </div>
      </details>

      ${isLeave?'':`<div class="shift-detail-wide sd-ops-card">
        ${operationalMetricsHtml(sh)}
      </div>`}
    </div>

    ${isLeave?'':shiftSalaryModeDdTripsHtml(sh)}

    ${isLeave?'':`<details class="shift-section-accordion shift-timeline-accordion" data-feature="docs">
      <summary>
        <span class="tl-acc-title-wrap">
          <span class="tl-acc-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span>
          <h3>מה קרה במשמרת</h3>
        </span>
        <span class="shift-acc-end">
          <span class="filter-count tl-acc-pill">ציר זמן</span>
          <span class="shift-acc-chevron" aria-hidden="true"></span>
        </span>
      </summary>
      <div class="shift-section-acc-body">
        ${shiftTimelineHtml(sh)}
      </div>
    </details>`}

    ${sh.notes?`
      <div class="shift-details-section">
        <div class="shift-detail-card-title">${isLeave?'הערות':'הערות משמרת'}</div>
        <div class="report-text">${escapeHtml(sh.notes)}</div>
      </div>`:''}

    ${isLeave?'':`<details class="shift-section-accordion shift-trips-accordion ${normalizedTrips(sh).length?'':'is-empty'}" data-feature="docs">
      <summary>
        <span class="tl-acc-title-wrap">
          <span class="tl-acc-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 18l-2 3M16 18l2 3M8.5 14.5h.01M15.5 14.5h.01"/></svg></span>
          <h3>נסיעות / חצאי סיבוב</h3>
        </span>
        <span class="shift-acc-end">
          <span class="filter-count sd-trips-count">${normalizedTrips(sh).length} נסיעות</span>
          <span class="shift-acc-chevron" aria-hidden="true"></span>
        </span>
      </summary>
      <div class="shift-section-acc-body">
        ${tripsHtmlForShift(sh)}
        <div class="detail-actions sd-trips-add-wrap"><button type="button" class="primary sd-trips-add-btn" onclick="openTripModal('${sh.id}')"><span>+ הוסף נסיעה / סיבוב</span></button></div>
      </div>
    </details>`}

    <div class="shift-details-section sd-doc-card sd-approvals-card ${normalizedApprovals(sh).length?'':'is-empty'}" data-feature="docs">
      <div class="sd-doc-head">
        <div class="sd-doc-title-wrap">
          <span class="sd-doc-ic sd-doc-ic-green" aria-hidden="true"><svg class="sd-ic sd-ic-md" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg></span>
          <h3>אישורים ושינויים במשמרת</h3>
        </div>
        <span class="filter-count sd-count-pill sd-count-green">${normalizedApprovals(sh).length} רישומים</span>
      </div>
      ${approvalsHtmlForShift(sh)}
      <div class="detail-actions sd-footer-actions ${normalizedApprovals(sh).length?'has-copy':'single-action'}">
        <button type="button" class="primary sd-foot-btn sd-foot-add" onclick="openApprovalModal('${sh.id}')"><span>+ הוסף אישור / שינוי</span></button>
        ${normalizedApprovals(sh).length?`<button type="button" class="wa-copy-btn sd-foot-btn sd-foot-wa-green" onclick="copyShiftApprovalsToWhatsApp('${sh.id}','',this)"><svg class="sd-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>העתק לוואטסאפ</span></button>`:''}
      </div>
    </div>

    <div class="shift-details-section sd-doc-card sd-reports-card ${normalizedReports(sh).length?'':'is-empty'}" data-feature="docs">
      <div class="sd-doc-head">
        <div class="sd-doc-title-wrap">
          <span class="sd-doc-ic sd-doc-ic-amber" aria-hidden="true"><svg class="sd-ic sd-ic-md" viewBox="0 0 24 24"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
          <h3>דוחות נהג</h3>
        </div>
        <span class="filter-count sd-count-pill sd-count-amber">${normalizedReports(sh).length} דוחות</span>
      </div>
      ${reportsHtmlForShift(sh)}
      <div class="detail-actions sd-footer-actions ${normalizedReports(sh).length?'has-copy':'single-action'}">
        <button type="button" class="primary sd-foot-btn sd-foot-add" onclick="openReportModal('${sh.id}')"><svg class="sd-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>הוסף דוח</span></button>
        ${normalizedReports(sh).length?`<button type="button" class="wa-copy-btn sd-foot-btn sd-foot-wa-sec" onclick="copyShiftReportsToWhatsApp('${sh.id}','',this)"><svg class="sd-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>העתק לוואטסאפ</span></button>`:''}
      </div>
    </div>

    <div class="shift-danger-zone">
      <div class="shift-danger-zone-title">${isLeave?'מחיקת רישום':'מחיקת משמרת'}</div>
      <p>מחיקת המשמרת תמחק גם את הסיבובים, הדוחות והאישורים ששמורים בתוכה.</p>
      <button type="button" class="danger shift-delete-button" onclick="deleteShiftFromDetails('${sh.id}')">${isLeave?'מחיקת היום':'מחיקת המשמרת'}</button>
    </div>
  `;

  currentShiftDetailsId=id;
  showAppTab('shiftDetailsPage',{remember:false,historyMode,shiftId:id});
  window.scrollTo({top:0,behavior:'instant'});
}
function exportShiftPdf(id){
  const sh=shifts.find(x=>x.id===id); if(!sh) return;
  const c=calcShift(sh), bi=shiftBreakInfo(sh), om=shiftOperationalMetrics(sh);
  const trips=normalizedTrips(sh), reports=normalizedReports(sh), approvals=normalizedApprovals(sh);
  const isLeave=!!c.isLeave;
  const dayLabel=isLeave ? leaveTypeLabel(c.type) : (sh.dayType==='split'?'פיצול':({regular:'רגיל',friday:'שישי',saturday:'שבת',holiday:'חג'}[c.type]||''));
  const dd=isLeave ? `${dayLabel} (${c.leavePayPct}%)` : ((sh.ddType&&sh.ddNumber!=='')?displayShiftDd(sh):lineLabel(shiftLine(sh)));
  const intervals=isLeave
    ? `${escapeHtml(dayLabel)} · ${c.leavePayPct}%`
    : (sh.dayType==='split' ? `${escapeHtml(sh.start||'—')}–${escapeHtml(sh.splitEnd1||sh.end||'—')}${sh.splitStart2&&sh.splitEnd2?` · ${escapeHtml(sh.splitStart2)}–${escapeHtml(sh.splitEnd2)}`:''}` : `${escapeHtml(sh.start||'—')}–${escapeHtml(sh.end||'—')}`);
  const timeline=shiftTimelineHtml(sh,{forPrint:true});
  const html=`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>משמרת ${escapeHtml(formatDateHe(sh.date))}</title><style>
  @page{size:A4 portrait;margin:12mm}
  *{box-sizing:border-box}
  html,body{width:100%;max-width:100%;margin:0;padding:0;direction:rtl;font-family:Arial,"Segoe UI",sans-serif;color:#111;font-size:12px;line-height:1.4}
  h1{font-size:21px;margin:0 0 4px}
  .sub{color:#555;margin-bottom:12px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;width:100%}
  .box,.section{width:100%;border:1px solid #d8dbe2;border-radius:10px;padding:10px 12px;background:#fff}
  .big{font-size:19px;font-weight:700;margin:4px 0}
  .section{margin-top:10px}
  .section h2{font-size:14.5px;margin:0 0 8px;break-after:avoid;page-break-after:avoid}
  .box,.row,.print-tl-item{break-inside:avoid;page-break-inside:avoid}
  .row{padding:6px 0;border-bottom:1px solid #eee}
  .row:last-child{border:0}
  .muted{color:#666;font-size:11px}
  .print-timeline{position:relative;width:100%;padding-right:22px}
  .print-timeline:before{content:"";position:absolute;right:7px;top:10px;bottom:10px;width:2px;background:#d8dbe2}
  .print-tl-item{position:relative;display:grid;grid-template-columns:50px minmax(0,1fr);gap:10px;align-items:start;width:100%;padding:4px 0}
  .print-tl-dot{position:absolute;right:-20px;top:11px;width:10px;height:10px;border-radius:50%;background:#fff;border:2.5px solid #475569}
  .print-tl-kind-start .print-tl-dot,.print-tl-kind-approval .print-tl-dot{border-color:#15803d}
  .print-tl-kind-end .print-tl-dot{border-color:#dc2626}
  .print-tl-kind-commercial .print-tl-dot{border-color:#2563eb}
  .print-tl-kind-report .print-tl-dot,.print-tl-kind-warning .print-tl-dot{border-color:#d97706}
  .print-tl-time{font-weight:700;font-size:11.5px;font-variant-numeric:tabular-nums;direction:ltr;text-align:right;padding-top:6px;color:#334155;white-space:nowrap}
  .print-tl-card{width:100%;min-width:0;border:1px solid #dce1ea;border-radius:8px;padding:7px 10px;background:#fff}
  .print-tl-kind-commercial .print-tl-card{background:#f8faff;border-color:#cbd5f5}
  .print-tl-kind-gap .print-tl-card{background:#f8fafc;border-style:dashed;padding:5px 10px}
  .print-tl-kind-report .print-tl-card,.print-tl-kind-warning .print-tl-card{background:#fffbeb;border-color:#f3d28f}
  .print-tl-kind-start .print-tl-card,.print-tl-kind-approval .print-tl-card{background:#f0fdf4;border-color:#bbf7d0}
  .print-tl-title,.timeline-title{font-weight:700;font-size:12.5px;color:#111}
  .print-tl-meta{font-size:11px;color:#555;margin-top:2px}
  .print-tl-empty{color:#666;font-size:11.5px;margin:4px 0 0}
  .tl-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
  .tl-title-wrap{display:inline-flex;align-items:baseline;gap:6px;min-width:0}
  .tl-type-sub{font-size:11px;color:#64748b;font-weight:600}
  .tl-badges{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}
  .tl-badge{display:inline-block;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:700;background:#eef2f7;color:#334155;font-variant-numeric:tabular-nums}
  .tl-badge.rb{background:#e0e7ff;color:#1e3a8a}
  .tl-badge.status-on_time,.tl-badge.status-active{background:#dcfce7;color:#166534}
  .tl-badge.status-late{background:#fee2e2;color:#991b1b}
  .tl-badge.status-early{background:#fef3c7;color:#92400e}
  .tl-route-box{margin-top:6px;display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:6px 8px;border-radius:6px;background:#fff;border:1px solid #e5e7eb}
  .tl-route-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
  .tl-route-row+.tl-route-row{border-right:1px solid #e5e7eb;padding-right:8px}
  .tl-route-place{display:flex;flex-direction:column;min-width:0}
  .tl-route-lbl{font-size:10px;color:#64748b}
  .tl-route-loc{font-size:12px;font-weight:700;color:#111}
  .tl-route-time{font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;direction:ltr;white-space:nowrap}
  .tl-sub-meta{margin-top:5px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:10.5px;color:#555;font-variant-numeric:tabular-nums}
  .tl-time-range{display:inline-block;direction:ltr}
  svg{max-width:16px;max-height:16px}
  @media print{button{display:none!important}}
  </style></head><body><h1>דוח משמרת</h1><div class="sub">${escapeHtml(formatDateHe(sh.date))} · ${escapeHtml(dayNameHe(sh.date))} · ${escapeHtml(dd)} · ${escapeHtml(dayLabel)}</div>
  <div class="grid"><div class="box"><b>שעות</b><div class="big">${intervals}</div><div>עבודה/לתשלום: ${fmtMin(c.workedMinutes??c.grossMinutes)} / ${fmtMin(c.grossMinutes)}</div><div>נהיגה מתועדת: <b>${fmtMin(om.driving)}</b></div><div>הפסקות בין סיבובים: <b>${bi.known?fmtMin(bi.minutes):'לא ידוע'}</b></div><div>זמן לא מתועד: <b>${om.undocumented===null?'לא ידוע':fmtMin(om.undocumented)}</b></div>${c.splitBonusMinutes?`<div>תוספת שעת פיצול: +1:00</div>`:''}</div><div class="box"><b>שכר צפוי</b><div class="big">${detailMoney(c.pay)}</div><div>נסיעות ${detailMoney(c.travel)} · אש״ל ${detailMoney(c.perDiem)}</div></div></div>
  <div class="section"><h2>ציר זמן המשמרת</h2>${timeline}</div>
  <div class="section"><h2>נסיעות / חצאי סיבוב (${trips.length})</h2>${trips.length?trips.map((t,i)=>`<div class="row"><b>חצי סיבוב ${i+1} · ${escapeHtml(t.startPoint||'')}</b><div class="muted">${escapeHtml(t.startTime||'—')}–${escapeHtml(t.endTime||'—')}${t.rb?` · RB ${escapeHtml(t.rb)}`:''}${t.trainNumber?` · רכבת ${escapeHtml(t.trainNumber)}`:''} · ${escapeHtml(tripTimingText(t,sh))}</div></div>`).join(''):'<div class="muted">אין סיבובים מתועדים.</div>'}</div>
  <div class="section"><h2>אישורים ושינויים (${approvals.length})</h2>${approvals.length?approvals.map(a=>`<div class="row"><b>${escapeHtml(a.what||'')}</b><div class="muted">${a.approvedBy?`באישור ${escapeHtml(a.approvedBy)}`:''}${a.note?` · ${escapeHtml(a.note)}`:''}</div></div>`).join(''):'<div class="muted">אין רישומים.</div>'}</div>
  <div class="section"><h2>דוחות נהג (${reports.length})</h2>${reports.length?reports.map(r=>`<div class="row"><b>${escapeHtml(r.eventTime||'—')} · ${escapeHtml(r.type||'דוח')}</b><div>${escapeHtml(r.description||'')}</div></div>`).join(''):'<div class="muted">אין דוחות.</div>'}</div>
  ${sh.notes?`<div class="section"><h2>הערות</h2>${escapeHtml(sh.notes)}</div>`:''}<script>window.onload=()=>setTimeout(()=>window.print(),250);<\/script>


</body></html>`;
  if(typeof openPdfReportPreview==='function'){ openPdfReportPreview(html,`דוח משמרת ${sh.date||''}`); return; }
  if(window.SalaryNativeBridge?.printHtml && window.SalaryNativeBridge.printHtml(html,`דוח משמרת ${sh.date||''}`)) return;
  const w=window.open('','_blank'); if(!w){alert('הדפדפן חסם את חלון ה-PDF. יש לאפשר חלונות קופצים ולנסות שוב.');return;} w.document.open();w.document.write(html);w.document.close();
}
window.exportShiftPdf=exportShiftPdf;


let currentShiftDetailsId=null;

function closeShiftDetails(){
  if(!$('shiftDetailsPage')?.classList.contains('hidden')){
    if(typeof appHistoryDepth!=='undefined' && appHistoryDepth>0){
      history.back();
    }else{
      showAppTab('shifts',{remember:true,historyMode:'replace'});
    }
    return;
  }
  $('shiftDetailsModal')?.classList.add('hidden');
  $('shiftDetailsModal')?.setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}

window.openShiftDetails=openShiftDetails;

window.editShiftFromDetails=id=>{
  window.editShift(id);
};

window.editShift=id=>{
  const sh=shifts.find(x=>x.id===id);
  if(!sh) return;
  editingShiftId=id;
  $('date').value=sh.date||'';
  $('start').value=sh.start||'';
  $('end').value=sh.dayType==='split'?(sh.splitEnd1||sh.end||''):(sh.end||'');
  $('splitStart2').value=sh.splitStart2||'';
  $('splitEnd2').value=sh.splitEnd2||'';
  if($('splitDidNotReturn')) $('splitDidNotReturn').checked=!!sh.splitDidNotReturn;
  $('breakMin').value=sh.breakMin||0;
  $('notes').value=sh.notes||'';
  $('dayType').value=sh.dayType||'auto';
  if($('leaveDaysCount')) $('leaveDaysCount').value='1';
  if(isLeaveShift(sh)){
    const defPct=sh.dayType==='vacation'?100:0;
    const pct=(sh.leavePayPct!==undefined && sh.leavePayPct!==null && sh.leavePayPct!=='') ? sh.leavePayPct : defPct;
    if($('leavePayPct')) $('leavePayPct').value=String(pct);
    leavePctManuallyEdited=true;
  }else{
    if($('leavePayPct')) $('leavePayPct').value='100';
    leavePctManuallyEdited=false;
  }
  updateSplitShiftUi();
  $('bonus').value=sh.bonus||0;
  $('extraLoopType').value=sh.extraLoopType||'none';
  $('nightLineType').value=sh.nightLineType||'none';
  if($('shiftLine')) $('shiftLine').value=shiftLine(sh);
  setTimeout(()=>{
    refreshDdPresetOptions();
    const savedDd=(sh.ddType && sh.ddNumber!=='') ? ddKey(sh.ddType,sh.ddNumber) : '';
    if($('ddPreset')) $('ddPreset').value=savedDd;
  },0);
  $('addShift').textContent='שמור שינויים';
  openShiftModal(true);
};

function shiftDeleteLabel(sh){
  if(isLeaveShift(sh)){
    const c=calcShift(sh);
    return `${formatDateHe(sh.date)} · ${leaveTypeLabel(sh.dayType)} (${c.leavePayPct}%)`;
  }
  const dd=(sh.ddType&&sh.ddNumber!=='')?` · ${displayShiftDd(sh)}`:'';
  return `${formatDateHe(sh.date)}${dd} · ${sh.start||'—'}–${sh.end||'—'}`;
}

window.deleteShift=(id,{skipConfirm=false}={})=>{
  const sh=shifts.find(x=>x.id===id);
  if(!sh) return false;
  if(!skipConfirm && !confirm(`בטוח למחוק את המשמרת ${shiftDeleteLabel(sh)}?\n\nהפעולה תמחק גם סיבובים, דוחות ואישורים ששמורים במשמרת.`)) return false;

  selectedShiftIds.delete(id);
  shifts=shifts.filter(x=>x.id!==id);
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  hapticFeedback('delete');
  syncActiveTripNotification();
  window.dispatchEvent(new CustomEvent('salary-shift-changed',{
    detail:{action:'delete',shiftId:id}
  }));
  renderShifts(); renderSummary(); renderTodayDashboard();
  if(typeof renderPayslipComparison==='function') renderPayslipComparison();
  return true;
};

window.deleteShiftFromDetails=id=>{
  const sh=shifts.find(x=>x.id===id);
  if(!sh) return;
  const ok=window.deleteShift(id);
  if(!ok) return;
  currentShiftDetailsId=null;
  if(history.state?.salaryAppTab==='shiftDetailsPage' && history.length>1){
    history.back();
  }else{
    showAppTab('shifts',{remember:true,historyMode:'pop'});
  }
};

let payslips={};
try{
  payslips=JSON.parse(localStorage.getItem(KEY_PAYSLIPS)||'{}') || {};
}catch(e){
  payslips={};
}

function monthlyPayrollTotals(month){
  const filtered=month?shifts.filter(s=>s.date.startsWith(month)):shifts;
  const travelInfo=monthlyTravelForShifts(filtered);
  const t={
    regMin:0,ot125Min:0,ot150Min:0,saturdayMin:0,nightMin:0,
    travel:travelInfo.paid,perDiem:0,specialPay:0,bonus:0,gross:0
  };
  filtered.forEach(sh=>{
    const c=calcShift(sh);
    if(c.type==='saturday') t.saturdayMin+=c.grossMinutes;
    else t.regMin+=c.regMin||0;
    t.ot125Min+=c.ot1Min||0;
    t.ot150Min+=c.ot2Min||0;
    t.nightMin+=c.nightMin||0;
    t.perDiem+=c.perDiem||0;
    t.specialPay+=c.specialPay||0;
    t.bonus+=c.bonus||0;
    t.gross+=(c.pay||0)-(c.travel||0);
  });
  t.gross+=travelInfo.paid;
  return t;
}

const payslipFields=[
  {key:'regHours',label:'שעות רגילות',type:'hours',app:t=>t.regMin/60},
  {key:'ot125Hours',label:'שעות 125%',type:'hours',app:t=>t.ot125Min/60},
  {key:'ot150Hours',label:'שעות 150%',type:'hours',app:t=>t.ot150Min/60},
  {key:'saturdayHours',label:'שבת 225%',type:'hours',app:t=>t.saturdayMin/60},
  {key:'nightHours',label:'שעות לילה',type:'hours',app:t=>t.nightMin/60},
  {key:'travel',label:'נסיעות',type:'money',app:t=>t.travel},
  {key:'perDiem',label:'אש"ל',type:'money',app:t=>t.perDiem},
  {key:'specialPay',label:'תוספות מיוחדות',type:'money',app:t=>t.specialPay},
  {key:'bonus',label:'תוספות ידניות',type:'money',app:t=>t.bonus},
  {key:'gross',label:'ברוטו',type:'money',app:t=>t.gross}
];

function formatCompareValue(v,type){
  if(type==='money') return currency(v);
  return `${Number(v||0).toFixed(2)} ש׳`;
}
function formatDiff(v,type){
  if(type==='money') return `${v>0?'+':''}${currency(v)}`;
  return `${v>0?'+':''}${Number(v||0).toFixed(2)} ש׳`;
}

function renderPayslipComparison(){
  const month=$('payslipMonth').value;
  const app=monthlyPayrollTotals(month);
  const saved=payslips[month]||{};
  const monthList=month?shifts.filter(s=>s.date.startsWith(month)):shifts;
  setPayCheck('payslip',monthList);
  renderDuplicateBanner('payslipDupBanner',monthList);
  let compared=0, mismatches=0, componentMoneyDiff=0, grossDiff=null;

  $('payslipCompareBody').innerHTML=payslipFields.map(f=>{
    const appValue=Number(f.app(app)||0);
    const raw=saved[f.key];
    const hasValue=raw!==undefined && raw!==null && raw!=='';
    const slipValue=hasValue?Number(raw):null;
    const diff=hasValue ? slipValue-appValue : null;
    if(hasValue){
      compared++;
      if(Math.abs(diff)>.009) mismatches++;
      if(f.key==='gross') grossDiff=diff;
      else if(f.type==='money') componentMoneyDiff+=diff;
    }
    const cls=diff===null?'':(Math.abs(diff)<.01?'diff-ok':(diff<0?'diff-bad':'diff-more'));
    return `<tr>
      <td>${f.label}</td>
      <td>${formatCompareValue(appValue,f.type)}</td>
      <td><input class="payslip-input" data-key="${f.key}" type="number" step="${f.type==='money'?'0.01':'0.01'}" value="${hasValue?escapeHtml(raw):''}" placeholder="לפי התלוש"></td>
      <td class="${cls}">${diff===null?'—':(Math.abs(diff)<.01?'תואם ✓':formatDiff(diff,f.type))}</td>
    </tr>`;
  }).join('');

  const totalMoneyDiff=grossDiff!==null ? grossDiff : componentMoneyDiff;
  const moneyDiffLabel=grossDiff!==null ? 'הפרש ברוטו מול התלוש' : 'הפרש כספי ברכיבים שהוזנו';

  if(compared===0){
    $('payslipStatus').textContent='טרם הוזן תלוש';
    $('payslipCompareSummary').innerHTML='<div class="muted">הזן את נתוני התלוש ולחץ "שמור נתוני תלוש".</div>';
  }else{
    $('payslipStatus').textContent=mismatches===0?'הכול תואם':`${mismatches} הפרשים`;
    $('payslipCompareSummary').innerHTML=`
      <div class="compare-summary-grid">
        <div class="compare-summary-box"><span>רכיבים שנבדקו</span><strong>${compared}</strong></div>
        <div class="compare-summary-box"><span>רכיבים עם הפרש</span><strong>${mismatches}</strong></div>
        <div class="compare-summary-box"><span>${moneyDiffLabel}</span><strong class="${Math.abs(totalMoneyDiff)<.01?'diff-ok':(totalMoneyDiff<0?'diff-bad':'diff-more')}">${formatDiff(totalMoneyDiff,'money')}</strong></div>
        <div class="compare-summary-box"><span>משמעות ההפרש</span><strong>${totalMoneyDiff<-.01?'פחות בתלוש':(totalMoneyDiff>.01?'יותר בתלוש':'תואם')}</strong></div>
      </div>`;
  }
}

function savePayslipData(){
  const month=$('payslipMonth').value;
  if(!month) return;
  const data={};
  document.querySelectorAll('.payslip-input').forEach(input=>{
    if(input.value!=='') data[input.dataset.key]=input.value;
  });
  payslips[month]=data;
  localStorage.setItem(KEY_PAYSLIPS,JSON.stringify(payslips));
  renderPayslipComparison();
}

const DEFAULT_TAX_2026={
  limits:[7010,10060,19000,25100,46690,60130],
  rates:[.10,.14,.20,.31,.35,.47,.50],
  creditPointValue:242,
  pensionCreditIncomeCap:9700,
  pensionCreditMaxPct:.07,
  pensionCreditRate:.35
};

const DEFAULT_INSURANCE_2026={
  reducedUpTo:7703,
  maxIncome:51910,
  niLow:.0104,
  niHigh:.07,
  healthLow:.0323,
  healthHigh:.0517
};

function getCustomTaxBrackets(s){
  const limits=[
    Number(s.tax10UpTo),Number(s.tax14UpTo),Number(s.tax20UpTo),
    Number(s.tax31UpTo),Number(s.tax35UpTo),Number(s.tax47UpTo)
  ];
  const valid=limits.every((v,i)=>Number.isFinite(v) && v>0 && (i===0 || v>limits[i-1]));
  if(!valid) return null;
  return {limits,rates:[.10,.14,.20,.31,.35,.47,.50]};
}

function getTaxBrackets(s){
  return getCustomTaxBrackets(s) || DEFAULT_TAX_2026;
}

function calculateMarginalTax(gross,brackets){
  let tax=0, from=0;
  brackets.limits.forEach((to,i)=>{
    if(gross>from) tax += Math.max(0,Math.min(gross,to)-from)*brackets.rates[i];
    from=to;
  });
  if(gross>from) tax+=(gross-from)*brackets.rates[6];
  return tax;
}

function getInsuranceConfig(s){
  const vals={
    reducedUpTo:Number(s.niReducedUpTo),
    maxIncome:Number(s.niMaxIncome),
    niLow:Number(s.niLowPct)/100,
    niHigh:Number(s.niHighPct)/100,
    healthLow:Number(s.healthLowPct)/100,
    healthHigh:Number(s.healthHighPct)/100
  };
  const valid=
    Number.isFinite(vals.reducedUpTo) && vals.reducedUpTo>0 &&
    Number.isFinite(vals.maxIncome) && vals.maxIncome>vals.reducedUpTo &&
    [vals.niLow,vals.niHigh,vals.healthLow,vals.healthHigh].every(v=>Number.isFinite(v)&&v>=0);
  return valid ? {...vals,custom:true} : {...DEFAULT_INSURANCE_2026,custom:false};
}

function calculateTwoTierInsurance(gross,cfg,lowRate,highRate){
  const chargeable=Math.max(0,Math.min(gross,cfg.maxIncome));
  const lowBase=Math.min(chargeable,cfg.reducedUpTo);
  const highBase=Math.max(0,chargeable-cfg.reducedUpTo);
  return lowBase*lowRate + highBase*highRate;
}

function estimateNetDetails(gross){
  const s=getSettings();
  const baseRate=Math.max(0,Number(s.baseRate||0));
  const rawBaseHours=Number(s.pensionBaseHours);
  const pensionBaseHours=(Number.isFinite(rawBaseHours) && rawBaseHours>0) ? rawBaseHours : 182;
  const fullPensionBase=pensionBaseHours * baseRate;
  const pensionBase=gross>0 ? Math.min(gross, fullPensionBase) : 0;
  const pensionPct=Math.max(0,Number(s.pensionPct||0));
  const pension=pensionBase*(pensionPct/100);
  const rawStudyPct=(s.studyFundPct==='' || s.studyFundPct===undefined || s.studyFundPct===null) ? 2.5 : Number(s.studyFundPct);
  const studyFundPct=(Number.isFinite(rawStudyPct) && rawStudyPct>=0) ? rawStudyPct : 2.5;
  const studyFundBaseMode=(s.studyFundBaseMode==='gross') ? 'gross' : 'base';
  const studyFundBase=studyFundBaseMode==='gross' ? Math.max(0,gross) : pensionBase;
  const studyFund=studyFundBase*(studyFundPct/100);
  const unionDeduction=gross*(Number(s.otherDeductPct||0)/100);

  // Statutory Section 45a (2026): 35% income tax credit on employee pension deposit,
  // up to 7% of eligible insured income capped at 9,700 ILS/month (max 679 ILS deposit -> 237.65 ILS credit).
  const pensionCreditIncome=Math.min(pensionBase, DEFAULT_TAX_2026.pensionCreditIncomeCap);
  const pensionCreditMaxDeposit=pensionCreditIncome * DEFAULT_TAX_2026.pensionCreditMaxPct;
  const pensionCreditEligibleDeposit=Math.min(pension, pensionCreditMaxDeposit);
  const pensionTaxCredit=pensionCreditEligibleDeposit * DEFAULT_TAX_2026.pensionCreditRate;

  const customTax=getCustomTaxBrackets(s);
  const taxBrackets=customTax || DEFAULT_TAX_2026;
  const taxBeforeCredits=calculateMarginalTax(gross,taxBrackets);
  const creditPoints=Math.max(0,Number(s.creditPoints||0));
  const enteredPointValue=Number(s.creditPointValue);
  const creditPointValue=Number.isFinite(enteredPointValue)&&enteredPointValue>0
    ? enteredPointValue : DEFAULT_TAX_2026.creditPointValue;
  const taxCredits=creditPoints*creditPointValue;
  const tax=Math.max(0,taxBeforeCredits-taxCredits-pensionTaxCredit);

  const insuranceCfg=getInsuranceConfig(s);
  const nationalInsurance=calculateTwoTierInsurance(
    gross,insuranceCfg,insuranceCfg.niLow,insuranceCfg.niHigh
  );
  const healthInsurance=calculateTwoTierInsurance(
    gross,insuranceCfg,insuranceCfg.healthLow,insuranceCfg.healthHigh
  );
  const insurance=nationalInsurance+healthInsurance;

  const net=Math.max(0,gross-pension-studyFund-unionDeduction-tax-nationalInsurance-healthInsurance);
  return {
    gross,tax,taxBeforeCredits,taxCredits,creditPoints,creditPointValue,
    pensionBaseHours,fullPensionBase,pensionBase,pensionPct,
    studyFundPct,studyFundBaseMode,studyFundBase,studyFund,
    pensionCreditEligibleDeposit,pensionTaxCredit,
    nationalInsurance,healthInsurance,insurance,pension,unionDeduction,net,
    customTaxUsed:!!customTax,
    customInsuranceUsed:insuranceCfg.custom,
    insuranceConfig:insuranceCfg
  };
}
function estimateNet(gross){
  return estimateNetDetails(gross).net;
}
function renderSummary(){
  const month=$('monthFilter').value;
  if($('summaryMonthBadge')) $('summaryMonthBadge').textContent=month?monthLabelHe(month):'';
  const filtered=month?shifts.filter(s=>s.date.startsWith(month)):shifts;
  const travelInfo=monthlyTravelForShifts(filtered);
  let totals={
    grossMinutes:0,workedMinutes:0,nightMin:0,weekendMin:0,pay:0,
    regWorkMin:0,ot1Min:0,ot2Min:0,
    fridayMin:0,fridayCount:0,holidayMin:0,holidayCount:0,
    saturdayMin:0,saturdayCount:0,saturdayPay:0,
    splitCount:0,splitBonusMin:0,
    sickCount:0,sickMin:0,sickPay:0,vacationCount:0,vacationMin:0,vacationPay:0,
    workShiftCount:0,
    regPay:0,ot1Pay:0,ot2Pay:0,nightExtra:0,travel:0,perDiem:0,bonus:0,specialPay:0,
    halfLoopCount:0,halfLoopPay:0,fullLoopCount:0,fullLoopPay:0,
    nightTo2Count:0,nightTo2Pay:0,nightTo3Count:0,nightTo3Pay:0,
    nightOver3Count:0,nightOver3Pay:0,
    tripsTotal:0,tripsCommercial:0,tripsEmpty:0,
    reportsTotal:0,shiftsWithReports:0,reportByType:{},
    approvalsTotal:0,shiftsWithApprovals:0
  };
  filtered.forEach(sh=>{
    const c=calcShift(sh);
    totals.grossMinutes+=c.grossMinutes;
    totals.workedMinutes+=(c.workedMinutes||0);
    totals.nightMin+=c.nightMin;
    totals.pay+=c.pay;
    if(c.type==='friday' || c.type==='saturday' || c.type==='holiday') totals.weekendMin+=c.grossMinutes;

    // Saturday / sick / vacation are already paid accurately by calcShift().
    // Separate them here only for clearer display; do not alter the payroll math.
    if(c.type==='saturday'){
      totals.saturdayCount++;
      totals.saturdayMin += c.grossMinutes;
      totals.saturdayPay += c.regPay;
      totals.workShiftCount++;
    }else if(c.type==='sick'){
      totals.sickCount++;
      totals.sickMin += c.grossMinutes;
      totals.sickPay += c.regPay;
    }else if(c.type==='vacation'){
      totals.vacationCount++;
      totals.vacationMin += c.grossMinutes;
      totals.vacationPay += c.regPay;
    }else{
      totals.regPay += c.regPay;
      totals.regWorkMin += (c.regMin||0);
      totals.workShiftCount++;
      if(c.type==='friday'){
        totals.fridayCount++;
        totals.fridayMin += c.grossMinutes;
      }else if(c.type==='holiday'){
        totals.holidayCount++;
        totals.holidayMin += c.grossMinutes;
      }
    }
    totals.ot1Min += (c.ot1Min||0);
    totals.ot2Min += (c.ot2Min||0);
    if(c.isSplit){
      totals.splitCount++;
      totals.splitBonusMin += (c.splitBonusMinutes||0);
    }

    ['ot1Pay','ot2Pay','nightExtra','perDiem','bonus','specialPay'].forEach(k=>totals[k]+=c[k]);
    // Travel is monthly: daily rate × unique work days, capped once per month.
    totals.pay-=c.travel||0;

    if(sh.extraLoopType==='half'){
      totals.halfLoopCount++;
      totals.halfLoopPay += c.extraLoopPay;
    }
    if(sh.extraLoopType==='full'){
      totals.fullLoopCount++;
      totals.fullLoopPay += c.extraLoopPay;
    }
    if(sh.nightLineType==='to2'){
      totals.nightTo2Count++;
      totals.nightTo2Pay += c.nightLinePay;
    }
    if(sh.nightLineType==='to3'){
      totals.nightTo3Count++;
      totals.nightTo3Pay += c.nightLinePay;
    }
    if(sh.nightLineType==='over3'){
      totals.nightOver3Count++;
      totals.nightOver3Pay += c.nightLinePay;
    }

    const shTrips=normalizedTrips(sh);
    if(shTrips.length){
      totals.tripsTotal+=shTrips.length;
      shTrips.forEach(t=>{ if(isEmptyTrip(t)) totals.tripsEmpty++; else totals.tripsCommercial++; });
    }
    const shReports=normalizedReports(sh);
    if(shReports.length){
      totals.reportsTotal+=shReports.length;
      totals.shiftsWithReports++;
      shReports.forEach(r=>{
        const rt=String(r.type||'כללי').trim()||'כללי';
        totals.reportByType[rt]=(totals.reportByType[rt]||0)+1;
      });
    }
    const shApprovals=normalizedApprovals(sh);
    if(shApprovals.length){
      totals.approvalsTotal+=shApprovals.length;
      totals.shiftsWithApprovals++;
    }
  });
  totals.travel=travelInfo.paid;
  totals.pay+=travelInfo.paid;

  $('sumHours').textContent=fmtMin(totals.grossMinutes);
  $('sumShifts').textContent=filtered.length;
  $('sumNight').textContent=fmtMin(totals.nightMin);
  $('sumWeekend').textContent=fmtMin(totals.weekendMin);
  $('gross').textContent=currency(totals.pay);
  setPayCheck('summary',filtered);
  renderDuplicateBanner('sumDupBanner',filtered);

  const netDetails=estimateNetDetails(totals.pay);
  $('net').textContent=currency(netDetails.net);
  document.querySelectorAll('[data-sum-mirror="gross"]').forEach(e=>e.textContent=currency(totals.pay));
  document.querySelectorAll('[data-sum-mirror="net"]').forEach(e=>e.textContent=currency(netDetails.net));
  {
    const ratio=totals.pay>0?Math.max(0,Math.min(1,netDetails.net/totals.pay)):0;
    const rf=$('sumRingFg'); if(rf) rf.style.strokeDashoffset=String(163.36*(1-ratio));
    if($('sumRingPct')) $('sumRingPct').textContent=Math.round(ratio*100)+'%';
    if($('sumBarGross')) $('sumBarGross').style.width=totals.pay>0?'100%':'0';
    if($('sumBarNet')) $('sumBarNet').style.width=Math.round(ratio*100)+'%';
  }

  const richBody=$('monthlyRichSummaryBody');
  if(richBody){
    const avgShiftMin=totals.workShiftCount>0?Math.round((totals.grossMinutes-totals.sickMin-totals.vacationMin)/totals.workShiftCount):0;
    const hourItems=[
      ['שעות רגילות (100%)', fmtMin(totals.regWorkMin)],
      ['שעות נוספות 125%', fmtMin(totals.ot1Min)],
      ['שעות נוספות 150%', fmtMin(totals.ot2Min)],
      ['שעות לילה', fmtMin(totals.nightMin)],
      totals.saturdayMin||totals.saturdayCount ? ['שבתות (225%)', `${fmtMin(totals.saturdayMin)} · ${totals.saturdayCount} משמ׳`] : null,
      totals.fridayMin||totals.fridayCount ? ['שישי', `${fmtMin(totals.fridayMin)} · ${totals.fridayCount} משמ׳`] : null,
      totals.holidayMin||totals.holidayCount ? ['חגים', `${fmtMin(totals.holidayMin)} · ${totals.holidayCount} משמ׳`] : null,
      totals.splitCount ? ['משמרות פיצול', `${totals.splitCount}${totals.splitBonusMin?` · +${fmtMin(totals.splitBonusMin)}`:''}`] : null,
      totals.sickCount ? ['ימי מחלה', `${totals.sickCount} ${totals.sickCount===1?'יום':'ימים'}${totals.sickMin?` (${fmtMin(totals.sickMin)})`:''}`] : null,
      totals.vacationCount ? ['ימי חופש', `${totals.vacationCount} ${totals.vacationCount===1?'יום':'ימים'}${totals.vacationMin?` (${fmtMin(totals.vacationMin)})`:''}`] : null,
      ['ימי עבודה בפועל', `${travelInfo.workDays}${avgShiftMin?` · ממוצע ${fmtMin(avgShiftMin)}`:''}`]
    ].filter(Boolean);

    const nightLinesTotal=totals.nightTo2Count+totals.nightTo3Count+totals.nightOver3Count;
    const extrasItems=[
      ['חצאי סיבובים נוספים', `${totals.halfLoopCount}${totals.halfLoopPay?` (${currency(totals.halfLoopPay)})`:''}`],
      ['סיבובים מלאים נוספים', `${totals.fullLoopCount}${totals.fullLoopPay?` (${currency(totals.fullLoopPay)})`:''}`],
      totals.nightTo2Count ? ['קווי לילה עד 02:00', `${totals.nightTo2Count}${totals.nightTo2Pay?` (${currency(totals.nightTo2Pay)})`:''}`] : null,
      totals.nightTo3Count ? ['קווי לילה עד 03:00', `${totals.nightTo3Count}${totals.nightTo3Pay?` (${currency(totals.nightTo3Pay)})`:''}`] : null,
      totals.nightOver3Count ? ['קווי לילה מעל 03:00', `${totals.nightOver3Count}${totals.nightOver3Pay?` (${currency(totals.nightOver3Pay)})`:''}`] : null,
      !nightLinesTotal ? ['קווי לילה', '0'] : null,
      totals.bonus>0 ? ['תוספות ידניות', currency(totals.bonus)] : null
    ].filter(Boolean);

    const reportTypePills=Object.entries(totals.reportByType)
      .sort((a,b)=>b[1]-a[1])
      .map(([name,cnt])=>`<span class="summary-rich-pill">${escapeHtml(name)} ×${cnt}</span>`)
      .join('');

    const warningShiftsCount=filtered.filter(sh=>validateShiftCompliance(sh).length>0).length;
    const opsItems=[
      ['נסיעות / סיבובים מתועדים', totals.tripsTotal ? `${totals.tripsTotal} (${totals.tripsCommercial} מסחריות${totals.tripsEmpty?` · ${totals.tripsEmpty} ריקות`:''})` : '0'],
      ['דוחות נהג בחודש', totals.reportsTotal ? `${totals.reportsTotal} (${totals.shiftsWithReports} משמ׳)` : '0'],
      ['אישורים ושינויים', totals.approvalsTotal ? `${totals.approvalsTotal} (${totals.shiftsWithApprovals} משמ׳)` : '0'],
      warningShiftsCount ? ['חריגות זמנים (⚠)', `${warningShiftsCount} ${warningShiftsCount===1?'משמרת':'משמרות'}`] : null
    ].filter(Boolean);

    const renderGroup=(title,rows,extraHtml='')=>`
      <div class="summary-rich-group">
        <div class="summary-rich-group-title">${title}</div>
        <div class="summary-rich-rows">
          ${rows.map(([k,v])=>`<div class="summary-rich-row"><span>${escapeHtml(k)}</span><strong>${escapeHtml(String(v))}</strong></div>`).join('')}
        </div>
        ${extraHtml}
      </div>
    `;

    richBody.innerHTML=filtered.length
      ? `${renderGroup('פירוט שעות וימים',hourItems)}
         ${renderGroup('תוספות וסיבובים נוספים',extrasItems)}
         ${renderGroup('תיעוד, נסיעות ודוחות',opsItems,reportTypePills?`<div class="summary-rich-pills">${reportTypePills}</div>`:'')}`
      : `<div class="note" style="margin:6px 0 0">אין משמרות בחודש שנבחר.</div>`;
  }

  const specialItems = [
    ['חצי סיבוב', totals.halfLoopCount, totals.halfLoopPay],
    ['סיבוב', totals.fullLoopCount, totals.fullLoopPay],
    ['קווי לילה עד 02:00', totals.nightTo2Count, totals.nightTo2Pay],
    ['קווי לילה עד 03:00', totals.nightTo3Count, totals.nightTo3Pay],
    ['קווי לילה מעל 03:00', totals.nightOver3Count, totals.nightOver3Pay]
  ].filter(x=>x[1]>0);

  const specialDetails = specialItems.length
    ? specialItems.map(([name,count,amount])=>`
        <div class="payroll-row">
          <span>${name} <span class="muted">× ${count}</span></span>
          <span>${currency(amount)}</span>
        </div>`).join('')
    : `<div class="muted" style="padding:10px 0">אין תוספות מיוחדות בחודש זה.</div>`;

  const PR_IC={
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    bolt:'<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2"/>',
    moon:'<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"/>',
    train:'<rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 18l-2 3M16 18l2 3"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    cal:'<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>'
  };
  const prRow=(ic,label,sub,amt,tone='')=>`
    <div class="payroll-row pr-tile ${tone}">
      <span class="pr-ico"><svg viewBox="0 0 24 24" aria-hidden="true">${PR_IC[ic]||PR_IC.plus}</svg></span>
      <span class="pr-txt"><b>${label}</b>${sub?`<small>${sub}</small>`:''}</span>
      <span class="pr-amt" dir="ltr">${amt}</span>
    </div>`;
  const grossRows = `
    ${prRow('clock','שעות רגילות / תעריף יום',totals.regWorkMin?`${fmtMin(totals.regWorkMin)} שעות`:'',currency(totals.regPay))}
    ${totals.saturdayMin?prRow('sun','שבת <span class="pr-chip" dir="ltr">225%</span>',`${fmtMin(totals.saturdayMin)} שעות`,currency(totals.saturdayPay),'pr-ot'):''}
    ${totals.sickCount?prRow('cal','ימי מחלה',`${totals.sickCount} ${totals.sickCount===1?'יום':'ימים'}`,currency(totals.sickPay)):''}
    ${totals.vacationCount?prRow('cal','ימי חופש',`${totals.vacationCount} ${totals.vacationCount===1?'יום':'ימים'}`,currency(totals.vacationPay)):''}
    ${prRow('bolt','שעות נוספות <span class="pr-chip" dir="ltr">125%</span>',totals.ot1Min?`${fmtMin(totals.ot1Min)} שעות`:'',currency(totals.ot1Pay),'pr-ot')}
    ${prRow('bolt','שעות נוספות <span class="pr-chip" dir="ltr">150%</span>',totals.ot2Min?`${fmtMin(totals.ot2Min)} שעות`:'',currency(totals.ot2Pay),'pr-ot')}
    ${prRow('moon','תוספת לילה',totals.nightMin?`${fmtMin(totals.nightMin)} שעות לילה`:'',currency(totals.nightExtra))}
    ${prRow('train','נסיעות',`${travelInfo.workDays} ימים × ${currency(travelInfo.perDay)}${travelInfo.cap>0?`, תקרה ${currency(travelInfo.cap)}`:''}`,currency(totals.travel))}
    ${Number(totals.perDiem)?prRow('plus','אש״ל','',currency(totals.perDiem)):''}
    ${Number(totals.specialPay)?prRow('plus','תוספות מיוחדות','',currency(totals.specialPay)):''}
    ${specialItems.map(([name,count,amount])=>prRow('plus',name,`× ${count}`,currency(amount))).join('')}
    ${Number(totals.bonus)?prRow('plus','תוספת ידנית','',currency(totals.bonus)):''}
  `;

  const settings=getSettings();
  const creditPoints=Number(settings.creditPoints||0);

  const prGross=Number(totals.pay)||0;
  const prPct=v=>prGross>0?Math.max(0,Math.min(100,(Number(v)||0)/prGross*100)):0;
  const prTaxes=(netDetails.tax||0)+(netDetails.nationalInsurance||0)+(netDetails.healthInsurance||0)+(netDetails.unionDeduction||0);
  const prPens=(netDetails.pension||0)+(netDetails.studyFund||0);
  const prNetPct=prPct(netDetails.net), prTaxPct=prPct(prTaxes), prPensPct=prPct(prPens);
  const dedBar=v=>`<i class="pr-ded-bar"><b style="width:${prPct(v).toFixed(1)}%"></b></i>`;
  const dedAcc=(id,title,amount,body,extra='')=>`
      <div class="payroll-accordion pr-ded">
        <button type="button" class="payroll-toggle" data-payroll-toggle="${id}">
          <span class="payroll-toggle-main"><span class="payroll-arrow"></span><strong>${title}</strong></span>
          <span class="payroll-amount" dir="ltr">− ${currency(amount)}</span>
        </button>
        ${dedBar(amount)}
        <div id="${id}" class="payroll-details hidden">${body}</div>
      </div>`;
  if(!filtered.length){
    $('breakdown').innerHTML=`
      <div class="pr-empty">
        <span class="pr-empty-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15h6"/></svg></span>
        <strong>אין משמרות לחישוב בחודש זה</strong>
        <small>ברגע שתוסיף משמרות, פירוט השכר, השעות הנוספות והנטו המשוער יופיעו כאן אוטומטית.</small>
      </div>`;
  } else {
  $('breakdown').innerHTML = `
    <div class="payroll-flow">
      <div class="pr-sec"><i class="pr-dot pr-dot-blue"></i>שכר בסיס ותוספות</div>
      <div class="payroll-accordion pr-gross">
        <button type="button" class="payroll-toggle open" data-payroll-toggle="grossDetails">
          <span class="payroll-toggle-main"><span class="payroll-arrow"></span><strong>סה״כ ברוטו</strong>${payCheckHtml(filtered)}</span>
          <span class="payroll-amount" dir="ltr">${currency(totals.pay)}</span>
        </button>
        <div id="grossDetails" class="payroll-details">${grossRows}</div>
      </div>

      <div class="pr-sec"><i class="pr-dot pr-dot-red"></i>ניכויים</div>
      <div class="pr-ded-list">
      ${dedAcc('taxDetails','ניכוי מס הכנסה',netDetails.tax,`
          <div class="payroll-row"><span>מס לפני זיכויים</span><span>${currency(netDetails.taxBeforeCredits)}</span></div>
          <div class="payroll-row"><span>נקודות זיכוי</span><span>${netDetails.creditPoints} × ${currency(netDetails.creditPointValue)}</span></div>
          <div class="payroll-row"><span>זיכוי מנקודות זיכוי</span><span>− ${currency(netDetails.taxCredits)}</span></div>
          ${netDetails.pensionTaxCredit>0?`<div class="payroll-row"><span>זיכוי פנסיה (סעיף 45א · 35%)</span><span>− ${currency(netDetails.pensionTaxCredit)}</span></div>`:''}
          <div class="payroll-row"><strong>מס הכנסה לאחר זיכויים</strong><strong>${currency(netDetails.tax)}</strong></div>
          <div class="note" style="padding-top:8px">${netDetails.customTaxUsed?'מדרגות מס מותאמות מההגדרות.':'מדרגות ברירת מחדל 2026.'}</div>`)}
      ${dedAcc('nationalInsuranceDetails','ביטוח לאומי',netDetails.nationalInsurance,`
          <div class="payroll-row"><span>ביטוח לאומי</span><span>${currency(netDetails.nationalInsurance)}</span></div>
          <div class="note" style="padding-top:8px">${netDetails.customInsuranceUsed?'מדרגות מותאמות מההגדרות.':'ברירת מחדל 2026.'}</div>`)}
      ${dedAcc('healthInsuranceDetails','ביטוח בריאות',netDetails.healthInsurance,`
          <div class="payroll-row"><span>ביטוח בריאות</span><span>${currency(netDetails.healthInsurance)}</span></div>
          <div class="note" style="padding-top:8px">${netDetails.customInsuranceUsed?'מדרגות מותאמות מההגדרות.':'ברירת מחדל 2026.'}</div>`)}
      ${dedAcc('pensionDetails','פנסיה עובד',netDetails.pension,`
          <div class="payroll-row"><span>בסיס לחישוב <span class="muted">(${netDetails.pensionBaseHours} שע׳ × ${currency(Number(settings.baseRate||0))}, עד הברוטו)</span></span><span>${currency(netDetails.pensionBase)}</span></div>
          <div class="payroll-row"><span>אחוז פנסיה עובד</span><span>${netDetails.pensionPct}%</span></div>
          <div class="payroll-row"><strong>ניכוי פנסיה עובד</strong><strong>${currency(netDetails.pension)}</strong></div>
          ${netDetails.pensionTaxCredit>0?`<div class="payroll-row"><span>זיכוי מס הכנסה (סעיף 45א · 35%)</span><span>+ ${currency(netDetails.pensionTaxCredit)}</span></div>`:''}`)}
      ${dedAcc('studyFundDetails','קרן השתלמות עובד',netDetails.studyFund,`
          <div class="payroll-row"><span>בסיס לחישוב <span class="muted">(${netDetails.studyFundBaseMode==='gross'?'לפי כל הברוטו':`שכר בסיס · ${netDetails.pensionBaseHours} שע׳`})</span></span><span>${currency(netDetails.studyFundBase)}</span></div>
          <div class="payroll-row"><span>אחוז קרן השתלמות</span><span>${netDetails.studyFundPct}%</span></div>
          <div class="payroll-row"><strong>ניכוי קרן השתלמות</strong><strong>${currency(netDetails.studyFund)}</strong></div>`)}
      ${dedAcc('unionDetails','ניכוי ועד',netDetails.unionDeduction,`
          <div class="payroll-row"><span>אחוז ניכוי</span><span>${Number(settings.otherDeductPct||0)}%</span></div>
          <div class="payroll-row"><span>סה״כ ניכוי ועד</span><span>${currency(netDetails.unionDeduction)}</span></div>`)}
      </div>

      <div class="payroll-net pr-hero">
        <div class="pr-hero-main">
          <span class="pr-hero-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4 12 14.01l-3-3"/></svg>נטו משוער לתשלום ${payCheckHtml(filtered)}</span>
          <strong dir="ltr">${currency(netDetails.net)}</strong>
        </div>
        <span class="pr-hero-pill">הערכה בלבד</span>
      </div>

      <div class="pr-split">
        <div class="pr-split-bar" aria-hidden="true">
          <i class="pr-seg-net" style="width:${prNetPct.toFixed(1)}%"></i><i class="pr-seg-tax" style="width:${prTaxPct.toFixed(1)}%"></i><i class="pr-seg-pen" style="width:${prPensPct.toFixed(1)}%"></i>
        </div>
        <div class="pr-split-legend">
          <span><i class="pr-seg-net"></i>נטו (<b dir="ltr">${Math.round(prNetPct)}%</b>)</span>
          <span><i class="pr-seg-tax"></i>מסים וניכויים (<b dir="ltr">${Math.round(prTaxPct)}%</b>)</span>
          <span><i class="pr-seg-pen"></i>פנסיה והשתלמות (<b dir="ltr">${Math.round(prPensPct)}%</b>)</span>
        </div>
      </div>
      <p class="pr-foot">החישוב מבוסס על הנתונים שהוזנו בהגדרות ועל המשמרות החודשיות.</p>
    </div>
  `;
  }

  document.querySelectorAll('[data-payroll-toggle]').forEach(btn=>{
    btn.onclick=()=>{
      const target=$(btn.dataset.payrollToggle);
      const opening=target.classList.contains('hidden');
      target.classList.toggle('hidden');
      btn.classList.toggle('open',opening);
    };
  });
  renderLeaveBalanceUi();
  if(typeof renderDdProfitabilityStats==='function') renderDdProfitabilityStats();
}




function isOperationalTime(value){
  const m=/^(\d{1,2}):([0-5]\d)$/.exec(String(value||'').trim());
  if(!m) return false;
  const h=Number(m[1]);
  return h>=0 && h<=47;
}
function normalizeOperationalTime(value){
  const m=/^(\d{1,2}):([0-5]\d)$/.exec(String(value||'').trim());
  if(!m) return '';
  return `${String(Number(m[1])).padStart(2,'0')}:${m[2]}`;
}

function operationalDurationMinutes(startValue,endValue){
  const parse=v=>{
    const m=/^(\d{1,2}):([0-5]\d)$/.exec(String(v||'').trim());
    return m ? Number(m[1])*60+Number(m[2]) : null;
  };
  const s=parse(startValue), e=parse(endValue);
  if(s===null || e===null) return null;
  let d=e-s;
  if(d<=0) d+=1440;
  return d;
}
function ddLooksLikeSplit(tpl){
  const d=operationalDurationMinutes(tpl?.start,tpl?.end);
  return Number.isFinite(d) && d>12*60;
}

function operationalToClock(value){
  const m=/^(\d{1,2}):([0-5]\d)$/.exec(String(value||'').trim());
  if(!m) return '';
  return `${String(Number(m[1])%24).padStart(2,'0')}:${m[2]}`;
}
function normalizeDdList(list,forcedType=null){
  return (Array.isArray(list)?list:[]).map(x=>({
    type:forcedType || (String(x.type||'DD').toUpperCase()==='DDR'?'DDR':'DD'),
    number:String(x.number??'').trim(),
    start:normalizeOperationalTime(x.start),
    end:normalizeOperationalTime(x.end),
    ...(x.summary && typeof x.summary==='object'?{summary:x.summary}:{})
  })).filter(x=>x.number && isOperationalTime(x.start) && isOperationalTime(x.end));
}
function normalizeScheduleActivity(a={}){
  const type=String(a.type||'').trim();
  const start=normalizeOperationalTime(a.start), end=normalizeOperationalTime(a.end);
  if(!type || !start || !end) return null;
  return {type,rb:String(a.rb||''),route:String(a.route||''),start,end,from:String(a.from||''),to:String(a.to||''),duration:String(a.duration||'')};
}
function normalizeSchedules(raw={}){
  const out={};
  for(let day=0;day<=6;day++){
    const src=raw?.[String(day)]&&typeof raw[String(day)]==='object'?raw[String(day)]:{};
    out[String(day)]={};
    Object.entries(src).forEach(([number,duty])=>{
      const activities=(Array.isArray(duty?.activities)?duty.activities:[]).map(normalizeScheduleActivity).filter(Boolean);
      out[String(day)][String(number)]={
        start:normalizeOperationalTime(duty?.start),
        end:normalizeOperationalTime(duty?.end),
        ...(duty?.summary && typeof duty.summary==='object'?{summary:duty.summary}:{}),
        activities
      };
    });
  }
  return out;
}
function defaultLineRosterCode(lineKey=''){
  const k=String(lineKey||'').trim().toLowerCase();
  if(k==='red') return 'L1';
  if(k==='yellow') return 'L3';
  if(k==='green') return 'L4';
  return '';
}
function normalizeLineTables(raw={},fallbackLabel='',lineKey=''){
  const legacyWeek=normalizeDdList(raw?.week,'DD');
  const legacyThursday=normalizeDdList(raw?.thursday,'DD');
  const hasExplicitDays=!!(raw?.days && typeof raw.days==='object');
  const days={};
  for(let day=0;day<=6;day++){
    const k=String(day);
    if(hasExplicitDays){
      days[k]=normalizeDdList(raw.days[k],'DD');
    }else if(day===0){
      days[k]=legacyWeek;
    }else if(day===4 && legacyThursday.length){
      days[k]=legacyThursday;
    }else{
      days[k]=[];
    }
  }
  // Backward compatibility if raw.days existed but day 0 was empty while legacy week existed.
  if(!days['0'].length && legacyWeek.length){
    days['0']=legacyWeek;
  }
  const rawCode=raw?.code ?? raw?.rosterCode ?? raw?.prefix;
  const code=(rawCode!==undefined && rawCode!==null)
    ? String(rawCode).trim().toUpperCase().replace(/_+$/,'')
    : defaultLineRosterCode(lineKey);
  const out={
    label:String(raw?.label||fallbackLabel||'').trim(),
    code,
    ddr:normalizeDdList(raw?.ddr,'DDR'),
    days,
    schedules:normalizeSchedules(raw?.schedules||{})
  };
  if(raw?.rosterDefault===true) out.rosterDefault=true;
  return out;
}
function normalizeDdTables(data){
  const lines={};
  const sourceLines=(data?.lines && typeof data.lines==='object')?data.lines:null;

  if(sourceLines){
    Object.entries(sourceLines).forEach(([key,value])=>{
      const cleanKey=String(key||'').trim();
      if(!cleanKey) return;
      lines[cleanKey]=normalizeLineTables(value,cleanKey,cleanKey);
    });
  }

  // Legacy dd.json / old localStorage: top-level tables are the red line.
  if(!lines.red){
    lines.red=normalizeLineTables({
      label:'אדום',
      week:data?.week,
      thursday:data?.thursday,
      ddr:data?.ddr
    },'אדום','red');
  }

  if(!Object.keys(lines).length){
    lines.red=normalizeLineTables({label:'אדום'},'אדום','red');
  }

  const defaultLine=(data?.defaultLine && lines[data.defaultLine])?data.defaultLine:(lines.red?'red':Object.keys(lines)[0]);

  return {
    defaultLine,
    lines,
    updatedAt:data?.updatedAt||data?.updated||null,
    sourceVersion:Number(data?.sourceVersion||data?.version||0)||0
  };
}
let _ddTablesCache=null;
let _ddTablesPrevCache=undefined;
function invalidateDdTablesCache(){
  _ddTablesCache=null;
  _ddTablesPrevCache=undefined;
}
function ddTablesHasDuties(t){
  if(!t || !t.lines) return false;
  return Object.values(t.lines).some(lt=>{
    if(!lt) return false;
    const dCount=Object.values(lt.days||{}).reduce((n,arr)=>n+(Array.isArray(arr)?arr.length:0),0);
    const sCount=Object.values(lt.schedules||{}).reduce((n,obj)=>n+(obj&&typeof obj==='object'?Object.keys(obj).length:0),0);
    return dCount>0 || sCount>0 || (Array.isArray(lt.ddr)&&lt.ddr.length>0);
  });
}
function parseDdPeriod(raw){
  const s=String(raw||'').trim();
  if(!s) return null;
  const matches=[...s.matchAll(/(\d{2})[./](\d{2})[./](\d{4})|(\d{4})-(\d{2})-(\d{2})/g)];
  if(matches.length<2) return null;
  const toIso=m=>m[4]?`${m[4]}-${m[5]}-${m[6]}`:`${m[3]}-${m[2]}-${m[1]}`;
  const start=toIso(matches[0]);
  const end=toIso(matches[1]);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end<start) return null;
  return {
    start,
    end,
    raw:s,
    startHe:formatDateHe(start),
    endHe:formatDateHe(end),
    label:`${formatDateHe(start)}–${formatDateHe(end)}`
  };
}
function ddTablesPeriodRange(tables, line=null){
  if(!tables || !tables.lines) return null;
  const cacheKey=line||'__all__';
  if(!tables._periodCache) tables._periodCache={};
  if(Object.prototype.hasOwnProperty.call(tables._periodCache,cacheKey)) return tables._periodCache[cacheKey];

  const lineKeys=line
    ? [(tables.lines[line]?line:tables.defaultLine)]
    : Object.keys(tables.lines);
  let minStart='', maxEnd='';
  const feed=raw=>{
    const p=parseDdPeriod(raw);
    if(!p) return;
    if(!minStart || p.start<minStart) minStart=p.start;
    if(!maxEnd || p.end>maxEnd) maxEnd=p.end;
  };
  lineKeys.forEach(k=>{
    const lt=tables.lines[k];
    if(!lt) return;
    Object.values(lt.schedules||{}).forEach(dayObj=>{
      if(!dayObj || typeof dayObj!=='object') return;
      Object.values(dayObj).forEach(duty=>{ if(duty?.summary?.period) feed(duty.summary.period); });
    });
    Object.values(lt.days||{}).forEach(arr=>{
      if(!Array.isArray(arr)) return;
      arr.forEach(item=>{ if(item?.summary?.period) feed(item.summary.period); });
    });
  });
  const res=(minStart && maxEnd)
    ? {start:minStart,end:maxEnd,startHe:formatDateHe(minStart),endHe:formatDateHe(maxEnd),label:`${formatDateHe(minStart)}–${formatDateHe(maxEnd)}`}
    : null;
  tables._periodCache[cacheKey]=res;
  return res;
}
function ddItemPeriod(tpl, duty, tables=null, line=null){
  return parseDdPeriod(duty?.summary?.period || tpl?.summary?.period || '') || (tables ? ddTablesPeriodRange(tables,line) : null);
}
function getDdTables(){
  if(_ddTablesCache) return _ddTablesCache;
  try{ _ddTablesCache=normalizeDdTables(JSON.parse(localStorage.getItem(KEY_DD_TABLES)||'{}')); }
  catch(e){ _ddTablesCache=normalizeDdTables({}); }
  return _ddTablesCache;
}
function getPrevDdTables(){
  if(_ddTablesPrevCache!==undefined) return _ddTablesPrevCache;
  try{
    const raw=localStorage.getItem(KEY_DD_TABLES_PREV);
    if(!raw){ _ddTablesPrevCache=null; return null; }
    const parsed=normalizeDdTables(JSON.parse(raw));
    _ddTablesPrevCache=ddTablesHasDuties(parsed)?parsed:null;
  }catch(e){
    _ddTablesPrevCache=null;
  }
  return _ddTablesPrevCache;
}
function savePrevDdTables(tables){
  if(!tables || !ddTablesHasDuties(tables)){
    _ddTablesPrevCache=null;
    try{ localStorage.removeItem(KEY_DD_TABLES_PREV); }catch(_){}
    return false;
  }
  const normalized=normalizeDdTables(tables);
  try{
    localStorage.setItem(KEY_DD_TABLES_PREV,JSON.stringify(normalized));
    _ddTablesPrevCache=normalized;
    return true;
  }catch(e){
    // Quota guard: previous archive is optional and must never block saving shifts or current DD table.
    try{ localStorage.removeItem(KEY_DD_TABLES_PREV); }catch(_){}
    _ddTablesPrevCache=null;
    return false;
  }
}
function clearPrevDdTables(){
  _ddTablesPrevCache=null;
  try{ localStorage.removeItem(KEY_DD_TABLES_PREV); }catch(_){}
  refreshDdStatus();
  refreshDdPresetOptions();
}
window.clearPrevDdTables=clearPrevDdTables;

function getDdTablesForDate(dateStr, line='red'){
  const cur=getDdTables();
  const prev=getPrevDdTables();
  const curP=ddTablesPeriodRange(cur, line) || ddTablesPeriodRange(cur, null);
  const validDate=/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr||''));
  if(!validDate){
    return {tables:cur, source:'current', period:curP, inPeriod:true};
  }
  const inCur=!!(curP && dateStr>=curP.start && dateStr<=curP.end);
  if(inCur || !prev){
    return {tables:cur, source:'current', period:curP, inPeriod:curP?inCur:true};
  }
  const prevP=ddTablesPeriodRange(prev, line) || ddTablesPeriodRange(prev, null);
  const inPrev=!!(prevP && dateStr>=prevP.start && dateStr<=prevP.end);
  if(inPrev){
    return {tables:prev, source:'prev', period:prevP, inPeriod:true};
  }
  return {tables:cur, source:'current', period:curP, inPeriod:curP?false:true};
}
function getLineDdTables(line='red',tables=null){
  const t=tables||getDdTables();
  const key=(line && t.lines?.[line])?line:t.defaultLine;
  return t.lines?.[key] || {label:key,ddr:[],days:{},schedules:{}};
}
function resolvedDayKeyForDdList(lt,day){
  if(day===null || day===undefined) return null;
  const k=String(day);
  if(Array.isArray(lt?.days?.[k]) && lt.days[k].length>0) return k;
  // Weekdays Mon-Thu (1..4) fall back to Sunday (0) when their own table is empty.
  // Friday (5) and Saturday (6) never fall back to 0.
  if(day>=1 && day<=4 && Array.isArray(lt?.days?.['0']) && lt.days['0'].length>0) return '0';
  return k;
}
function effectiveDdListForDay(lt,day){
  const k=resolvedDayKeyForDdList(lt,day);
  return (k!==null && Array.isArray(lt?.days?.[k])) ? lt.days[k] : [];
}
function effectiveDdScheduleForDay(lt,day,number){
  if(day===null || day===undefined) return null;
  const k=String(day);
  const dayObj=lt?.schedules?.[k];
  if(dayObj && typeof dayObj==='object' && Object.keys(dayObj).length>0){
    return dayObj[String(number)] || null;
  }
  // Weekdays Mon-Thu (1..4) fall back to Sunday (0) when their own schedule object is empty.
  // Friday (5) and Saturday (6) never fall back to 0.
  if(day>=1 && day<=4){
    const baseObj=lt?.schedules?.['0'];
    if(baseObj && typeof baseObj==='object' && Object.keys(baseObj).length>0){
      return baseObj[String(number)] || null;
    }
  }
  return null;
}
function availableLines(tables=null){
  const t=tables||getDdTables();
  return Object.keys(t.lines||{}).map(key=>({
    key,
    label:t.lines[key]?.label||key
  }));
}
function defaultLineKey(tables=null){
  const t=tables||getDdTables();
  return t.defaultLine || (t.lines?.red?'red':Object.keys(t.lines||{})[0]) || 'red';
}
function populateLineSelects(preferred={}){
  const t=getDdTables();
  const lines=availableLines(t);
  const targets=[
    ['shiftLine',preferred.shiftLine],
    ['ddEditLine',preferred.ddEditLine],
    ['monthlyEntryLine',preferred.monthlyEntryLine],
    ['shiftValueLine',preferred.shiftValueLine]
  ];
  targets.forEach(([id,wanted])=>{
    const el=$(id); if(!el) return;
    const current=wanted || el.value || defaultLineKey(t);
    el.innerHTML=lines.map(x=>`<option value="${escapeHtml(x.key)}">${escapeHtml(x.label)}</option>`).join('');
    el.value=lines.some(x=>x.key===current)?current:defaultLineKey(t);
  });
}
function saveDdTables(t){
  const normalized=normalizeDdTables(t);
  _ddTablesCache=normalized;
  localStorage.setItem(KEY_DD_TABLES,JSON.stringify(normalized));
  populateLineSelects();
  refreshDdStatus();
  refreshDdPresetOptions();
  if(typeof renderLineOperationalSettings==='function') renderLineOperationalSettings();
}
function displayDdNumber(type,number){
  if(number===undefined || number===null || String(number)==='') return '';
  const t=String(type||'DD').toUpperCase()==='DDR'?'DDR':'DD';
  return `${t}${number}`;
}
function lineLabel(line){
  const t=getDdTables();
  return t.lines?.[line]?.label || ({red:'אדום',yellow:'צהוב',green:'ירוק'}[line]) || String(line||'');
}
function shiftLine(sh){
  const line=String(sh?.line||'').trim();
  if(line) return line;
  return 'red';
}
function displayShiftDd(sh){
  const dd=(sh?.ddType&&sh?.ddNumber!=='')?displayDdNumber(sh.ddType,sh.ddNumber):'';
  const line=lineLabel(shiftLine(sh))||'אדום';
  return dd?`${line} · ${dd}`:line;
}
function ddKey(type,number){ return `${String(type||'').toUpperCase()}${String(number||'').trim()}`; }
function dayIndexForDate(dateStr){
  const p=String(dateStr||'').split('-').map(Number);
  if(p.length!==3 || !p[0] || !p[1] || !p[2]) return null;
  return new Date(Date.UTC(p[0],p[1]-1,p[2])).getUTCDay();
}
function isThursday(dateStr){ return dayIndexForDate(dateStr)===4; }
function resolveDdContext(dateStr, line='red', opts={}){
  if(opts && opts.tablesOverride){
    return {
      tables:opts.tablesOverride,
      source:opts.sourceLabel||'override',
      period:ddTablesPeriodRange(opts.tablesOverride, line),
      inPeriod:true
    };
  }
  return getDdTablesForDate(dateStr, line);
}
function resolveDdTemplate(dateStr,type,number,line='red',opts={}){
  const ctx=resolveDdContext(dateStr,line,opts);
  const t=getLineDdTables(line,ctx.tables), key=ddKey(type,number), normalizedType=String(type||'').toUpperCase();
  if(normalizedType==='DDR'){
    const r=t.ddr.find(x=>ddKey(x.type,x.number)===key);
    return r?{...r,sourceTable:'ddr',line,ddSource:ctx.source,ddPeriod:ctx.period,ddSourceVersion:ctx.tables?.sourceVersion||0}:null;
  }
  const day=dayIndexForDate(dateStr);
  const resolvedKey=resolvedDayKeyForDdList(t,day);
  const list=effectiveDdListForDay(t,day);
  const found=list.find(x=>ddKey(x.type,x.number)===key);
  if(!found) return null;
  const itemPeriod=ddItemPeriod(found,null,ctx.tables,line);
  return {...found,sourceTable:`day${resolvedKey??day}`,line,ddSource:ctx.source,ddPeriod:itemPeriod,ddSourceVersion:ctx.tables?.sourceVersion||0};
}
function resolveDdSchedule(dateStr,type,number,line='red',opts={}){
  if(String(type||'').toUpperCase()!=='DD') return null;
  const day=dayIndexForDate(dateStr);
  if(day===null) return null;
  const ctx=resolveDdContext(dateStr,line,opts);
  const t=getLineDdTables(line,ctx.tables);
  return effectiveDdScheduleForDay(t,day,number);
}
function allDdForDate(dateStr,line='red',opts={}){
  const ctx=resolveDdContext(dateStr,line,opts);
  const t=getLineDdTables(line,ctx.tables), map=new Map(), day=dayIndexForDate(dateStr);
  const resolvedKey=resolvedDayKeyForDdList(t,day);
  const list=effectiveDdListForDay(t,day);
  list.forEach(x=>map.set(ddKey(x.type,x.number),{...x,sourceTable:`day${resolvedKey??day}`,line,ddSource:ctx.source}));
  t.ddr.forEach(x=>map.set(ddKey(x.type,x.number),{...x,sourceTable:'ddr',line,ddSource:ctx.source}));
  return [...map.values()].sort((a,b)=>ddKey(a.type,a.number).localeCompare(ddKey(b.type,b.number),'he',{numeric:true}));
}
function makeId(prefix='id'){return crypto.randomUUID?crypto.randomUUID():`${prefix}-${Date.now()}-${Math.random()}`}
function ddPlanDayGroup(dateStr,type='DD',line='red',opts={}){
  if(String(type||'').toUpperCase()==='DDR') return 'ddr';
  const day=dayIndexForDate(dateStr);
  if(day===null) return 'unknown';
  const ctx=resolveDdContext(dateStr,line,opts);
  const lt=getLineDdTables(line,ctx.tables);
  const resolvedKey=resolvedDayKeyForDdList(lt,day);
  return `day-${resolvedKey??day}`;
}
function ddPlanIdentity(dateStr,type,number,line='red',opts={}){
  if(!type || number===undefined || number===null || String(number)==='') return '';
  const ctx=resolveDdContext(dateStr,line,opts);
  return [String(line||'red'),String(type||'DD').toUpperCase(),String(number),ddPlanDayGroup(dateStr,type,line,opts),ctx.source].join('|');
}
function shiftHasRecordedTripData(sh){
  return normalizedTrips(sh).some(t=>
    !!String(t?.startTime||'').trim() || !!String(t?.endTime||'').trim() ||
    !!String(t?.rb||'').trim() || !!String(t?.trainNumber||'').trim() || !!t?.active ||
    (t?.timingStatus && !['planned',''].includes(String(t.timingStatus)))
  );
}
function shiftHasImportantDocumentation(sh){
  return shiftHasRecordedTripData(sh) || (Array.isArray(sh?.reports)&&sh.reports.length>0) || (Array.isArray(sh?.approvals)&&sh.approvals.length>0);
}
function confirmDdPlanReplacement(oldShift,newLabel){
  if(!shiftHasRecordedTripData(oldShift)) return true;
  return confirm(`⚠️ שינוי DD יחליף את הסיבובים במשמרת\n\nבמשמרת הזו כבר קיימים סיבובים מתועדים (למשל שעות בפועל, RB או מספר רכבת).\n\nאם תמשיך, הסיבובים הקיימים יימחקו ויוחלפו בתכנון של ${newLabel}. דוחות ואישורים יישמרו, אך קישור של דוח לסיבוב ישן יוסר.\n\nלהמשיך?`);
}
function reportsWithoutOldTripLinks(reports=[]){
  return (Array.isArray(reports)?reports:[]).map(r=>r?.tripId?{...r,tripId:'',updatedAt:new Date().toISOString()}:r);
}

function snapshotDdPlan(dateStr,type,number,line='red',opts={}){
  const ctx=resolveDdContext(dateStr,line,opts);
  const duty=resolveDdSchedule(dateStr,type,number,line,{tablesOverride:ctx.tables,sourceLabel:ctx.source});
  const tpl=resolveDdTemplate(dateStr,type,number,line,{tablesOverride:ctx.tables,sourceLabel:ctx.source});
  const period=ddItemPeriod(tpl,duty,ctx.tables,line);
  const snapshot={
    line,type:String(type||'DD').toUpperCase(),number:String(number),copiedAt:new Date().toISOString(),
    sourceDayGroup:ddPlanDayGroup(dateStr,type,line,{tablesOverride:ctx.tables,sourceLabel:ctx.source}),
    sourceStart:duty?.start||tpl?.start||'',sourceEnd:duty?.end||tpl?.end||'',hasSchedule:!!duty,
    sourceVersion:Number(ctx.tables?.sourceVersion||0)||0,
    sourcePeriod:period?.label||'',
    sourcePeriodStart:period?.start||'',
    sourcePeriodEnd:period?.end||''
  };
  if(!duty) return {trips:[],plannedEvents:[],ddPlanSnapshot:snapshot};
  const trips=[],plannedEvents=[];
  (duty.activities||[]).forEach((a,idx)=>{
    const base={source:'dd',sourceIndex:idx,plannedStart:operationalToClock(a.start),plannedEnd:operationalToClock(a.end),plannedOperationalStart:a.start,plannedOperationalEnd:a.end,plannedRb:a.rb||'',startPoint:a.from||'',endPoint:a.to||'',route:a.route||''};
    if(a.type==='נסיעה מסחרית'||a.type==='נסיעה ריקה'){
      trips.push({id:makeId('trip'),createdAt:new Date().toISOString(),...base,tripType:a.type==='נסיעה ריקה'?'empty':'commercial',rb:'',trainNumber:'',startTime:'',endTime:'',timingStatus:'planned',varianceMinutes:0,active:false});
    }else{
      plannedEvents.push({id:makeId('event'),...base,type:a.type});
    }
  });
  return {trips,plannedEvents,ddPlanSnapshot:snapshot};
}

let ddPreviewSource='current';
function ddPreviewTables(){
  const prev=getPrevDdTables();
  if(ddPreviewSource==='prev' && prev) return prev;
  ddPreviewSource='current';
  return getDdTables();
}
function syncDdPreviewSourceBar(){
  const bar=$('ddPreviewSourceBar');
  if(!bar) return;
  const cur=getDdTables();
  const prev=getPrevDdTables();
  bar.classList.toggle('hidden',!prev);
  if(!prev){ ddPreviewSource='current'; return; }
  const curP=ddTablesPeriodRange(cur,null);
  const prevP=ddTablesPeriodRange(prev,null);
  const shortPeriod=p=>p ? `${p.startHe.slice(0,5)}–${p.endHe.slice(0,5)}` : '';
  if($('ddPreviewSrcCurrent')){
    $('ddPreviewSrcCurrent').textContent=`נוכחית${curP?` (${shortPeriod(curP)})`:''}`;
    $('ddPreviewSrcCurrent').classList.toggle('active',ddPreviewSource==='current');
  }
  if($('ddPreviewSrcPrev')){
    $('ddPreviewSrcPrev').textContent=`קודמת${prevP?` (${shortPeriod(prevP)})`:''}`;
    $('ddPreviewSrcPrev').classList.toggle('active',ddPreviewSource==='prev');
  }
}
function ddPreviewPseudoDate(day){
  // 2026-09-06 is Sunday; only weekday selection matters when tablesOverride is passed.
  const d=new Date(Date.UTC(2026,8,6+Number(day||0)));
  return d.toISOString().slice(0,10);
}
function openDdPreview(){
  const modal=$('ddPreviewModal'); if(!modal) return;
  ddPreviewSource='current';
  syncDdPreviewSourceBar();
  const t=ddPreviewTables();
  const lineEl=$('ddPreviewLine');
  const lines=availableLines(t);
  lineEl.innerHTML=lines.map(x=>`<option value="${escapeHtml(x.key)}">${escapeHtml(x.label)}</option>`).join('');
  lineEl.value=defaultLineKey(t);
  $('ddPreviewDay').value='0';
  refreshDdPreviewOptions();
  modal.classList.remove('hidden'); modal.setAttribute('aria-hidden','false');
}
function closeDdPreview(){const m=$('ddPreviewModal');if(m){m.classList.add('hidden');m.setAttribute('aria-hidden','true')}}
function refreshDdPreviewOptions(){
  syncDdPreviewSourceBar();
  const tables=ddPreviewTables();
  const line=$('ddPreviewLine')?.value||defaultLineKey(tables), day=Number($('ddPreviewDay')?.value||0), date=ddPreviewPseudoDate(day);
  const el=$('ddPreviewSelect'); if(!el) return;
  const items=allDdForDate(date,line,{tablesOverride:tables,sourceLabel:ddPreviewSource}).filter(x=>String(x.type||'').toUpperCase()==='DD');
  el.innerHTML=items.length?items.map(x=>`<option value="${escapeHtml(String(x.number))}">DD${escapeHtml(String(x.number))} · ${escapeHtml(x.start)}–${escapeHtml(x.end)}</option>`).join(''):'<option value="">אין DD קבועים ליום זה</option>';
  renderDdPreview();
}
function ddActivitiesAccordionHtml(acts){
  return (Array.isArray(acts)?acts:[]).map(a=>{
    const aStart=operationalToClock(a.start), aEnd=operationalToClock(a.end);
    const aDur=Math.max(0,operationalDurationMinutes(a.start,a.end));
    const isTripAct=a.type==='נסיעה מסחרית'||a.type==='נסיעה ריקה';
    const startLabel=isTripAct?'תחילת נסיעה':'התחלה';
    const endLabel=isTripAct?'סיום נסיעה':'סיום';
    const fromLoc=a.from||'';
    const toLoc=a.to||a.from||'';
    return `<details class="dd-trip-card">
      <summary class="dd-trip-head">
        <strong>${escapeHtml(a.type||'נסיעה')}</strong>
        <div class="dd-trip-meta">
          ${a.rb?`<span class="dd-trip-rb">${escapeHtml(a.rb)}</span>`:''}
          ${aDur>0?`<span class="dd-trip-dur">${fmtMin(aDur)}</span>`:''}
          <span class="shift-acc-chevron" aria-hidden="true"></span>
        </div>
      </summary>
      <div class="dd-trip-body">
        <div class="shift-schedule-box dd-trip-schedule">
          <div class="shift-schedule-row">
            <div class="shift-leg-place">
              <span class="shift-leg-label">${startLabel}</span>
              ${fromLoc?`<strong class="shift-leg-loc">${escapeHtml(fromLoc)}</strong>`:''}
            </div>
            <div class="shift-leg-time">
              <span class="shift-leg-at">בשעה</span>
              <strong class="shift-time-big">${escapeHtml(aStart||'—')}</strong>
            </div>
          </div>
          <div class="shift-schedule-row">
            <div class="shift-leg-place">
              <span class="shift-leg-label">${endLabel}</span>
              ${toLoc?`<strong class="shift-leg-loc">${escapeHtml(toLoc)}</strong>`:''}
            </div>
            <div class="shift-leg-time">
              <span class="shift-leg-at">בשעה</span>
              <strong class="shift-time-big">${escapeHtml(aEnd||'—')}</strong>
            </div>
          </div>
        </div>
      </div>
    </details>`;
  }).join('');
}

function shiftSalaryModeDdTripsHtml(sh){
  if(!sh) return '';
  let acts=[];
  if(sh.ddType==='DD' && sh.ddNumber!==''){
    const duty=resolveDdSchedule(sh.date,sh.ddType,sh.ddNumber,shiftLine(sh));
    if(Array.isArray(duty?.activities) && duty.activities.length){
      acts=duty.activities;
    }
  }
  if(!acts.length){
    const trips=normalizedTrips(sh);
    if(trips.length){
      acts=trips.map(t=>({
        type: isEmptyTrip(t)?'נסיעה ריקה':'נסיעה מסחרית',
        rb: t.rb||t.plannedRb||'',
        start: t.plannedStart||t.startTime||'',
        end: t.plannedEnd||t.endTime||'',
        from: t.startPoint||'',
        to: t.endPoint||t.startPoint||''
      }));
    }
  }
  if(!acts.length) return '';
  const tripCount=acts.filter(a=>a.type==='נסיעה מסחרית'||a.type==='נסיעה ריקה').length || acts.length;
  return `<div class="shift-details-section" data-feature="salary-only">
    <div class="shift-head" style="margin-bottom:8px">
      <h3 style="margin:0">סיבובי המשמרת</h3>
      <span class="filter-count">${tripCount} נסיעות</span>
    </div>
    <div class="dd-preview-list">${ddActivitiesAccordionHtml(acts)}</div>
  </div>`;
}

function renderDdPreview(){
  const box=$('ddPreviewContent'); if(!box) return;
  const tables=ddPreviewTables();
  const opts={tablesOverride:tables,sourceLabel:ddPreviewSource};
  const line=$('ddPreviewLine')?.value||defaultLineKey(tables), day=Number($('ddPreviewDay')?.value||0), number=$('ddPreviewSelect')?.value||'', date=ddPreviewPseudoDate(day);
  const ddvEmpty=msg=>`<div class="ddv-empty-box"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg><p>${msg}</p></div>`;
  if(!number){box.innerHTML=ddvEmpty('ביום הזה אין טבלת DD קבועה. שישי ושבת נשארים להזנה ידנית.');return;}
  const tpl=resolveDdTemplate(date,'DD',number,line,opts);
  const duty=resolveDdSchedule(date,'DD',number,line,opts);
  if(!tpl){box.innerHTML=ddvEmpty('ה־DD לא נמצא.');return;}
  const periodInfo=ddItemPeriod(tpl,duty,tables,line);
  const start=operationalToClock(tpl.start), end=operationalToClock(tpl.end);
  const duration=operationalDurationMinutes(tpl.start,tpl.end);
  const acts=Array.isArray(duty?.activities)?duty.activities:[];
  const trips=acts.filter(a=>a.type==='נסיעה מסחרית'||a.type==='נסיעה ריקה');
  const first=trips[0]||acts.find(a=>a.from), last=trips[trips.length-1]||[...acts].reverse().find(a=>a.to);
  const driving=trips.reduce((sum,a)=>sum+Math.max(0,operationalDurationMinutes(a.start,a.end)),0);
  const sum=duty?.summary||tpl?.summary||{};
  const cleanHm=v=>String(v||'').trim().replace(/^0(\d:)/,'$1');
  const workText=sum.duration?cleanHm(sum.duration):fmtMin(duration);
  const drivingText=sum.driving?cleanHm(sum.driving):(duty?fmtMin(driving):'—');
  let breakText='—';
  if(sum.breakRefresh){
    breakText=cleanHm(sum.breakRefresh);
  }else if(trips.length>1){
    let gapTotal=0;
    for(let i=0;i<trips.length-1;i++){
      const g=operationalDurationMinutes(trips[i].end,trips[i+1].start);
      if(g>0 && g<600) gapTotal+=g;
    }
    breakText=fmtMin(gapTotal);
  }
  const splitBreakText=sum.splitBreak?cleanHm(sum.splitBreak):'';
  const statsCls=splitBreakText?'dd-preview-stats dd-preview-stats-4':'dd-preview-stats dd-preview-stats-3';

  const actItemsHtml=acts.map(a=>{
    const aStart=operationalToClock(a.start), aEnd=operationalToClock(a.end);
    const aDur=Math.max(0,operationalDurationMinutes(a.start,a.end));
    const isComm=a.type==='נסיעה מסחרית';
    const isEmpty=a.type==='נסיעה ריקה';
    if(!isComm && !isEmpty){
      return `<div class="ddv-act-pill">
        <span class="ddv-act-pill-lbl">${escapeHtml(a.type||'פעילות')}</span>
        <span class="ddv-act-time" dir="ltr">${escapeHtml(aStart||'—')}–${escapeHtml(aEnd||'—')}</span>
      </div>`;
    }
    const routeTxt=[a.from,a.to].filter(Boolean).map(escapeHtml).join(' ← ');
    return `<div class="ddv-act-card ${isComm?'is-comm':'is-empty'}">
      <div class="ddv-act-top">
        <div class="ddv-act-badges">
          <span class="ddv-act-type">${escapeHtml(a.type||'נסיעה')}</span>
          ${a.rb?`<span class="ddv-act-rb" dir="ltr">${escapeHtml(a.rb)}</span>`:''}
        </div>
        <span class="ddv-act-time" dir="ltr">${escapeHtml(aStart||'—')}–${escapeHtml(aEnd||'—')}</span>
      </div>
      ${(routeTxt||aDur>0)?`<div class="ddv-act-bot">
        <span class="ddv-act-route">${routeTxt||'—'}</span>
        ${aDur>0?`<span class="ddv-act-dur" dir="ltr">${fmtMin(aDur)}</span>`:''}
      </div>`:''}
    </div>`;
  }).join('');

  box.innerHTML=`
    <div class="dd-preview-hero dd-preview-hero-v2">
      <div class="dd-preview-hero-top">
        <strong dir="ltr">DD${escapeHtml(number)}</strong>
        <div class="ddv-hero-pills">
          <span class="shift-hero-line-badge ddv-line-${escapeHtml(line)}"><i class="ddv-line-dot" aria-hidden="true"></i>קו ${escapeHtml(lineLabel(line))}</span>
          ${periodInfo?`<span class="dd-preview-period-pill">תוקף <span dir="ltr">${escapeHtml(periodInfo.label)}</span></span>`:''}
        </div>
      </div>
      <div class="shift-schedule-box dd-preview-schedule">
        <div class="ddv-sched-rail" aria-hidden="true"><span class="ddv-dot-start"></span><span class="ddv-dot-line"></span><span class="ddv-dot-end"></span></div>
        <div class="ddv-sched-rows">
          <div class="shift-schedule-row">
            <div class="shift-leg-place">
              <span class="shift-leg-label">מתחיל</span>
              ${first?.from?`<strong class="shift-leg-loc">${escapeHtml(first.from)}</strong>`:'<strong class="shift-leg-loc">—</strong>'}
            </div>
            <div class="shift-leg-time">
              <span class="shift-leg-at">בשעה</span>
              <strong class="shift-time-big ddv-time-start" dir="ltr">${escapeHtml(start||'—')}</strong>
            </div>
          </div>
          <div class="shift-schedule-row">
            <div class="shift-leg-place">
              <span class="shift-leg-label">מסיים</span>
              ${last?.to?`<strong class="shift-leg-loc">${escapeHtml(last.to)}</strong>`:'<strong class="shift-leg-loc">—</strong>'}
            </div>
            <div class="shift-leg-time">
              <span class="shift-leg-at">בשעה</span>
              <strong class="shift-time-big" dir="ltr">${escapeHtml(end||'—')}</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="${statsCls}">
      <div class="dd-preview-stat"><span class="ddv-stat-ic ddv-ic-pri" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span><b dir="ltr">${escapeHtml(workText)}</b><span>שעות עבודה</span></div>
      <div class="dd-preview-stat"><span class="ddv-stat-ic ddv-ic-sec" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 18l-2 3M16 18l2 3"/></svg></span><b dir="ltr">${escapeHtml(drivingText)}</b><span>זמן נהיגה</span></div>
      <div class="dd-preview-stat"><span class="ddv-stat-ic ddv-ic-suc" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/></svg></span><b dir="ltr">${escapeHtml(breakText)}</b><span>הפסקה / רענון</span></div>
      ${splitBreakText?`<div class="dd-preview-stat ddv-stat-split"><span class="ddv-stat-ic ddv-ic-warn" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/></svg></span><b dir="ltr">${escapeHtml(splitBreakText)}</b><span>הפסקת פיצול</span></div>`:''}
    </div>
    ${duty && acts.length?`<details class="ddv-acts-accordion" open>
      <summary>
        <span>סיבובים ופעילויות במשמרת · ${acts.length} פריטים</span>
        <svg class="ddv-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </summary>
      <div class="dd-preview-list ddv-acts-body">${actItemsHtml}</div>
    </details>`:ddvEmpty('ליום זה נשמרות כרגע שעות ה־DD בלבד, ללא סיבובים.')}`;
}


function ddPreviewSelectedData(){
  const tables=ddPreviewTables();
  const opts={tablesOverride:tables,sourceLabel:ddPreviewSource};
  const line=$('ddPreviewLine')?.value||defaultLineKey(tables);
  const day=Number($('ddPreviewDay')?.value||0);
  const number=$('ddPreviewSelect')?.value||'';
  const date=ddPreviewPseudoDate(day);
  if(!number) return null;
  const tpl=resolveDdTemplate(date,'DD',number,line,opts);
  if(!tpl) return null;
  return {line,day,number,date,tpl,duty:resolveDdSchedule(date,'DD',number,line,opts)};
}
function exportDdPreviewPdf(){
  const selected=ddPreviewSelectedData();
  if(!selected){ alert('יש לבחור DD להצגה.'); return; }
  const {line,number,tpl,duty}=selected;
  const acts=Array.isArray(duty?.activities)?duty.activities:[];
  const sum=duty?.summary||tpl?.summary||{};
  const duration=sum.duration||fmtMin(operationalDurationMinutes(tpl.start,tpl.end));
  const driving=sum.driving||fmtMin(acts.filter(a=>a.type==='נסיעה מסחרית'||a.type==='נסיעה ריקה').reduce((n,a)=>n+Math.max(0,operationalDurationMinutes(a.start,a.end)),0));
  const work=sum.work||duration, paid=sum.paid||work, breakRefresh=sum.breakRefresh||'—', splitBreak=sum.splitBreak||'';
  const headerTitle=line==='yellow'?'Workdays/L3, WD, 72TTTT DD_Modai':"Special Events/PTO2 ThurdNightServ 5' 31tr 155";
  const dutyName=`DD${number}`;
  const period=sum.period||'';
  const cols=splitBreak?6:5;
  const summaryCells=[['Duration',duration],['Work Time',work],['Driving Time',driving],['Paid Time',paid],['Break and Refreshment',breakRefresh]];
  if(splitBreak) summaryCells.push(['Split Break',splitBreak]);
  const rows=acts.length?acts.map((a,i)=>`<tr class="${i%2?'shade':''}"><td class="he">${escapeHtml(a.type||'')}</td><td>${escapeHtml(a.rb||'')}</td><td>${escapeHtml(a.route||'')}</td><td><b>${escapeHtml(operationalToClock(a.start))}</b></td><td><b>${escapeHtml(operationalToClock(a.end))}</b></td><td class="he">${escapeHtml(a.from||'')}</td><td class="he">${escapeHtml(a.to||'')}</td></tr>`).join(''):`<tr><td colspan="7" style="padding:18px;text-align:center">אין סיבובים מתוכננים ליום זה</td></tr>`;
  const html=`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(dutyName)}</title><style>
    @page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,system-ui,sans-serif;color:#111;margin:0;font-size:10px;direction:ltr}.top{border:1px solid #222;background:#c8c8c8;padding:10px 9px 8px;min-height:112px;position:relative}.topline{display:grid;grid-template-columns:1fr 2fr 1fr;font-weight:700;font-size:12px}.topline .center{text-align:center}.duty{text-align:center;font-weight:700;font-size:12px;margin-top:22px}.period{position:absolute;right:18%;top:61px;font-weight:700}.weekday{font-weight:700;font-size:11px;margin-top:13px}.days{font-weight:700;font-size:11px;margin-top:10px}.summary{display:grid;grid-template-columns:repeat(${cols},1fr);border:1px solid #222;border-top:3px solid #222}.sum{padding:10px 4px;text-align:center;font-weight:700;border-left:0}.sum span{display:block;margin-bottom:5px}.sum b{font-size:10px}.times{border:1px solid #222;border-top:0;padding:9px 8px;font-weight:700;display:flex;gap:110px}.table-wrap{margin-top:0}table{width:82%;border-collapse:collapse;table-layout:fixed;font-size:9px}th,td{border:1px solid #111;padding:5px 5px;vertical-align:middle}th{background:#bdbdbd;text-align:center;font-weight:700;font-size:9px}.shade td{background:#d7dde5}.he{direction:rtl;text-align:right;font-family:Arial,system-ui,sans-serif}td:nth-child(1){width:20%}td:nth-child(2){width:8%}td:nth-child(3){width:9%}td:nth-child(4),td:nth-child(5){width:8%}td:nth-child(6),td:nth-child(7){width:23%}.footer-note{margin-top:8px;color:#555;font-size:8px}@media print{.footer-note{display:none}}
  </style></head><body>
    <div class="top"><div class="topline"><div>J-Net</div><div class="center">${escapeHtml(headerTitle)}</div><div></div></div><div class="duty">Duty Name: ${escapeHtml(dutyName)}</div>${period?`<div class="period">Period: &nbsp;&nbsp; ${escapeHtml(period)}</div>`:''}<div class="weekday">WeekDays</div><div class="days">Number of Days:</div></div>
    <div class="summary">${summaryCells.map(x=>`<div class="sum"><span>${escapeHtml(x[0])}</span><b>${escapeHtml(x[1])}</b></div>`).join('')}</div>
    <div class="times"><span>Start Time: ${escapeHtml(operationalToClock(tpl.start))}</span><span>End Time: ${escapeHtml(operationalToClock(tpl.end))}</span></div>
    <div class="table-wrap"><table><thead><tr><th>Duty Type</th><th>RB</th><th>Route</th><th>Start</th><th>End</th><th>Departure</th><th>Arrival</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="footer-note">תצוגה של DD${escapeHtml(number)} מתוך מחברת</div>
    <script>window.onload=()=>setTimeout(()=>window.print(),250);<\/script>
  </body></html>`;
  if(typeof openPdfReportPreview==='function'){ openPdfReportPreview(html,`DD${number||''}`); return; }
  if(window.SalaryNativeBridge?.printHtml && window.SalaryNativeBridge.printHtml(html,`DD${number||''}`)) return;
  const w=window.open('','_blank');
  if(!w){alert('הדפדפן חסם את חלון ה-PDF. יש לאפשר חלונות קופצים ולנסות שוב.');return;}
  w.document.open(); w.document.write(html); w.document.close();
}
window.exportDdPreviewPdf=exportDdPreviewPdf;

function updateShiftDdPeriodHint(){
  const hint=$('ddPeriodHint');
  if(!hint) return;
  const dateStr=$('date')?.value||'';
  const line=$('shiftLine')?.value||'red';
  if(!dateStr){
    hint.className='dd-period-hint hidden';
    hint.textContent='';
    return;
  }
  const ctx=getDdTablesForDate(dateStr,line);
  if(ctx.source==='prev' && ctx.period){
    hint.className='dd-period-hint info';
    hint.textContent=`משתמש אוטומטית בגרסת DD קודמת (תוקף ${ctx.period.label}) המתאימה לתאריך שנבחר.`;
  }else if(ctx.period && !ctx.inPeriod){
    const rel=dateStr<ctx.period.start?'לפני':'אחרי';
    hint.className='dd-period-hint warn';
    hint.textContent=`⚠ טבלת ה־DD הזמינה תקפה ל־${ctx.period.label} (התאריך שנבחר ${rel} הטווח). כשיצא עדכון אפשר לסנכרן את החודש בלחיצה אחת.`;
  }else{
    hint.className='dd-period-hint hidden';
    hint.textContent='';
  }
}

function refreshDdPresetOptions(){
  const el=$('ddPreset'); if(!el) return;
  const current=el.value, items=allDdForDate($('date')?.value||'', $('shiftLine')?.value||'red');
  el.innerHTML='<option value="">בחר DD</option>'+items.map(x=>{
    const key=ddKey(x.type,x.number);
    const day=dayIndexForDate($('date')?.value||''); const src=x.sourceTable==='ddr'?'DDR':(day===4?'חמישי':day===5?'שישי':day===6?'שבת':'א׳–ד׳');
    return `<option value="${escapeHtml(key)}">${escapeHtml(key)} · ${escapeHtml(x.start)}–${escapeHtml(x.end)} · ${src}</option>`;
  }).join('');
  if([...el.options].some(o=>o.value===current)) el.value=current;
  updateShiftDdPeriodHint();
}
function applyDdPreset(key){
  if(!key) return;
  const m=/^(DDR|DD)(.+)$/i.exec(key); if(!m) return;
  const type=m[1].toUpperCase(), number=m[2];
  const tpl=resolveDdTemplate($('date').value,type,number,$('shiftLine')?.value||'red');
  if(!tpl){ alert('הסידור לא נמצא בטבלה המקומית.'); return; }

  const ddStart=operationalToClock(tpl.start);
  const ddEnd=operationalToClock(tpl.end);

  if(ddLooksLikeSplit(tpl)){
    // A DD over 12 hours is recognized as split immediately, but the user may
    // enter the real split times only on the workday. Until then the DD's own
    // start/end are kept as a provisional calculation.
    $('dayType').value='split';
    $('start').value=ddStart;
    $('end').value=ddEnd;
    $('splitStart2').value='';
    $('splitEnd2').value='';
    updateSplitShiftUi();

    const info=$('splitGapInfo');
    if(info){
      info.className='split-gap-info ok';
      info.textContent='זוהה אוטומטית כפיצול. כרגע החישוב זמני לפי שעות ה־DD; ביום המשמרת אפשר לעדכן את שעות הפיצול בפועל.';
    }
  }else{
    // Shorter DDs stay normal unless the user explicitly chose split.
    if($('dayType').value==='split'){
      $('start').value=ddStart;
      $('end').value=ddEnd;
      updateSplitShiftUi();
    }else{
      $('start').value=ddStart;
      $('end').value=ddEnd;
    }
  }
}
function ddLineSummaryText(label,lt){
  const baseCount=effectiveDdListForDay(lt,0).length;
  const thuOwn=Array.isArray(lt?.days?.['4'])?lt.days['4'].length:0;
  const thuText=thuOwn>0?String(thuOwn):`${baseCount} (מ־0)`;
  return `${label}: ברירת מחדל (0) ${baseCount} · חמישי ${thuText} · DDR ${(lt?.ddr||[]).length}`;
}
async function fetchDdJsonRaw(query){
  if(window.SalaryNativeBridge?.isNative()){
    try{
      const remote=await fetch(`${DD_REMOTE_SERVER_URL}?${query}`,{cache:'no-store'});
      if(remote.ok) return await remote.json();
    }catch(_){}
  }
  const r=await fetch(`${DD_SERVER_URL}?${query}`,{cache:'no-store'});
  if(!r.ok) throw new Error(String(r.status));
  return await r.json();
}
async function fetchDdServerPayload(){
  const raw=await fetchDdJsonRaw(`v=${Date.now()}`);
  const t=normalizeDdTables(raw);
  const lines=availableLines(t);
  const total=lines.reduce((sum,x)=>{
    const lt=t.lines[x.key];
    const daysCount=Object.values(lt.days||{}).reduce((n,arr)=>n+(Array.isArray(arr)?arr.length:0),0);
    return sum+daysCount+(lt.ddr?.length||0);
  },0);
  if(!lines.length || !total) throw new Error('empty');
  return {raw,t,sourceVersion:Number(raw.version||0)||0};
}
async function updateDdFromServer(){
  const btn=$('updateDdFromServer'), old=btn.textContent;
  btn.disabled=true; btn.textContent='מוריד...';
  try{
    const {t,sourceVersion}=await fetchDdServerPayload();
    t.updatedAt=new Date().toISOString();
    t.sourceVersion=sourceVersion;

    // Preserve previous DD table (1 rotating archive slot) when version or period changes.
    let archivedPrev=false;
    try{
      const existingRaw=localStorage.getItem(KEY_DD_TABLES);
      if(existingRaw){
        const oldTable=normalizeDdTables(JSON.parse(existingRaw));
        const oldVer=Number(oldTable.sourceVersion||localStorage.getItem(KEY_DD_SERVER_VERSION)||0)||0;
        const oldPeriod=ddTablesPeriodRange(oldTable,null);
        const newPeriod=ddTablesPeriodRange(t,null);
        const differs=(sourceVersion>0 && oldVer>0 && sourceVersion!==oldVer)
          || (oldPeriod?.start!==newPeriod?.start || oldPeriod?.end!==newPeriod?.end);
        if(ddTablesHasDuties(oldTable) && differs){
          oldTable.sourceVersion=oldVer;
          archivedPrev=savePrevDdTables(oldTable);
        }
      }
    }catch(_){}

    _ddTablesCache=t;
    localStorage.setItem(KEY_DD_TABLES,JSON.stringify(t));
    if(sourceVersion>0) localStorage.setItem(KEY_DD_SERVER_VERSION,String(sourceVersion));
    populateLineSelects();
    refreshDdStatus();
    refreshDdPresetOptions();
    if(typeof refreshShiftValueDdOptions==='function') refreshShiftValueDdOptions();
    closeDdUpdatePrompt();

    const rows=availableLines(t).map(x=>ddLineSummaryText(x.label,t.lines[x.key]));
    const newRange=ddTablesPeriodRange(t,null);
    const periodLine=newRange?`\nתוקף: ${newRange.label}`:'';
    const prevNote=archivedPrev?'\nהגרסה הקודמת נשמרה אוטומטית עבור תאריכים קודמים.':'';

    // Check all months covered by the new table's period (e.g. Nov & Dec for 01.11–31.12), newest first.
    const candidateMonths=[];
    if(newRange){
      let cursor=newRange.start.slice(0,7);
      const endYm=newRange.end.slice(0,7);
      let guard=0;
      while(cursor && cursor<=endYm && guard<12){
        candidateMonths.push(cursor);
        cursor=addMonthsToYm(cursor,1);
        guard++;
      }
      candidateMonths.reverse();
    }
    const todayYm=localDateIso().slice(0,7);
    if(!candidateMonths.includes(todayYm)) candidateMonths.push(todayYm);

    let syncOfferYm='', changedCount=0;
    for(const ym of candidateMonths){
      const analysis=analyzeMonthlyDdSync(ym, false);
      const cnt=analysis.items.filter(x=>x.status==='changed').length;
      if(cnt>0){ syncOfferYm=ym; changedCount=cnt; break; }
    }

    if(changedCount>0 && syncOfferYm){
      const openNow=confirm(`טבלאות ה-DD נשמרו במכשיר מהשרת.${sourceVersion?`\nגרסה: ${sourceVersion}`:''}${periodLine}${prevNote}\n\n${rows.join('\n')}\n\nנמצאו ${changedCount} משמרות בחודש ${monthLabelHe(syncOfferYm)} שניתן לסנכרן ל-DD החדש. לפתוח עכשיו את חלון הסנכרון?`);
      if(openNow) openDdSyncModal(syncOfferYm);
    }else{
      alert(`טבלאות ה-DD נשמרו במכשיר מהשרת.${sourceVersion?`\nגרסה: ${sourceVersion}`:''}${periodLine}${prevNote}\n\n${rows.join('\n')}\n\nמשמרות קיימות לא השתנו.`);
    }
    return true;
  }catch(e){
    alert('לא ניתן למשוך את טבלאות ה-DD מהשרת כרגע. העותק המקומי הקיים נשאר ללא שינוי.');
    return false;
  }finally{
    btn.disabled=false;
    btn.textContent=old;
  }
}
function downloadDdLocalCopy(){
  try{
    const t=getDdTables();
    const payload={
      version:Number(localStorage.getItem(KEY_DD_SERVER_VERSION)||t.sourceVersion||0)||0,
      exportedAt:new Date().toISOString(),
      defaultLine:t.defaultLine,
      lines:t.lines
    };
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;
    a.download=`salary-app-dd-copy-${localDateIso()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){
    alert('לא ניתן ליצור עותק JSON כרגע.');
  }
}

let pendingDdServerVersion=0;

function openDdUpdatePrompt(version){
  pendingDdServerVersion=Number(version||0)||0;
  $('ddUpdateMessage').textContent=pendingDdServerVersion
    ? `קיימת רשימת DD חדשה בשרת (גרסה ${pendingDdServerVersion}). האם לעדכן את הרשימה המקומית?`
    : 'קיימת רשימת DD חדשה בשרת. האם לעדכן את הרשימה המקומית?';
  $('ddUpdateModal').classList.remove('hidden');
  $('ddUpdateModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
}

function closeDdUpdatePrompt(){
  $('ddUpdateModal').classList.add('hidden');
  $('ddUpdateModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}

async function checkDdServerUpdate(){
  try{
    const raw=await fetchDdJsonRaw(`meta=${Date.now()}`);
    const remoteVersion=Number(raw.version||0)||0;
    if(!remoteVersion) return;

    const localTables=getDdTables();
    const localVersion=Number(
      localStorage.getItem(KEY_DD_SERVER_VERSION) || localTables.sourceVersion || 0
    ) || 0;

    if(remoteVersion>localVersion){
      openDdUpdatePrompt(remoteVersion);
    }
  }catch(e){}
}
function refreshDdStatus(){
  const el=$('ddStatus'); if(!el) return;
  const t=getDdTables();
  const prev=getPrevDdTables();
  let when='לא עודכן עדיין';
  if(t.updatedAt){ try{when=new Date(t.updatedAt).toLocaleString('he-IL');}catch(e){} }
  const listVersion=Number(localStorage.getItem(KEY_DD_SERVER_VERSION)||t.sourceVersion||0)||0;
  const curPeriod=ddTablesPeriodRange(t,null);
  const parts=availableLines(t).map(x=>ddLineSummaryText(x.label,t.lines[x.key]));
  let prevHtml='';
  if(prev){
    const prevP=ddTablesPeriodRange(prev,null);
    const prevVer=Number(prev.sourceVersion||0)||0;
    prevHtml=`<div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--line)">
      <strong>גרסה קודמת שמורה:</strong> ${prevVer?`גרסה ${prevVer}`:'עותק קודם'}${prevP?` · תוקף ${escapeHtml(prevP.label)}`:''}
      <button type="button" class="report-filter-clear" style="margin-inline-start:6px" onclick="clearPrevDdTables()">נקה</button>
    </div>`;
  }
  el.innerHTML=`${parts.map(x=>`<div>${escapeHtml(x)}</div>`).join('')}${listVersion?`<div>גרסה נוכחית: ${listVersion}${curPeriod?` · תוקף ${escapeHtml(curPeriod.label)}`:''}</div>`:(curPeriod?`<div>תוקף נוכחי: ${escapeHtml(curPeriod.label)}</div>`:'')}<div>עותק מקומי: ${escapeHtml(when)}</div>${prevHtml}`;
}

// 2.0.1 — One-Tap Monthly DD Sync Modal (with period validation & recorded-shift protection)
function shiftTripsPlanFingerprint(trips){
  return (Array.isArray(trips)?trips:[])
    .filter(t=>t && (t.source==='dd' || t.plannedStart))
    .map(t=>`${t.plannedStart||''}|${t.plannedEnd||''}|${t.startPoint||''}|${t.endPoint||''}|${t.plannedRb||''}`)
    .join(';;');
}
function analyzeMonthlyDdSync(ym, includeRecorded=false){
  const curTables=getDdTables();
  const opts={tablesOverride:curTables,sourceLabel:'current'};
  const monthShifts=shifts
    .filter(sh=>sh && !isLeaveShift(sh) && String(sh.date||'').startsWith(ym) && sh.ddType && sh.ddNumber!=='' && sh.ddNumber!==null && sh.ddNumber!==undefined)
    .slice()
    .sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')));

  const items=monthShifts.map(sh=>{
    const ln=shiftLine(sh);
    const ddCode=displayDdNumber(sh.ddType,sh.ddNumber);
    const tpl=resolveDdTemplate(sh.date,sh.ddType,sh.ddNumber,ln,opts);
    const duty=resolveDdSchedule(sh.date,sh.ddType,sh.ddNumber,ln,opts);
    const period=ddItemPeriod(tpl,duty,curTables,ln);
    const outOfPeriod=!!(period && (sh.date<period.start || sh.date>period.end));
    const recorded=shiftHasRecordedTripData(sh);

    if(!tpl){
      return {sh,ln,ddCode,status:'missing',outOfPeriod,period,recorded,diffText:'ה־DD לא קיים בטבלה הנוכחית'};
    }
    const newStart=operationalToClock(tpl.start);
    const newEnd=operationalToClock(tpl.end);
    const newIsSplit=ddLooksLikeSplit(tpl);
    const plan=snapshotDdPlan(sh.date,sh.ddType,sh.ddNumber,ln,opts);

    const curStart=sh.start||'';
    const curEnd=sh.dayType==='split'?(sh.splitEnd2||sh.end||''):(sh.end||'');
    const curIsSplit=sh.dayType==='split';
    const curFp=shiftTripsPlanFingerprint(normalizedTrips(sh));
    const newFp=shiftTripsPlanFingerprint(plan.trips);

    const timesChanged=(curStart!==newStart || curEnd!==newEnd || curIsSplit!==newIsSplit);
    const tripsChanged=(curFp!==newFp);
    const changed=timesChanged || tripsChanged;

    if(!changed){
      return {sh,ln,ddCode,status:'upToDate',outOfPeriod,period,recorded,tpl,plan,newStart,newEnd,newIsSplit,diffText:'כבר מעודכנת'};
    }
    if(recorded && !includeRecorded){
      return {sh,ln,ddCode,status:'protected',outOfPeriod,period,recorded,tpl,plan,newStart,newEnd,newIsSplit,diffText:`שעות: ${curStart}–${curEnd} ← ${newStart}–${newEnd} (מדולג כי תועדו נסיעות בפועל)`};
    }
    const diffParts=[];
    if(curStart!==newStart || curEnd!==newEnd) diffParts.push(`שעות ${curStart}–${curEnd} ← ${newStart}–${newEnd}`);
    if(curIsSplit!==newIsSplit) diffParts.push(newIsSplit?'הפך לפיצול':'הפך למשמרת רגילה');
    if(tripsChanged) diffParts.push(`סיבובים (${plan.trips.length})`);
    return {sh,ln,ddCode,status:'changed',outOfPeriod,period,recorded,tpl,plan,newStart,newEnd,newIsSplit,diffText:diffParts.join(' · ')};
  });

  const tablePeriod=ddTablesPeriodRange(curTables,null);
  const tableVersion=Number(localStorage.getItem(KEY_DD_SERVER_VERSION)||curTables.sourceVersion||0)||0;
  return {ym,items,tablePeriod,tableVersion};
}

function renderDdSyncPreview(){
  const ym=$('ddSyncMonth')?.value || localDateIso().slice(0,7);
  const includeRecorded=!!$('ddSyncIncludeRecorded')?.checked;
  const {items,tablePeriod,tableVersion}=analyzeMonthlyDdSync(ym,includeRecorded);
  const banner=$('ddSyncPeriodBanner');
  const summaryEl=$('ddSyncSummary');
  const listEl=$('ddSyncList');
  const applyBtn=$('applyDdSyncBtn');

  const changed=items.filter(x=>x.status==='changed');
  const protectedList=items.filter(x=>x.status==='protected');
  const missing=items.filter(x=>x.status==='missing');
  const upToDate=items.filter(x=>x.status==='upToDate');
  const outItems=items.filter(x=>x.outOfPeriod);

  if(banner){
    if(outItems.length && tablePeriod){
      banner.className='dd-sync-banner warn';
      banner.textContent=`⚠ התראת תוקף: טבלת ה־DD הזמינה${tableVersion?` (גרסה ${tableVersion})`:''} תקפה מ־${tablePeriod.startHe} עד ${tablePeriod.endHe}. ${outItems.length} משמרות בחודש זה הן מחוץ לטווח התוקף.`;
    }else if(tablePeriod){
      banner.className='dd-sync-banner info';
      banner.textContent=`✓ טבלת ה־DD הנוכחית${tableVersion?` (גרסה ${tableVersion})`:''} תקפה ל־${tablePeriod.label}.`;
    }else{
      banner.className='dd-sync-banner hidden';
      banner.textContent='';
    }
  }

  if(summaryEl){
    if(!items.length){
      summaryEl.textContent=`אין משמרות עם DD/DDR בחודש ${monthLabelHe(ym)}.`;
    }else{
      const parts=[
        `נמצאו ${items.length} משמרות עם DD`,
        `${changed.length} לעדכון`,
        upToDate.length?`${upToDate.length} כבר מעודכנות`:'',
        protectedList.length?`${protectedList.length} מוגנות (מתועדות)`:'',
        missing.length?`${missing.length} לא נמצאו`:''
      ].filter(Boolean);
      summaryEl.textContent=parts.join(' · ');
    }
  }

  if(listEl){
    if(!items.length){
      listEl.innerHTML='';
    }else{
      const tagMap={
        changed:['changed','יתעדכן'],
        upToDate:['ok','מעודכן'],
        protected:['protected','מוגן (מתועד)'],
        missing:['missing','לא קיים בטבלה']
      };
      listEl.innerHTML=items.map(it=>{
        const [cls,lbl]=tagMap[it.status]||['ok',''];
        const periodWarn=it.outOfPeriod && it.period
          ? `<span class="dd-sync-tag warn">מחוץ לתוקף (${escapeHtml(it.period.startHe)}–${escapeHtml(it.period.endHe)})</span>`
          : '';
        return `<div class="dd-sync-item">
          <div class="dd-sync-item-head">
            <strong>${escapeHtml(formatDateHe(it.sh.date))} · ${escapeHtml(it.ddCode)} (${escapeHtml(lineLabel(it.ln))})</strong>
            <div style="display:flex;gap:4px;flex-wrap:wrap">
              ${periodWarn}
              <span class="dd-sync-tag ${cls}">${lbl}</span>
            </div>
          </div>
          <div class="dd-sync-diff">${escapeHtml(it.diffText)}</div>
        </div>`;
      }).join('');
    }
  }

  if(applyBtn){
    applyBtn.disabled=changed.length===0;
    applyBtn.textContent=changed.length
      ? `עדכן ${changed.length} ${changed.length===1?'משמרת':'משמרות'}`
      : 'אין משמרות שדורשות עדכון';
  }
}

function openDdSyncModal(preferredYm=''){
  const modal=$('ddSyncModal');
  if(!modal) return;
  const ym=preferredYm || $('shiftMonthFilter')?.value || localDateIso().slice(0,7);
  if($('ddSyncMonth')) $('ddSyncMonth').value=ym;
  if($('ddSyncIncludeRecorded')) $('ddSyncIncludeRecorded').checked=false;
  renderDdSyncPreview();
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
}
function closeDdSyncModal(){
  const modal=$('ddSyncModal');
  if(!modal) return;
  modal.classList.add('hidden');
  modal.setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}
function applyMonthlyDdSync(){
  const ym=$('ddSyncMonth')?.value || localDateIso().slice(0,7);
  const includeRecorded=!!$('ddSyncIncludeRecorded')?.checked;
  const {items,tablePeriod}=analyzeMonthlyDdSync(ym,includeRecorded);
  const targets=items.filter(x=>x.status==='changed');
  if(!targets.length){ alert('אין משמרות לעדכון בחודש שנבחר.'); return; }

  const outTargets=targets.filter(x=>x.outOfPeriod);
  if(outTargets.length){
    const p=outTargets[0].period || tablePeriod;
    const sample=outTargets[0].sh;
    const beforeAfter=p && sample.date<p.start ? 'לפני תאריך ההתחלה' : 'אחרי תאריך הסיום';
    const msg=`⚠️ התראת תאריך תוקף DD\n\nה־DD הזמין בשרת תקף מתאריך ${p?p.startHe:'—'} עד ${p?p.endHe:'—'}, אך ${outTargets.length} ${outTargets.length===1?'משמרת היא':'משמרות הן'} ${beforeAfter} (למשל ${formatDateHe(sample.date)}).\n\nהאם אתה בטוח שברצונך לעדכן בכל זאת?`;
    if(!confirm(msg)) return;
  }

  const recordedTargets=targets.filter(x=>x.recorded);
  if(recordedTargets.length){
    if(!confirm(`⚠️ שים לב: ${recordedTargets.length} משמרות כוללות כבר נסיעות מתועדות בפועל (RB / רכבת / שעות). העדכון יחליף את רשימת הסיבובים שלהן (דוחות ואישורים יישמרו).\n\nלהמשיך?`)) return;
  }

  const changedIds=[];
  targets.forEach(it=>{
    const sh=it.sh;
    sh.start=it.newStart;
    sh.end=it.newEnd;
    if(it.newIsSplit){
      sh.dayType='split';
      sh.splitEnd1='';
      sh.splitStart2='';
      sh.splitEnd2='';
      sh.splitDidNotReturn=false;
    }else if(sh.dayType==='split'){
      sh.dayType='auto';
      sh.splitEnd1='';
      sh.splitStart2='';
      sh.splitEnd2='';
      sh.splitDidNotReturn=false;
    }
    sh.trips=it.plan.trips;
    sh.plannedEvents=it.plan.plannedEvents;
    sh.ddPlanSnapshot=it.plan.ddPlanSnapshot;
    if(Array.isArray(sh.reports) && sh.reports.length){
      sh.reports=reportsWithoutOldTripLinks(sh.reports);
    }
    sh.icsSeq=Number(sh.icsSeq||0)+1;
    changedIds.push(sh.id);
  });

  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  changedIds.forEach(shiftId=>{
    window.dispatchEvent(new CustomEvent('salary-shift-changed',{
      detail:{action:'upsert',shiftId}
    }));
  });
  closeDdSyncModal();
  renderShifts();
  renderSummary();
  renderTodayDashboard();
  if(typeof renderPayslipComparison==='function') renderPayslipComparison();
  alert(`עודכנו בהצלחה ${changedIds.length} ${changedIds.length===1?'משמרת':'משמרות'} בחודש ${monthLabelHe(ym)}.`);
}
function openDdEditor(){
  populateLineSelects();
  renderDdEditor();
  $('ddEditorModal').classList.remove('hidden');
  $('ddEditorModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
}
function closeDdEditor(){
  $('ddEditorModal').classList.add('hidden');
  $('ddEditorModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}
function ddEditorTargetList(lt,tableKey){
  if(tableKey==='ddr') return lt.ddr||(lt.ddr=[]);
  lt.days=lt.days||{};
  if(tableKey==='thursday') return lt.days['4']||(lt.days['4']=[]);
  return lt.days['0']||(lt.days['0']=[]);
}
function setDdEditorTargetList(lt,tableKey,list){
  if(tableKey==='ddr'){ lt.ddr=list; return; }
  lt.days=lt.days||{};
  if(tableKey==='thursday'){ lt.days['4']=list; return; }
  lt.days['0']=list;
}
function renderDdEditor(){
  const all=getDdTables(), line=$('ddEditLine')?.value||'red', t=getLineDdTables(line,all);
  const weekList=ddEditorTargetList(t,'week');
  const thursdayList=ddEditorTargetList(t,'thursday');
  const ddrList=ddEditorTargetList(t,'ddr');
  const block=(title,key,list,emptyText='אין נתונים.')=>`<div class="card"><h3 style="margin-top:0">${title}</h3>${
    list.length?list.map(x=>`<div class="payroll-row"><span><strong>${escapeHtml(ddKey(x.type,x.number))}</strong> <span class="muted">${escapeHtml(x.start)}–${escapeHtml(x.end)}</span></span><button type="button" class="secondary dd-delete" data-table="${key}" data-key="${escapeHtml(ddKey(x.type,x.number))}" style="width:auto">מחק</button></div>`).join(''):`<div class="muted">${emptyText}</div>`
  }</div>`;
  $('ddEditorList').innerHTML=
    block('כל השבוע (ברירת מחדל — יום 0)','week',weekList)+
    block('יום חמישי (חריג ליום 4 בלבד)','thursday',thursdayList,'ריק — משתמש אוטומטית בברירת המחדל (יום 0).')+
    block('DDR','ddr',ddrList);
  document.querySelectorAll('.dd-delete').forEach(btn=>{
    btn.onclick=()=>{
      const d=getDdTables(), line=$('ddEditLine')?.value||'red';
      const lt=getLineDdTables(line,d);
      const next=ddEditorTargetList(lt,btn.dataset.table).filter(x=>ddKey(x.type,x.number)!==btn.dataset.key);
      setDdEditorTargetList(lt,btn.dataset.table,next);
      d.lines=d.lines||{}; d.lines[line]=lt;
      d.updatedAt=new Date().toISOString();
      saveDdTables(d); renderDdEditor();
    };
  });
}
function saveLocalDdEntry(){
  const table=$('ddEditTable').value;
  const type=table==='ddr'?'DDR':'DD';
  const number=$('ddEditNumber').value.trim();
  const start=normalizeOperationalTime($('ddEditStart').value);
  const end=normalizeOperationalTime($('ddEditEnd').value);
  if(!number || !isOperationalTime(start) || !isOperationalTime(end)){
    alert('יש למלא מספר ושעות בפורמט HH:MM. אפשר גם שעות אחרי חצות כמו 25:54.');
    return;
  }
  const t=getDdTables(), line=$('ddEditLine')?.value||'red', lt=getLineDdTables(line,t), key=ddKey(type,number), item={type,number,start,end};
  const list=ddEditorTargetList(lt,table).slice();
  const i=list.findIndex(x=>ddKey(x.type,x.number)===key);
  if(i>=0) list[i]=item; else list.push(item);
  setDdEditorTargetList(lt,table,list);
  t.lines=t.lines||{}; t.lines[line]=lt;
  t.updatedAt=new Date().toISOString();
  saveDdTables(t);
  $('ddEditNumber').value=''; $('ddEditStart').value=''; $('ddEditEnd').value='';
  renderDdEditor();
}

function monthDateStrings(month){
  if(!/^\d{4}-\d{2}$/.test(month||'')) return [];
  const [year,monthNum]=month.split('-').map(Number);
  const days=new Date(year,monthNum,0).getDate();
  const result=[];
  for(let day=1;day<=days;day++){
    result.push(`${year}-${String(monthNum).padStart(2,'0')}-${String(day).padStart(2,'0')}`);
  }
  return result;
}

function monthlyExistingCount(date){
  return shifts.filter(sh=>sh.date===date).length;
}

function bulkDdOptionsHtml(date, line){
  const items=allDdForDate(date,line);
  return `<option value="">ללא משמרת</option>`+items.map(item=>{
    const key=ddKey(item.type,item.number);
    return `<option value="${escapeHtml(key)}">${escapeHtml(key)} · ${escapeHtml(item.start)}–${escapeHtml(item.end)}</option>`;
  }).join('');
}

function applyMonthlyDefaultLineToEmptyRows(){
  const defLine=$('monthlyEntryLine')?.value || defaultLineKey();
  document.querySelectorAll('#monthlyEntryList .bulk-row').forEach(row=>{
    const ddSel=row.querySelector('.bulk-dd-select');
    const lineSel=row.querySelector('.bulk-line-select');
    if(!ddSel || !lineSel) return;
    if(ddSel.value) return; // preserve days where the user already selected a DD
    lineSel.value=defLine;
    ddSel.innerHTML=bulkDdOptionsHtml(row.dataset.bulkDate,defLine);
    ddSel.value='';
  });
}

function renderMonthlyEntry(){
  const month=$('monthlyEntryMonth').value;
  const dates=monthDateStrings(month);
  const list=$('monthlyEntryList');

  if(!dates.length){
    list.innerHTML='<div class="muted">יש לבחור חודש.</div>';
    return;
  }

  const lines=availableLines();
  const defLine=$('monthlyEntryLine')?.value || defaultLineKey();
  const lineOptsHtml=lines.map(x=>`<option value="${escapeHtml(x.key)}">${escapeHtml(x.label)}</option>`).join('');

  list.innerHTML=dates.map(date=>{
    const [,m,d]=date.split('-');
    const existing=monthlyExistingCount(date);
    const existingText=existing
      ? `<span class="bulk-existing">${existing===1?'קיימת':'×'+existing}</span>`
      : '';
    const shortDay=dayNameHe(date).replace(/^יום\s+/,'');

    return `
      <div class="bulk-row bulk-dd-row" data-bulk-date="${date}">
        <div class="bulk-date">
          ${d}/${m}
          <small>${escapeHtml(shortDay)}</small>
          ${existingText}
        </div>
        <select class="bulk-line-select" aria-label="בחירת קו ${date}">
          ${lineOptsHtml}
        </select>
        <select class="bulk-dd-select" aria-label="בחירת DD / DDR ${date}">
          ${bulkDdOptionsHtml(date,defLine)}
        </select>
      </div>`;
  }).join('');

  list.querySelectorAll('.bulk-row').forEach(row=>{
    const lineSel=row.querySelector('.bulk-line-select');
    const ddSel=row.querySelector('.bulk-dd-select');
    if(!lineSel || !ddSel) return;
    lineSel.value=lines.some(x=>x.key===defLine)?defLine:(lines[0]?.key||'red');
    lineSel.addEventListener('change',()=>{
      const chosenLine=lineSel.value || defaultLineKey();
      ddSel.innerHTML=bulkDdOptionsHtml(row.dataset.bulkDate,chosenLine);
      ddSel.value='';
    });
  });
}

function openMonthlyEntry(){
  setTimeout(refreshDateInputDisplays,0);
  populateLineSelects({monthlyEntryLine:'red'});
  const selectedMonth=$('shiftMonthFilter').value || currentMonth;
  $('monthlyEntryMonth').value=selectedMonth;
  renderMonthlyEntry();
  $('monthlyEntryModal').classList.remove('hidden');
  $('monthlyEntryModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
}

function closeMonthlyEntry(){
  $('monthlyEntryModal').classList.add('hidden');
  $('monthlyEntryModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}

function saveMonthlyEntry(){
  const rows=[...document.querySelectorAll('#monthlyEntryList .bulk-row')];
  const candidates=[];
  const invalid=[];

  rows.forEach(row=>{
    const date=row.dataset.bulkDate;
    const key=row.querySelector('.bulk-dd-select')?.value || '';
    if(!key) return;

    const m=/^(DDR|DD)(.+)$/i.exec(key);
    if(!m){
      invalid.push(formatDateHe(date));
      return;
    }

    const type=m[1].toUpperCase();
    const number=m[2];
    const line=row.querySelector('.bulk-line-select')?.value || $('monthlyEntryLine')?.value || defaultLineKey();
    const tpl=resolveDdTemplate(date,type,number,line);

    if(!tpl){
      invalid.push(formatDateHe(date));
      return;
    }

    const plan=snapshotDdPlan(date,type,number,line);
    candidates.push({
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      date,
      start:operationalToClock(tpl.start),
      end:operationalToClock(tpl.end),
      breakMin:'0',
      notes:'',
      dayType:ddLooksLikeSplit(tpl)?'split':'auto',
      bonus:'0',
      extraLoopType:'none',
      nightLineType:'none',
      ddType:type,
      ddNumber:number,
      line,
      trips:plan.trips,
      plannedEvents:plan.plannedEvents,
      ddPlanSnapshot:plan.ddPlanSnapshot
    });
  });

  if(invalid.length){
    alert(`לא ניתן למצוא את הסידור המקומי בימים הבאים:\n${invalid.join(', ')}`);
    return;
  }

  if(!candidates.length){
    alert('לא נבחר DD/DDR באף יום.');
    return;
  }

  let added=0, skipped=0;
  candidates.forEach(data=>{
    // אותה משמרת בסיסית לא תתווסף פעמיים.
    const exists=shifts.some(sh=>
      sh.date===data.date &&
      shiftLine(sh)===data.line &&
      sh.ddType===data.ddType &&
      String(sh.ddNumber||'')===String(data.ddNumber||'') &&
      sh.start===data.start &&
      sh.end===data.end
    );
    if(exists){
      skipped++;
      return;
    }
    shifts.push(data);
    added++;
  });

  shifts=dedupeShifts(shifts);
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  if(added>0){
    window.dispatchEvent(new CustomEvent('salary-notification-settings-changed'));
  }

  const month=$('monthlyEntryMonth').value;
  if(month) setActiveAppMonth(month,{render:false});
  $('shiftSpecialFilter').value='all';
  renderShifts();
  renderSummary();
  renderTodayDashboard();
  if(typeof renderPayslipComparison==='function') renderPayslipComparison();
  closeMonthlyEntry();

  const parts=[`נוספו ${added} משמרות.`];
  if(skipped) parts.push(`${skipped} משמרות שכבר היו קיימות דולגו.`);
  parts.push('אפשר לפתוח כל משמרת ולשנות שעות או להוסיף סיבוב, קו לילה, הערות ותוספות.');
  alert(parts.join('\n'));
}

function openShiftModal(editing=false){
  setTimeout(refreshDateInputDisplays,0);
  populateLineSelects({shiftLine:$('shiftLine')?.value||defaultLineKey()});
  setTimeout(refreshDdPresetOptions,0);
  $('shiftModal').classList.remove('hidden');
  $('shiftModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  $('shiftModalTitle').textContent=editing?'עריכת משמרת':'הוספת משמרת';
  setTimeout(updateShiftValidationBanner,0);
}

function closeShiftModal(){
  $('shiftModal').classList.add('hidden');
  $('shiftModal').setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}



$('confirmDdUpdate').onclick=updateDdFromServer;
$('laterDdUpdate').onclick=closeDdUpdatePrompt;
$('closeDdUpdate').onclick=closeDdUpdatePrompt;
$('ddUpdateBackdrop').onclick=closeDdUpdatePrompt;
$('updateDdFromServer').onclick=updateDdFromServer;
$('downloadDdCopy')?.addEventListener('click',downloadDdLocalCopy);
$('previewDdHeaderBtn')?.addEventListener('click',openDdPreview);
$('closeDdPreview')?.addEventListener('click',closeDdPreview);
$('ddPreviewBackdrop')?.addEventListener('click',closeDdPreview);
$('ddPreviewLine')?.addEventListener('change',refreshDdPreviewOptions);
$('ddPreviewDay')?.addEventListener('change',refreshDdPreviewOptions);
$('ddPreviewSelect')?.addEventListener('change',renderDdPreview);
document.querySelectorAll('[data-dd-preview-src]').forEach(btn=>{
  btn.addEventListener('click',()=>{
    ddPreviewSource=btn.dataset.ddPreviewSrc==='prev'?'prev':'current';
    const t=ddPreviewTables();
    const lineEl=$('ddPreviewLine');
    if(lineEl){
      const curLine=lineEl.value;
      const lines=availableLines(t);
      lineEl.innerHTML=lines.map(x=>`<option value="${escapeHtml(x.key)}">${escapeHtml(x.label)}</option>`).join('');
      lineEl.value=lines.some(x=>x.key===curLine)?curLine:defaultLineKey(t);
    }
    refreshDdPreviewOptions();
  });
});
$('openDdSyncBtn')?.addEventListener('click',()=>openDdSyncModal($('shiftMonthFilter')?.value||''));
$('openDdSyncFromSettings')?.addEventListener('click',()=>openDdSyncModal($('shiftMonthFilter')?.value||''));
$('closeDdSync')?.addEventListener('click',closeDdSyncModal);
$('ddSyncBackdrop')?.addEventListener('click',closeDdSyncModal);
$('ddSyncMonth')?.addEventListener('change',renderDdSyncPreview);
$('ddSyncIncludeRecorded')?.addEventListener('change',renderDdSyncPreview);
$('applyDdSyncBtn')?.addEventListener('click',applyMonthlyDdSync);
$('exportDdPreviewPdfBtn')?.addEventListener('click',exportDdPreviewPdf);
$('editLocalDd').onclick=openDdEditor;
$('closeDdEditor').onclick=closeDdEditor;
$('ddEditorBackdrop').onclick=closeDdEditor;
$('saveDdLocal').onclick=saveLocalDdEntry;
$('ddEditLine')?.addEventListener('change',renderDdEditor);
$('monthlyEntryLine')?.addEventListener('change',applyMonthlyDefaultLineToEmptyRows);
$('ddEditTable').addEventListener('change',()=>{$('ddEditType').value=$('ddEditTable').value==='ddr'?'DDR':'DD'; $('ddEditType').disabled=true;});
$('ddEditType').disabled=true;
$('ddPreset').addEventListener('change',e=>{ applyDdPreset(e.target.value); updateShiftValidationBanner(); });
$('date').addEventListener('change',()=>{ refreshDdPresetOptions(); updateShiftValidationBanner(); });
['date','start','end','dayType','splitStart2','splitEnd2','splitDidNotReturn'].forEach(id=>{
  $(id)?.addEventListener('input',updateShiftValidationBanner);
  $(id)?.addEventListener('change',updateShiftValidationBanner);
});
populateLineSelects();
refreshDdStatus();
refreshDdPresetOptions();

function selectedShiftsChrono(){
  return shifts
    .filter(sh=>selectedShiftIds.has(sh.id))
    .slice()
    .sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')) || String(a.start||'').localeCompare(String(b.start||'')));
}

function finishBulkShiftMutation(changedIds=[]){
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  changedIds.forEach(shiftId=>{
    window.dispatchEvent(new CustomEvent('salary-shift-changed',{detail:{action:'update',shiftId}}));
  });
  selectedShiftIds.clear();
  closeBulkEditModal();
  renderShifts();
  renderSummary();
  renderTodayDashboard();
  if(typeof renderPayslipComparison==='function') renderPayslipComparison();
}

function bulkEditDdOptionsHtml(date, line, currentKey=''){
  const items=allDdForDate(date,line);
  const seen=new Set();
  let html=`<option value="">ללא DD (ידני)</option>`;
  items.forEach(item=>{
    const key=ddKey(item.type,item.number);
    seen.add(key);
    html+=`<option value="${escapeHtml(key)}">${escapeHtml(key)} · ${escapeHtml(item.start)}–${escapeHtml(item.end)}</option>`;
  });
  if(currentKey && !seen.has(currentKey)){
    html+=`<option value="${escapeHtml(currentKey)}">${escapeHtml(currentKey)} (נוכחי)</option>`;
  }
  return html;
}

function setBulkEditTab(tabName){
  const activeTab=tabName==='applyAll'?'applyAll':'perShift';
  document.querySelectorAll('[data-bulk-tab]').forEach(btn=>{
    const isAct=btn.dataset.bulkTab===activeTab;
    btn.classList.toggle('active',isAct);
    btn.setAttribute('aria-selected',isAct?'true':'false');
  });
  $('bulkEditPanePerShift')?.classList.toggle('hidden',activeTab!=='perShift');
  $('bulkEditPaneApplyAll')?.classList.toggle('hidden',activeTab!=='applyAll');
}

function renderBulkEditPerShift(){
  const list=$('bulkEditList');
  if(!list) return;
  const items=selectedShiftsChrono();
  const lines=availableLines();
  const lineOptsHtml=lines.map(x=>`<option value="${escapeHtml(x.key)}">${escapeHtml(x.label)}</option>`).join('');

  list.innerHTML=items.map((sh,idx)=>{
    const isLeave=isLeaveShift(sh);
    const curLine=shiftLine(sh);
    const curDd=(!isLeave && sh.ddType && sh.ddNumber!=='')?ddKey(sh.ddType,sh.ddNumber):'';
    const tag=isLeave
      ? `${leaveTypeLabel(sh.dayType)} · ${Number(sh.leavePayPct??(sh.dayType==='vacation'?100:0))}%`
      : (curDd ? `${curDd} · ${lineLabel(curLine)}` : `משמרת ${idx+1}`);

    if(isLeave){
      const pct=sh.leavePayPct!==undefined && sh.leavePayPct!==null && sh.leavePayPct!=='' ? Number(sh.leavePayPct) : (sh.dayType==='vacation'?100:0);
      return `<div class="bulk-edit-card" data-be-id="${escapeHtml(sh.id)}" data-be-leave="1">
        <div class="bulk-edit-card-head">
          <span class="bulk-edit-card-tag">${escapeHtml(tag)}</span>
          <span class="small muted">${escapeHtml(dayNameHe(sh.date))}</span>
        </div>
        <div class="bulk-edit-row-2">
          <div class="bulk-edit-field">
            <label>תאריך</label>
            <input type="date" class="be-date" value="${escapeHtml(sh.date||'')}">
          </div>
          <div class="bulk-edit-field">
            <label>סוג יום</label>
            <select class="be-leave-type">
              <option value="sick" ${sh.dayType==='sick'?'selected':''}>יום מחלה</option>
              <option value="vacation" ${sh.dayType==='vacation'?'selected':''}>יום חופש</option>
            </select>
          </div>
        </div>
        <div class="bulk-edit-field">
          <label>אחוז תשלום %</label>
          <input type="number" class="be-leave-pct" min="0" max="200" step="1" value="${escapeHtml(String(pct))}">
        </div>
      </div>`;
    }

    return `<div class="bulk-edit-card" data-be-id="${escapeHtml(sh.id)}" data-be-orig-dd="${escapeHtml(curDd)}" data-be-orig-line="${escapeHtml(curLine)}" data-be-orig-date="${escapeHtml(sh.date||'')}">
      <div class="bulk-edit-card-head">
        <span class="bulk-edit-card-tag">${escapeHtml(tag)}</span>
        <span class="small muted be-dow">${escapeHtml(dayNameHe(sh.date))}</span>
      </div>
      <div class="bulk-edit-field">
        <label>תאריך</label>
        <input type="date" class="be-date" value="${escapeHtml(sh.date||'')}">
      </div>
      <div class="bulk-edit-row-line-dd">
        <div class="bulk-edit-field">
          <label>קו</label>
          <select class="be-line">${lineOptsHtml}</select>
        </div>
        <div class="bulk-edit-field">
          <label>DD / DDR</label>
          <select class="be-dd">${bulkEditDdOptionsHtml(sh.date,curLine,curDd)}</select>
        </div>
      </div>
      <div class="bulk-edit-row-2">
        <div class="bulk-edit-field">
          <label>התחלה</label>
          <input type="time" class="be-start" value="${escapeHtml(sh.start||'')}">
        </div>
        <div class="bulk-edit-field">
          <label>סיום</label>
          <input type="time" class="be-end" value="${escapeHtml(sh.end||'')}">
        </div>
      </div>
    </div>`;
  }).join('');

  list.querySelectorAll('.bulk-edit-card').forEach(card=>{
    if(card.dataset.beLeave==='1') return;
    const lineSel=card.querySelector('.be-line');
    const ddSel=card.querySelector('.be-dd');
    const dateInp=card.querySelector('.be-date');
    const startInp=card.querySelector('.be-start');
    const endInp=card.querySelector('.be-end');
    const dowEl=card.querySelector('.be-dow');
    const origLine=card.dataset.beOrigLine||defaultLineKey();
    const origDd=card.dataset.beOrigDd||'';
    if(lineSel) lineSel.value=lines.some(x=>x.key===origLine)?origLine:(lines[0]?.key||'red');
    if(ddSel) ddSel.value=origDd;

    const refreshDdList=()=>{
      const dt=dateInp?.value||card.dataset.beOrigDate||'';
      const ln=lineSel?.value||defaultLineKey();
      const prev=ddSel?.value||'';
      if(dowEl && dt) dowEl.textContent=dayNameHe(dt);
      if(ddSel){
        ddSel.innerHTML=bulkEditDdOptionsHtml(dt,ln,'');
        ddSel.value=[...ddSel.options].some(o=>o.value===prev)?prev:'';
      }
    };
    dateInp?.addEventListener('change',refreshDdList);
    lineSel?.addEventListener('change',refreshDdList);
    ddSel?.addEventListener('change',()=>{
      const key=ddSel.value||'';
      if(!key) return;
      const m=/^(DDR|DD)(.+)$/i.exec(key);
      if(!m) return;
      const dt=dateInp?.value||card.dataset.beOrigDate||'';
      const ln=lineSel?.value||defaultLineKey();
      const tpl=resolveDdTemplate(dt,m[1].toUpperCase(),m[2],ln);
      if(tpl){
        if(startInp) startInp.value=operationalToClock(tpl.start);
        if(endInp) endInp.value=operationalToClock(tpl.end);
      }
    });
  });
  setTimeout(enhanceDateInputs,0);
}

function daysBetweenIso(fromIso, toIso){
  const m1=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromIso||''));
  const m2=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(toIso||''));
  if(!m1 || !m2) return null;
  const t1=Date.UTC(Number(m1[1]),Number(m1[2])-1,Number(m1[3]));
  const t2=Date.UTC(Number(m2[1]),Number(m2[2])-1,Number(m2[3]));
  return Math.round((t2-t1)/86400000);
}

function syncBulkDuplicateStartDateFromPreset(){
  const items=selectedShiftsChrono();
  const mode=$('bulkDuplicateDays')?.value||'7';
  const startInp=$('bulkDuplicateStartDate');
  if(!items.length || !startInp || mode==='custom') return;
  const delta=Number(mode);
  if(Number.isFinite(delta)){
    startInp.value=addDaysIso(items[0].date,delta)||'';
    refreshDateInputDisplays();
  }
}

function openBulkEditModal(){
  const items=selectedShiftsChrono();
  if(!items.length) return;
  const n=items.length;
  if($('bulkEditTitle')) $('bulkEditTitle').textContent=`עריכת ${n} ${n===1?'משמרת מסומנת':'משמרות מסומנות'}`;
  if($('bulkApplyExtrasBtn')) $('bulkApplyExtrasBtn').textContent=`החל על ${n} ${n===1?'משמרת':'משמרות'}`;
  if($('bulkDuplicateBtn')) $('bulkDuplicateBtn').textContent=`שכפל ${n} ${n===1?'משמרת':'משמרות'}`;
  if($('bulkAllExtraLoop')) $('bulkAllExtraLoop').value='__keep__';
  if($('bulkAllNightLine')) $('bulkAllNightLine').value='__keep__';
  if($('bulkAllBonus')) $('bulkAllBonus').value='';
  if($('bulkAllNote')) $('bulkAllNote').value='';
  if($('bulkAllReplaceNote')) $('bulkAllReplaceNote').checked=false;
  if($('bulkDuplicateDays')) $('bulkDuplicateDays').value='7';
  if($('bulkDuplicateStartDate')) $('bulkDuplicateStartDate').value=addDaysIso(items[0].date,7)||'';
  renderBulkEditPerShift();
  setBulkEditTab('perShift');
  $('bulkEditModal').classList.remove('hidden');
  $('bulkEditModal').setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  setTimeout(refreshDateInputDisplays,0);
}

function closeBulkEditModal(){
  $('bulkEditModal')?.classList.add('hidden');
  $('bulkEditModal')?.setAttribute('aria-hidden','true');
  document.body.classList.remove('modal-open');
}

function saveBulkEditPerShift(){
  const cards=[...document.querySelectorAll('#bulkEditList .bulk-edit-card')];
  if(!cards.length) return;
  const updates=[];
  for(const card of cards){
    const id=card.dataset.beId;
    const sh=shifts.find(x=>x.id===id);
    if(!sh) continue;
    const date=card.querySelector('.be-date')?.value||'';
    if(!date){ alert('יש למלא תאריך בכל המשמרות.'); return; }
    if(card.dataset.beLeave==='1'){
      const dayType=card.querySelector('.be-leave-type')?.value==='vacation'?'vacation':'sick';
      const rawPct=Number(card.querySelector('.be-leave-pct')?.value);
      const leavePayPct=Number.isFinite(rawPct)?Math.max(0,Math.min(200,rawPct)):(dayType==='vacation'?100:0);
      updates.push({sh,patch:{date,dayType,leavePayPct}});
      continue;
    }
    const line=card.querySelector('.be-line')?.value||defaultLineKey();
    const ddKeyVal=card.querySelector('.be-dd')?.value||'';
    const start=card.querySelector('.be-start')?.value||'';
    const end=card.querySelector('.be-end')?.value||'';
    if(!start || !end){ alert(`יש להזין שעות התחלה וסיום עבור ${formatDateHe(date)}.`); return; }

    let ddType='', ddNumber='';
    if(ddKeyVal){
      const m=/^(DDR|DD)(.+)$/i.exec(ddKeyVal);
      if(m){ ddType=m[1].toUpperCase(); ddNumber=m[2]; }
    }
    const ddChanged=(ddKeyVal!==(card.dataset.beOrigDd||'')) || (line!==(card.dataset.beOrigLine||'')) || (date!==(card.dataset.beOrigDate||''));
    const patch={date,line,start,end,ddType,ddNumber};
    if(ddChanged && ddType && ddNumber!==''){
      const tpl=resolveDdTemplate(date,ddType,ddNumber,line);
      const plan=snapshotDdPlan(date,ddType,ddNumber,line);
      if(tpl && ddLooksLikeSplit(tpl)) patch.dayType='split';
      else if(sh.dayType==='split' && tpl && !ddLooksLikeSplit(tpl)) patch.dayType='auto';
      patch.trips=plan.trips;
      patch.plannedEvents=plan.plannedEvents;
      patch.ddPlanSnapshot=plan.ddPlanSnapshot;
    }
    updates.push({sh,patch});
  }
  const changedIds=[];
  updates.forEach(({sh,patch})=>{
    Object.assign(sh,patch,{icsSeq:Number(sh.icsSeq||0)+1});
    changedIds.push(sh.id);
  });
  finishBulkShiftMutation(changedIds);
}

function applyBulkExtrasToSelected(){
  const items=selectedShiftsChrono();
  if(!items.length) return;
  const extraLoop=$('bulkAllExtraLoop')?.value||'__keep__';
  const nightLine=$('bulkAllNightLine')?.value||'__keep__';
  const bonusInput=$('bulkAllBonus');
  const bonusRaw=String(bonusInput?.value??'').trim().replace(',','.');
  const noteRaw=($('bulkAllNote')?.value??'').trim();
  const replaceNote=!!$('bulkAllReplaceNote')?.checked;

  if(extraLoop==='__keep__' && nightLine==='__keep__' && bonusRaw==='' && noteRaw===''){
    alert('בחר לפחות שדה אחד להחלה על המשמרות המסומנות.');
    return;
  }
  let parsedBonus=null;
  if(bonusRaw!==''){
    if(!/^\d+(\.\d+)?$/.test(bonusRaw) || !Number.isFinite(Number(bonusRaw)) || Number(bonusRaw)<0){
      alert('יש להזין סכום מספרי תקין (0 ומעלה) בשדה „תוספת ידנית ₪“.');
      bonusInput?.focus();
      return;
    }
    parsedBonus=String(Number(bonusRaw));
  }
  const changedIds=[];
  items.forEach(sh=>{
    const leave=isLeaveShift(sh);
    if(!leave && extraLoop!=='__keep__') sh.extraLoopType=extraLoop;
    if(!leave && nightLine!=='__keep__') sh.nightLineType=nightLine;
    if(parsedBonus!==null) sh.bonus=parsedBonus;
    if(noteRaw!==''){
      sh.notes=replaceNote || !String(sh.notes||'').trim()
        ? noteRaw
        : `${String(sh.notes).trim()} · ${noteRaw}`;
    }
    changedIds.push(sh.id);
  });
  finishBulkShiftMutation(changedIds);
}

function convertSelectedToLeave(leaveType){
  const items=selectedShiftsChrono();
  if(!items.length) return;
  const label=leaveType==='vacation'?'יום חופש (100%)':'יום מחלה (0% / 50% / 50% / 100%)';
  if(!confirm(`להפוך ${items.length} ${items.length===1?'משמרת מסומנת':'משמרות מסומנות'} ל־${label}?`)) return;

  const selectedSet=new Set(items.map(s=>s.id));
  const otherSickDates=new Set(
    shifts.filter(s=>s && !selectedSet.has(s.id) && s.dayType==='sick' && s.date).map(s=>s.date)
  );
  const convertedSickDates=new Set();
  const changedIds=[];

  items.forEach(sh=>{
    let pct=100;
    if(leaveType==='sick'){
      let prior=0;
      let cursor=addDaysIso(sh.date,-1);
      while(cursor && (otherSickDates.has(cursor) || convertedSickDates.has(cursor)) && prior<30){
        prior++;
        cursor=addDaysIso(cursor,-1);
      }
      pct=prior===0?0:(prior<=2?50:100);
      convertedSickDates.add(sh.date);
    }
    sh.dayType=leaveType;
    sh.leavePayPct=pct;
    sh.start='';
    sh.end='';
    sh.ddType='';
    sh.ddNumber='';
    sh.extraLoopType='none';
    sh.nightLineType='none';
    sh.splitEnd1='';
    sh.splitStart2='';
    sh.splitEnd2='';
    sh.splitDidNotReturn=false;
    sh.trips=[];
    sh.plannedEvents=[];
    sh.ddPlanSnapshot=null;
    changedIds.push(sh.id);
  });
  finishBulkShiftMutation(changedIds);
}

function duplicateSelectedShifts(){
  const items=selectedShiftsChrono();
  if(!items.length) return;
  const baseDate=items[0].date;
  const startDate=$('bulkDuplicateStartDate')?.value||'';
  let delta=daysBetweenIso(baseDate,startDate);
  if(delta===null){
    const preset=Number($('bulkDuplicateDays')?.value||7);
    delta=Number.isFinite(preset)?preset:7;
  }
  if(delta===0){
    alert('תאריך ההתחלה לשכפול זהה לתאריך המשמרת הראשונה — בחר תאריך אחר.');
    return;
  }

  // Pre-check DD compatibility for every target date (e.g., weekday DD landing on Friday/Saturday)
  const dayBucket=d=>(d===5?'fri':(d===6?'sat':'wk'));
  const planRows=items.map(sh=>{
    const newDate=addDaysIso(sh.date,delta);
    const isLeave=isLeaveShift(sh);
    const hasDd=!isLeave && sh.ddType && sh.ddNumber!=='';
    const ln=shiftLine(sh);
    const srcDow=new Date(sh.date+'T12:00:00').getDay();
    const dstDow=newDate?new Date(newDate+'T12:00:00').getDay():-1;
    const crossedWeekend=dstDow>=0 && dayBucket(srcDow)!==dayBucket(dstDow);
    const tpl=hasDd && newDate ? resolveDdTemplate(newDate,sh.ddType,sh.ddNumber,ln) : null;
    const ddMismatch=hasDd && !!newDate && (!tpl || crossedWeekend);
    return {sh,newDate,isLeave,hasDd,ln,tpl,ddMismatch};
  }).filter(x=>!!x.newDate);

  const mismatches=planRows.filter(x=>x.ddMismatch);
  if(mismatches.length){
    const lines=mismatches.map(x=>`• ${formatDateHe(x.newDate)} (${dayNameHe(x.newDate)}) — ${displayDdNumber(x.sh.ddType,x.sh.ddNumber)} לא מתאים ליום זה`);
    const ok=confirm(
      `שים לב — חלק מהמשמרות נופלות על ימים שבהם ה־DD לא מתאים:\n${lines.join('\n')}\n\n` +
      `להעתיק עבורן רק את שעות המשמרת (ללא DD וללא סיבובים)?\n` +
      `אישור = העתק שעות בלבד ללא סיבובים\nביטול = בטל שכפול כדי לבחור תאריך אחר`
    );
    if(!ok) return;
  }

  let added=0, skipped=0, hoursOnlyCount=0;
  const createdIds=[];

  planRows.forEach(({sh,newDate,isLeave,hasDd,ln,tpl,ddMismatch})=>{
    const effDdType=ddMismatch?'':sh.ddType;
    const effDdNumber=ddMismatch?'':sh.ddNumber;
    const effStart=(!ddMismatch && tpl)?operationalToClock(tpl.start):sh.start;
    const effEnd=(!ddMismatch && tpl)?operationalToClock(tpl.end):sh.end;

    const existsSame=shifts.some(x=>
      x.date===newDate &&
      (isLeave
        ? x.dayType===sh.dayType
        : (x.ddType===effDdType && String(x.ddNumber||'')===String(effDdNumber||'') && x.start===effStart && x.end===effEnd))
    );
    if(existsSame){ skipped++; return; }

    const copy={
      ...sh,
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      date:newDate,
      start:effStart,
      end:effEnd,
      ddType:effDdType,
      ddNumber:effDdNumber,
      reports:[],
      approvals:[]
    };
    if(!isLeave && hasDd && !ddMismatch && tpl){
      const plan=snapshotDdPlan(newDate,sh.ddType,sh.ddNumber,ln);
      copy.dayType=ddLooksLikeSplit(tpl)?'split':'auto';
      copy.trips=plan.trips;
      copy.plannedEvents=plan.plannedEvents;
      copy.ddPlanSnapshot=plan.ddPlanSnapshot;
    }else if(!isLeave && ddMismatch){
      copy.dayType='auto';
      copy.trips=[];
      copy.plannedEvents=[];
      copy.ddPlanSnapshot=null;
      hoursOnlyCount++;
    }else if(!isLeave){
      copy.trips=normalizedTrips(sh).map(t=>({
        ...t,
        id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        startTime:'',endTime:'',active:false,timingStatus:'planned'
      }));
    }
    shifts.push(copy);
    createdIds.push(copy.id);
    added++;
  });

  finishBulkShiftMutation(createdIds);
  const msg=[`שוכפלו ${added} משמרות (החל מ־${formatDateHe(addDaysIso(baseDate,delta))}).`];
  if(hoursOnlyCount) msg.push(`${hoursOnlyCount} ${hoursOnlyCount===1?'משמרת הועתקה':'משמרות הועתקו'} עם שעות בלבד (ללא DD וסיבובים).`);
  if(skipped) msg.push(`${skipped} משמרות שכבר קיימות באותו תאריך דולגו.`);
  alert(msg.join('\n'));
}

$('bulkDeleteBtn').onclick=deleteSelectedShifts;
$('bulkEditBtn')?.addEventListener('click',openBulkEditModal);
$('closeBulkEdit')?.addEventListener('click',closeBulkEditModal);
$('bulkEditBackdrop')?.addEventListener('click',closeBulkEditModal);
document.querySelectorAll('[data-bulk-tab]').forEach(btn=>{
  btn.addEventListener('click',()=>setBulkEditTab(btn.dataset.bulkTab));
});
$('saveBulkEditPerShiftBtn')?.addEventListener('click',saveBulkEditPerShift);
$('bulkApplyExtrasBtn')?.addEventListener('click',applyBulkExtrasToSelected);
$('bulkConvertSickBtn')?.addEventListener('click',()=>convertSelectedToLeave('sick'));
$('bulkConvertVacationBtn')?.addEventListener('click',()=>convertSelectedToLeave('vacation'));
$('bulkDuplicateDays')?.addEventListener('change',syncBulkDuplicateStartDateFromPreset);
$('bulkDuplicateStartDate')?.addEventListener('change',()=>{
  if($('bulkDuplicateDays')) $('bulkDuplicateDays').value='custom';
});
$('bulkDuplicateBtn')?.addEventListener('click',duplicateSelectedShifts);
$('openMonthlyEntry').onclick=openMonthlyEntry;
$('closeMonthlyEntry').onclick=closeMonthlyEntry;
$('monthlyEntryBackdrop').onclick=closeMonthlyEntry;
$('monthlyEntryMonth').addEventListener('change',renderMonthlyEntry);
$('clearMonthlyDd').onclick=()=>{
  const defLine=$('monthlyEntryLine')?.value || defaultLineKey();
  document.querySelectorAll('#monthlyEntryList .bulk-row').forEach(row=>{
    const lineSel=row.querySelector('.bulk-line-select');
    const ddSel=row.querySelector('.bulk-dd-select');
    if(lineSel) lineSel.value=defLine;
    if(ddSel){
      ddSel.innerHTML=bulkDdOptionsHtml(row.dataset.bulkDate,defLine);
      ddSel.value='';
    }
  });
};
$('saveMonthlyEntry').onclick=saveMonthlyEntry;

function resetShiftModalForm(dateStr=localDateIso()){
  editingShiftId=null;
  leavePctManuallyEdited=false;
  $('addShift').textContent='הוסף משמרת';
  $('shiftModalTitle').textContent='הוספת משמרת';
  $('date').value=dateStr||localDateIso();
  $('start').value='';
  $('end').value='';
  $('splitStart2').value='';
  $('splitEnd2').value='';
  if($('splitDidNotReturn')) $('splitDidNotReturn').checked=false;
  $('breakMin').value='0';
  $('notes').value='';
  $('dayType').value='auto';
  if($('leaveDaysCount')) $('leaveDaysCount').value='1';
  if($('leavePayPct')) $('leavePayPct').value='100';
  $('bonus').value='0';
  $('extraLoopType').value='none';
  $('nightLineType').value='none';
  if($('shiftLine')) $('shiftLine').value=defaultLineKey();
  $('ddPreset').value='';
  updateSplitShiftUi();
}

$('openShiftModal').onclick=()=>{
  resetShiftModalForm(localDateIso());
  openShiftModal(false);
};
$('closeShiftModal').onclick=closeShiftModal;
$('shiftModalBackdrop').onclick=closeShiftModal;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(!$('ddUpdateModal').classList.contains('hidden')) closeDdUpdatePrompt();
    if($('ddSyncModal') && !$('ddSyncModal').classList.contains('hidden')) closeDdSyncModal();
    else if(!$('ddEditorModal').classList.contains('hidden')) closeDdEditor();
    else if($('bulkEditModal') && !$('bulkEditModal').classList.contains('hidden')) closeBulkEditModal();
    else if(!$('monthlyEntryModal').classList.contains('hidden')) closeMonthlyEntry();
    else if(!$('shiftDetailsModal').classList.contains('hidden')) closeShiftDetails();
    else if(!$('shiftModal').classList.contains('hidden')) closeShiftModal();
  }
});
$('closeShiftDetails').onclick=closeShiftDetails;
$('shiftDetailsBackdrop').onclick=closeShiftDetails;

$('addShift').onclick=()=>{
  const dayTypeVal=$('dayType').value||'auto';
  const isLeave=dayTypeVal==='sick' || dayTypeVal==='vacation';
  const isSplit=dayTypeVal==='split';
  const splitStart2=$('splitStart2').value||'';
  const splitEnd2=$('splitEnd2').value||'';
  const didNotReturn=isSplit && !!$('splitDidNotReturn')?.checked;
  const selectedDdKey=$('ddPreset').value||'';

  if(!$('date').value){
    alert('יש למלא תאריך.');
    return;
  }

  if(isLeave){
    const startDate=$('date').value;
    const rawPct=$('leavePayPct')?.value ?? '';
    const notesVal=$('notes').value.trim();
    const bonusVal=$('bonus').value||'0';
    const oldShift=editingShiftId?shifts.find(x=>x.id===editingShiftId):null;

    if(editingShiftId){
      const defaultPct=dayTypeVal==='vacation'
        ? 100
        : defaultSickPctForDayIndex(consecutivePriorSickDays(startDate, editingShiftId)+1);
      const pct=(rawPct!=='' && !Number.isNaN(Number(rawPct))) ? Math.max(0, Number(rawPct)) : defaultPct;
      const data={
        ...(oldShift||{}),
        id:editingShiftId,
        date:startDate,
        start:'',
        end:'',
        splitEnd1:'',
        splitStart2:'',
        splitEnd2:'',
        splitDidNotReturn:false,
        breakMin:'0',
        notes:notesVal,
        dayType:dayTypeVal,
        leavePayPct:pct,
        bonus:bonusVal,
        extraLoopType:'none',
        nightLineType:'none',
        ddType:'',
        ddNumber:'',
        line:oldShift?.line||defaultLineKey(),
        icsSeq:Number(oldShift?.icsSeq||0)+1
      };
      const duplicate=shifts.some(x=>x.id!==editingShiftId && shiftSignature(x)===shiftSignature(data));
      if(duplicate){
        alert('כבר קיים רישום זהה בתאריך הזה.');
        return;
      }
      const idx=shifts.findIndex(x=>x.id===editingShiftId);
      if(idx>=0) shifts[idx]=data;
      editingShiftId=null;
      $('addShift').textContent='הוסף משמרת';
      shifts=dedupeShifts(shifts);
      localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
      renderShifts(); renderSummary(); renderTodayDashboard();
      if(typeof renderPayslipComparison==='function') renderPayslipComparison();
      if(!$('shiftDetailsPage')?.classList.contains('hidden') && currentShiftDetailsId===data.id){
        openShiftDetails(data.id,{historyMode:'pop'});
      }
      window.dispatchEvent(new CustomEvent('salary-shift-changed',{
        detail:{action:'upsert',shiftId:data.id}
      }));
      resetShiftModalForm(localDateIso());
      closeShiftModal();
      return;
    }

    const daysCount=Math.max(1, Math.min(30, Math.round(Number($('leaveDaysCount')?.value||1))));
    const plan=buildLeaveDayPlan(dayTypeVal, startDate, daysCount, rawPct, leavePctManuallyEdited, null);
    let addedIds=[];
    let skipped=0;
    plan.forEach((item,i)=>{
      if(!item.date) return;
      const entry={
        id:crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${i}-${Math.random().toString(36).slice(2,6)}`,
        date:item.date,
        start:'',
        end:'',
        splitEnd1:'',
        splitStart2:'',
        splitEnd2:'',
        splitDidNotReturn:false,
        breakMin:'0',
        notes:notesVal,
        dayType:dayTypeVal,
        leavePayPct:item.pct,
        bonus:i===0 ? bonusVal : '0',
        extraLoopType:'none',
        nightLineType:'none',
        ddType:'',
        ddNumber:'',
        line:defaultLineKey()
      };
      const duplicate=shifts.some(x=>shiftSignature(x)===shiftSignature(entry) || (x.date===entry.date && x.dayType===entry.dayType));
      if(duplicate){
        skipped++;
        return;
      }
      shifts.push(entry);
      addedIds.push(entry.id);
    });

    if(!addedIds.length){
      alert(daysCount===1?'הרישום הזה כבר קיים בתאריך שנבחר.':'כל הימים שנבחרו כבר קיימים ולא נשמרו שוב.');
      return;
    }

    shifts=dedupeShifts(shifts);
    localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
    renderShifts(); renderSummary(); renderTodayDashboard();
    if(typeof renderPayslipComparison==='function') renderPayslipComparison();
    addedIds.forEach(shiftId=>{
      window.dispatchEvent(new CustomEvent('salary-shift-changed',{
        detail:{action:'upsert',shiftId}
      }));
    });
    if(skipped>0){
      alert(`נשמרו ${addedIds.length} ימים (${skipped} ימים שכבר היו קיימים דולגו).`);
    }
    resetShiftModalForm(localDateIso());
    closeShiftModal();
    return;
  }

  // Manual shifts still need basic times. DD shifts can be saved for the month
  // using the DD's planned hours and updated with actual split times later.
  if(!selectedDdKey && (!$('start').value || !$('end').value)){
    alert(isSplit?'במשמרת ידנית יש למלא לפחות כניסה 1 ויציאה 1.':'יש למלא התחלה וסיום.');
    return;
  }

  const selectedDdMatch=/^(DDR|DD)(.+)$/i.exec(selectedDdKey);
  const selectedDdType=selectedDdMatch?selectedDdMatch[1].toUpperCase():'';
  const selectedDdNumber=selectedDdMatch?selectedDdMatch[2]:'';

  const oldShift=editingShiftId?shifts.find(x=>x.id===editingShiftId):null;

  // When editing an existing DD shift the selector may not carry the DD key,
  // so preserve its existing DD metadata and planned times.
  const ddType=selectedDdType || oldShift?.ddType || '';
  const ddNumber=selectedDdNumber || oldShift?.ddNumber || '';
  let startValue=$('start').value||oldShift?.start||'';
  let firstEnd=$('end').value||oldShift?.splitEnd1||oldShift?.end||'';

  if(selectedDdKey && (!startValue || !firstEnd)){
    const tpl=resolveDdTemplate($('date').value,selectedDdType,selectedDdNumber,$('shiftLine')?.value||oldShift?.line||'red');
    if(tpl){
      startValue=startValue||operationalToClock(tpl.start);
      firstEnd=firstEnd||operationalToClock(tpl.end);
    }
  }

  const returned=!!(splitStart2&&splitEnd2) && !didNotReturn;
  const overallEnd=isSplit&&returned?splitEnd2:firstEnd;

  const selectedLine=$('shiftLine')?.value||oldShift?.line||'red';
  const oldPlanIdentity=oldShift?ddPlanIdentity(oldShift.date,oldShift.ddType,oldShift.ddNumber,shiftLine(oldShift)):'';
  const newPlanIdentity=ddPlanIdentity($('date').value,ddType,ddNumber,selectedLine);
  // Critical data-safety rule: editing hours/notes must NEVER rebuild the DD plan.
  // A plan is copied on a new shift, or replaced only when the actual DD/line/day-plan changes.
  const ddPlanChanged=!!oldShift && oldPlanIdentity!==newPlanIdentity;
  if(ddPlanChanged && newPlanIdentity && !resolveDdTemplate($('date').value,ddType,ddNumber,selectedLine)){
    alert('הקו / היום שנבחרו אינם מכילים את ה-DD הזה. יש לבחור DD תקף לפני השמירה.');
    return;
  }
  if(ddPlanChanged && !confirmDdPlanReplacement(oldShift,`${lineLabel(selectedLine)} · ${displayDdNumber(ddType,ddNumber)}`)) return;
  const copiedPlan=(!oldShift && selectedDdKey) || (oldShift && ddPlanChanged && newPlanIdentity)
    ? snapshotDdPlan($('date').value,ddType,ddNumber,selectedLine)
    : null;
  const data = {
    ...(oldShift||{}),
    id: editingShiftId || (crypto.randomUUID?crypto.randomUUID():String(Date.now())),
    date:$('date').value,
    start:startValue,
    end:overallEnd,
    splitEnd1:isSplit && (returned||didNotReturn)?firstEnd:'',
    splitStart2:isSplit&&!didNotReturn?splitStart2:'',
    splitEnd2:isSplit&&!didNotReturn?splitEnd2:'',
    splitDidNotReturn:didNotReturn,
    breakMin:$('breakMin').value,
    notes:$('notes').value.trim(),
    dayType:dayTypeVal,
    leavePayPct:null,
    bonus:$('bonus').value,
    extraLoopType:$('extraLoopType').value,
    nightLineType:$('nightLineType').value,
    ddType,
    ddNumber,
    line:selectedLine,
    icsSeq:editingShiftId ? Number(oldShift?.icsSeq||0)+1 : Number(oldShift?.icsSeq||0),
    ...(copiedPlan?{
      trips:copiedPlan.trips,
      plannedEvents:copiedPlan.plannedEvents,
      ddPlanSnapshot:copiedPlan.ddPlanSnapshot,
      dispatcherLocationOverride:false,
      ...(ddPlanChanged?{reports:reportsWithoutOldTripLinks(oldShift?.reports||[])}:{})
    }:{})
  };

  if(editingShiftId){
    const duplicate=shifts.some(x=>x.id!==editingShiftId && shiftSignature(x)===shiftSignature(data));
    if(duplicate){
      alert('כבר קיימת משמרת זהה בתאריך ובשעות האלה.');
      return;
    }
    const i=shifts.findIndex(x=>x.id===editingShiftId);
    if(i>=0) shifts[i]=data;
    editingShiftId=null;
    $('addShift').textContent='הוסף משמרת';
  }else{
    const duplicate=shifts.some(x=>shiftSignature(x)===shiftSignature(data));
    if(duplicate){
      alert('המשמרת הזו כבר קיימת ולא נשמרה שוב.');
      return;
    }
    shifts.push(data);
  }

  shifts=dedupeShifts(shifts);
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  hapticFeedback('success');
  syncActiveTripNotification();
  renderShifts(); renderSummary(); renderTodayDashboard();
  if(typeof renderPayslipComparison==='function') renderPayslipComparison();
  if(!$('shiftDetailsPage')?.classList.contains('hidden') && currentShiftDetailsId===data.id){
    openShiftDetails(data.id,{historyMode:'pop'});
  }
  window.dispatchEvent(new CustomEvent('salary-shift-changed',{
    detail:{action:'upsert',shiftId:data.id}
  }));

  resetShiftModalForm(localDateIso());
  closeShiftModal();
};

$('shiftLine')?.addEventListener('change',()=>{ $('ddPreset').value=''; refreshDdPresetOptions(); });
$('date')?.addEventListener('change',()=>{ refreshDdPresetOptions(); updateSplitShiftUi(); });
$('dayType')?.addEventListener('change',()=>{
  const dt=$('dayType')?.value;
  if(dt==='sick' || dt==='vacation'){
    if(editingShiftId){
      const dStr=$('date')?.value||localDateIso();
      if($('leavePayPct')) $('leavePayPct').value=dt==='vacation'?'100':String(defaultSickPctForDayIndex(consecutivePriorSickDays(dStr, editingShiftId)+1));
      leavePctManuallyEdited=true;
    }else{
      leavePctManuallyEdited=false;
    }
  }
  updateSplitShiftUi();
});
$('leaveDaysCount')?.addEventListener('input',updateLeaveShiftUi);
$('leaveDaysCount')?.addEventListener('change',updateLeaveShiftUi);
$('leavePayPct')?.addEventListener('input',()=>{
  const dt=$('dayType')?.value;
  if(dt==='sick' && !editingShiftId && $('leavePayPct').value===''){
    leavePctManuallyEdited=false;
  }else{
    leavePctManuallyEdited=true;
  }
  updateLeaveShiftUi();
});
document.querySelectorAll('.leave-pct-chip').forEach(btn=>{
  btn.addEventListener('click',()=>{
    const val=btn.dataset.leavePct;
    if(val==='auto'){
      leavePctManuallyEdited=false;
      if($('leavePayPct')) $('leavePayPct').value='';
    }else{
      leavePctManuallyEdited=true;
      if($('leavePayPct')) $('leavePayPct').value=val;
    }
    updateLeaveShiftUi();
  });
});
$('end')?.addEventListener('change',updateSplitShiftUi);
$('splitStart2')?.addEventListener('change',updateSplitShiftUi);
$('splitEnd2')?.addEventListener('change',updateSplitShiftUi);
$('splitDidNotReturn')?.addEventListener('change',updateSplitShiftUi);

$('saveSettings').onclick=saveAllGeneralSettings;
$('floatingSaveSettings')?.addEventListener('click',saveAllGeneralSettings);

$('manualUpdateCheckBtn')?.addEventListener('click',async()=>{
  const btn=$('manualUpdateCheckBtn'), status=$('manualUpdateStatus');
  btn.disabled=true; btn.textContent='בודק...'; status.textContent='';
  try{
    const res=await fetch(`version.json?t=${Date.now()}`,{cache:'no-store'});
    if(!res.ok) throw new Error('version');
    const data=await res.json(), latest=Number(data.version||0), latestLabel=String(data.displayVersion||latest);
    if(latest>APP_VERSION){
      status.innerHTML=`קיים עדכון חדש: גרסה <strong>${escapeHtml(latestLabel)}</strong>.`;
      if(confirm(`קיים עדכון חדש לגרסה ${latestLabel}. לעדכן עכשיו?`)){
        const reg=await navigator.serviceWorker?.getRegistration?.();
        if(reg) await reg.update().catch(()=>{});
        location.reload();
      }
    }else if(latest===APP_VERSION){
      status.textContent=`האפליקציה מעודכנת לגרסה ${APP_VERSION_LABEL}.`;
    }else{
      status.textContent=`הגרסה המותקנת היא ${APP_VERSION_LABEL}.`;
    }
  }catch(e){
    status.textContent='לא ניתן לבדוק עדכונים כרגע. נסה שוב כשיש חיבור לאינטרנט.';
  }finally{
    btn.disabled=false; btn.textContent='בדיקת עדכונים';
  }
});


$('addReportTypeBtn')?.addEventListener('click',addReportType);
$('newReportType')?.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); addReportType(); } });
$('resetReportTypesBtn')?.addEventListener('click',()=>{
  if(!confirm('לשחזר את רשימת סוגי הדוחות לברירת המחדל?')) return;
  saveReportTypes([...DEFAULT_REPORT_TYPES]);
});
$('closeReportModal')?.addEventListener('click',closeReportModal);
$('reportModalBackdrop')?.addEventListener('click',closeReportModal);
$('saveReportBtn')?.addEventListener('click',saveDriverReport);

$('closeApprovalModal')?.addEventListener('click',closeApprovalModal);
$('approvalModalBackdrop')?.addEventListener('click',closeApprovalModal);
$('saveApprovalBtn')?.addEventListener('click',saveShiftApproval);
$('closeTripModal')?.addEventListener('click',closeTripModal);
$('tripModalBackdrop')?.addEventListener('click',closeTripModal);
$('saveTripBtn')?.addEventListener('click',()=>saveTrip({startNow:false}));
$('saveAndStartTripBtn')?.addEventListener('click',()=>saveTrip({startNow:true}));
$('tripStartPoint')?.addEventListener('change',()=>syncTripCustomPointUi('tripStartPoint','tripStartPointCustom'));
$('tripEndPoint')?.addEventListener('change',()=>syncTripCustomPointUi('tripEndPoint','tripEndPointCustom'));
$('tripStartNowBtn')?.addEventListener('click',()=>{ if($('tripStartTime')) $('tripStartTime').value=localTimeHm(); updateTripDurationUi(); });
$('tripEndNowBtn')?.addEventListener('click',()=>{ if($('tripEndTime')) $('tripEndTime').value=localTimeHm(); syncTimingFromActualEnd(); });
$('tripPlannedStartTime')?.addEventListener('change',()=>updateTripDurationUi({syncPlannedEnd:true}));
$('tripPlannedEndTime')?.addEventListener('change',()=>updateTripDurationUi());
$('tripStartTime')?.addEventListener('change',()=>updateTripDurationUi());
$('tripType')?.addEventListener('change',updateTripTypeUi);
$('tripTimingStatus')?.addEventListener('change',()=>updateTripDurationUi({syncEnd:true}));
$('tripTimingMinutes')?.addEventListener('input',()=>updateTripDurationUi({syncEnd:true}));
$('tripEndTime')?.addEventListener('change',syncTimingFromActualEnd);
$('liveQuickFab')?.addEventListener('click',toggleLiveQuickMenu);
document.addEventListener('click',e=>{
  const w=$('liveQuickFabWrap');
  if(w && !w.contains(e.target)) closeLiveQuickMenu();
});
refreshLiveQuickActions();
setInterval(refreshLiveQuickActions,30000);

setInterval(()=>{
  const today=$('todayDashboard');
  if(today && !today.classList.contains('hidden')) renderTodayDashboard();
  checkPreTripNotification();
},30000);



$('saveHomeLayout').onclick=()=>{ saveHomeLayout(); alert('תצוגת מסך הבית נשמרה.'); };
$('saveAnalyticsCharts').onclick=()=>{ saveAnalyticsChartLayout(); alert('תצוגת הגרפים נשמרה.'); };
$('monthFilter').onchange=renderSummary;

// '' או הסיבה שאסור לגבות עכשיו. נבדק לפני בניית הגיבוי ואחריה, כי לשונית אחרת יכולה לשחזר בינתיים.
function backupBlockedReason(){
  if(readRestoreJournal()) return 'מתבצע שחזור נתונים שעדיין לא הסתיים.';
  return shiftsStorageBroken || !readStoredShifts().ok ? 'נתוני המשמרות במכשיר פגומים.' : '';
}

// גיבוי שחסר בו מידע שיש במכשיר, או שאי אפשר יהיה לשחזר ממנו, לא מחליף גיבוי קיים בלי אישור.
function isBackupIncomplete(payload){
  const unreadable=[KEY_SETTINGS,KEY_PAYSLIPS,KEY_DD_TABLES,PERSONAL_EVENTS_KEY,CALENDAR_PREFS_KEY,APP_THEME_KEY,APP_FONT_KEY,APP_GOAL_KEY,APP_LEAVE_BAL_KEY,APP_REPORT_TPL_KEY]
    .some(k=>{ try{ JSON.parse(localStorage.getItem(k)||'0'); return false; }catch(_){ return true; } });
  if(unreadable || !validateBackupPayload(payload)) return true;
  try{ assertBackupRecords(payload); return false; }catch(_){ return true; }
}

function buildBackupPayload(){
  let shiftsData=[], settingsData={}, payslipsData={}, ddTablesData={};
  let personalEventsData=[], calendarPrefsData={}, themeData={}, fontsData={};
  let netGoalData=0, leaveBalanceData={}, reportTemplatesData=[];
  try{ shiftsData=JSON.parse(localStorage.getItem(KEY_SHIFTS)||'[]'); }catch(e){ shiftsData=[]; }
  try{ settingsData=JSON.parse(localStorage.getItem(KEY_SETTINGS)||'{}'); }catch(e){ settingsData={}; }
  try{ payslipsData=JSON.parse(localStorage.getItem(KEY_PAYSLIPS)||'{}'); }catch(e){ payslipsData={}; }
  try{ ddTablesData=JSON.parse(localStorage.getItem(KEY_DD_TABLES)||'{}'); }catch(e){ ddTablesData={}; }
  try{ personalEventsData=JSON.parse(localStorage.getItem(PERSONAL_EVENTS_KEY)||'[]'); }catch(e){ personalEventsData=[]; }
  try{ calendarPrefsData=JSON.parse(localStorage.getItem(CALENDAR_PREFS_KEY)||'{}'); }catch(e){ calendarPrefsData={}; }
  try{ themeData=JSON.parse(localStorage.getItem(APP_THEME_KEY)||'{}'); }catch(e){ themeData={}; }
  try{ fontsData=JSON.parse(localStorage.getItem(APP_FONT_KEY)||'{}'); }catch(e){ fontsData={}; }
  try{ netGoalData=Number(JSON.parse(localStorage.getItem(APP_GOAL_KEY)||'0'))||0; }catch(e){ netGoalData=0; }
  try{ leaveBalanceData=JSON.parse(localStorage.getItem(APP_LEAVE_BAL_KEY)||'{}'); }catch(e){ leaveBalanceData={}; }
  try{ reportTemplatesData=JSON.parse(localStorage.getItem(APP_REPORT_TPL_KEY)||'[]'); }catch(e){ reportTemplatesData=[]; }

  return {
    app: 'salary-work-hours',
    backupVersion: 1,
    exportedAt: new Date().toISOString(),
    sourceDeviceId: getDriveDeviceId(),
    sourcePlatform: getDrivePlatformLabel(),
    shiftCount: Array.isArray(shiftsData) ? shiftsData.length : 0,
    data: {
      shifts: shiftsData,
      settings: settingsData,
      payslips: payslipsData,
      ddTables: ddTablesData,
      personalEvents: Array.isArray(personalEventsData)?personalEventsData:[],
      calendarPrefs: calendarPrefsData && typeof calendarPrefsData==='object'?calendarPrefsData:{},
      theme: themeData && typeof themeData==='object'?themeData:{},
      fonts: fontsData && typeof fontsData==='object'?fontsData:{},
      netGoal: Number.isFinite(netGoalData) && netGoalData>0 ? netGoalData : 0,
      leaveBalance: leaveBalanceData && typeof leaveBalanceData==='object' && !Array.isArray(leaveBalanceData)?leaveBalanceData:{},
      reportTemplates: Array.isArray(reportTemplatesData)?reportTemplatesData:[],
      appMode: getAppMode()
    }
  };
}

const KEY_DRIVE_DEVICE_ID='salaryApp.deviceId.v1';
function getDriveDeviceId(){
  try{
    let id=localStorage.getItem(KEY_DRIVE_DEVICE_ID);
    if(!id){
      id='dev_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,10);
      localStorage.setItem(KEY_DRIVE_DEVICE_ID,id);
    }
    return id;
  }catch(_){
    return 'dev_ephemeral';
  }
}

function getDrivePlatformLabel(){
  try{
    if(typeof isRunningNativeApp==='function' && isRunningNativeApp()) return 'אפליקציית אנדרואיד';
    if(window.SalaryNativeBridge?.isNative?.() || window.Capacitor?.isNativePlatform?.()) return 'אפליקציית אנדרואיד';
  }catch(_){}
  const ua=navigator.userAgent||'';
  if(/Android/i.test(ua)) return 'דפדפן / PWA (אנדרואיד)';
  if(/iPad|iPhone|iPod/i.test(ua)) return 'אייפון (PWA)';
  return 'דפדפן / PWA';
}

function getDriveBackupMeta(){
  try{
    const v=JSON.parse(localStorage.getItem(KEY_DRIVE_BACKUP)||'{}');
    return v && typeof v==='object' ? v : {};
  }catch(e){ return {}; }
}

function driveMetaChange(patch){ return {[KEY_DRIVE_BACKUP]:JSON.stringify({...getDriveBackupMeta(),...patch})}; }

// הנתונים במכשיר הוחלפו או נמחקו, ולכן אינם המשך של הגיבוי שבענן: הגיבוי הבא לא ידרוס אותו בלי אישור.
function forgetCloudBackupChange(patch={}){
  return localStorage.getItem(KEY_DRIVE_BACKUP)===null ? {} : driveMetaChange({lastSyncedCloudModifiedAt:'',lastUploadExportedAt:'',...patch});
}
function forgetCloudBackup(){
  Object.entries(forgetCloudBackupChange()).forEach(([k,v])=>localStorage.setItem(k,v));
}

function saveDriveBackupMeta(patch){
  const current=getDriveBackupMeta();
  const next={...current,...patch};
  localStorage.setItem(KEY_DRIVE_BACKUP,JSON.stringify(next));
  renderCloudBackupStatus();
  return next;
}

function formatBackupDate(value){
  if(!value) return 'אין עדיין גיבוי';
  const d=new Date(value);
  if(Number.isNaN(d.getTime())) return 'אין עדיין גיבוי';
  try{return new Intl.DateTimeFormat('he-IL',{dateStyle:'short',timeStyle:'short'}).format(d);}
  catch(e){return d.toLocaleString('he-IL');}
}

// paused: למה הגיבוי האוטומטי לא החליף את הגיבוי שבענן. נשמר עד גיבוי שהצליח או שחזור מהענן.
function drivePausedInfo(risk,remoteInfo){
  return {reason:risk.unreadable?'unreadable':risk.incomplete?'incomplete':'other',shifts:Number(remoteInfo.shiftCount)||0,at:String(remoteInfo.modifiedTime||'')};
}
function drivePausedText({reason,shifts,at}){
  const when=at ? ` מ־${formatBackupDate(at)}` : '';
  const count=shifts===1 ? 'משמרת אחת' : `${shifts} משמרות`;
  const why=reason==='unreadable' ? `לא ניתן לקרוא את הגיבוי שבענן${when}.`
    : reason==='incomplete' ? `חלק מהנתונים במכשיר פגומים, ולכן הם לא מחליפים את הגיבוי שבענן (${count}${when}).`
    : `בענן יש גיבוי עם ${count}${when}, שאינו ממשיך את הנתונים במכשיר הזה.`;
  return `${why} הוא לא נדרס. עד שתבחר, שינויים חדשים לא מגובים.`;
}
function renderDrivePausedBanner(){
  const {connected,autoBackup,paused}=getDriveBackupMeta();
  const show=!!connected && autoBackup!==false && !!paused && typeof paused==='object';
  const html=show ? `<strong>⚠ הגיבוי האוטומטי מושהה</strong><div class="shift-warning-item">${escapeHtml(drivePausedText(paused))}</div><div style="display:flex;flex-wrap:wrap;gap:8px">${paused.reason==='unreadable'?'':'<button type="button" class="secondary" onclick="document.getElementById(\'cloudRestoreBtn\').click()">שחזר מהענן</button>'}<button type="button" class="secondary" onclick="document.getElementById('cloudBackupBtn').click()">גבה עכשיו</button></div>` : '';
  document.querySelectorAll('[data-drive-paused]').forEach(el=>{
    el.classList.toggle('hidden',!show);
    el.innerHTML=html;
  });
}

function renderCloudBackupStatus(extra=''){
  setRecoveryStatus(extra);
  renderDrivePausedBanner();
  const meta=getDriveBackupMeta();
  const connected=!!meta.connected;
  const autoOn=meta.autoBackup!==false;

  const connBtn=$('connectDriveBtn');
  if(connBtn) connBtn.textContent=connected ? 'החלף חשבון / חבר מחדש' : 'חבר Google Drive';
  $('disconnectDriveBtn')?.classList.toggle('hidden',!connected);
  $('cloudVersionsBtn')?.classList.toggle('hidden',!connected);
  $('driveAutoBackupWrap')?.classList.toggle('hidden',!connected);
  if($('driveAutoBackupToggle')) $('driveAutoBackupToggle').checked=autoOn;

  const el=$('cloudBackupStatus');
  if(!el) return;
  const state=connected
    ? (autoOn ? 'Google Drive מחובר (גיבוי אוטומטי פעיל)' : 'Google Drive מחובר (גיבוי אוטומטי כבוי)')
    : 'Google Drive אינו מחובר';
  const last=`גיבוי אחרון מכאן: ${formatBackupDate(meta.lastBackupAt)}`;
  el.textContent=extra ? `${state} · ${last} · ${extra}` : `${state} · ${last}`;
}

function driveTokenValid(){
  return !!driveAccessToken && Date.now() < driveTokenExpiresAt-60000;
}

function initDriveTokenClient(){
  if(driveTokenClient || !window.google?.accounts?.oauth2) return !!driveTokenClient;
  driveTokenClient=google.accounts.oauth2.initTokenClient({
    client_id:GOOGLE_CLIENT_ID,
    scope:DRIVE_SCOPE,
    callback:async response=>{
      if(!response || response.error || !response.access_token){
        const message=response?.error ? `שגיאת הרשאה: ${response.error}` : 'לא התקבלה הרשאה מ-Google.';
        renderCloudBackupStatus(message);
        drivePendingAction=null;
        settleDriveAccess();
        return;
      }
      driveAccessToken=response.access_token;
      driveTokenExpiresAt=Date.now()+(Number(response.expires_in||3600)*1000);
      const action=drivePendingAction;
      drivePendingAction=null;
      settleDriveAccess();
      const prevMeta=getDriveBackupMeta();
      saveDriveBackupMeta({connected:true,autoBackup:prevMeta.autoBackup===false?false:true});
      try{
        if(action==='connect') await handleDriveConnected();
        else if(action==='backup' || action==='autoBackup') await backupToDrive(action==='autoBackup');
        else if(action==='restore') await restoreFromDrive();
        else renderCloudBackupStatus('החיבור הצליח');
      }catch(e){
        console.error(e);
        renderCloudBackupStatus(e?.message||'פעולת Google Drive נכשלה');
        if(action!=='autoBackup') alert(e?.message||'פעולת Google Drive נכשלה.');
      }
    },
    error_callback:error=>{
      console.error('Google OAuth error',error);
      drivePendingAction=null;
      settleDriveAccess();
      renderCloudBackupStatus('לא ניתן לפתוח את הרשאת Google כרגע');
    }
  });
  return true;
}

let driveAccessWaiters=[];
function settleDriveAccess(){ driveAccessWaiters.splice(0).forEach(resolve=>resolve(driveTokenValid())); }
// חייבת להיקרא ישירות מלחיצה של המשתמש, בלי await לפניה: בדפדפן נפתח חלון של Google.
function ensureDriveAccess(){
  if(driveTokenValid()) return Promise.resolve(true);
  return new Promise(resolve=>{
    driveAccessWaiters.push(resolve);
    const pending=requestDriveAccess('versions',true);
    if(pending?.then) pending.then(settleDriveAccess,settleDriveAccess);
    else if(drivePendingAction!=='versions') settleDriveAccess(); // שירות Google לא נטען
  });
}

async function requestNativeDriveAccess(action,interactive=true){
  const meta=getDriveBackupMeta();
  if(interactive) renderCloudBackupStatus('מתחבר ל-Google Drive...');
  try{
    const res=await window.SalaryNativeBridge.googleDriveAuth({
      interactive,
      forceConsent: action==='connect',
      scope: DRIVE_SCOPE
    });
    if(!res || !res.ok || !res.accessToken){
      if(res?.cancelled){
        if(interactive) renderCloudBackupStatus('ההתחברות בוטלה');
        return;
      }
      if(interactive){
        const msg=res?.reason ? `שגיאת הרשאה: ${res.reason}` : 'לא התקבלה הרשאה מ-Google.';
        renderCloudBackupStatus(msg);
        alert(msg);
      }
      return;
    }
    driveAccessToken=res.accessToken;
    driveTokenExpiresAt=Date.now()+(Number(res.expiresIn||3600)*1000);
    saveDriveBackupMeta({connected:true,autoBackup:meta.autoBackup===false?false:true});
    if(action==='connect'){
      await handleDriveConnected();
    }else if(action==='backup' || action==='autoBackup'){
      await backupToDrive(action==='autoBackup');
    }else if(action==='restore'){
      await restoreFromDrive();
    }else{
      renderCloudBackupStatus('החיבור הצליח');
    }
  }catch(e){
    console.error('Native Google Drive error',e);
    renderCloudBackupStatus(e?.message||'פעולת Google Drive נכשלה');
    if(action!=='autoBackup' && interactive) alert(e?.message||'פעולת Google Drive נכשלה.');
  }
}

function requestDriveAccess(action,interactive=true){
  if(interactive && !requireUnlocked()) return;
  if(action!=='connect' && driveTokenValid()){
    if(action==='backup' || action==='autoBackup') return backupToDrive(action==='autoBackup');
    if(action==='restore') return restoreFromDrive();
    return;
  }
  if(window.SalaryNativeBridge?.isNative?.() && typeof window.SalaryNativeBridge.googleDriveAuth==='function'){
    return requestNativeDriveAccess(action,interactive);
  }
  if(!initDriveTokenClient()){
    renderCloudBackupStatus('שירות ההתחברות של Google עדיין נטען');
    if(interactive) alert('שירות ההתחברות של Google עדיין נטען. נסה שוב בעוד כמה שניות.');
    return;
  }
  drivePendingAction=action;
  const meta=getDriveBackupMeta();
  try{
    const promptMode=(action==='connect') ? 'select_account consent' : ((interactive && !meta.connected)?'consent':'');
    driveTokenClient.requestAccessToken({prompt:promptMode});
  }catch(e){
    drivePendingAction=null;
    console.error(e);
    renderCloudBackupStatus('לא ניתן לבקש הרשאת Google כרגע');
  }
}

async function disconnectGoogleDrive(){
  if(!confirmUnlocked('לנתק את Google Drive מהתקנה זו?\n\nהגיבוי הקיים שלך בענן לא יימחק, והמשמרות במכשיר נשמרות — פשוט לא יתבצעו מכאן גיבויים אוטומטיים.')) return;
  const prevToken=driveAccessToken;
  driveAccessToken='';
  driveTokenExpiresAt=0;
  drivePendingAction=null;
  try{
    if(prevToken && window.google?.accounts?.oauth2?.revoke){
      window.google.accounts.oauth2.revoke(prevToken,()=>{});
    }
  }catch(_){}
  try{
    await window.SalaryNativeBridge?.googleDriveClearToken?.(true);
  }catch(_){}
  const meta=getDriveBackupMeta();
  saveDriveBackupMeta({
    connected:false,
    autoBackup:false,
    paused:null,
    lastBackupAt:meta.lastBackupAt||''
  });
  renderCloudBackupStatus('נותק — לא יתבצעו גיבויים מהתקנה זו');
  if(typeof hapticFeedback==='function') hapticFeedback('tap');
}

async function driveFetch(url,options={}){
  if(!driveTokenValid()) throw Object.assign(new Error('פג תוקף החיבור ל-Google Drive. לחץ שוב על הפעולה כדי להתחבר מחדש.'),{status:401});
  const headers=new Headers(options.headers||{});
  headers.set('Authorization',`Bearer ${driveAccessToken}`);
  const response=await fetch(url,{...options,headers});
  if(response.status===401){
    driveAccessToken=''; driveTokenExpiresAt=0;
    window.SalaryNativeBridge?.googleDriveClearToken?.(false);
    throw Object.assign(new Error('פג תוקף החיבור ל-Google Drive. לחץ שוב כדי להתחבר מחדש.'),{status:401});
  }
  if(!response.ok){
    let detail='';
    try{detail=(await response.json())?.error?.message||'';}catch(e){}
    throw Object.assign(new Error(detail ? `Google Drive: ${detail}` : `Google Drive החזיר שגיאה ${response.status}.`),{status:response.status});
  }
  return response;
}

// כל גיבוי הוא קובץ נפרד באותו שם, מהחדש לישן. גרסאות ישנות של האפליקציה קוראות תמיד את החדש ביותר.
async function listDriveBackups(pageToken=''){
  const params=new URLSearchParams({
    spaces:'appDataFolder',
    q:`name='${DRIVE_BACKUP_FILE.replaceAll("'","\\'")}' and trashed=false`,
    fields:'nextPageToken,files(id,name,modifiedTime,size,sha256Checksum,appProperties)',
    orderBy:'modifiedTime desc',
    pageSize:'100',
    ...(pageToken?{pageToken}:{})
  });
  const r=await driveFetch(`https://www.googleapis.com/drive/v3/files?${params}`);
  const data=await r.json();
  return {files:Array.isArray(data.files) ? data.files : [],next:data.nextPageToken||''};
}
async function listAllDriveBackups(){
  const files=[];
  let next='';
  do{
    const page=await listDriveBackups(next);
    files.push(...page.files);
    next=page.next;
  }while(next);
  return files;
}

async function findDriveBackup(){
  const {files}=await listDriveBackups();
  return files.find(f=>!isEmptyDriveFile(f)) || files[0] || null;
}

// קובץ שנוצר, והאפליקציה נסגרה לפני שהועלה אליו תוכן
function isEmptyDriveFile(file){ return String(file?.size)==='0'; }

async function inspectDriveBackupFile(file){
  if(!file || !file.id) return null;
  try{
    const r=await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`);
    const payload=await r.json();
    const shiftCount=Array.isArray(payload?.data?.shifts)
      ? payload.data.shifts.length
      : Number(payload?.shiftCount||0);
    return {
      file,
      payload,
      modifiedTime:file.modifiedTime||payload?.exportedAt||'',
      exportedAt:payload?.exportedAt||file.modifiedTime||'',
      sourceDeviceId:String(payload?.sourceDeviceId||''),
      sourcePlatform:String(payload?.sourcePlatform||'התקנה אחרת / קודמת'),
      shiftCount:Number.isFinite(shiftCount)?shiftCount:0
    };
  }catch(error){
    if(!(error instanceof SyntaxError)) throw error; // הורדה שנכשלה אינה גיבוי ריק או פגום
    return {
      file,
      payload:null,
      modifiedTime:file.modifiedTime||'',
      exportedAt:file.modifiedTime||'',
      sourceDeviceId:'',
      sourcePlatform:'התקנה אחרת / קודמת',
      shiftCount:0
    };
  }
}

// האם הגיבוי שבענן הוא זה שהמכשיר הזה העלה או שחזר לאחרונה, ולכן הנתונים כאן הם ההמשך שלו.
// מספר המשמרות, הגודל והשעון של המכשיר אינם ראיה: מחיקה מכוונת מגובה כרגיל.
function isKnownCloudBackup(remoteInfo){
  const meta=getDriveBackupMeta();
  const remoteMs=Date.parse(remoteInfo.modifiedTime)||0;
  const fromHere=remoteInfo.sourceDeviceId===getDriveDeviceId();
  if(remoteMs && remoteMs===Date.parse(meta.lastSyncedCloudModifiedAt)) return true;
  // העלאה שהצליחה, אבל התשובה לא הגיעה
  if(fromHere && meta.lastUploadExportedAt && remoteInfo.payload?.exportedAt===meta.lastUploadExportedAt) return true;
  // חיבור מגרסה ישנה, שעוד לא שמרה את זמן הגיבוי שבענן
  return meta.lastSyncedCloudModifiedAt===undefined && (fromHere || !remoteInfo.sourceDeviceId)
    && remoteMs<=(Date.parse(meta.lastBackupAt)||0)+30000;
}

function evaluateDriveOverwriteRisk(remoteInfo,payload,incomplete=isBackupIncomplete(payload)){
  const unreadable=!validateBackupPayload(remoteInfo.payload);
  const emptyLocal=!payload.data.shifts?.length && remoteInfo.shiftCount>0;
  return {conflict:unreadable || incomplete || emptyLocal || !isKnownCloudBackup(remoteInfo),unreadable,incomplete};
}

async function handleDriveConnected(){
  renderCloudBackupStatus('בודק גיבוי קיים בענן...');
  const localPayload=buildBackupPayload();
  const localCount=Array.isArray(localPayload?.data?.shifts)?localPayload.data.shifts.length:0;
  const existingFile=await findDriveBackup();
  if(!existingFile || isEmptyDriveFile(existingFile)){
    if(localCount>0){
      await backupToDrive(false);
    }else{
      saveDriveBackupMeta({paused:null});
      renderCloudBackupStatus('חובר בהצלחה (אין עדיין גיבוי בענן)');
    }
    return;
  }
  const remoteInfo=await inspectDriveBackupFile(existingFile);
  const when=formatBackupDate(remoteInfo?.modifiedTime);
  const src=remoteInfo?.sourcePlatform||'התקנה אחרת';
  const rCount=remoteInfo?.shiftCount||0;

  if(localCount===0 && rCount>0 && remoteInfo?.payload && validateBackupPayload(remoteInfo.payload)){
    assertUnlocked(); // ייתכן שננעלה בזמן ההורדה
    assertBackupRecords(remoteInfo.payload);
    if(confirm(`נמצא גיבוי קיים בענן!\nמקור: ${src}\nתאריך: ${when}\nמשמרות בגיבוי: ${rCount}\n\nהאם לשחזר אותו עכשיו למכשיר זה?`)){
      applyBackupPayload(remoteInfo.payload,{
        connected:true,
        autoBackup:true,
        paused:null,
        lastCloudRestoreAt:new Date().toISOString(),
        lastSyncedCloudModifiedAt:remoteInfo.modifiedTime||new Date().toISOString()
      });
      alert('השחזור מהענן הושלם בהצלחה. האפליקציה תיטען מחדש.');
      location.reload();
      return;
    }
  }
  // גם בחיבור לחשבון אחר: מה שנאמר על הגיבוי בחשבון הקודם כבר לא נכון
  const risk=evaluateDriveOverwriteRisk(remoteInfo,localPayload);
  saveDriveBackupMeta({paused:risk.conflict?drivePausedInfo(risk,remoteInfo):null});
  renderCloudBackupStatus(`מחובר! בענן יש גיבוי מ־${src} (${rCount} משמרות, ${when}). בחר «גבה עכשיו» או «שחזר מהענן».`);
}

const DRIVE_BACKUPS_KEPT=10; // הגיבויים האחרונים
const DRIVE_DEVICES_KEPT=10; // ובנוסף האחרון מכל מכשיר. התקנה מחדש יוצרת מזהה חדש, ולכן יש תקרה
const DRIVE_REPLACED_KEPT_MS=90*24*60*60*1000; // גיבוי שהמשתמש אישר לגבות מעליו למרות האזהרה
// false מפסיק כל מחיקה של גיבויים ישנים. הגיבוי עצמו אינו תלוי בו.
let driveCleanupEnabled=true;

// השם, התוכן והפרטים נשלחים בבקשה אחת: סגירה באמצע לא משאירה קובץ ריק ולא נוגעת בגיבוי קודם.
async function createDriveBackup(payload,text,{incomplete,replaces}){
  const metadata={name:DRIVE_BACKUP_FILE,parents:['appDataFolder'],mimeType:'application/json',appProperties:{
    deviceId:payload.sourceDeviceId,platform:payload.sourcePlatform,shiftCount:String(payload.shiftCount),exportedAt:payload.exportedAt,
    sha256:await sha256Hex(text),...(incomplete?{incomplete:'1'}:{}),...(replaces?{replaces}:{})
  }};
  const boundary='salary-'+Math.random().toString(36).slice(2);
  const part=json=>`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${json}\r\n`;
  const r=await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime',{
    method:'POST',
    headers:{'Content-Type':`multipart/related; boundary=${boundary}`},
    body:`${part(JSON.stringify(metadata))}${part(text)}--${boundary}--`
  });
  return r.json();
}

async function sha256Hex(text){
  try{
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }catch(_){ return ''; }
}

async function downloadDriveFile(id){
  return (await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
}
async function deleteDriveFile(id){
  await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`,{method:'DELETE'});
}

// גיבוי נחשב שמור רק אחרי שנקרא בחזרה ונמצא זהה למה שנשלח
async function verifyDriveBackup(file,text){
  if(await downloadDriveFile(file.id)===text) return;
  await deleteDriveFile(file.id).catch(()=>{}); // רק הקובץ שנוצר עכשיו, ושידוע שאינו מה שנשלח
  throw new Error('הקובץ שנשמר בענן לא זהה לנתונים שנשלחו. הגיבויים הקודמים לא שונו. נסה שוב.');
}

// מי יצר את הגיבוי, או null כשהתקינות או המקור אינם ודאיים. קובץ כזה אינו נמחק ואינו נספר.
// גרסה ישנה של האפליקציה יכולה להחליף תוכן בלי לעדכן את הפרטים, ולכן סומכים עליהם רק כשהחתימה תואמת.
async function identifyDriveBackup(file){
  const info=file.appProperties||{};
  if(info.incomplete) return null;
  if(info.deviceId && info.sha256 && info.sha256===file.sha256Checksum) return info.deviceId;
  if(isEmptyDriveFile(file)) return null;
  const {payload}=await inspectDriveBackupFile(file);
  if(!validateBackupPayload(payload)) return null;
  try{ assertBackupRecords(payload); }catch(_){ return null; }
  return typeof payload.sourceDeviceId==='string' && payload.sourceDeviceId ? payload.sourceDeviceId : null;
}

// הגיבוי שאושר לגבות מעליו, וגם זה שמצביע עליו: מזהה → עד מתי נשמר. הגיל נמדד רק לפי השעון של Drive
function heldDriveBackups(files,now){
  const held=new Map();
  files.forEach(f=>{
    if(!f.appProperties?.replaces) return;
    const made=Date.parse(f.modifiedTime);
    if(now-made>DRIVE_REPLACED_KEPT_MS) return;
    [f.id,f.appProperties.replaces].forEach(id=>held.set(id,Math.max(held.get(id)||0,made+DRIVE_REPLACED_KEPT_MS)));
  });
  return held;
}

// רץ רק אחרי שגיבוי חדש ומלא אומת (saved), ומוחק רק גיבויים שתקינותם ומקורם ודאיים.
async function pruneDriveBackups(files,saved){
  if(files.length<=DRIVE_BACKUPS_KEPT) return;
  const known=[];
  for(const file of files){
    const deviceId=await identifyDriveBackup(file);
    if(deviceId) known.push({file,deviceId});
  }
  if(!known.some(k=>k.file.id===saved.id)) return; // גם כשהמשתמש אישר גיבוי חסר: הקודמים נשארים
  const held=heldDriveBackups(files,Date.parse(files.find(f=>f.id===saved.id).modifiedTime));
  const devices=new Set(known.slice(0,DRIVE_BACKUPS_KEPT).map(k=>k.deviceId));
  const extra=known.slice(DRIVE_BACKUPS_KEPT).filter(k=>{
    const lastOfDevice=!devices.has(k.deviceId) && devices.size<DRIVE_DEVICES_KEPT;
    if(lastOfDevice) devices.add(k.deviceId);
    return !lastOfDevice && !held.has(k.file.id);
  });
  for(const {file} of extra) await deleteDriveFile(file.id);
}

// הגיבוי כבר שמור ומאומת. כשל מכאן והלאה אינו כישלון של הגיבוי.
async function afterDriveBackupSaved(saved){
  const files=await listAllDriveBackups();
  if(!files.some(f=>f.id===saved.id)) return; // הרשימה עוד לא התעדכנה
  const newest=files[0];
  if(newest.id!==saved.id){ // מכשיר אחר גיבה באותו זמן. שני הגיבויים נשמרו
    const remoteInfo=await inspectDriveBackupFile(newest);
    saveDriveBackupMeta({paused:drivePausedInfo({unreadable:!validateBackupPayload(remoteInfo.payload)},remoteInfo)});
    return;
  }
  if(driveCleanupEnabled) await pruneDriveBackups(files,saved);
}

// גיבוי אחד בכל רגע. כישלון אוטומטי מוצג בסטטוס; כישלון ידני גם נזרק, כדי שהמשתמש יקבל הודעה.
let driveBackupQueue=Promise.resolve();
function backupToDrive(silent=false){
  const run=driveBackupQueue.then(()=>runDriveBackup(silent)).catch(e=>{
    console.error('Google Drive backup failed',e);
    const message='הגיבוי לא הושלם. '+driveErrorText(e,'הגיבוי ל-Google Drive נכשל.');
    renderCloudBackupStatus(message);
    if(silent) return null;
    throw new Error(message);
  });
  driveBackupQueue=run.catch(()=>{});
  return run;
}

async function runDriveBackup(silent){
  const meta=getDriveBackupMeta();
  if(silent && (!meta.connected || meta.autoBackup===false)) return null;
  const blocked=backupBlockedReason();
  const payload=blocked ? null : buildBackupPayload();
  const reason=blocked || backupBlockedReason();
  if(reason){
    renderCloudBackupStatus(`הגיבוי הושהה: ${reason} הגיבוי בענן לא שונה.`);
    return null;
  }
  if(!silent) renderCloudBackupStatus('בודק גיבוי קיים בענן...');
  const localCount=Array.isArray(payload?.data?.shifts)?payload.data.shifts.length:0;
  const file=await findDriveBackup();
  let known={}, replaces='';
  const incomplete=isBackupIncomplete(payload);

  if(file && !isEmptyDriveFile(file)){
    const remoteInfo=await inspectDriveBackupFile(file);
    const risk=evaluateDriveOverwriteRisk(remoteInfo,payload,incomplete);
    if(risk.conflict){
      const when=formatBackupDate(remoteInfo?.modifiedTime);
      const src=remoteInfo?.sourcePlatform||'התקנה אחרת';
      const rCount=risk.unreadable ? 'לא ניתן לקרוא' : (remoteInfo?.shiftCount||0);
      const damaged=risk.incomplete ? 'חלק מהנתונים במכשיר פגומים, והגיבוי מכאן לא יהיה מלא.' : '';
      if(silent){
        saveDriveBackupMeta({paused:drivePausedInfo(risk,remoteInfo)});
        renderCloudBackupStatus(`⚠️ גיבוי אוטומטי הושהה כדי לא לדרוס גיבוי מ־${src} (${risk.unreadable?rCount:rCount+' משמרות'}, ${when}). ${damaged?damaged+' ':''}לחץ «שחזר מהענן», «גבה עכשיו» או «נתק Google Drive».`);
        return null;
      }
      const msg=
        `⚠️ שים לב — הגנה מדריסת גיבוי!\n\n`
        +`בענן קיים גיבוי מ־${src}\n`
        +`תאריך: ${when}\n`
        +`משמרות בענן: ${rCount} · משמרות כאן: ${localCount}\n`
        +(damaged?`${damaged}\n`:'')
        +`\nהאם אתה בטוח שברצונך לדרוס את הגיבוי שבענן בנתונים מכאן?\n`
        +`(כדי לקבל את הנתונים מהענן — לחץ «ביטול» ואז «שחזר מהענן».)`;
      assertUnlocked(); // ייתכן שננעלה בזמן ההורדה
      if(!confirm(msg)){
        renderCloudBackupStatus('הגיבוי בוטל — הגיבוי בענן נשמר ללא שינוי');
        return null;
      }
      replaces=file.id;
    }else{
      known={lastSyncedCloudModifiedAt:file.modifiedTime};
      // שום דבר לא השתנה: עוד עותק זהה רק היה דוחק החוצה גרסאות קודמות
      if(JSON.stringify(remoteInfo.payload.data)===JSON.stringify(payload.data)){
        saveDriveBackupMeta({...known,lastBackupAt:new Date().toISOString(),paused:null});
        renderCloudBackupStatus('הגיבוי הושלם (אין שינויים מאז הגיבוי הקודם)');
        return file;
      }
    }
  }

  if(!silent) renderCloudBackupStatus('מגבה...');
  // ל-Drive אין כתיבה מותנית. בדיקה חוזרת צמוד להעלאה מצמצמת את החלון שבו מכשיר אחר כתב בינתיים.
  const latest=await findDriveBackup();
  if(latest?.id!==file?.id || latest?.modifiedTime!==file?.modifiedTime) throw new Error('הגיבוי בענן השתנה בינתיים ממקום אחר, ולא נדרס. נסה שוב.');
  // נרשם לפני ההעלאה: אם התשובה לא תגיע, הגיבוי הבא יזהה שהקובץ בענן הוא שלנו
  try{ saveDriveBackupMeta({...known,lastUploadExportedAt:payload.exportedAt}); }catch(_){}
  const text=JSON.stringify(payload);
  const uploaded=await createDriveBackup(payload,text,{incomplete,replaces:replaces||meta.pendingReplaces||''});
  await verifyDriveBackup(uploaded,text);
  const nowIso=new Date().toISOString();
  const wasReset=getDriveBackupMeta().lastUploadExportedAt===''; // הנתונים במכשיר נמחקו או הוחלפו בזמן ההעלאה
  saveDriveBackupMeta({
    connected:true,
    autoBackup:meta.autoBackup===false?false:true,
    lastBackupAt:nowIso,
    paused:null,
    pendingReplaces:'',
    ...(wasReset?{}:{lastSyncedCloudModifiedAt:uploaded?.modifiedTime||nowIso})
  });
  await afterDriveBackupSaved(uploaded).catch(e=>console.error('Drive backup cleanup failed',e));
  renderCloudBackupStatus('הגיבוי הושלם');
  return uploaded;
}

// fetch נכשל עם TypeError כשאין רשת
function driveErrorText(e,fallback){
  return e instanceof TypeError ? 'אין חיבור ל-Google Drive. בדוק את החיבור לאינטרנט ונסה שוב.' : e?.message||fallback;
}

// כל הערכים מחושבים לפני שנוגעים באחסון, ואז נכתבים יחד.
function applyBackupPayload(payload,driveMeta){
  assertUnlocked(); // ייתכן שננעלה בזמן שחלון האישור היה פתוח
  assertBackupRecords(payload);
  const changes={...backupToStorage(payload.data),...(driveMeta?driveMetaChange(driveMeta):forgetCloudBackupChange())};
  if(shiftsStorageBroken) replaceDamagedShifts(changes);
  else writeAllOrNothing(changes);
}

// שדה שאינו בגיבוי (או שאינו מהסוג הנכון) אינו משתנה במכשיר.
function backupToStorage(data,links){
  const isObject=v=>!!v && typeof v==='object' && !Array.isArray(v);
  const changes={
    [KEY_SHIFTS]:JSON.stringify(dedupeShifts(data.shifts,links)),
    [KEY_SETTINGS]:JSON.stringify(data.settings),
    [KEY_PAYSLIPS]:JSON.stringify(data.payslips)
  };
  if(data.ddTables!==undefined){
    changes[KEY_DD_TABLES]=JSON.stringify(normalizeDdTables(data.ddTables));
    changes[KEY_DD_TABLES_PREV]=null;
  }
  if(Array.isArray(data.personalEvents)) changes[PERSONAL_EVENTS_KEY]=JSON.stringify(data.personalEvents);
  if(isObject(data.calendarPrefs)) changes[CALENDAR_PREFS_KEY]=JSON.stringify(data.calendarPrefs);
  if(isObject(data.theme)) changes[APP_THEME_KEY]=JSON.stringify(data.theme);
  if(isObject(data.fonts)) changes[APP_FONT_KEY]=JSON.stringify(data.fonts);
  if(Number.isFinite(Number(data.netGoal))) changes[APP_GOAL_KEY]=JSON.stringify(Math.max(0,Math.round(Number(data.netGoal))));
  if(isObject(data.leaveBalance)) changes[APP_LEAVE_BAL_KEY]=JSON.stringify(data.leaveBalance);
  if(Array.isArray(data.reportTemplates)) changes[APP_REPORT_TPL_KEY]=JSON.stringify(data.reportTemplates);
  if(data.appMode==='salary' || data.appMode==='full') changes[APP_MODE_KEY]=data.appMode;
  return changes;
}

async function restoreFromDrive(){
  try{
    return await runDriveRestore();
  }catch(e){
    if(e?.recovery) throw e;
    throw recoveryError(driveErrorText(e,'השחזור מ-Google Drive נכשל.')+' '+RECOVERY_UNCHANGED);
  }
}

async function runDriveRestore(){
  renderCloudBackupStatus('מחפש גיבוי בענן...');
  const file=await findDriveBackup();
  if(!file){
    renderCloudBackupStatus('לא נמצא גיבוי בענן');
    alert('לא נמצא עדיין גיבוי של Salary App ב-Google Drive.');
    return;
  }
  const remoteInfo=await inspectDriveBackupFile(file);
  const payload=remoteInfo?.payload;
  if(!validateBackupPayload(payload)) throw new Error('קובץ הגיבוי בענן אינו תקין או אינו שייך לאפליקציה הזו.');
  assertUnlocked(); // ייתכן שננעלה בזמן ההורדה
  assertBackupRecords(payload);
  const localCount=Array.isArray(shifts)?shifts.length:0;
  const when=remoteInfo?.modifiedTime ? `\nתאריך גיבוי: ${formatBackupDate(remoteInfo.modifiedTime)}` : '';
  const src=remoteInfo?.sourcePlatform ? `\nמקור הגיבוי: ${remoteInfo.sourcePlatform}` : '';
  const counts=`\nמשמרות בענן: ${remoteInfo?.shiftCount||0} · משמרות כאן: ${localCount}`;
  if(!confirm(`השחזור מהענן יחליף את הנתונים הקיימים באפליקציה.${src}${when}${counts}\n\nלהמשיך?`)){
    renderCloudBackupStatus('השחזור בוטל');
    return;
  }
  applyBackupPayload(payload,{
    connected:true,
    paused:null,
    lastCloudRestoreAt:new Date().toISOString(),
    lastSyncedCloudModifiedAt:remoteInfo?.modifiedTime||new Date().toISOString()
  });
  alert('השחזור מהענן הושלם בהצלחה. האפליקציה תיטען מחדש.');
  location.reload();
}

/* ---------------- גרסאות קודמות: לוגיקה בלבד (T-17) ---------------- */
// הממשק קורא רק ל-window.driveVersions. החוזה: docs/DRIVE-VERSIONS-CONTRACT.md.
// אין כאן HTML. המחרוזות שמוחזרות מהגיבוי אינן מהימנות, ועל הממשק לברוח אותן.
let driveComparison=null; // ההשוואה שהמשתמש רואה; רק אותה אפשר לשחזר

const versionsError=(code,message,extra={})=>({ok:false,code,message,...extra});
function versionsProblem(e){
  if(e?.recovery) return versionsError('failed',e.message);
  if(e instanceof TypeError) return versionsError('offline',driveErrorText(e));
  const code=e?.status===401 ? 'auth' : e?.status===404 ? 'not_found' : 'failed';
  return versionsError(code,code==='not_found' ? 'הגיבוי כבר לא נמצא ב-Google Drive.' : driveErrorText(e,'הפעולה מול Google Drive נכשלה.'));
}
const LOCKED_MESSAGE='האפליקציה נעולה. יש לאמת זהות ולנסות שוב. '+RECOVERY_UNCHANGED;

// '' או התשובה שמונעת את הפעולה. הקריאה ל-ensureDriveAccess חייבת להישאר לפני כל await.
async function versionsBlocked(){
  if(!getDriveBackupMeta().connected) return versionsError('not_connected','Google Drive אינו מחובר.');
  if(readRestoreJournal()) return versionsError('failed','שחזור קודם עדיין לא הסתיים. טען מחדש את האפליקציה ונסה שוב.');
  if(!await ensureDriveAccess()) return versionsError('auth','צריך להתחבר מחדש ל-Google Drive.');
  return requireUnlocked() ? '' : versionsError('locked',LOCKED_MESSAGE);
}

// פרטים מהרשימה בלבד, בלי להוריד קבצים. כשהחתימה לא תואמת (למשל גרסה ישנה כתבה מעליו) הפרטים לא ידועים.
function versionItem(file,latestId,held){
  const info=file.appProperties||{};
  const trusted=!!info.sha256 && info.sha256===file.sha256Checksum;
  const count=Number(info.shiftCount);
  return {
    id:String(file.id),
    modifiedAt:String(file.modifiedTime||''),
    isLatest:file.id===latestId,
    readable:!isEmptyDriveFile(file),
    shiftCount:trusted && Number.isInteger(count) && count>=0 ? count : null,
    platform:trusted && info.platform ? String(info.platform).slice(0,60) : null,
    device:trusted && info.deviceId ? (info.deviceId===getDriveDeviceId() ? 'this' : 'other') : null,
    partial:!!info.incomplete,
    keptUntil:held.has(file.id) ? new Date(held.get(file.id)).toISOString() : null
  };
}

async function listVersions(){
  try{
    const blocked=await versionsBlocked();
    if(blocked) return blocked;
    const files=[];
    let next='', partialError='';
    do{
      try{
        const page=await listDriveBackups(next);
        files.push(...page.files);
        next=page.next;
      }catch(e){
        if(!files.length) throw e;
        partialError=versionsProblem(e).message; // מה שכבר נטען נשאר
        break;
      }
    }while(next);
    assertUnlocked();
    const latest=files.find(f=>!isEmptyDriveFile(f));
    const held=heldDriveBackups(files,Date.parse(latest?.modifiedTime)||Date.now());
    return {ok:true,items:files.map(f=>versionItem(f,latest?.id,held)),partialError};
  }catch(e){ return versionsProblem(e); }
}

const FIELD_LABELS={start:'שעות',end:'שעות',splitEnd1:'שעות',splitStart2:'שעות',splitEnd2:'שעות',splitDidNotReturn:'שעות',
  breakMin:'הפסקה',notes:'הערה',dayType:'סוג היום',leavePayPct:'סוג היום',trips:'סיבובים',reports:'דיווחים',approvals:'אישורים',
  plannedEvents:'שיוך DD',ddPlanSnapshot:'שיוך DD',line:'שיוך DD',ddType:'שיוך DD',ddNumber:'שיוך DD',
  bonus:'בונוס',extraLoopType:'תוספות',nightLineType:'תוספות'};
const FIELD_DEFAULTS={dayType:'auto',extraLoopType:'none',nightLineType:'none'};
function changedShiftFields(a,b){
  const value=(sh,k)=>({[k]:sh[k]===FIELD_DEFAULTS[k] ? undefined : sh[k]});
  const differs=k=>!hasAllInfoOf(value(a,k),value(b,k)) || !hasAllInfoOf(value(b,k),value(a,k));
  const keys=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>!TECHNICAL_FIELDS.shift.includes(k) && differs(k));
  return [...new Set(keys.map(k=>FIELD_LABELS[k]||'פרטים נוספים'))];
}

function versionShift(sh){
  const count=list=>Array.isArray(list) ? list.length : 0;
  const leave=isLeaveShift(sh);
  const range=(from,to)=>from||to ? `${from||''}–${to||''}` : '';
  const split=sh.dayType==='split';
  const hours=leave ? '' : [range(sh.start,split ? sh.splitEnd1||sh.end : sh.end),split ? range(sh.splitStart2,sh.splitEnd2) : ''].filter(Boolean).join(' / ');
  return {date:String(sh.date||''),hours:String(hours),leaveLabel:leave ? leaveTypeLabel(sh.dayType) : '',
    trips:count(sh.trips),reports:count(sh.reports),approvals:count(sh.approvals),hasNote:!!sh.notes};
}

// התאמה: קודם לפי מזהה, אחר כך תוכן זהה, ולבסוף אותו תאריך ואותן שעות.
function diffShiftLists(now,after){
  const left=new Set(now), pairs=new Map();
  const byId=new Map(now.filter(sh=>sh?.id).map(sh=>[sh.id,sh]));
  const byDate=new Map();
  now.forEach(sh=>{ if(!byDate.has(sh?.date)) byDate.set(sh?.date,[]); byDate.get(sh?.date).push(sh); });
  const match=find=>after.forEach(b=>{
    if(pairs.has(b)) return;
    const a=find(b);
    if(a && left.delete(a)) pairs.set(b,a);
  });
  match(b=>b.id ? byId.get(b.id) : null);
  match(b=>(byDate.get(b.date)||[]).find(a=>left.has(a) && !changedShiftFields(a,b).length));
  match(b=>(byDate.get(b.date)||[]).find(a=>left.has(a) && a.start===b.start && a.end===b.end));
  const newestFirst=(a,b)=>String(b.date).localeCompare(String(a.date));
  const changed=[], added=[];
  let same=0;
  after.forEach(b=>{
    const a=pairs.get(b);
    if(!a){ added.push(versionShift(b)); return; }
    const fields=changedShiftFields(a,b);
    if(fields.length) changed.push({date:String(b.date),now:versionShift(a),after:versionShift(b),fields});
    else same++;
  });
  return {onlyHere:[...left].map(versionShift).sort(newestFirst),changed:changed.sort(newestFirst),added:added.sort(newestFirst),same};
}

function buildComparison(payload,item){
  const changes=backupToStorage(payload.data,new Map()); // בדיוק מה שהשחזור יכתוב
  const parse=raw=>{ try{ return raw===null || raw===undefined ? undefined : JSON.parse(raw); }catch(_){ return null; } };
  const stable=v=>JSON.stringify(v,(k,x)=>x && typeof x==='object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(key=>[key,x[key]])) : x);
  const same=(a,b)=>stable(a)===stable(b) || (a!==null && isBlankValue(a) && isBlankValue(b));
  const stored=k=>parse(localStorage.getItem(k));
  const differing=(a,b)=>[...new Set([...Object.keys(a||{}),...Object.keys(b||{})])].filter(k=>!same(a?.[k],b?.[k])).length;

  const damaged=shiftsStorageBroken || !readStoredShifts().ok;
  const nowShifts=damaged ? [] : readStoredShifts().list;
  const afterShifts=JSON.parse(changes[KEY_SHIFTS]);
  const range=list=>{
    const dates=list.map(sh=>sh?.date).filter(Boolean).sort();
    return dates.length ? {from:dates[0],to:dates[dates.length-1]} : null;
  };
  const group=(key,size)=>{
    if(changes[key]===undefined) return {inBackup:false,now:size(stored(key)),after:size(stored(key)),changed:0};
    const a=stored(key), b=parse(changes[key]);
    return {inBackup:true,now:size(a),after:size(b),changed:differing(a,b)};
  };
  const length=v=>v && typeof v==='object' ? Object.keys(v).length : 0;

  const shiftsDiff=damaged ? null : diffShiftLists(nowShifts,afterShifts);
  const payslips=group(KEY_PAYSLIPS,length);
  const personalEvents=group(PERSONAL_EVENTS_KEY,length);
  const settingsChanged=differing(stored(KEY_SETTINGS),parse(changes[KEY_SETTINGS]));
  const ddTables=changes[KEY_DD_TABLES]===undefined ? 'not_in_backup'
    : stable(normalizeDdTables(stored(KEY_DD_TABLES)||{}))===stable(parse(changes[KEY_DD_TABLES])) ? 'same' : 'different';
  const preferenceKeys=[APP_THEME_KEY,APP_FONT_KEY,APP_GOAL_KEY,APP_LEAVE_BAL_KEY,APP_REPORT_TPL_KEY,CALENDAR_PREFS_KEY];
  let preferencesChanged=preferenceKeys.filter(k=>changes[k]!==undefined && !same(stored(k),parse(changes[k]))).length;
  if(changes[APP_MODE_KEY]!==undefined && changes[APP_MODE_KEY]!==getAppMode()) preferencesChanged++;
  const preferencesMissing=[...preferenceKeys,APP_MODE_KEY].filter(k=>changes[k]===undefined).length;

  const identical=!damaged && !shiftsDiff.onlyHere.length && !shiftsDiff.changed.length && !shiftsDiff.added.length
    && !payslips.changed && !personalEvents.changed && !settingsChanged && ddTables!=='different' && !preferencesChanged;
  return {
    comparison:{
      item,
      identical,
      warnings:{emptyBackup:!afterShifts.length && (damaged || !!nowShifts.length),partialBackup:item.partial,localDamaged:damaged},
      shiftCount:{now:damaged ? null : nowShifts.length,after:afterShifts.length},
      dateRange:{now:damaged ? null : range(nowShifts),after:range(afterShifts)},
      shifts:shiftsDiff,
      payslips,
      personalEvents,
      settingsChanged,
      ddTables,
      preferences:{changed:preferencesChanged,notInBackup:preferencesMissing},
      downloadBlocked:backupBlockedReason()
    },
    seen:Object.fromEntries(Object.keys(changes).map(k=>[k,localStorage.getItem(k)]))
  };
}

async function compareVersion(id){
  driveComparison=null;
  try{
    const blocked=await versionsBlocked();
    if(blocked) return blocked;
    const files=await listAllDriveBackups();
    const file=files.find(f=>f.id===id);
    if(!file) return versionsError('not_found','הגיבוי כבר לא נמצא ב-Google Drive.');
    const latest=files.find(f=>!isEmptyDriveFile(f));
    const payload=isEmptyDriveFile(file) ? null : (await inspectDriveBackupFile(file)).payload;
    assertUnlocked(); // ייתכן שננעלה בזמן ההורדה
    if(!validateBackupPayload(payload)) return versionsError('unreadable','לא ניתן לקרוא את הגיבוי הזה, ולכן אי אפשר לשחזר אותו.');
    try{ assertBackupRecords(payload); }
    catch(e){ return versionsError('bad_record',e.message); }
    const item=versionItem(file,latest?.id,heldDriveBackups(files,Date.parse(latest?.modifiedTime)||Date.now()));
    // פרטים שלא היו ברשימה ידועים עכשיו מתוך הקובץ עצמו
    item.shiftCount=payload.data.shifts.length;
    item.platform=item.platform||(payload.sourcePlatform ? String(payload.sourcePlatform).slice(0,60) : null);
    item.device=item.device||(payload.sourceDeviceId ? (payload.sourceDeviceId===getDriveDeviceId() ? 'this' : 'other') : null);
    const built=buildComparison(payload,item);
    const token=`${id}:${Date.now()}:${Math.random().toString(36).slice(2,8)}`;
    driveComparison={token,payload,item,latest,seen:built.seen};
    return {ok:true,token,comparison:built.comparison};
  }catch(e){ return versionsProblem(e); }
}

// משחזר בדיוק את מה שהוצג. אחרי הצלחה מוצגת הודעה והאפליקציה נטענת מחדש.
async function restoreVersion(token){
  try{
    if(!requireUnlocked()) return versionsError('locked',LOCKED_MESSAGE);
    const current=driveComparison;
    if(!current || current.token!==token) return versionsError('stale','צריך לפתוח את ההשוואה מחדש. '+RECOVERY_UNCHANGED);
    if(Object.entries(current.seen).some(([k,v])=>localStorage.getItem(k)!==v)){
      const built=buildComparison(current.payload,current.item);
      current.seen=built.seen;
      return versionsError('changed','הנתונים במכשיר השתנו, וההשוואה עודכנה. '+RECOVERY_UNCHANGED,{token,comparison:built.comparison});
    }
    const {latest,item,payload}=current;
    // המשתמש בחר לחזור לגרסה קודמת: הגיבוי הבא נשמר כקובץ חדש, ומה שהיה החדש ביותר מוגן 90 יום
    applyBackupPayload(payload,{
      connected:true,
      paused:null,
      lastCloudRestoreAt:new Date().toISOString(),
      lastSyncedCloudModifiedAt:latest?.modifiedTime||item.modifiedAt,
      pendingReplaces:latest && latest.id!==item.id ? latest.id : ''
    });
    driveComparison=null;
    alert('השחזור הושלם בהצלחה. האפליקציה תיטען מחדש.');
    location.reload();
    return {ok:true};
  }catch(e){ return versionsProblem(e); }
}

window.driveVersions=Object.freeze({list:listVersions,compare:compareVersion,restore:restoreVersion,downloadCurrent:downloadBackupJson});

function maybeRunDailyCloudBackup(){
  const meta=getDriveBackupMeta();
  if(!meta.connected || meta.autoBackup===false) return;
  const last=Date.parse(meta.lastBackupAt||'')||0;
  if(Date.now()-last < 24*60*60*1000) return;
  requestDriveAccess('autoBackup',false);
}

function setupGoogleDriveBackup(){
  renderCloudBackupStatus();
  if($('connectDriveBtn')) $('connectDriveBtn').onclick=()=>requestDriveAccess('connect',true);
  if($('cloudBackupBtn')) $('cloudBackupBtn').onclick=async()=>{
    try{ await requestDriveAccess('backup',true); }
    catch(e){ alert(e.message); }
  };
  if($('cloudRestoreBtn')) $('cloudRestoreBtn').onclick=async()=>{
    try{ await requestDriveAccess('restore',true); }
    catch(e){ renderCloudBackupStatus(e.message); alert(e.message); }
  };
  if($('disconnectDriveBtn')) $('disconnectDriveBtn').onclick=()=>disconnectGoogleDrive();
  $('driveAutoBackupToggle')?.addEventListener('change',e=>{
    saveDriveBackupMeta({autoBackup:!!e.target.checked});
    if(typeof hapticFeedback==='function') hapticFeedback('tick');
  });
  setTimeout(()=>{
    if(typeof isRunningNativeApp==='function' && isRunningNativeApp()){
      setTimeout(maybeRunDailyCloudBackup,1200);
      return;
    }
    let tries=0;
    const timer=setInterval(()=>{
      tries++;
      if(initDriveTokenClient() || tries>=20){
        clearInterval(timer);
        setTimeout(maybeRunDailyCloudBackup,500);
      }
    },250);
  },200);
}

function downloadBackupJson(){
  if(!requireUnlocked()) return;
  const blocked=backupBlockedReason();
  const payload=blocked ? null : buildBackupPayload();
  const reason=blocked || backupBlockedReason();
  if(reason){
    alert('אי אפשר ליצור גיבוי: '+reason);
    return;
  }
  const json=JSON.stringify(payload,null,2);
  const now=new Date();
  const stamp=[
    now.getFullYear(),
    String(now.getMonth()+1).padStart(2,'0'),
    String(now.getDate()).padStart(2,'0')
  ].join('-');
  const filename=`salary-app-backup-${stamp}.json`;
  if(window.SalaryNativeBridge?.isNative() && typeof window.SalaryNativeBridge.saveAndShareFile==='function'){
    window.SalaryNativeBridge.saveAndShareFile(filename,json,'application/json',{share:true,saveToDownloads:true}).then(res=>{
      if(res?.ok){
        hapticFeedback('success');
        if(res.savedToDownloads){
          alert(`הגיבוי נשמר בתיקיית ההורדות (${res.filename}) ונפתח לשיתוף/שמירה.`);
        }
      }else{
        alert('לא ניתן היה לשמור את קובץ הגיבוי. נסה שוב.');
      }
    });
    return;
  }
  const blob=new Blob([json],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function validateBackupPayload(payload){
  if(!payload || typeof payload!=='object') return false;
  if(payload.app!=='salary-work-hours') return false;
  if(Number(payload.backupVersion)!==1) return false;
  if(!payload.data || typeof payload.data!=='object') return false;
  if(!Array.isArray(payload.data.shifts)) return false;
  if(!payload.data.settings || typeof payload.data.settings!=='object' || Array.isArray(payload.data.settings)) return false;
  if(!payload.data.payslips || typeof payload.data.payslips!=='object' || Array.isArray(payload.data.payslips)) return false;
  if(payload.data.ddTables!==undefined && (!payload.data.ddTables || typeof payload.data.ddTables!=='object' || Array.isArray(payload.data.ddTables))) return false;
  return true;
}

// רק מה שמשבית מסכים נפסל (תאריך או שעות חסרים, רשומות ריקות). שדות לא מוכרים ושדות חסרים בגיבוי ישן עוברים.
function assertBackupRecords(payload){
  const isRecord=v=>!!v && typeof v==='object' && !Array.isArray(v);
  const allRecords=v=>!Array.isArray(v) || v.every(isRecord);
  const isTime=v=>typeof v==='string' && (v==='' || /^\d{1,2}:\d{2}/.test(v));
  const list=payload.data.shifts;
  const bad=list.findIndex(sh=>!isRecord(sh) || !/^\d{4}-\d{2}-\d{2}$/.test(sh.date)
    || (!isLeaveShift(sh) && !(isTime(sh.start) && isTime(sh.end)))
    || !allRecords(sh.trips) || !allRecords(sh.reports));
  if(bad>=0) throw recoveryError(`קובץ הגיבוי פגום: משמרת ${bad+1} מתוך ${list.length} אינה תקינה${/^\d{4}-\d{2}-\d{2}$/.test(list[bad]?.date) ? ` (${formatDateHe(list[bad].date)})` : ''}. השחזור לא בוצע. ${RECOVERY_UNCHANGED}`);
  if(!allRecords(payload.data.personalEvents)) throw recoveryError('קובץ הגיבוי פגום: אירוע ביומן האישי אינו תקין. השחזור לא בוצע. '+RECOVERY_UNCHANGED);
}

async function restoreBackupFromFile(file){
  try{
    assertUnlocked();
    const text=await file.text();
    const payload=JSON.parse(text);

    if(!validateBackupPayload(payload)){
      alert('קובץ הגיבוי אינו תקין או שאינו שייך לאפליקציה הזו.');
      return;
    }
    assertUnlocked(); // ייתכן שננעלה בזמן קריאת הקובץ
    assertBackupRecords(payload);

    if(!confirm('השחזור יחליף את הנתונים הקיימים באפליקציה בנתונים שבקובץ הגיבוי. להמשיך?')){
      return;
    }

    applyBackupPayload(payload);

    alert('השחזור הושלם בהצלחה. האפליקציה תיטען מחדש.');
    location.reload();
  }catch(e){
    if(e?.recovery){ setRecoveryStatus(e.message); alert(e.message); return; }
    alert('לא ניתן לקרוא את קובץ הגיבוי. ודא שזה קובץ JSON תקין.');
  }
}

$('backupBtn').onclick=downloadBackupJson;
$('restoreBtn').onclick=()=>$('restoreFile').click();
$('restoreFile').addEventListener('change',()=>{
  const file=$('restoreFile').files && $('restoreFile').files[0];
  if(file) restoreBackupFromFile(file);
  $('restoreFile').value='';
});

setupGoogleDriveBackup();

function applyValuesToSettingInputs(map){
  Object.entries(map||{}).forEach(([id,val])=>{
    const el=$(id);
    if(!el) return;
    if(el.type==='checkbox') el.checked=!!val;
    else el.value=String(val??'');
  });
}

function renderAll(){
  if(typeof renderShifts==='function') renderShifts();
  if(typeof renderSummary==='function') renderSummary();
  if(typeof renderPayslipComparison==='function') renderPayslipComparison();
  if(typeof renderTodayDashboard==='function') renderTodayDashboard();
  if(typeof renderLeaveBalanceUi==='function') renderLeaveBalanceUi();
  if(typeof renderDashboard==='function') renderDashboard();
}
window.renderAll=renderAll;

function resetAppSettingsOnly(){
  if(!confirmUnlocked('לאפס את הגדרות האפליקציה (מראה וצבע, גדלי טקסט, מסך ראשי, רטט, התראות ולוחות שנה) לברירת המחדל?\n\nהמשמרות ותעריפי השכר שלך יישמרו ללא שינוי.')) return;
  [
    APP_THEME_KEY, APP_ANIM_KEY, APP_FONT_KEY, CALENDAR_PREFS_KEY,
    APP_GOAL_KEY, APP_LEAVE_BAL_KEY, APP_REPORT_TPL_KEY
  ].forEach(k=>{ try{ localStorage.removeItem(k); }catch(_){} });

  const current=readStoredSettings();
  const next={...current, ...DEFAULT_GENERAL_PREF_VALUES};
  delete next.homeLayout;
  delete next.analyticsChartLayout;
  delete next.lineOperationalSettings;
  delete next.notificationPreferences;
  delete next.reportTypes;
  localStorage.setItem(KEY_SETTINGS, JSON.stringify(next));

  applyValuesToSettingInputs(DEFAULT_GENERAL_PREF_VALUES);
  applyAppTheme();
  applyAppFonts();
  applyCalendarPrefsUi();
  loadSettings();
  if(typeof loadNotificationPreferencesUi==='function') loadNotificationPreferencesUi();
  if(typeof syncHapticsUi==='function') syncHapticsUi();
  if(typeof syncLeaveBalanceSettingsUi==='function') syncLeaveBalanceSettingsUi();
  clearSettingsDirty();
  renderAll();
  window.SalaryNativeBridge?.syncAll();
  if(typeof hapticFeedback==='function') hapticFeedback('success');
  alert('הגדרות האפליקציה אופסו לברירת המחדל. המשמרות ותעריפי השכר נשמרו.');
}

function resetSalaryRatesOnly(){
  if(!confirmUnlocked('לאפס את כל תעריפי השכר, התוספות, המסים והניכויים (כולל פנסיה וקרן השתלמות) לערכי ברירת המחדל?\n\nהמשמרות ושאר ההגדרות יישמרו ללא שינוי.')) return;
  const current=readStoredSettings();
  const next={...current, ...DEFAULT_SALARY_RATE_VALUES};
  localStorage.setItem(KEY_SETTINGS, JSON.stringify(next));
  applyValuesToSettingInputs(DEFAULT_SALARY_RATE_VALUES);
  clearSettingsDirty();
  renderShifts();
  renderSummary();
  renderTodayDashboard();
  if(typeof renderDashboard==='function') renderDashboard();
  window.SalaryNativeBridge?.syncAll();
  if(typeof hapticFeedback==='function') hapticFeedback('success');
  alert('תעריפי השכר אופסו לברירת המחדל.');
}

function resetShiftsOnly(){
  if(!confirmUnlocked('למחוק את כל המשמרות השמורות (כולל סיבובים, דוחות נהג ואישורים)?\n\nההגדרות ותעריפי השכר שלך יישמרו. מומלץ ליצור גיבוי לפני המחיקה.')) return;
  try{ forgetCloudBackup(); }catch(_){}
  shifts=[];
  try{ localStorage.setItem(KEY_SHIFTS,'[]'); }catch(_){}
  try{ localStorage.removeItem(PRE_TRIP_NOTIF_SENT_KEY); }catch(_){}
  if(typeof selectedShiftIds!=='undefined' && selectedShiftIds?.clear) selectedShiftIds.clear();
  renderAll();
  window.SalaryNativeBridge?.syncAll();
  if(typeof syncActiveTripNotification==='function') syncActiveTripNotification({alertOnNew:false,forceSilent:true});
  if(typeof hapticFeedback==='function') hapticFeedback('warn');
  alert('כל המשמרות נמחקו. ההגדרות ותעריפי השכר נשמרו.');
}

function resetAllAppData(){
  if(!confirmUnlocked('לאפס את האפליקציה לחלוטין (הגדרות, תעריפי שכר, משמרות, תלושים, אירועים וטבלאות)?\n\nלאחר האיפוס ייפתח מחדש מסך ההגדרה הראשונית.')) return;
  try{ forgetCloudBackup(); }catch(_){}
  [
    RESTORE_JOURNAL_KEY, KEY_SHIFTS, KEY_SETTINGS, KEY_PAYSLIPS,
    PERSONAL_EVENTS_KEY, CALENDAR_PREFS_KEY, APP_THEME_KEY, APP_ANIM_KEY, APP_FONT_KEY,
    APP_GOAL_KEY, APP_LEAVE_BAL_KEY, APP_REPORT_TPL_KEY,
    KEY_DD_TABLES, KEY_DD_TABLES_PREV, KEY_DD_SERVER_VERSION,
    BIOMETRIC_LOCK_KEY, APP_MODE_KEY, KEY_ACTIVE_MONTH, PRE_TRIP_NOTIF_SENT_KEY,
    'salaryApp.androidAppPromptDismissed.v1'
  ].forEach(k=>{ try{ localStorage.removeItem(k); }catch(_){} });
  try{ Object.keys(localStorage).filter(k=>k.startsWith(DAMAGED_SHIFTS_PREFIX)).forEach(k=>localStorage.removeItem(k)); }catch(_){}
  try{ sessionStorage.removeItem(LAST_ROUTE_SESSION_KEY); sessionStorage.removeItem(ACTIVE_TAB_SESSION_KEY); }catch(_){}
  clearAppUnlockSession();
  window.SalaryNativeBridge?.syncAll();
  location.hash='';
  location.reload();
}

$('resetAppSettingsOnlyBtn')?.addEventListener('click',resetAppSettingsOnly);
$('resetSalaryRatesOnlyBtn')?.addEventListener('click',resetSalaryRatesOnly);
$('resetShiftsOnlyBtn')?.addEventListener('click',resetShiftsOnly);
$('clearBtn')?.addEventListener('click',resetAllAppData);
window.resetAppSettingsOnly=resetAppSettingsOnly;
window.resetSalaryRatesOnly=resetSalaryRatesOnly;
window.resetShiftsOnly=resetShiftsOnly;
window.resetAllAppData=resetAllAppData;

function dayNameHe(dateStr){
  try{
    return new Intl.DateTimeFormat('he-IL',{weekday:'long'}).format(new Date(dateStr+'T12:00:00'));
  }catch(e){
    return '';
  }
}

function formatDateHe(dateStr){
  const [y,m,d]=(dateStr||'').split('-');
  return y&&m&&d ? `${d}/${m}/${y}` : dateStr;
}

function escapeHtml(v){
  return String(v??'')
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;')
    .replaceAll('>','&gt;')
    .replaceAll('"','&quot;')
    .replaceAll("'","&#039;");
}

function specialDescription(sh){
  const parts=[];
  if(sh.extraLoopType==='half') parts.push('חצי סיבוב');
  if(sh.extraLoopType==='full') parts.push('סיבוב');
  if(sh.nightLineType==='to2') parts.push('קווי לילה עד 02:00');
  if(sh.nightLineType==='to3') parts.push('קווי לילה עד 03:00');
  if(sh.nightLineType==='over3') parts.push('קווי לילה מעל 03:00');
  return parts.join(', ');
}

function exportMonthlyPdf(){
  const month=$('monthFilter').value;
  const filtered=(month?shifts.filter(s=>s.date.startsWith(month)):shifts)
    .slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.start||'').localeCompare(String(b.start||'')));
  const travelInfo=monthlyTravelForShifts(filtered);

  if(!filtered.length){
    alert('אין משמרות בחודש שנבחר.');
    return;
  }

  const suspects=suspectedDuplicates();
  const payCheckText=hasSuspectedDuplicates(filtered)?' · לבדיקה':'';
  const rows=filtered.map(sh=>{
    const c=calcShift(sh);
    const specialText=specialDescription(sh);
    const extraPayments=c.travel+c.perDiem+c.specialPay+c.bonus+c.nightExtra;
    const shiftTitle=c.isLeave
      ? `${escapeHtml(leaveTypeLabel(c.type))} (${c.leavePayPct}%)`
      : `${escapeHtml(sh.start||'—')}-${escapeHtml(sh.end||'—')}`;
    return `
      <tr>
        <td>${escapeHtml(formatDateHe(sh.date))}</td>
        <td>${escapeHtml(dayNameHe(sh.date))}</td>
        <td>
          ${shiftTitle}
          ${(!c.isLeave && sh.ddType && sh.ddNumber!=='')?`<div class="small">${escapeHtml(displayShiftDd(sh))}</div>`:''}${sh.notes?`<div class="small">${escapeHtml(sh.notes)}</div>`:''}${suspects.has(sh)?'<div class="small">⚠ חשד לכפילות · נספרת בשכר</div>':''}
        </td>
        <td>${fmtMin(c.grossMinutes)}</td>
        <td>${fmtMin(c.regMin)}</td>
        <td>${fmtMin(c.ot1Min)}</td>
        <td>${fmtMin(c.ot2Min)}</td>
        <td>${fmtMin(c.nightMin)}</td>
        <td>${currency(c.regPay)}</td>
        <td>${currency(c.ot1Pay+c.ot2Pay)}</td>
        <td>
          ${currency(extraPayments)}
          ${specialText?`<div class="small">${escapeHtml(specialText)}</div>`:''}
        </td>
        <td class="total">${currency(c.pay)}</td>
      </tr>`;
  }).join('');

  const totals={
    grossMinutes:0,regMin:0,ot1Min:0,ot2Min:0,nightMin:0,
    regPay:0,otPay:0,nightExtra:0,travel:0,perDiem:0,specialPay:0,bonus:0,pay:0
  };

  filtered.forEach(sh=>{
    const c=calcShift(sh);
    totals.grossMinutes+=c.grossMinutes;
    totals.regMin+=c.regMin;
    totals.ot1Min+=c.ot1Min;
    totals.ot2Min+=c.ot2Min;
    totals.nightMin+=c.nightMin;
    totals.regPay+=c.regPay;
    totals.otPay+=c.ot1Pay+c.ot2Pay;
    totals.nightExtra+=c.nightExtra;
    totals.perDiem+=c.perDiem;
    totals.specialPay+=c.specialPay;
    totals.bonus+=c.bonus;
    totals.pay+=c.pay-c.travel;
  });
  totals.travel=travelInfo.paid;
  totals.pay+=travelInfo.paid;

  const net=estimateNetDetails(totals.pay);
  const monthTitle=month
    ? new Intl.DateTimeFormat('he-IL',{month:'long',year:'numeric'}).format(new Date(month+'-01T12:00:00'))
    : 'כל התקופה';

  const reportHtml=`<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>דוח שעות ושכר - ${escapeHtml(monthTitle)}</title>
<style>
  @page{size:A4 landscape;margin:9mm}
  *{box-sizing:border-box}
  body{font-family:Arial,"Segoe UI",sans-serif;color:#111;margin:0;direction:rtl;font-size:10px}
  h1{font-size:20px;margin:0 0 4px}
  .sub{color:#555;margin-bottom:14px;font-size:11px}
  .summary{display:grid;grid-template-columns:repeat(5,1fr);gap:7px;margin-bottom:12px}
  .box{border:1px solid #d8dbe2;border-radius:8px;padding:8px}
  .box b{display:block;font-size:14px;margin-top:3px}
  table{width:100%;border-collapse:collapse;table-layout:auto}
  th,td{border:1px solid #d8dbe2;padding:5px 4px;text-align:center;vertical-align:middle}
  th{background:#f1f3f6;font-weight:700}
  tbody tr:nth-child(even){background:#fafafa}
  .small{font-size:8px;color:#555;margin-top:2px;line-height:1.25}
  .total{font-weight:700}
  .pay-summary{margin-top:12px;display:grid;grid-template-columns:repeat(4,1fr);gap:7px}
  .pay-summary .box{min-height:54px}
  .net{background:#111827;color:white;border-color:#111827}
  .note{margin-top:9px;font-size:8.5px;color:#666}
  @media print{
    body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    button{display:none!important}
  }
</style>
</head>
<body>
  <h1>דוח שעות ושכר</h1>
  <div class="sub">${escapeHtml(monthTitle)} · ${filtered.length} משמרות</div>
  ${duplicatePdfNote(filtered)}
  <div class="summary">
    <div class="box">סה"כ שעות<b>${fmtMin(totals.grossMinutes)}</b></div>
    <div class="box">שעות רגילות<b>${fmtMin(totals.regMin)}</b></div>
    <div class="box">125%<b>${fmtMin(totals.ot1Min)}</b></div>
    <div class="box">150%<b>${fmtMin(totals.ot2Min)}</b></div>
    <div class="box">שעות לילה<b>${fmtMin(totals.nightMin)}</b></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>תאריך</th>
        <th>יום</th>
        <th>משמרת</th>
        <th>סה"כ שעות</th>
        <th>רגילות</th>
        <th>125%</th>
        <th>150%</th>
        <th>לילה</th>
        <th>שכר רגיל</th>
        <th>שעות נוספות</th>
        <th>תשלומים נוספים</th>
        <th>סה"כ למשמרת</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="pay-summary">
    <div class="box">נסיעות<b>${currency(totals.travel)}</b><span class="small">${travelInfo.workDays} ימים × ${currency(travelInfo.perDay)}${travelInfo.cap>0?` · תקרה ${currency(travelInfo.cap)}`:''}</span></div>
    <div class="box">אש"ל<b>${currency(totals.perDiem)}</b></div>
    <div class="box">תוספות מיוחדות<b>${currency(totals.specialPay)}</b></div>
    <div class="box">תוספת לילה<b>${currency(totals.nightExtra)}</b></div>
    <div class="box">תוספות ידניות<b>${currency(totals.bonus)}</b></div>
    <div class="box">ברוטו מחושב${payCheckText}<b>${currency(totals.pay)}</b></div>
    <div class="box">מס הכנסה<b>${currency(net.tax)}</b></div>
    <div class="box">ביטוח לאומי<b>${currency(net.nationalInsurance)}</b></div>
    <div class="box">ביטוח בריאות<b>${currency(net.healthInsurance)}</b></div>
    <div class="box">פנסיה עובד<b>${currency(net.pension)}</b></div>
    <div class="box">קרן השתלמות (${net.studyFundPct}%)<b>${currency(net.studyFund)}</b></div>
    <div class="box">ניכוי ועד<b>${currency(net.unionDeduction)}</b></div>
    <div class="box net">נטו משוער${payCheckText}<b>${currency(net.net)}</b></div>
  </div>

  <div class="note">
    הדוח מבוסס על הנתונים וההגדרות שהוזנו באפליקציה. מס הכנסה, ביטוח לאומי וביטוח בריאות מחושבים לפי המדרגות שבהגדרות או לפי ברירת המחדל של 2026; הנטו עדיין משוער.
  </div>

<script>
  window.onload=()=>{ setTimeout(()=>window.print(),250); };
<\/script>
</body>
</html>`;

  if(typeof openPdfReportPreview==='function'){ openPdfReportPreview(reportHtml,`סיכום חודשי ${month||''}`); return; }
  if(window.SalaryNativeBridge?.printHtml && window.SalaryNativeBridge.printHtml(reportHtml,`סיכום חודשי ${month||''}`)) return;
  const reportWindow=window.open('','_blank');
  if(!reportWindow){
    alert('הדפדפן חסם את חלון הדוח. יש לאפשר חלונות קופצים ולנסות שוב.');
    return;
  }
  reportWindow.document.open();
  reportWindow.document.write(reportHtml);
  reportWindow.document.close();
}



// v36 — Customizable Today dashboard layout
let dashboardCalendarMonth='';

function localDateIso(d=new Date()){
  const y=d.getFullYear(), m=String(d.getMonth()+1).padStart(2,'0'), day=String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}
function addMonthsToYm(ym,delta){
  const [y,m]=ym.split('-').map(Number);
  const d=new Date(y,m-1+delta,1);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}
function monthLabelHe(ym){
  const [y,m]=ym.split('-').map(Number);
  return new Intl.DateTimeFormat('he-IL',{month:'long',year:'numeric'}).format(new Date(y,m-1,1));
}
function dashboardTotalsForList(list){
  const items=Array.isArray(list)?list:[];
  const travelInfo=monthlyTravelForShifts(items);
  let gross=0,minutes=0;
  items.forEach(sh=>{
    const c=calcShift(sh);
    minutes+=c.grossMinutes||0;
    gross+=(c.pay||0)-(c.travel||0);
  });
  gross+=travelInfo.paid;
  return {gross,minutes,count:items.length,travelInfo};
}
function shiftStatusText(sh){
  if(!sh) return '';
  if(isLeaveShift(sh)){
    const c=calcShift(sh);
    return `${leaveTypeLabel(sh.dayType)} · תשלום ${c.leavePayPct}%`;
  }
  if(!sh.start || !sh.end) return '';
  const now=new Date();
  const [y,m,d]=sh.date.split('-').map(Number);
  const [shh,smm]=sh.start.split(':').map(Number);
  const [ehh,emm]=sh.end.split(':').map(Number);
  const start=new Date(y,m-1,d,shh,smm,0,0);
  let end=new Date(y,m-1,d,ehh,emm,0,0);
  if(end<=start) end.setDate(end.getDate()+1);
  const mins=n=>Math.max(0,Math.round(n/60000));
  if(now<start){ const x=mins(start-now); return `המשמרת מתחילה בעוד ${Math.floor(x/60)}:${String(x%60).padStart(2,'0')}`; }
  if(now<=end){ const x=mins(end-now); return `במשמרת עכשיו · נשארו בערך ${Math.floor(x/60)}:${String(x%60).padStart(2,'0')}`; }
  return 'המשמרת הסתיימה';
}
function previousYm(ym){ return addMonthsToYm(ym,-1); }
function samePeriodList(ym,dayLimit){
  return shifts.filter(sh=>sh.date.startsWith(ym) && Number(sh.date.slice(8,10))<=dayLimit);
}
function pctDelta(current,previous){
  if(previous===0){
    if(current===0) return {text:'0%',cls:'same'};
    return {text:'▲ חדש',cls:'up'};
  }
  const pct=(current-previous)/previous*100;
  if(Math.abs(pct)<0.05) return {text:'0%',cls:'same'};
  return {text:`${pct>0?'▲ +':'▼ -'}${Math.abs(pct).toFixed(1)}%`,cls:pct>0?'up':'down'};
}
function setCompareDelta(id,current,previous){
  const d=pctDelta(current,previous), el=$(id);
  el.textContent=d.text;
  el.className=`comparison-delta ${d.cls}`;
}
function shortMonthLabel(ym){
  const [y,m]=ym.split('-').map(Number);
  return new Intl.DateTimeFormat('he-IL',{month:'short'}).format(new Date(y,m-1,1));
}
function historyMonths(endYm,count=6){
  const arr=[];
  for(let i=count-1;i>=0;i--) arr.push(addMonthsToYm(endYm,-i));
  return arr;
}
function compactBarCurrency(v){
  const n=Number(v)||0;
  if(n===0) return '₪0';
  if(Math.abs(n)>=1000) return `₪${(n/1000).toFixed(1).replace(/\.0$/,'')}k`;
  return `₪${Math.round(n)}`;
}
function compactBarHours(v){
  const n=Math.round((Number(v)||0)*10)/10;
  if(n===0) return '0ש׳';
  return Number.isInteger(n) ? `${n}ש׳` : `${n.toFixed(1)}ש׳`;
}
function renderMiniBarChart(containerId,rows,valueKey,formatter,currentYm,barFormatter){
  const el=$(containerId); if(!el) return;
  const max=Math.max(0,...rows.map(r=>Number(r[valueKey])||0));
  const fmtBar=barFormatter || formatter;
  const curRow=rows.find(r=>r.ym===currentYm) || rows[rows.length-1];
  const curValEl=el.closest('.chart-card')?.querySelector('[data-chart-current]');
  if(curValEl && curRow){
    curValEl.textContent=formatter(Number(curRow[valueKey])||0);
  }
  el.innerHTML=rows.map(r=>{
    const v=Number(r[valueKey])||0;
    const pct=max>0?(v>0?Math.max(6,Math.round(v/max*100)):0):0;
    const current=r.ym===currentYm?' mini-chart-current':'';
    return `<div class="mini-chart-col${current}" title="${escapeHtml(monthLabelHe(r.ym))}: ${escapeHtml(formatter(v))}">
      <div class="mini-chart-value" dir="ltr">${escapeHtml(fmtBar(v))}</div>
      <div class="mini-chart-bar-wrap"><div class="mini-chart-bar" style="height:${pct}%"></div></div>
      <div class="mini-chart-label">${escapeHtml(shortMonthLabel(r.ym))}</div>
    </div>`;
  }).join('');
}
function analyticsTotalsForMonth(ym){
  const list=shifts.filter(sh=>sh.date.startsWith(ym));
  const base=dashboardTotalsForList(list);
  let regularMin=0,ot125Min=0,ot150Min=0,saturdayMin=0,nightMin=0;
  list.forEach(sh=>{
    const c=calcShift(sh);
    if(c.type==='saturday') saturdayMin+=c.grossMinutes||0;
    else regularMin+=c.regMin||0;
    ot125Min+=c.ot1Min||0;
    ot150Min+=c.ot2Min||0;
    nightMin+=c.nightMin||0;
  });
  return {
    gross:base.gross,
    net:estimateNetDetails(base.gross).net,
    hours:base.minutes/60,
    regular:regularMin/60,
    ot125:ot125Min/60,
    ot150:ot150Min/60,
    saturday:saturdayMin/60,
    night:nightMin/60
  };
}
function renderDashboardAnalytics(){
  const todayIso=localDateIso();
  const todayYm=todayIso.slice(0,7);
  const currentYm=getActiveAppMonth();
  const prevYm=previousYm(currentYm);
  const isCurrentMonth=currentYm===todayYm;
  const dayLimit=isCurrentMonth ? Number(todayIso.slice(8,10)) : 31;
  const currentList=isCurrentMonth ? samePeriodList(currentYm,dayLimit) : shifts.filter(sh=>sh.date.startsWith(currentYm));
  const prevDays=new Date(Number(prevYm.slice(0,4)),Number(prevYm.slice(5,7)),0).getDate();
  const prevList=isCurrentMonth ? samePeriodList(prevYm,Math.min(dayLimit,prevDays)) : shifts.filter(sh=>sh.date.startsWith(prevYm));
  const cur=dashboardTotalsForList(currentList), prev=dashboardTotalsForList(prevList);
  const curNet=estimateNetDetails(cur.gross).net, prevNet=estimateNetDetails(prev.gross).net;
  $('analyticsPeriodLabel').textContent=isCurrentMonth ? `עד יום ${dayLimit}` : monthLabelHe(currentYm);
  $('compareGross').textContent=currency(cur.gross);
  setPayCheck('compare',[...currentList,...prevList]);
  $('compareHours').textContent=fmtMin(cur.minutes);
  $('compareShifts').textContent=String(cur.count);
  $('compareNet').textContent=currency(curNet);
  setCompareDelta('compareGrossDelta',cur.gross,prev.gross);
  setCompareDelta('compareHoursDelta',cur.minutes,prev.minutes);
  setCompareDelta('compareShiftsDelta',cur.count,prev.count);
  setCompareDelta('compareNetDelta',curNet,prevNet);
  const prevFull=dashboardTotalsForList(shifts.filter(sh=>sh.date.startsWith(prevYm)));
  $('compareNote').textContent=isCurrentMonth
    ? `ההשוואה היא לאותה נקודה בחודש: ${monthLabelHe(currentYm)} עד יום ${dayLimit} מול ${monthLabelHe(prevYm)} עד יום ${Math.min(dayLimit,prevDays)}. סך החודש הקודם: ${currency(prevFull.gross)} · ${fmtMin(prevFull.minutes)} שעות.`
    : `השוואת חודש מלא: ${monthLabelHe(currentYm)} מול ${monthLabelHe(prevYm)} (סך החודש הקודם: ${currency(prevFull.gross)} · ${fmtMin(prevFull.minutes)} שעות).`;
  const rows=historyMonths(currentYm,6).map(ym=>({ym,...analyticsTotalsForMonth(ym)}));
  setPayCheck('history',shifts.filter(sh=>rows.some(r=>sh.date.startsWith(r.ym))));
  renderMiniBarChart('grossHistoryChart',rows,'gross',v=>currency(v),currentYm,compactBarCurrency);
  renderMiniBarChart('netHistoryChart',rows,'net',v=>currency(v),currentYm,compactBarCurrency);
  renderMiniBarChart('hoursHistoryChart',rows,'hours',v=>compactBarHours(v),currentYm,compactBarHours);
  renderMiniBarChart('regularHistoryChart',rows,'regular',v=>compactBarHours(v),currentYm,compactBarHours);
  renderMiniBarChart('ot125HistoryChart',rows,'ot125',v=>compactBarHours(v),currentYm,compactBarHours);
  renderMiniBarChart('ot150HistoryChart',rows,'ot150',v=>compactBarHours(v),currentYm,compactBarHours);
  renderMiniBarChart('saturdayHistoryChart',rows,'saturday',v=>compactBarHours(v),currentYm,compactBarHours);
  renderMiniBarChart('nightHistoryChart',rows,'night',v=>compactBarHours(v),currentYm,compactBarHours);
  applyAnalyticsChartLayout(analyticsChartLayoutDraft.length?analyticsChartLayoutDraft:getSavedAnalyticsChartLayout());
}
function shiftValueWeekdayLabel(day){
  return ['יום ראשון','יום שני','יום שלישי','יום רביעי','יום חמישי','יום שישי','יום שבת'][day] || '';
}
function hideShiftValueResult(){
  const result=$('shiftValueResult'), clearBtn=$('clearShiftValue');
  if(result){ result.innerHTML=''; result.classList.add('hidden'); }
  if(clearBtn) clearBtn.classList.add('hidden');
  $('shiftValueActions')?.classList.add('clean');
}
function refreshShiftValueDdOptions(){
  const dateEl=$('shiftValueDate'), ddEl=$('shiftValueDd');
  if(!dateEl||!ddEl) return;
  const selectedDate=dateEl.value||localDateIso();
  const selectedLine=$('shiftValueLine')?.value||'red';
  const day=dayIndexForDate(selectedDate);
  const current=ddEl.value;
  const items=allDdForDate(selectedDate,selectedLine);

  ddEl.innerHTML='<option value="">בחר DD</option>'+items.map(x=>{
    const key=ddKey(x.type,x.number);
    const src=x.sourceTable==='ddr'?'DDR':shiftValueWeekdayLabel(day);
    return `<option value="${escapeHtml(key)}">${escapeHtml(key)} · ${escapeHtml(x.start)}–${escapeHtml(x.end)}${src?` · ${escapeHtml(src)}`:''}</option>`;
  }).join('');

  if([...ddEl.options].some(o=>o.value===current)) ddEl.value=current;
  else ddEl.value='';

  // A new date/line means the old simulation is no longer valid.
  // Only hide the old result here. Do NOT reset the date or call clearShiftValue(),
  // otherwise date-change -> refresh -> clear -> refresh can recurse and freeze the app.
  hideShiftValueResult();
}
function calculateShiftValue(){
  const date=$('shiftValueDate').value, key=$('shiftValueDd').value;
  const selectedLine=$('shiftValueLine')?.value||'red';
  if(!date || !key){ alert('בחר תאריך ו-DD / DDR.'); return; }
  const m=/^(DDR|DD)(.+)$/i.exec(key); if(!m) return;

  // Resolve again from the selected date, so the same DD number can have
  // different times on different weekdays without leaking another day's table.
  const tpl=resolveDdTemplate(date,m[1].toUpperCase(),m[2],selectedLine);
  if(!tpl){ alert('ה-DD לא קיים בתאריך שנבחר.'); refreshShiftValueDdOptions(); return; }
  const candidate={
    id:'sim-'+Date.now(),date,start:operationalToClock(tpl.start),end:operationalToClock(tpl.end),breakMin:0,notes:'',
    dayType:'auto',bonus:0,extraLoopType:'none',nightLineType:'none',ddType:m[1].toUpperCase(),ddNumber:m[2],line:selectedLine
  };
  const ym=date.slice(0,7);
  const beforeList=shifts.filter(sh=>sh.date.startsWith(ym));
  const afterList=[...beforeList,candidate];
  const beforeGross=dashboardTotalsForList(beforeList).gross;
  const afterGross=dashboardTotalsForList(afterList).gross;
  const before=estimateNetDetails(beforeGross), after=estimateNetDetails(afterGross);
  const grossDelta=afterGross-beforeGross, netDelta=after.net-before.net;
  const raw=calcShift(candidate);
  const d={
    tax:after.tax-before.tax,
    ni:after.nationalInsurance-before.nationalInsurance,
    health:after.healthInsurance-before.healthInsurance,
    pension:after.pension-before.pension,
    union:after.unionDeduction-before.unionDeduction
  };
  const result=$('shiftValueResult');
  result.classList.remove('hidden');
  $('clearShiftValue')?.classList.remove('hidden');
  $('shiftValueActions')?.classList.remove('clean');
  result.innerHTML=`
    <div class="shift-value-grid">
      <div class="shift-value-box"><span>ברוטו שנוסף לחודש</span><strong>${currency(grossDelta)}</strong></div>
      <div class="shift-value-box"><span>נטו שנשאר מהמשמרת</span><strong>${currency(netDelta)}</strong></div>
      <div class="shift-value-box"><span>ברוטו חודשי לפני ${payCheckHtml(beforeList)}</span><strong>${currency(beforeGross)}</strong></div>
      <div class="shift-value-box"><span>ברוטו חודשי אחרי</span><strong>${currency(afterGross)}</strong></div>
      <div class="shift-value-box"><span>נטו חודשי לפני ${payCheckHtml(beforeList)}</span><strong>${currency(before.net)}</strong></div>
      <div class="shift-value-box"><span>נטו חודשי אחרי</span><strong>${currency(after.net)}</strong></div>
    </div>
    <div class="shift-value-deductions">
      <div class="shift-value-row"><span>מס הכנסה נוסף</span><strong>− ${currency(d.tax)}</strong></div>
      <div class="shift-value-row"><span>ביטוח לאומי נוסף</span><strong>− ${currency(d.ni)}</strong></div>
      <div class="shift-value-row"><span>ביטוח בריאות נוסף</span><strong>− ${currency(d.health)}</strong></div>
      <div class="shift-value-row"><span>פנסיה עובד נוספת</span><strong>− ${currency(d.pension)}</strong></div>
      <div class="shift-value-row"><span>ניכוי ועד נוסף</span><strong>− ${currency(d.union)}</strong></div>
      <div class="shift-value-row"><span>שעות המשמרת</span><strong>${fmtMin(raw.grossMinutes)}</strong></div>
    </div>
    <p class="note">הנטו הוא ההפרש בין הנטו החודשי המשוער אחרי הוספת המשמרת לבין הנטו לפני הוספתה. נסיעות מתחשבות גם בתקרה החודשית.</p>`;
}
function clearShiftValue(){
  const dateEl=$('shiftValueDate'), ddEl=$('shiftValueDd');
  if(dateEl) dateEl.value=localDateIso();
  if(ddEl) ddEl.value='';
  hideShiftValueResult();
  refreshShiftValueDdOptions();
  if(ddEl) ddEl.value='';
}


function bytesToB64url(bytes){let binary='';bytes.forEach(b=>binary+=String.fromCharCode(b));return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function b64urlToBytes(value){const base64=value.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((value.length+3)%4);const binary=atob(base64);return Uint8Array.from(binary,c=>c.charCodeAt(0));}
function randomBytes(length=32){const out=new Uint8Array(length);crypto.getRandomValues(out);return out;}
function getBiometricLockConfig(){try{return JSON.parse(localStorage.getItem(BIOMETRIC_LOCK_KEY)||'null');}catch(e){return null;}}
function biometricLockEnabled(){const c=getBiometricLockConfig();return !!(c&&c.enabled&&c.credentialId);}

function getAppUnlockUntil(){
  const n=Number(sessionStorage.getItem(APP_UNLOCK_SESSION_KEY)||0);
  return Number.isFinite(n)?n:0;
}
function appUnlockSessionActive(){return getAppUnlockUntil()>Date.now();}
function startAppUnlockSession(){
  biometricSessionUnlocked=true;
  sessionStorage.setItem(APP_UNLOCK_SESSION_KEY,String(Date.now()+APP_UNLOCK_WINDOW_MS));
}
function extendAppUnlockSession(){
  if(!biometricLockEnabled() || !appUnlockSessionActive()) return;
  const now=Date.now();
  const current=getAppUnlockUntil();
  const next=Math.min(current+APP_UNLOCK_ACTIVITY_STEP_MS,now+APP_UNLOCK_WINDOW_MS);
  sessionStorage.setItem(APP_UNLOCK_SESSION_KEY,String(next));
  biometricSessionUnlocked=true;
}
function clearAppUnlockSession(){
  sessionStorage.removeItem(APP_UNLOCK_SESSION_KEY);
  biometricSessionUnlocked=false;
}
['pointerdown','keydown','touchstart'].forEach(ev=>{
  document.addEventListener(ev,extendAppUnlockSession,{passive:true});
});

async function platformAuthSupported(){
  if(window.SalaryNativeBridge?.isNative()){
    return await window.SalaryNativeBridge.biometricAvailable();
  }
  if(!window.PublicKeyCredential||!navigator.credentials||!window.isSecureContext) return false;
  try{
    if(typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable==='function')
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return true;
  }catch(e){return false;}
}

function updateBiometricLockUi(message=''){
  const status=$('biometricLockStatus'),enabled=biometricLockEnabled();
  if(status) status.textContent=message||(enabled?'הנעילה פעילה במכשיר הזה.':'הנעילה אינה פעילה.');
  if($('enableBiometricLock')) $('enableBiometricLock').disabled=enabled;
  if($('disableBiometricLock')) $('disableBiometricLock').disabled=!enabled;
}

async function registerBiometricLock(){
  if(!(await platformAuthSupported())){
    updateBiometricLockUi(window.SalaryNativeBridge?.isNative()
      ? 'לא הוגדרה טביעת אצבע או קוד נעילה במכשיר.'
      : 'המכשיר או הדפדפן אינם תומכים באימות מכשיר דרך WebAuthn.');
    alert(window.SalaryNativeBridge?.isNative()
      ? 'יש להגדיר טביעת אצבע, זיהוי פנים או קוד נעילה בהגדרות האבטחה של הטלפון.'
      : 'לא נמצאה תמיכה מתאימה בנעילה ביומטרית בדפדפן הזה.');
    return;
  }
  updateBiometricLockUi('ממתין לאימות המכשיר...');
  try{
    if(window.SalaryNativeBridge?.isNative()){
      const res=await window.SalaryNativeBridge.biometricAuthenticate('הפעלת נעילת מחברת','אמת זהות באמצעות טביעת אצבע, זיהוי פנים או קוד מכשיר');
      if(!res?.ok) throw new Error(res?.reason||'cancelled');
      localStorage.setItem(BIOMETRIC_LOCK_KEY,JSON.stringify({
        enabled:true,
        mode:'native',
        credentialId:'native-android',
        createdAt:new Date().toISOString()
      }));
      startAppUnlockSession();
      updateBiometricLockUi('הנעילה הביומטרית הופעלה בהצלחה.');
      hapticFeedback('success');
      return;
    }
    const cred=await navigator.credentials.create({publicKey:{
      challenge:randomBytes(32),
      rp:{name:'Salary App'},
      user:{id:randomBytes(32),name:'salary-app-local',displayName:'Salary App'},
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'preferred',userVerification:'required'},
      timeout:60000,attestation:'none'
    }});
    if(!cred) throw new Error('No credential');
    localStorage.setItem(BIOMETRIC_LOCK_KEY,JSON.stringify({
      enabled:true,
      credentialId:bytesToB64url(new Uint8Array(cred.rawId)),
      createdAt:new Date().toISOString()
    }));
    startAppUnlockSession();
    updateBiometricLockUi('הנעילה הביומטרית הופעלה בהצלחה.');
  }catch(e){
    console.warn('Biometric registration failed',e);
    updateBiometricLockUi('ההפעלה לא הושלמה. אפשר לנסות שוב.');
  }
}

function setLockScreenMessage(text,buttonText='פתח באמצעות אימות המכשיר'){
  const status=$('lockScreenStatus')||$('appLockStatus');
  if(status) status.textContent=text||'';
  const btn=$('unlockAppBtn');
  if(btn) btn.textContent=buttonText;
}

function hideAppLock(){
  setPageLocked(false);
  updateShiftsRecovery();
}

function showAppLockIfNeeded({autoAttempt=true}={}){
  if(!biometricLockEnabled()){hideAppLock();return;}
  if(appUnlockSessionActive()){biometricSessionUnlocked=true;hideAppLock();return;}
  biometricSessionUnlocked=false;
  setPageLocked(true);
  updateShiftsRecovery();
  setLockScreenMessage('האפליקציה נעולה. מנסה לפתוח את אימות המכשיר…','פתח באמצעות אימות המכשיר');
  if(autoAttempt && !biometricAutoAttempted){
    biometricAutoAttempted=true;
    setTimeout(()=>authenticateBiometricUnlock(true),300);
  }
}

// נכשל (throw) בכל מצב שאינו אימות מוצלח
async function verifyDeviceOwner(title,config){
  if(window.SalaryNativeBridge?.isNative()){
    const res=await window.SalaryNativeBridge.biometricAuthenticate(title,'אמת זהות באמצעות טביעת אצבע, זיהוי פנים או קוד המכשיר');
    if(!res?.ok) throw new Error(res?.reason||'cancelled');
    return;
  }
  const assertion=await navigator.credentials.get({publicKey:{
    challenge:randomBytes(32),
    allowCredentials:[{type:'public-key',id:b64urlToBytes(config.credentialId),transports:['internal']}],
    userVerification:'required',
    timeout:60000
  }});
  if(!assertion) throw new Error('No assertion');
}

async function authenticateBiometricUnlock(isAutomatic=false){
  if(biometricUnlockInProgress) return false;
  if(appUnlockSessionActive()){startAppUnlockSession();hideAppLock();return true;}
  const config=getBiometricLockConfig();
  if(!config?.credentialId) return false;
  biometricUnlockInProgress=true;
  setLockScreenMessage('ממתין לטביעת אצבע, זיהוי פנים או קוד המכשיר…',isAutomatic?'פתח באמצעות אימות המכשיר':'ממתין לאימות…');
  try{
    await verifyDeviceOwner('פתיחת מחברת',config);
    startAppUnlockSession();
    hideAppLock();
    setLockScreenMessage('');
    return true;
  }catch(e){
    console.warn('Biometric unlock failed',e);
    const browserBlocked = isAutomatic && (e?.name==='NotAllowedError' || e?.name==='SecurityError');
    if(browserBlocked){
      setLockScreenMessage('הדפדפן דורש נגיעה לפני פתיחת אימות המכשיר. לחץ על הכפתור לפתיחה.','פתח באמצעות אימות המכשיר');
    }else{
      setLockScreenMessage('האימות לא הושלם. אפשר לנסות שוב.','נסה שוב');
    }
    return false;
  }finally{
    biometricUnlockInProgress=false;
  }
}

// תמיד דורש אימות חדש, גם כשהאפליקציה פתוחה. האימות לפני החלון, כי הדפדפן דורש אותו סמוך ללחיצה.
async function disableBiometricLock(){
  if(!biometricLockEnabled() || !requireUnlocked() || biometricUnlockInProgress) return;
  biometricUnlockInProgress=true;
  updateBiometricLockUi('ממתין לאימות המכשיר לפני ביטול הנעילה...');
  try{
    await verifyDeviceOwner('ביטול נעילת מחברת',getBiometricLockConfig());
  }catch(e){
    console.warn('Biometric verification failed',e);
    updateBiometricLockUi('הנעילה לא בוטלה, כי האימות לא הושלם.');
    return;
  }finally{
    biometricUnlockInProgress=false;
  }
  startAppUnlockSession();
  hideAppLock();
  if(!confirm('לבטל את נעילת האפליקציה במכשיר הזה?')){
    updateBiometricLockUi();
    return;
  }
  localStorage.removeItem(BIOMETRIC_LOCK_KEY);
  clearAppUnlockSession();
  hideAppLock();
  updateBiometricLockUi('הנעילה בוטלה במכשיר הזה.');
}

async function initBiometricLock(){
  const supported=await platformAuthSupported();
  if(!supported&&!biometricLockEnabled()) updateBiometricLockUi('אימות ביומטרי אינו זמין בדפדפן או במכשיר הזה.');
  else updateBiometricLockUi();
  if(appUnlockSessionActive()) biometricSessionUnlocked=true;
  showAppLockIfNeeded({autoAttempt:true});
}

/* נעילה חוזרת רק לאחר שפג חלון הפתיחה. פעילות משתמש מאריכה אותו. */
setInterval(()=>{
  if(!biometricLockEnabled()) return;
  if(appUnlockSessionActive()) return;
  const overlay=$('appLockOverlay');
  if(overlay?.classList.contains('hidden')){
    biometricAutoAttempted=false;
    showAppLockIfNeeded({autoAttempt:true});
  }
},15000);

document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState!=='visible') return;
  if(appUnlockSessionActive()){
    biometricSessionUnlocked=true;
    hideAppLock();
  }else if(biometricLockEnabled()){
    biometricAutoAttempted=false;
    showAppLockIfNeeded({autoAttempt:true});
  }
});

function renderTodayDashboard(){
  const todayIso=localDateIso();
  const currentYm=todayIso.slice(0,7);
  if(!dashboardCalendarMonth) dashboardCalendarMonth=currentYm;
  window.SalaryNativeBridge?.syncAll();

  const todayDate=new Date(todayIso+'T12:00:00');
  $('todayDateLabel').textContent=new Intl.DateTimeFormat('he-IL',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(todayDate);

  const liveActive=currentLiveShift();
  const todays=shifts.filter(sh=>sh.date===todayIso).sort((a,b)=>(a.start||'').localeCompare(b.start||''));
  if(!liveActive && !todays.length){
    $('todayShiftContent').innerHTML=`<section class="td-empty-card" aria-label="לא הוזנה משמרת להיום">
      <div class="td-empty-start">
        <span class="td-empty-ic" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4"/></svg></span>
        <div class="td-empty-copy">
          <h3>לא הוזנה משמרת להיום</h3>
          <p class="today-status">הוסף משמרת או יום חופש / מחלה</p>
        </div>
      </div>
      <button type="button" class="primary td-empty-add-btn" onclick="openShiftModal()">הוסף</button>
    </section>`;
  }else{
    const sh=liveActive||todays[0], c=calcShift(sh);
    const isLeave=!!c.isLeave;
    const isOvernightLive=!!liveActive && sh.date!==todayIso;
    const shLineKey=shiftLine(sh);
    const dd=isLeave ? leaveTypeLabel(sh.dayType) : ((sh.ddType && sh.ddNumber!=='')?displayShiftDd(sh):lineLabel(shLineKey));
    const todayReports=normalizedReports(sh).slice().sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
    const extraTodayNote=isOvernightLive
      ? ` · ממשיכה מ־${formatDateHe(sh.date)}${todays.length?' (המשמרת של היום תוצג בסיום)':''}`
      : (todays.length>1?` · קיימות ${todays.length} משמרות היום${liveActive?' · מוצגת הפעילה עכשיו':''}`:'');
    const todayWarnings=shiftDisplayWarnings(sh);
    const todayWarningsHtml=todayWarnings.length
      ? `<div class="today-warnings-row">${todayWarnings.map(w=>`<span class="today-warning-chip" title="${escapeHtml(w.detail)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg><span>${escapeHtml(w.badge)}</span></span>`).join('')}</div>`
      : '';
    const msIcon=isLeave
      ? `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4"/></svg>`
      : `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`;
    $('todayShiftContent').innerHTML=`
      ${isLeave?'':liveShiftPanelHtml(sh)}
      <section class="today-shift-open td-myshift-card${isLeave?' is-leave':''}" onclick="openShiftDetails('${sh.id}')" role="button" tabindex="0">
        <div class="today-shift-open-head td-ms-head">
          <div class="td-ms-head-start">
            <span class="td-ms-ic${isLeave?' is-leave':''}" aria-hidden="true">${msIcon}</span>
            <span class="today-shift-open-title">${isLeave?escapeHtml(leaveTypeLabel(sh.dayType)):(isOvernightLive?'המשמרת הפעילה (מאתמול)':'המשמרת שלי')}</span>
          </div>
          <span class="today-open-hint td-ms-cta"><span>לחץ לפרטים</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></span>
        </div>
        <div class="today-shift-grid td-ms-grid">
          <div class="today-chip td-ms-tile"><span>${isLeave?'סוג יום':'DD / משמרת'}</span><strong class="td-ms-dd">${isLeave?'':`<i class="td-line-dot is-${escapeHtml(shLineKey)}" aria-hidden="true"></i>`}<span>${escapeHtml(dd)}</span></strong></div>
          <div class="today-chip td-ms-tile"><span>${isLeave?'אחוז תשלום':'שעות'}</span><strong dir="ltr">${isLeave
            ? `${c.leavePayPct}%`
            : `<span style="unicode-bidi:isolate">${sh.dayType==='split'
              ? `${escapeHtml(sh.start||'—')}–${escapeHtml(sh.splitEnd1||sh.end||'—')}${sh.splitStart2&&sh.splitEnd2?` / ${escapeHtml(sh.splitStart2)}–${escapeHtml(sh.splitEnd2)}`:''}`
              : `${escapeHtml(sh.start)}–${escapeHtml(sh.end)}`}</span>`}</strong></div>
          <div class="today-chip td-ms-tile"><span>${isLeave?'שעות לתשלום':(c.isSplit?'עבודה / לתשלום':'משך')}</span><strong dir="ltr">${c.isSplit?`${fmtMin(c.workedMinutes)} / ${fmtMin(c.grossMinutes)}`:fmtMin(c.grossMinutes)}</strong></div>
          <div class="today-chip td-ms-tile td-ms-pay-tile"><span>${isLeave?'תשלום ליום':'שכר צפוי'}</span><strong dir="ltr">${currency(c.pay)}</strong></div>
        </div>
        <div class="td-ms-foot">
          <div class="today-status">${escapeHtml(shiftStatusText(sh))}${escapeHtml(extraTodayNote)}</div>
          ${todayWarningsHtml}
        </div>
      </section>

      ${liveShiftQuickBarHtml(sh,isLeave)}

      <div class="today-sections-stack">
        ${isLeave?'':`<details class="shift-section-accordion shift-trips-accordion ${normalizedTrips(sh).length?'':'is-empty'}" data-feature="docs" open>
          <summary>
            <span class="tl-acc-title-wrap">
              <span class="tl-acc-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 18l-2 3M16 18l2 3M8.5 14.5h.01M15.5 14.5h.01"/></svg></span>
              <h3>נסיעות / חצאי סיבוב</h3>
            </span>
            <span class="shift-acc-end">
              <span class="filter-count sd-trips-count">${normalizedTrips(sh).length} נסיעות</span>
              <span class="shift-acc-chevron" aria-hidden="true"></span>
            </span>
          </summary>
          <div class="shift-section-acc-body">
            ${tripsHtmlForShift(sh)}
            <div class="detail-actions sd-trips-add-wrap"><button type="button" class="primary sd-trips-add-btn" onclick="openTripModal('${sh.id}')"><span>+ הוסף נסיעה / סיבוב</span></button></div>
          </div>
        </details>`}

        <div class="shift-details-section sd-doc-card sd-approvals-card ${normalizedApprovals(sh).length?'':'is-empty'}" data-feature="docs">
          <div class="sd-doc-head">
            <div class="sd-doc-title-wrap">
              <span class="sd-doc-ic sd-doc-ic-green" aria-hidden="true"><svg class="sd-ic sd-ic-md" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg></span>
              <h3>אישורים ושינויים במשמרת</h3>
            </div>
            <span class="filter-count sd-count-pill sd-count-green">${normalizedApprovals(sh).length} רישומים</span>
          </div>
          ${approvalsHtmlForShift(sh)}
          <div class="detail-actions sd-footer-actions ${normalizedApprovals(sh).length?'has-copy':'single-action'}">
            <button type="button" class="primary sd-foot-btn sd-foot-add" onclick="openApprovalModal('${sh.id}')"><span>+ הוסף אישור / שינוי</span></button>
            ${normalizedApprovals(sh).length?`<button type="button" class="wa-copy-btn sd-foot-btn sd-foot-wa-green" onclick="copyShiftApprovalsToWhatsApp('${sh.id}','',this)"><svg class="sd-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>העתק לוואטסאפ</span></button>`:''}
          </div>
        </div>

        <div class="shift-details-section sd-doc-card sd-reports-card ${todayReports.length?'':'is-empty'}" data-feature="docs">
          <div class="sd-doc-head">
            <div class="sd-doc-title-wrap">
              <span class="sd-doc-ic sd-doc-ic-amber" aria-hidden="true"><svg class="sd-ic sd-ic-md" viewBox="0 0 24 24"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>
              <h3>דוחות נהג</h3>
            </div>
            <span class="filter-count sd-count-pill sd-count-amber">${todayReports.length} דוחות</span>
          </div>
          ${reportsHtmlForShift(sh)}
          <div class="detail-actions sd-footer-actions ${todayReports.length?'has-copy':'single-action'}">
            <button type="button" class="primary sd-foot-btn sd-foot-add" onclick="openReportModal('${sh.id}')"><svg class="sd-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>הוסף דוח</span></button>
            ${todayReports.length?`<button type="button" class="wa-copy-btn sd-foot-btn sd-foot-wa-sec" onclick="copyShiftReportsToWhatsApp('${sh.id}','',this)"><svg class="sd-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>העתק לוואטסאפ</span></button>`:''}
          </div>
        </div>
      </div>`;
  }

  const selectedYm=getActiveAppMonth();
  const todayYm=todayIso.slice(0,7);
  const monthShifts=shifts.filter(sh=>sh.date.startsWith(selectedYm));
  const accrued=selectedYm<todayYm
    ? monthShifts
    : (selectedYm>todayYm ? [] : monthShifts.filter(sh=>sh.date<=todayIso));
  const accruedTotals=dashboardTotalsForList(accrued);
  const forecastTotals=dashboardTotalsForList(monthShifts);
  const forecastNet=estimateNetDetails(forecastTotals.gross).net;
  $('dashboardMonthLabel').textContent=monthLabelHe(selectedYm);
  setPayCheck('accrued',accrued);
  setPayCheck('forecast',monthShifts);
  $('dashboardAccruedGross').textContent=currency(accruedTotals.gross);
  $('dashboardAccruedMeta').textContent=`${accruedTotals.count} משמרות · ${fmtMin(accruedTotals.minutes)} שעות`;
  $('dashboardForecastGross').textContent=currency(forecastTotals.gross);
  $('dashboardForecastMeta').textContent=selectedYm<todayYm
    ? 'סיכום מלא לחודש שנבחר'
    : (monthShifts.some(sh=>sh.date>todayIso)?'כולל משמרות עתידיות שכבר הוזנו':'לפי המשמרות שהוזנו עד עכשיו');
  $('dashboardForecastNet').textContent=currency(forecastNet);
  $('dashboardForecastHours').textContent=fmtMin(forecastTotals.minutes);
  $('dashboardForecastShiftCount').textContent=`${forecastTotals.count} משמרות`;
  renderNetGoalWidget(accruedTotals.gross, forecastTotals.gross, payCheckHtml(monthShifts));
  renderLeaveBalanceUi();
  if(typeof renderDdProfitabilityStats==='function') renderDdProfitabilityStats();
  renderDashboardAnalytics();
  renderDashboardCalendar();
  refreshLiveQuickActions();
}
let dashboardCalendarView='month';
let dashboardCalendarWeekStart='';
let calJumpPickerOpen=false;
let calJumpYear=Number(localDateIso().slice(0,4));
const HEBREW_MONTHS=['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
const HEBREW_DOW_SHORT=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];

function weekStartSundayIso(dateIso){
  const d=new Date(String(dateIso||localDateIso())+'T12:00:00');
  if(Number.isNaN(d.getTime())) return localDateIso();
  return addDaysIso(dateIso,-d.getDay());
}

function weekRangeTitleHe(weekStartIso){
  const weekEndIso=addDaysIso(weekStartIso,6);
  const [sy,sm,sd]=weekStartIso.split('-').map(Number);
  const [ey,em,ed]=weekEndIso.split('-').map(Number);
  if(sy===ey && sm===em){
    return `${sd}–${ed} ב${HEBREW_MONTHS[sm-1]} ${sy}`;
  }
  return `${sd}/${sm}–${ed}/${em} ${ey}`;
}

function setCalendarJumpPickerOpen(open){
  calJumpPickerOpen=!!open;
  const picker=$('calendarJumpPicker');
  const btn=$('calendarTitleBtn');
  if(picker){
    picker.classList.toggle('hidden',!calJumpPickerOpen);
    picker.setAttribute('aria-hidden',calJumpPickerOpen?'false':'true');
  }
  if(btn) btn.setAttribute('aria-expanded',calJumpPickerOpen?'true':'false');
  if(calJumpPickerOpen) renderCalendarJumpPicker();
}

function renderCalendarJumpPicker(){
  const ym=dashboardCalendarMonth||localDateIso().slice(0,7);
  const todayYm=localDateIso().slice(0,7);
  const yearLabel=$('calJumpYearLabel');
  const monthsBox=$('calJumpMonths');
  if(yearLabel) yearLabel.textContent=String(calJumpYear);
  if(!monthsBox) return;
  monthsBox.innerHTML=HEBREW_MONTHS.map((name,idx)=>{
    const mStr=String(idx+1).padStart(2,'0');
    const candYm=`${calJumpYear}-${mStr}`;
    const isActive=candYm===ym;
    const isCurrent=candYm===todayYm;
    return `<button type="button" class="cal-jump-month-btn${isActive?' active':''}${isCurrent?' is-current':''}" data-cal-jump-ym="${candYm}">${name}</button>`;
  }).join('');
  monthsBox.querySelectorAll('[data-cal-jump-ym]').forEach(btn=>{
    btn.onclick=()=>{
      const chosenYm=btn.dataset.calJumpYm;
      if(!chosenYm) return;
      setCalendarJumpPickerOpen(false);
      pendingCalAnim='view';
      setActiveAppMonth(chosenYm);
    };
  });
}

let pendingCalAnim='';
function renderDashboardCalendar(opts={}){
  const todayIso=localDateIso();
  const ym=dashboardCalendarMonth||todayIso.slice(0,7);
  if(!dashboardCalendarWeekStart){
    dashboardCalendarWeekStart=ym===todayIso.slice(0,7)
      ? weekStartSundayIso(todayIso)
      : weekStartSundayIso(`${ym}-01`);
  }

  const isWeek=dashboardCalendarView==='week';
  const grid=$('calendarGrid');
  const weekdaysEl=$('calendarWeekdays');

  document.querySelectorAll('[data-cal-view]').forEach(btn=>{
    const active=btn.dataset.calView===dashboardCalendarView;
    btn.classList.toggle('active',active);
    btn.setAttribute('aria-pressed',active?'true':'false');
  });
  if(weekdaysEl) weekdaysEl.classList.toggle('hidden',isWeek);
  if(grid) grid.classList.toggle('is-week-view',isWeek);

  const CHEVRON_LEFT_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>';
  const PLUS_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';

  if(isWeek){
    $('calendarTitle').textContent=weekRangeTitleHe(dashboardCalendarWeekStart);
    const rows=[];
    for(let i=0;i<7;i++){
      const date=addDaysIso(dashboardCalendarWeekStart,i);
      const dayNum=Number(date.slice(8,10));
      const isToday=date===todayIso;
      const isWeekend=i===5 || i===6;
      const items=shifts.filter(sh=>sh.date===date).sort((a,b)=>(a.start||'').localeCompare(b.start||''));
      const first=items[0];
      const events=calendarEventsForDate(date);
      const isLeave=first && isLeaveShift(first);
      const isSick=first && first.dayType==='sick';
      const isVacation=first && first.dayType==='vacation';
      const isSplit=first && !isLeave && first.dayType==='split';
      const lineKey=first && !isLeave ? shiftLine(first) : '';
      const lineStr=first && !isLeave ? lineLabel(lineKey) : '';
      const dd=isLeave
        ? (isSick?'יום מחלה':'יום חופש')
        : (first && first.ddType && first.ddNumber!=='' ? displayDdNumber(first.ddType,first.ddNumber) : (first?'משמרת':''));
      const endHm=first && !isLeave
        ? ((isSplit && first.splitEnd2 && !first.splitDidNotReturn) ? first.splitEnd2 : (first.end||''))
        : '';
      const timeStr=first && !isLeave && (first.start||endHm) ? `${first.start||''}–${endHm}` : '';
      const leaveSub=isLeave
        ? (first.leavePayPercent!==undefined && first.leavePayPercent!==null && first.leavePayPercent!==''
            ? `תשלום ${first.leavePayPercent}%`
            : (isVacation?'תשלום 100%':'יום מחלה מתועד'))
        : '';
      const rowCls=[
        'cal-week-row',
        items.length?'has-shift':'is-empty',
        isSplit?'is-split':'',
        isSick?'is-sick-cell':'',
        isVacation?'is-vacation-cell':'',
        isToday?'today':'',
        isWeekend?'is-weekend':''
      ].filter(Boolean).join(' ');
      const evHtml=events.length
        ? `<div class="cal-week-events">${events.slice(0,3).map(ev=>`<span class="cal-week-ev"><i class="calendar-dot event-${ev.kind}"></i>${escapeHtml(ev.name)}</span>`).join('')}</div>`
        : '';
      let mainHtml='';
      if(first){
        const titleText=isLeave
          ? dd
          : (isSplit ? `${dd} · פיצול` : `${dd}${lineStr?` · ${lineStr}`:''}`);
        const badgeHtml=[
          isSplit ? '<span class="cal-week-pill is-split">פיצול</span>' : '',
          isToday ? '<span class="cal-week-pill is-today">היום</span>' : '',
          items.length>1 ? `<span class="cal-week-pill is-more" dir="ltr">+${items.length-1}</span>` : ''
        ].filter(Boolean).join('');
        const dotHtml=!isLeave && lineKey ? `<i class="cal-line-dot line-${escapeHtml(lineKey)}" aria-hidden="true"></i>` : '';
        mainHtml=`<div class="cal-week-shift-line">
            <span class="cal-week-title">${escapeHtml(titleText)}</span>
            ${dotHtml}
            ${badgeHtml}
          </div>
          ${timeStr?`<span class="cal-week-hours" dir="ltr">${escapeHtml(timeStr)}</span>`:(leaveSub?`<span class="cal-week-sub">${escapeHtml(leaveSub)}</span>`:'')}`;
      }else{
        mainHtml=`<span class="cal-week-empty">יום חופשי / ללא משמרת</span>`;
      }
      rows.push(`<button type="button" class="${rowCls}" data-calendar-date="${date}" aria-label="${escapeHtml(date)}">
        <div class="cal-week-date">
          <span class="cal-week-dow">${HEBREW_DOW_SHORT[i]}</span>
          <span class="cal-week-daynum">${dayNum}</span>
        </div>
        <div class="cal-week-main">
          ${mainHtml}
          ${evHtml}
        </div>
        <span class="cal-week-arrow${first?'':' is-add'}" aria-hidden="true">${first?CHEVRON_LEFT_SVG:PLUS_SVG}</span>
      </button>`);
    }
    grid.innerHTML=rows.join('');
  }else{
    const [y,m]=ym.split('-').map(Number);
    $('calendarTitle').textContent=monthLabelHe(ym);
    const firstDay=new Date(y,m-1,1).getDay();
    const days=new Date(y,m,0).getDate();
    const prevMonthDays=new Date(y,m-1,0).getDate();
    const cells=[];

    for(let i=0;i<firstDay;i++){
      const prevNum=prevMonthDays-firstDay+1+i;
      cells.push(`<div class="calendar-day empty" aria-hidden="true"><span class="calendar-num">${prevNum}</span></div>`);
    }

    for(let day=1;day<=days;day++){
      const date=`${ym}-${String(day).padStart(2,'0')}`;
      const isToday=date===todayIso;
      const items=shifts.filter(sh=>sh.date===date).sort((a,b)=>(a.start||'').localeCompare(b.start||''));
      const first=items[0];
      const events=calendarEventsForDate(date);
      const isLeave=first && isLeaveShift(first);
      const isSick=first && first.dayType==='sick';
      const isVacation=first && first.dayType==='vacation';
      const isSplit=first && !isLeave && first.dayType==='split';
      const lineKey=first && !isLeave ? shiftLine(first) : '';
      const dd=isLeave
        ? (isSick?'מחלה':'חופש')
        : (first && first.ddType && first.ddNumber!=='' ? displayDdNumber(first.ddType,first.ddNumber) : '');
      const ddCls=isLeave?(isSick?' is-sick':' is-vacation'):(isSplit?' is-split':'');
      const cls=[
        'calendar-day',
        items.length?'has-shift':'',
        items.length>1?'has-more':'',
        isSplit?'is-split':'',
        isSick?'is-sick-cell':'',
        isVacation?'is-vacation-cell':'',
        events.length?'has-event':'',
        isToday?'today':''
      ].filter(Boolean).join(' ');

      let marks='';
      if(events.length){
        marks=events.slice(0,3).map(ev=>`<i class="calendar-dot event-${ev.kind}" title="${escapeHtml(ev.name)}"></i>`).join('');
      }else if(first && !isLeave){
        const dotCls=isSplit ? 'line-yellow' : `line-${escapeHtml(lineKey||'red')}`;
        marks=`<i class="calendar-dot cal-line-dot ${dotCls}"></i>`;
      }

      cells.push(`<button type="button" class="${cls}" data-calendar-date="${date}" aria-label="${escapeHtml(date)}">
        ${items.length>1?`<span class="calendar-more" dir="ltr">+${items.length-1}</span>`:''}
        <span class="calendar-num">${day}</span>
        ${first?`<span class="calendar-dd${ddCls}">${escapeHtml(dd||'משמרת')}</span>`:''}
        ${marks?`<span class="calendar-event-marks">${marks}</span>`:''}
      </button>`);
    }

    const rem=cells.length%7;
    if(rem>0){
      const trailing=7-rem;
      for(let d=1;d<=trailing;d++){
        cells.push(`<div class="calendar-day empty" aria-hidden="true"><span class="calendar-num">${d}</span></div>`);
      }
    }
    grid.innerHTML=cells.join('');
  }

  const animMode=opts.animate || pendingCalAnim;
  pendingCalAnim='';
  if(animMode && grid){
    const animCls=animMode==='next'
      ? 'm3-cal-slide-next'
      : (animMode==='prev' ? 'm3-cal-slide-prev' : 'm3-view-enter');
    grid.classList.remove('m3-view-enter','m3-cal-slide-next','m3-cal-slide-prev');
    void grid.offsetWidth;
    grid.classList.add(animCls);
    const titleEl=$('calendarTitle');
    if(titleEl){
      titleEl.classList.remove('m3-cal-title-pop');
      void titleEl.offsetWidth;
      titleEl.classList.add('m3-cal-title-pop');
    }
  }

  grid.querySelectorAll('[data-calendar-date]').forEach(btn=>{
    btn.addEventListener('click',e=>{
      e.preventDefault();
      e.stopPropagation();
      openDayDetails(btn.dataset.calendarDate);
    });
  });

  if(calJumpPickerOpen) renderCalendarJumpPicker();
}


function openDashboardCalendarDate(date){
  const items=shifts.filter(sh=>sh.date===date).sort((a,b)=>(a.start||'').localeCompare(b.start||''));
  if(items.length){ openShiftDetails(items[0].id); return; }
  resetShiftModalForm(date);
  refreshDdPresetOptions();
  openShiftModal(false);
}
if($('saveNotificationPreferences')) $('saveNotificationPreferences').onclick=()=>{ saveNotificationPreferences(); alert('הגדרות ההתראות נשמרו.'); setTimeout(()=>window.dispatchEvent(new CustomEvent('salary-notification-settings-changed')),0); };
loadNotificationPreferences();
if($('enableBiometricLock')) $('enableBiometricLock').onclick=registerBiometricLock;
if($('disableBiometricLock')) $('disableBiometricLock').onclick=disableBiometricLock;
/* v43: unlock button uses direct onclick fallback so it remains responsive on the lock screen */

if($('shiftValueDate')){
  $('shiftValueDate').value=localDateIso();
  $('shiftValueDate').onchange=refreshShiftValueDdOptions;
}
if($('shiftValueLine')) $('shiftValueLine').onchange=refreshShiftValueDdOptions;
refreshShiftValueDdOptions();
if($('calculateShiftValue')) $('calculateShiftValue').onclick=calculateShiftValue;
if($('clearShiftValue')) $('clearShiftValue').onclick=clearShiftValue;
$('calendarTitleBtn')?.addEventListener('click',()=>{
  const ym=dashboardCalendarMonth||localDateIso().slice(0,7);
  calJumpYear=Number(ym.slice(0,4))||Number(localDateIso().slice(0,4));
  setCalendarJumpPickerOpen(!calJumpPickerOpen);
});
$('calJumpPrevYear')?.addEventListener('click',()=>{ calJumpYear--; renderCalendarJumpPicker(); });
$('calJumpNextYear')?.addEventListener('click',()=>{ calJumpYear++; renderCalendarJumpPicker(); });
document.querySelectorAll('[data-cal-view]').forEach(btn=>{
  btn.addEventListener('click',()=>{
    const mode=btn.dataset.calView==='week'?'week':'month';
    if(dashboardCalendarView===mode) return;
    dashboardCalendarView=mode;
    const todayIso=localDateIso();
    const ym=dashboardCalendarMonth||todayIso.slice(0,7);
    if(mode==='week'){
      dashboardCalendarWeekStart=ym===todayIso.slice(0,7)
        ? weekStartSundayIso(todayIso)
        : weekStartSundayIso(`${ym}-01`);
    }
    setCalendarJumpPickerOpen(false);
    renderDashboardCalendar({animate:'view'});
  });
});
$('calendarTodayBtn')?.addEventListener('click',()=>{
  const todayIso=localDateIso();
  dashboardCalendarWeekStart=weekStartSundayIso(todayIso);
  setCalendarJumpPickerOpen(false);
  pendingCalAnim='view';
  setActiveAppMonth(todayIso.slice(0,7));
});
$('calendarPrev').onclick=()=>{
  pendingCalAnim='prev';
  if(dashboardCalendarView==='week'){
    dashboardCalendarWeekStart=addDaysIso(dashboardCalendarWeekStart||weekStartSundayIso(localDateIso()),-7);
    const weekYm=addDaysIso(dashboardCalendarWeekStart,3).slice(0,7);
    if(weekYm!==getActiveAppMonth()) setActiveAppMonth(weekYm,{preserveWeek:true});
    else renderDashboardCalendar();
  }else{
    setActiveAppMonth(addMonthsToYm(getActiveAppMonth(),-1));
  }
};
$('calendarNext').onclick=()=>{
  pendingCalAnim='next';
  if(dashboardCalendarView==='week'){
    dashboardCalendarWeekStart=addDaysIso(dashboardCalendarWeekStart||weekStartSundayIso(localDateIso()),7);
    const weekYm=addDaysIso(dashboardCalendarWeekStart,3).slice(0,7);
    if(weekYm!==getActiveAppMonth()) setActiveAppMonth(weekYm,{preserveWeek:true});
    else renderDashboardCalendar();
  }else{
    setActiveAppMonth(addMonthsToYm(getActiveAppMonth(),1));
  }
};
setInterval(()=>{ if(!$('todayDashboard').classList.contains('hidden') || !$('mainDashboard').classList.contains('hidden')) renderTodayDashboard(); },60000);

$('exportPdfBtn').onclick=exportMonthlyPdf;

/* ---------------- Unified Global Month Controller ---------------- */
const KEY_ACTIVE_MONTH='salaryApp.activeMonth.v1';
const MONTH_BAR_TABS=new Set(['mainDashboard','shifts','summary','payslip']);
let activeAppMonth='';
let globalMonthPickerOpen=false;
let globalMonthPickerYear=Number(localDateIso().slice(0,4));

function isValidYm(ym){
  return /^\d{4}-\d{2}$/.test(String(ym||'').trim());
}
function getActiveAppMonth(){
  if(isValidYm(activeAppMonth)) return activeAppMonth;
  try{
    const saved=localStorage.getItem(KEY_ACTIVE_MONTH)||'';
    if(isValidYm(saved)){ activeAppMonth=saved; return activeAppMonth; }
  }catch(e){}
  activeAppMonth=localDateIso().slice(0,7);
  return activeAppMonth;
}
function setGlobalMonthPickerOpen(open){
  globalMonthPickerOpen=!!open;
  const picker=$('globalMonthPicker');
  const btn=$('globalMonthLabelBtn');
  if(picker){
    picker.classList.toggle('hidden',!globalMonthPickerOpen);
    picker.setAttribute('aria-hidden',globalMonthPickerOpen?'false':'true');
  }
  if(btn) btn.setAttribute('aria-expanded',globalMonthPickerOpen?'true':'false');
  if(globalMonthPickerOpen) renderGlobalMonthPicker();
}
function renderGlobalMonthPicker(){
  const ym=getActiveAppMonth();
  const todayYm=localDateIso().slice(0,7);
  if($('globalMonthYearLabel')) $('globalMonthYearLabel').textContent=String(globalMonthPickerYear);
  const grid=$('globalMonthGrid');
  if(!grid) return;
  grid.innerHTML=HEBREW_MONTHS.map((name,idx)=>{
    const mStr=String(idx+1).padStart(2,'0');
    const candYm=`${globalMonthPickerYear}-${mStr}`;
    const isActive=candYm===ym;
    const isCurrent=candYm===todayYm;
    return `<button type="button" class="cal-jump-month-btn${isActive?' active':''}${isCurrent?' is-current':''}" data-global-ym="${candYm}">${name}</button>`;
  }).join('');
  grid.querySelectorAll('[data-global-ym]').forEach(btn=>{
    btn.onclick=()=>{
      const chosen=btn.dataset.globalYm;
      if(!chosen) return;
      setGlobalMonthPickerOpen(false);
      setActiveAppMonth(chosen);
    };
  });
}
function updateGlobalMonthBarUi(tabId=currentActiveTab){
  const bar=$('globalMonthBar');
  const ym=getActiveAppMonth();
  const todayYm=localDateIso().slice(0,7);
  if($('globalMonthLabel')) $('globalMonthLabel').textContent=monthLabelHe(ym);
  if($('globalMonthTodayBtn')) $('globalMonthTodayBtn').classList.toggle('hidden',ym===todayYm);
  if($('summaryMonthBadge')) $('summaryMonthBadge').textContent=monthLabelHe(ym);
  if(bar){
    const visible=MONTH_BAR_TABS.has(tabId);
    bar.classList.toggle('hidden',!visible);
    if(!visible && globalMonthPickerOpen) setGlobalMonthPickerOpen(false);
  }
}
function setActiveAppMonth(ym,{render=true,persist=true,preserveWeek=false}={}){
  const clean=isValidYm(ym)?String(ym).trim():localDateIso().slice(0,7);
  activeAppMonth=clean;
  dashboardCalendarMonth=clean;
  if(!preserveWeek){
    const todayIso=localDateIso();
    dashboardCalendarWeekStart=clean===todayIso.slice(0,7)
      ? weekStartSundayIso(todayIso)
      : weekStartSundayIso(`${clean}-01`);
  }
  if($('shiftMonthFilter')) $('shiftMonthFilter').value=clean;
  if($('monthFilter')) $('monthFilter').value=clean;
  if($('payslipMonth')) $('payslipMonth').value=clean;
  if(persist){
    try{ localStorage.setItem(KEY_ACTIVE_MONTH,clean); }catch(e){}
  }
  updateGlobalMonthBarUi();
  if(render){
    renderShifts();
    renderSummary();
    renderPayslipComparison();
    renderTodayDashboard();
  }
}
window.setActiveAppMonth=setActiveAppMonth;
window.getActiveAppMonth=getActiveAppMonth;

$('globalMonthPrevBtn')?.addEventListener('click',()=>{
  setGlobalMonthPickerOpen(false);
  setActiveAppMonth(addMonthsToYm(getActiveAppMonth(),-1));
});
$('globalMonthNextBtn')?.addEventListener('click',()=>{
  setGlobalMonthPickerOpen(false);
  setActiveAppMonth(addMonthsToYm(getActiveAppMonth(),1));
});
$('globalMonthTodayBtn')?.addEventListener('click',()=>{
  setGlobalMonthPickerOpen(false);
  setActiveAppMonth(localDateIso().slice(0,7));
});
$('globalMonthLabelBtn')?.addEventListener('click',()=>{
  const ym=getActiveAppMonth();
  globalMonthPickerYear=Number(ym.slice(0,4))||Number(localDateIso().slice(0,4));
  setGlobalMonthPickerOpen(!globalMonthPickerOpen);
});
$('globalMonthPrevYear')?.addEventListener('click',()=>{ globalMonthPickerYear--; renderGlobalMonthPicker(); });
$('globalMonthNextYear')?.addEventListener('click',()=>{ globalMonthPickerYear++; renderGlobalMonthPicker(); });
document.addEventListener('click',e=>{
  if(!globalMonthPickerOpen) return;
  const bar=$('globalMonthBar');
  if(bar && !bar.contains(e.target)) setGlobalMonthPickerOpen(false);
});

/* ---------------- Hash Router, History & Reload Persistence ---------------- */
const ACTIVE_TAB_SESSION_KEY='salaryApp.activeTab.v1';
const LAST_ROUTE_SESSION_KEY='salaryApp.lastRoute.v1';
const APP_TABS=['mainDashboard','todayDashboard','shifts','summary','payslip','companyComparePage','settings','shiftDetailsPage','dayDetailsPage'];
const TAB_TO_HASH={
  mainDashboard:'#home',
  todayDashboard:'#today',
  shifts:'#shifts',
  summary:'#summary',
  payslip:'#payslip',
  companyComparePage:'#compare',
  settings:'#settings'
};
const HASH_TO_TAB={
  '#home':'mainDashboard',
  '#today':'todayDashboard',
  '#shifts':'shifts',
  '#summary':'summary',
  '#payslip':'payslip',
  '#compare':'companyComparePage',
  '#settings':'settings'
};
let currentActiveTab='mainDashboard';
let currentRouteKey='';
let appHistoryDepth=0;
const tabScrollPositions=new Map();

function routeToHash(tabId,shiftId=null,dayDate=null){
  if(tabId==='shiftDetailsPage' && shiftId) return `#shift/${encodeURIComponent(String(shiftId))}`;
  if(tabId==='dayDetailsPage' && dayDate) return `#day/${encodeURIComponent(String(dayDate))}`;
  return TAB_TO_HASH[tabId]||'#home';
}
function parseRouteFromHash(rawHash){
  const h=String(rawHash||'').trim();
  if(!h || h==='#') return null;
  if(HASH_TO_TAB[h]) return {tab:HASH_TO_TAB[h]};
  if(h.startsWith('#shift/')){
    const id=decodeURIComponent(h.slice(7));
    if(id) return {tab:'shiftDetailsPage',shiftId:id};
  }
  if(h.startsWith('#day/')){
    const date=decodeURIComponent(h.slice(5));
    if(/^\d{4}-\d{2}-\d{2}$/.test(date)) return {tab:'dayDetailsPage',dayDate:date};
  }
  return null;
}

const APP_MODAL_IDS=['driveCompareModal','driveVersionsModal','pdfPreviewModal','dispatcherImportModal','shareTargetModal','rosterImportModal','ddSyncModal','bulkEditModal','ddPreviewModal','tripModal','reportModal','approvalModal','personalEventModal','shiftModal'];
let _pdfPreviewState=null;
function stripAutoPrintScript(html){
  const noScript=String(html||'').replace(/<script>[\s\S]*?window\.print\(\)[\s\S]*?<\/script>/gi,'');
  return noScript.replace(/<\/head>/i,'<style>.no-print,.toolbar,.actions{display:none!important}</style></head>');
}
function setPdfPreviewStatus(msg=''){
  const el=$('pdfPreviewStatus');
  if(!el) return;
  el.textContent=msg;
  el.classList.toggle('hidden',!msg);
}
function closePdfReportPreview(){
  _pdfPreviewState=null;
  setPdfPreviewStatus('');
  const frame=$('pdfPreviewFrame');
  if(frame) frame.srcdoc='';
  const m=$('pdfPreviewModal');
  if(m){ m.classList.add('hidden'); m.setAttribute('aria-hidden','true'); }
  document.body.classList.remove('modal-open');
}
function openPdfReportPreview(html, title='דוח PDF'){
  const modal=$('pdfPreviewModal');
  const frame=$('pdfPreviewFrame');
  const cleanHtml=stripAutoPrintScript(html);
  const safeTitle=String(title||'דוח PDF').trim()||'דוח PDF';
  if(!modal || !frame){
    if(window.SalaryNativeBridge?.printHtml && window.SalaryNativeBridge.printHtml(cleanHtml,safeTitle)) return;
    const w=window.open('','_blank');
    if(w){ w.document.open(); w.document.write(html); w.document.close(); }
    return;
  }
  _pdfPreviewState={html:cleanHtml,title:safeTitle};
  if($('pdfPreviewTitle')) $('pdfPreviewTitle').textContent=safeTitle;
  setPdfPreviewStatus('');

  const isNative=!!window.SalaryNativeBridge?.isNative?.();
  $('pdfOpenNativeBtn')?.classList.toggle('hidden',!isNative);
  if($('pdfShareBtn')){
    $('pdfShareBtn').textContent=isNative ? '📤 שתף PDF' : '📤 שתף / שמור';
  }
  if($('pdfPrintBtn')){
    $('pdfPrintBtn').textContent=isNative ? '🖨️ הדפס' : '🖨️ שמור PDF / הדפס';
  }

  frame.srcdoc=cleanHtml;
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  if(typeof hapticFeedback==='function') hapticFeedback('tap');
}
(function wirePdfPreviewModal(){
  const closeFn=()=>closePdfReportPreview();
  $('closePdfPreviewModal')?.addEventListener('click',closeFn);
  $('pdfPreviewBackdrop')?.addEventListener('click',closeFn);

  async function runNativePdf(action){
    if(!_pdfPreviewState) return;
    if(typeof window.SalaryNativeBridge?.exportPdfFromHtml!=='function'){
      window.SalaryNativeBridge?.printHtml?.(_pdfPreviewState.html,_pdfPreviewState.title);
      return;
    }
    const openBtn=$('pdfOpenNativeBtn'), shareBtn=$('pdfShareBtn');
    if(openBtn) openBtn.disabled=true;
    if(shareBtn) shareBtn.disabled=true;
    setPdfPreviewStatus(action==='share'?'יוצר קובץ PDF לשיתוף...':'יוצר ופותח קובץ PDF...');
    try{
      const timeoutPromise=new Promise(resolve=>setTimeout(()=>resolve({ok:false,error:'timeout'}),12000));
      const res=await Promise.race([
        window.SalaryNativeBridge.exportPdfFromHtml(_pdfPreviewState.html,_pdfPreviewState.title,action),
        timeoutPromise
      ]);
      if(res?.ok){
        setPdfPreviewStatus(action==='share'?'קובץ ה־PDF מוכן לשיתוף!':'קובץ ה־PDF נפתח.');
        if(typeof hapticFeedback==='function') hapticFeedback('success');
      }else{
        setPdfPreviewStatus('לא הצלחתי ליצור קובץ PDF — אפשר ללחוץ על «🖨️ הדפס».');
      }
    }finally{
      if(openBtn) openBtn.disabled=false;
      if(shareBtn) shareBtn.disabled=false;
    }
  }

  $('pdfOpenNativeBtn')?.addEventListener('click',()=>runNativePdf('view'));
  $('pdfShareBtn')?.addEventListener('click',async()=>{
    if(!_pdfPreviewState) return;
    if(window.SalaryNativeBridge?.isNative?.()){
      await runNativePdf('share');
      return;
    }
    // PWA share fallback: share standalone HTML or trigger Print/Save as PDF
    try{
      const file=new File([_pdfPreviewState.html],`${_pdfPreviewState.title.replace(/\s+/g,'-')}.html`,{type:'text/html'});
      if(navigator.canShare && navigator.canShare({files:[file]})){
        await navigator.share({title:_pdfPreviewState.title,files:[file]});
        return;
      }
    }catch(_){}
    const frame=$('pdfPreviewFrame');
    if(frame?.contentWindow){
      frame.contentWindow.focus();
      frame.contentWindow.print();
    }
  });
  $('pdfPrintBtn')?.addEventListener('click',()=>{
    if(!_pdfPreviewState) return;
    if(window.SalaryNativeBridge?.isNative?.()){
      window.SalaryNativeBridge.printHtml(_pdfPreviewState.html,_pdfPreviewState.title);
      return;
    }
    const frame=$('pdfPreviewFrame');
    if(frame?.contentWindow){
      frame.contentWindow.focus();
      frame.contentWindow.print();
    }
  });
})();
window.openPdfReportPreview=openPdfReportPreview;
window.closePdfReportPreview=closePdfReportPreview;

(function wireCollapsibleSearchFilter(){
  const searchBtn=$('toggleShiftSearchBtn'), filterBtn=$('toggleShiftFilterBtn');
  const searchBox=$('shiftSearchCollapse'), filterBox=$('shiftFilterCollapse');
  if(!searchBtn || !filterBtn || !searchBox || !filterBox) return;

  function setPanelState(panel, open){
    const isSearch=panel==='search';
    const box=isSearch?searchBox:filterBox;
    const btn=isSearch?searchBtn:filterBtn;
    box.classList.toggle('hidden',!open);
    btn.classList.toggle('open',open);
    btn.setAttribute('aria-expanded',open?'true':'false');
    if(isSearch){
      document.body.classList.toggle('shift-search-pinned',open);
    }
  }

  $('closeShiftSearchPinnedBtn')?.addEventListener('click',()=>{
    setPanelState('search',false);
    $('shiftDdSearch')?.blur();
    if(typeof hapticFeedback==='function') hapticFeedback('tick');
  });

  searchBtn.addEventListener('click',()=>{
    const opening=searchBox.classList.contains('hidden');
    setPanelState('search',opening);
    if(opening){
      setPanelState('filter',false);
      const inp=$('shiftDdSearch');
      // Search bar docks fixed right below header at top of screen, so focus opens keyboard with zero clipping!
      try{ inp?.focus({ preventScroll: true }); }catch(_){ inp?.focus?.(); }
    }
    if(typeof hapticFeedback==='function') hapticFeedback('tick');
  });

  filterBtn.addEventListener('click',()=>{
    const opening=filterBox.classList.contains('hidden');
    setPanelState('filter',opening);
    if(opening) setPanelState('search',false);
    if(typeof hapticFeedback==='function') hapticFeedback('tick');
  });

  $('clearAllShiftFiltersBtn')?.addEventListener('click',()=>{
    if($('shiftDdSearch')) $('shiftDdSearch').value='';
    if($('shiftSearchAllMonths')) $('shiftSearchAllMonths').checked=false;
    if($('shiftSpecialFilter')) $('shiftSpecialFilter').value='all';
    selectedViolationFilters.clear();
    selectedReportTypeFilters.clear();
    selectedSpecialExtraFilters.clear();
    selectedStartLocFilters.clear();
    selectedEndLocFilters.clear();
    startLocFilterMode='include';
    endLocFilterMode='include';
    setPanelState('search',false);
    setPanelState('filter',false);
    if(typeof hapticFeedback==='function') hapticFeedback('tap');
    renderShifts();
  });
})();

let _pendingSharedPayload=null;
function closeShareDestinationPicker(){
  _pendingSharedPayload=null;
  const m=$('shareTargetModal');
  if(m){ m.classList.add('hidden'); m.setAttribute('aria-hidden','true'); }
  document.body.classList.remove('modal-open');
}
function openShareDestinationPicker(payload){
  if(!payload || (!payload.file && !payload.text)) return;
  // Auto-open Dispatcher Shift confirmation directly when plain text looks like a dispatcher message
  if(!payload.file && payload.text && window.DispatcherImport?.looksLikeDispatcherMessage?.(payload.text)){
    window.DispatcherImport.importSharedPayload(payload);
    return;
  }
  _pendingSharedPayload=payload;
  const modal=$('shareTargetModal');
  if(!modal){
    window.RosterImport?.importSharedPayload?.(payload);
    return;
  }
  const hasText=Boolean(String(payload.text||'').trim());
  $('shareTargetDispatcherBtn')?.classList.toggle('hidden', !hasText && Boolean(payload.file));
  const badge=$('shareTargetFileBadge');
  if(badge){
    const displayName=payload.name || payload.file?.name || (payload.text ? 'טקסט משותף מוואטסאפ' : 'קובץ משותף');
    const isPdf=/\.pdf$/i.test(displayName) || String(payload.mimeType||payload.file?.type||'').includes('pdf');
    const isImg=String(payload.mimeType||payload.file?.type||'').startsWith('image/');
    const icon=isPdf ? '📄' : isImg ? '🖼️' : (hasText && !payload.file ? '💬' : '📎');
    badge.textContent=`${icon} ${displayName}`;
  }
  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden','false');
  document.body.classList.add('modal-open');
  if(typeof hapticFeedback==='function') hapticFeedback('tap');
}
(function wireShareTargetModal(){
  const closeFn=()=>closeShareDestinationPicker();
  $('closeShareTargetModal')?.addEventListener('click',closeFn);
  $('shareTargetBackdrop')?.addEventListener('click',closeFn);
  $('cancelShareTargetBtn')?.addEventListener('click',closeFn);
  $('shareTargetDispatcherBtn')?.addEventListener('click',()=>{
    const p=_pendingSharedPayload;
    closeShareDestinationPicker();
    if(typeof hapticFeedback==='function') hapticFeedback('tap');
    if(p) window.DispatcherImport?.importSharedPayload?.(p);
  });
  $('shareTargetRosterBtn')?.addEventListener('click',()=>{
    const p=_pendingSharedPayload;
    closeShareDestinationPicker();
    if(typeof hapticFeedback==='function') hapticFeedback('tap');
    if(p) window.RosterImport?.importSharedPayload?.(p);
  });
  $('shareTargetCompareBtn')?.addEventListener('click',()=>{
    const p=_pendingSharedPayload;
    closeShareDestinationPicker();
    if(typeof hapticFeedback==='function') hapticFeedback('tap');
    if(p) window.CompanyCompare?.importSharedPayload?.(p);
  });
})();
window.openShareDestinationPicker=openShareDestinationPicker;
window.closeShareDestinationPicker=closeShareDestinationPicker;

window.getDdTablesForDate=getDdTablesForDate;
window.operationalToClock=operationalToClock;
window.getShiftsOnDate=function(dateStr){
  return shifts.filter(sh=>sh && sh.date===dateStr);
};
// פיצול עם שעות בפועל. הודעת סדרן כוללת רק התחלה וסיום, ולכן לא יכולה לעדכן אותו.
function hasSplitTimes(sh){
  return sh?.dayType==='split' && !!(sh.splitEnd1 || sh.splitStart2 || sh.splitEnd2 || sh.splitDidNotReturn);
}
function mergeDispatcherNotes(oldNotes,newNotes){
  const old=String(oldNotes||'').trim();
  const has=new Set(old.split(/\s*(?:\||\n)\s*/));
  const extra=newNotes.split(/\s*\|\s*/).filter(part=>part && !has.has(part));
  return [old,...extra].filter(Boolean).join(' | ');
}
// ההודעה מעדכנת שעות ומיקומים ומוסיפה הערות. כל שאר המידע במשמרת נשאר: DD ותוכניתו, סיבובים,
// דיווחים, אישורים, תוספות ושעות פיצול. סוג היום רק משוער לפי התאריך, ולכן משתנה רק כשהמשתמש
// בחר אותו, או כשהוא הופך מחלה/חופשה/פיצול למשמרת עבודה רגילה עם השעות מההודעה.
function dispatcherUpdatedShift(old,it){
  const sameHours=old.start===it.start && old.end===it.end;
  const becomesPlain=isLeaveShift(old) || (hasSplitTimes(old) && !sameHours);
  const oldEndLoc=old.dispatcherLocationOverride ? old.customEndLocation||'' : '';
  const oldStartLoc=old.dispatcherLocationOverride ? old.customStartLocation||'' : '';
  const next={
    ...old,
    date:it.date,
    start:it.start,
    end:it.end,
    notes:mergeDispatcherNotes(old.notes,it.notes),
    icsSeq:Number(old.icsSeq||0)+1
  };
  if(becomesPlain || it.dayTypeEdited) next.dayType=it.dayType;
  if(isLeaveShift(old)) next.leavePayPct=null;
  if(it.startLoc || it.endLoc){
    next.customStartLocation=it.startLoc || oldStartLoc;
    next.customEndLocation=it.endLoc || oldEndLoc;
    next.dispatcherLocationOverride=true;
  }
  return next;
}
function normalizeDispatcherItem(it){
  return {
    ...it,
    startLoc:String(it.startLocation||'').trim(),
    endLoc:String(it.endLocation||'').trim(),
    notes:String(it.notes||'').trim(),
    dayType:['regular','friday','saturday','holiday'].includes(it.dayType) ? it.dayType : 'regular'
  };
}
const DISPATCHER_DAY_LABELS={auto:'אוטומטי לפי התאריך',regular:'רגיל',friday:'שישי',saturday:'שבת / מוצ״ש',holiday:'חג',split:'פיצול'};
function shiftHoursLabel(sh){
  if(isLeaveShift(sh)) return `${leaveTypeLabel(sh.dayType)} ${calcShift({...sh}).leavePayPct}%`;
  if(sh.dayType!=='split') return `${sh.start||'—'}–${sh.end||'—'}`;
  const second=sh.splitDidNotReturn ? ' (לא חזר)' : (sh.splitStart2&&sh.splitEnd2 ? ` / ${sh.splitStart2}–${sh.splitEnd2}` : '');
  return `פיצול ${sh.start||'—'}–${sh.splitEnd1||sh.end||'—'}${second}`;
}
function plannedDdHours(sh){
  if(!sh.ddType || !String(sh.ddNumber??'')) return null;
  const snap=sh.ddPlanSnapshot;
  const plan=snap?.sourceStart&&snap?.sourceEnd
    ? {start:snap.sourceStart,end:snap.sourceEnd}
    : resolveDdTemplate(sh.date,sh.ddType,sh.ddNumber,shiftLine(sh));
  return plan?.start&&plan?.end ? {start:operationalToClock(plan.start),end:operationalToClock(plan.end)} : null;
}
// מה יקרה למשמרת אם המשתמש יאשר את העדכון. מחושב מאותה פונקציה ששומרת, ולא כותב דבר.
window.describeDispatcherUpdate=function(shiftId,item){
  const old=shifts.find(x=>x && x.id===shiftId);
  if(!old || !item?.start || !item?.end) return null;
  const it=normalizeDispatcherItem(item), next=dispatcherUpdatedShift(old,it);
  const changes=[], kept=[], warnings=[];
  const change=(label,from,to)=>{ if(from!==to) changes.push(from ? `${label}: מ-${from} ל-${to}` : `${label}: ${to}`); };
  change('שעת התחלה',old.start||'',next.start);
  change('שעת סיום',old.end||'',next.end);
  const hoursChanged=changes.length>0;
  const typeChanged=(old.dayType||'auto')!==(next.dayType||'auto');
  const typeLabel=t=>leaveTypeLabel(t)||DISPATCHER_DAY_LABELS[t||'auto']||t;
  if(typeChanged) change('סוג יום',typeLabel(old.dayType),typeLabel(next.dayType));
  const loc=(sh,key)=>sh.dispatcherLocationOverride ? String(sh[key]||'') : '';
  change('מיקום התחלה',loc(old,'customStartLocation'),loc(next,'customStartLocation'));
  change('מיקום סיום',loc(old,'customEndLocation'),loc(next,'customEndLocation'));
  const oldNotes=String(old.notes||'').trim();
  if(next.notes!==oldNotes) changes.push(`להערות יתווסף: ${next.notes.slice(oldNotes.length).replace(/^ \| /,'')}`);

  const dd=displayDdNumber(old.ddType,old.ddNumber);
  const count=(list,one,many)=>{ const n=Array.isArray(list)?list.length:0; if(n) kept.push(n===1?one:`${n} ${many}`); };
  if(dd && old.ddType) kept.push(old.ddPlanSnapshot ? `${dd} והתוכנית שלו` : dd);
  count(old.trips,'סיבוב אחד','סיבובים');
  count(old.reports,'דיווח אחד','דיווחים');
  count(old.approvals,'אישור אחד','אישורים');
  if(oldNotes) kept.push('ההערות הקיימות');
  if(!typeChanged && old.dayType && old.dayType!=='auto') kept.push(old.dayType==='split' ? shiftHoursLabel(next) : `סוג יום: ${typeLabel(old.dayType)}`);
  if(Number(old.bonus||0) || (old.extraLoopType && old.extraLoopType!=='none') || (old.nightLineType && old.nightLineType!=='none')) kept.push('תוספות');
  if(Number(old.breakMin||0)) kept.push('הפסקה');

  const plan=plannedDdHours(old);
  if(plan && (plan.start!==next.start || plan.end!==next.end)){
    warnings.push(`שעות ההודעה (${next.start}–${next.end}) לא תואמות לתוכנית ${dd} (${plan.start}–${plan.end}). ה-DD יישאר כפי שהוא. אם עברת ל-DD אחר, שנה אותו ידנית.`);
  }
  const offPlan=plan && (plan.start!==old.start || plan.end!==old.end);
  if(hoursChanged && !isLeaveShift(old) && (offPlan || old.date<localDateIso())){
    warnings.push(`ייתכן שהשעות הקיימות (${old.start||'—'}–${old.end||'—'}) הן שעות בפועל או שעות שהזנת ידנית. אישור יחליף אותן ב-${next.start}–${next.end}.`);
  }

  let conversion=null;
  if(typeChanged && (isLeaveShift(old) || old.dayType==='split')){
    const before=calcShift({...old}), after=calcShift({...next}), lost=[];
    if(isLeaveShift(old)){
      lost.push(`הרישום "${leaveTypeLabel(old.dayType)}" ואחוז התשלום שלו (${before.leavePayPct}%) יימחקו, והיום לא ייספר יותר כ${leaveTypeLabel(old.dayType)}.`);
    }else{
      if(hasSplitTimes(old)) lost.push(`שעות הפיצול (${shiftHoursLabel(old).replace('פיצול ','')}) יפסיקו להיספר.`);
      if(before.splitBonusMinutes>0) lost.push(`תוספת שעת הפיצול (${fmtMin(before.splitBonusMinutes)}) תפסיק להיספר.`);
      if(!lost.length) lost.push('המשמרת תפסיק להיחשב כפיצול.');
    }
    const diff=Math.round(after.pay)-Math.round(before.pay);
    const pay=Number(getSettings().baseRate||0)>0
      ? `השכר המחושב למשמרת: מ-${currency(before.pay)} ל-${currency(after.pay)}${diff?` (${diff>0?'תוספת':'הפחתה'} של ${currency(Math.abs(diff))})`:' (ללא שינוי)'}.`
      : 'השכר של המשמרת עשוי להשתנות. לא הוגדר תעריף, ולכן אין סכום.';
    conversion={from:shiftHoursLabel(old),to:shiftHoursLabel(next),lost,pay};
  }
  return {changes,kept,warnings,conversion};
};
window.dispatcherOverlapsExisting=function(item){
  const parts=shiftWorkParts({date:item.date,start:item.start,end:item.end,dayType:'regular'});
  return shifts.some(sh=>sh && sh.date===item.date && !isLeaveShift(sh)
    && shiftWorkParts(sh).some(a=>parts.some(b=>a[0]<b[1] && b[0]<a[1])));
};
window.shiftHoursLabel=shiftHoursLabel;
window.hasSplitTimes=hasSplitTimes;
window.isLeaveShift=isLeaveShift;
window.applyDispatcherShifts=function(items){
  let updated=0;
  const updatedIds=new Set(), addedIds=[];
  let firstMonth='';
  const defaultLine=(typeof defaultLineKey==='function' ? defaultLineKey() : 'red');

  (Array.isArray(items)?items:[]).forEach(raw=>{
    if(!raw || !raw.date || !raw.start || !raw.end) return;
    const it=normalizeDispatcherItem(raw);
    const {startLoc,endLoc,notes,dayType}=it;
    const hasLocOverride=Boolean(startLoc || endLoc);

    if(it.action==='update'){
      // משמרת שנמחקה בינתיים, או שכבר עודכנה מאותה הודעה: לא כותבים ולא מוסיפים במקומה
      const idx=updatedIds.has(it.targetShiftId) ? -1 : shifts.findIndex(x=>x && x.id===it.targetShiftId);
      if(idx<0) return;
      if(!firstMonth) firstMonth=String(it.date).slice(0,7);
      shifts[idx]=dispatcherUpdatedShift(shifts[idx],it);
      updatedIds.add(it.targetShiftId);
      updated+=1;
      return;
    }

    if(!firstMonth) firstMonth=String(it.date).slice(0,7);
    const id=crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random());
    addedIds.push(id);
    shifts.push({
      id,
      date:it.date,
      start:it.start,
      end:it.end,
      splitEnd1:'',
      splitStart2:'',
      splitEnd2:'',
      splitDidNotReturn:false,
      breakMin:'0',
      notes,
      dayType,
      leavePayPct:null,
      bonus:'0',
      extraLoopType:'none',
      nightLineType:'none',
      ddType:'',
      ddNumber:'',
      line:defaultLine,
      trips:[],
      reports:[],
      approvals:[],
      customStartLocation:startLoc,
      customEndLocation:endLoc,
      dispatcherLocationOverride:hasLocOverride,
      icsSeq:0
    });
  });

  shifts=dedupeShifts(shifts);
  // משמרת שכבר הייתה קיימת בדיוק כך מתאחדת עם הקיימת ולא נספרת כתוספת
  const added=addedIds.filter(id=>shifts.some(sh=>sh.id===id)).length;
  localStorage.setItem(KEY_SHIFTS,JSON.stringify(shifts));
  if(firstMonth && typeof setActiveAppMonth==='function'){
    setActiveAppMonth(firstMonth,{render:false});
  }
  syncActiveTripNotification();
  renderAll();
  if(typeof showAppTab==='function') showAppTab('shifts');
  window.SalaryNativeBridge?.syncAll();
  window.dispatchEvent(new CustomEvent('salary-shift-changed',{detail:{action:'dispatcher-import',added,updated}}));
  return {added,updated};
};

function hasAnyOpenAppModal(){
  return APP_MODAL_IDS.some(id=>{
    const el=$(id);
    return !!(el && !el.classList.contains('hidden'));
  });
}
function closeTopOpenAppModal(){
  if(globalMonthPickerOpen){ setGlobalMonthPickerOpen(false); return true; }
  const closers=[
    ['driveCompareModal',()=>window.closeDriveCompareModal?.()],
    ['driveVersionsModal',()=>window.closeDriveVersionsModal?.()],
    ['pdfPreviewModal',()=>closePdfReportPreview()],
    ['dispatcherImportModal',()=>window.DispatcherImport?.closeModal?.()],
    ['shareTargetModal',()=>closeShareDestinationPicker()],
    ['rosterImportModal',()=>window.closeRosterImportModal ? window.closeRosterImportModal() : $('closeRosterImport')?.click()],
    ['ddSyncModal',()=>closeDdSyncModal()],
    ['bulkEditModal',()=>closeBulkEditModal()],
    ['ddPreviewModal',()=>closeDdPreview()],
    ['tripModal',()=>closeTripModal()],
    ['reportModal',()=>closeReportModal()],
    ['approvalModal',()=>closeApprovalModal()],
    ['personalEventModal',()=>closePersonalEventModal()],
    ['shiftModal',()=>closeShiftModal()]
  ];
  for(const [id,fn] of closers){
    const el=$(id);
    if(el && !el.classList.contains('hidden')){
      try{ fn(); }catch(e){ el.classList.add('hidden'); }
      return true;
    }
  }
  return false;
}
function initModalBackGuard(){
  let wasOpen=hasAnyOpenAppModal();
  const obs=new MutationObserver(()=>{
    const nowOpen=hasAnyOpenAppModal();
    if(nowOpen && !wasOpen){
      if(!history.state?.salaryAppModal){
        const curState=history.state&&history.state.salaryAppTab
          ? {...history.state,salaryAppModal:true}
          : {salaryAppTab:currentActiveTab,salaryAppModal:true};
        try{
          history.pushState(curState,'',location.pathname+location.search+location.hash);
          appHistoryDepth++;
        }catch(e){}
      }
    }
    wasOpen=nowOpen;
  });
  APP_MODAL_IDS.forEach(id=>{
    const el=$(id);
    if(el) obs.observe(el,{attributes:true,attributeFilter:['class']});
  });
}

function showAppTab(tabId,{remember=true,historyMode='push',shiftId=null,dayDate=null}={}){
  if(tabId==='todayDashboard' && getAppMode()==='salary') tabId='mainDashboard';
  if(!APP_TABS.includes(tabId)) return;

  // Save scroll position of the tab we are leaving
  if(currentActiveTab && currentActiveTab!==tabId){
    tabScrollPositions.set(currentActiveTab, window.scrollY||0);
  }

  const nextHash=routeToHash(tabId,shiftId,dayDate);
  const nextRouteKey=`${tabId}|${shiftId||''}|${dayDate||''}`;
  const nextState={salaryAppTab:tabId};
  if(shiftId) nextState.shiftId=shiftId;
  if(dayDate) nextState.dayDate=dayDate;

  if(historyMode==='push'){
    const sameRoute=currentRouteKey===nextRouteKey && location.hash===nextHash;
    if(!sameRoute){
      try{
        if(history.state?.salaryAppModal){
          history.replaceState(nextState,'',location.pathname+location.search+nextHash);
        }else{
          history.pushState(nextState,'',location.pathname+location.search+nextHash);
          appHistoryDepth++;
        }
      }catch(e){}
    }
  }else if(historyMode==='replace'){
    try{
      history.replaceState(nextState,'',location.pathname+location.search+nextHash);
    }catch(e){}
  }

  const prevActiveTab=currentActiveTab;
  currentActiveTab=tabId;
  currentRouteKey=nextRouteKey;

  const isSalaryOnly=getAppMode()==='salary';
  document.querySelectorAll('.tab').forEach(btn=>{
    const isActive=btn.dataset.tab===tabId || (!isSalaryOnly && tabId==='companyComparePage' && btn.dataset.tab==='summary');
    btn.classList.toggle('active',isActive);
  });
  APP_TABS.forEach(id=>{
    const sec=$(id);
    if(sec){
      sec.classList.add('hidden');
      sec.classList.remove('m3-view-enter');
    }
  });
  const nextSec=$(tabId);
  if(nextSec){
    nextSec.classList.remove('hidden');
    if(prevActiveTab && prevActiveTab!==tabId){
      void nextSec.offsetWidth;
      nextSec.classList.add('m3-view-enter');
    }
  }
  document.body.classList.toggle('on-compare-page', tabId==='companyComparePage');
  if(tabId!=='shifts' && document.body.classList.contains('shift-search-pinned')){
    document.body.classList.remove('shift-search-pinned');
    $('shiftSearchCollapse')?.classList.add('hidden');
    $('toggleShiftSearchBtn')?.classList.remove('open');
    $('toggleShiftSearchBtn')?.setAttribute('aria-expanded','false');
  }

  updateGlobalMonthBarUi(tabId);
  if(tabId==='todayDashboard' || tabId==='mainDashboard') renderTodayDashboard();
  if(tabId==='shifts') renderShifts();
  if(tabId==='summary') renderSummary();
  if(tabId==='payslip') renderPayslipComparison();
  if(tabId==='companyComparePage' && typeof window.refreshCompanyCompareIfLoaded==='function') window.refreshCompanyCompareIfLoaded();
  if(typeof updateBulkDeleteBar==='function') updateBulkDeleteBar();

  if(remember){
    try{
      if(tabId!=='shiftDetailsPage' && tabId!=='dayDetailsPage'){
        sessionStorage.setItem(ACTIVE_TAB_SESSION_KEY,tabId);
      }
      sessionStorage.setItem(LAST_ROUTE_SESSION_KEY,JSON.stringify(nextState));
    }catch(e){}
  }

  // Restore scroll position on Back/Forward, scroll to top on fresh forward navigation
  if(historyMode==='pop'){
    const y=tabScrollPositions.get(tabId)||0;
    requestAnimationFrame(()=>window.scrollTo({top:y,behavior:'instant'}));
  }else if(historyMode==='push'){
    window.scrollTo({top:0,behavior:'instant'});
  }
}
window.showAppTab=showAppTab;
window.getAllShifts=()=>shifts;
window.calcShift=calcShift;
window.localDateIso=localDateIso;
window.activeTripRecord=activeTripRecord;
window.normalizedTrips=normalizedTrips;
window.nextUnstartedPlannedTrip=nextUnstartedPlannedTrip;
window.isEmptyTrip=isEmptyTrip;
window.hmToMinutes=hmToMinutes;
window.lineLabelHe=lineLabel;
window.shiftLine=shiftLine;
window.readStoredSettings=readStoredSettings;
window.isActiveTripNotifEnabled=isActiveTripNotifEnabled;
window.isPreTripNotifEnabled=isPreTripNotifEnabled;
window.openTripModal=openTripModal;
window.closeTopOpenAppModal=closeTopOpenAppModal;
window.currentLiveShift=currentLiveShift;
window.initBiometricLock=initBiometricLock;

function applyRouteObject(route,{historyMode='pop'}={}){
  if(!route || !APP_TABS.includes(route.tab)) return false;
  if(route.tab==='shiftDetailsPage' && route.shiftId){
    const exists=shifts.some(x=>x.id===route.shiftId);
    if(exists){
      openShiftDetails(route.shiftId,{historyMode});
      return true;
    }
    showAppTab('shifts',{remember:true,historyMode:'replace'});
    return true;
  }
  if(route.tab==='dayDetailsPage' && route.dayDate){
    openDayDetails(route.dayDate,{historyMode});
    return true;
  }
  showAppTab(route.tab,{remember:true,historyMode});
  return true;
}

window.addEventListener('popstate',e=>{
  if(appHistoryDepth>0) appHistoryDepth--;
  if(closeTopOpenAppModal()){
    return;
  }
  const st=e.state;
  const target=(st && st.salaryAppTab)
    ? {tab:st.salaryAppTab,shiftId:st.shiftId||null,dayDate:st.dayDate||null}
    : parseRouteFromHash(location.hash);
  if(target){
    const targetKey=`${target.tab}|${target.shiftId||''}|${target.dayDate||''}`;
    // Skip stale modal sentinel entry if user closed modal via X/Save and then tapped Back
    if(targetKey===currentRouteKey && appHistoryDepth>0){
      history.back();
      return;
    }
    applyRouteObject(target,{historyMode:'pop'});
  }
});

window.addEventListener('hashchange',()=>{
  const parsed=parseRouteFromHash(location.hash);
  if(!parsed) return;
  const key=`${parsed.tab}|${parsed.shiftId||''}|${parsed.dayDate||''}`;
  if(key!==currentRouteKey){
    applyRouteObject(parsed,{historyMode:'pop'});
  }
});

document.querySelectorAll('.tab').forEach(btn=>btn.onclick=()=>{
  setGlobalMonthPickerOpen(false);
  showAppTab(btn.dataset.tab);
});

loadSettings();
const today=new Date();
const currentDate=localDateIso(today);
const currentMonth=currentDate.slice(0,7);
$('date').value=currentDate;

const initialMonth=getActiveAppMonth();
setActiveAppMonth(initialMonth,{render:false,persist:false});

$('shiftDdSearch').addEventListener('input',renderShifts);
$('shiftSearchAllMonths')?.addEventListener('change',renderShifts);
$('shiftMonthFilter').addEventListener('change',()=>{
  if($('shiftMonthFilter').value) setActiveAppMonth($('shiftMonthFilter').value);
});
$('shiftSpecialFilter').addEventListener('change',renderShifts);
$('shiftSortToggle')?.addEventListener('click',toggleShiftSortOrder);
$('exportMonthIcsBtn')?.addEventListener('click',exportMonthShiftsToIcs);
$('saveReportTemplateBtn')?.addEventListener('click',saveCurrentReportAsTemplate);
$('ddStatsSort')?.addEventListener('change',renderDdProfitabilityStats);
document.querySelectorAll('[data-dd-stats-scope]').forEach(btn=>{
  btn.addEventListener('click',()=>{
    ddStatsScope=btn.dataset.ddStatsScope==='all'?'all':'month';
    renderDdProfitabilityStats();
  });
});
$('toggleNetGoalEditBtn')?.addEventListener('click',()=>{
  const row=$('netGoalEditRow');
  const inp=$('netGoalInput');
  if(!row) return;
  const opening=row.classList.contains('hidden');
  row.classList.toggle('hidden',!opening);
  if(opening && inp){
    const cur=getMonthlyNetGoal();
    inp.value=cur>0?String(cur):'';
    setTimeout(()=>inp.focus(),30);
  }
});
$('saveNetGoalBtn')?.addEventListener('click',()=>{
  const inp=$('netGoalInput');
  const raw=String(inp?.value||'').trim();
  if(raw!==''){
    const n=Number(raw);
    if(!Number.isFinite(n) || n<0){
      alert('יש להזין יעד שכר תקין (מספר חיובי או 0 לביטול).');
      inp?.focus();
      return;
    }
    setMonthlyNetGoal(n);
  }else{
    setMonthlyNetGoal(0);
  }
  $('netGoalEditRow')?.classList.add('hidden');
});
$('netGoalInput')?.addEventListener('keydown',e=>{
  if(e.key==='Enter'){
    e.preventDefault();
    $('saveNetGoalBtn')?.click();
  }
});
$('editLeaveBalanceFromSummary')?.addEventListener('click',()=>{
  showAppTab('settings');
  const card=$('leaveBalanceSettingsCard');
  const det=card?.querySelector('details');
  if(det) det.open=true;
  renderLeaveBalanceUi();
  setTimeout(()=>card?.scrollIntoView({behavior:'smooth',block:'start'}),60);
});
const bindLeaveBalInput=(id, handler, events=['input','change'])=>{
  const el=$(id);
  if(!el) return;
  events.forEach(ev=>el.addEventListener(ev,()=>handler(el)));
};
bindLeaveBalInput('leaveBalAsOfDate',el=>saveLeaveBalanceConfig({asOfDate:el.value||''}),['change','input']);
bindLeaveBalInput('leaveBalSickOpen',el=>{
  const v=String(el.value).trim();
  if(v==='') return saveLeaveBalanceConfig({sickOpening:0});
  const n=Number(v);
  if(Number.isFinite(n)) saveLeaveBalanceConfig({sickOpening:n});
});
bindLeaveBalInput('leaveBalVacOpen',el=>{
  const v=String(el.value).trim();
  if(v==='') return saveLeaveBalanceConfig({vacationOpening:0});
  const n=Number(v);
  if(Number.isFinite(n)) saveLeaveBalanceConfig({vacationOpening:n});
});
bindLeaveBalInput('leaveBalFullHours',el=>{
  const n=Number(el.value);
  if(Number.isFinite(n) && n>=1) saveLeaveBalanceConfig({fullTimeHours:n});
});
bindLeaveBalInput('leaveBalSickRate',el=>{
  const n=Number(el.value);
  if(Number.isFinite(n) && n>=0) saveLeaveBalanceConfig({sickMonthlyRate:n});
});
bindLeaveBalInput('leaveBalVacRate',el=>{
  const n=Number(el.value);
  if(Number.isFinite(n) && n>=0) saveLeaveBalanceConfig({vacationMonthlyRate:n});
});
bindLeaveBalInput('leaveBalCap100',el=>saveLeaveBalanceConfig({capAt100Pct:!!el.checked}),['change']);
$('clearViolationFilter')?.addEventListener('click',()=>{
  selectedViolationFilters.clear();
  renderShifts();
});
$('bulkTopSelectAll')?.addEventListener('click',selectAllFilteredShifts);
$('bulkTopClear')?.addEventListener('click',clearShiftSelection);
$('bulkExportBtn')?.addEventListener('click',exportSelectedShiftsSummary);
$('clearReportTypeFilter')?.addEventListener('click',()=>{
  selectedReportTypeFilters.clear();
  renderShifts();
});
$('clearSpecialExtrasFilter')?.addEventListener('click',()=>{
  selectedSpecialExtraFilters.clear();
  renderShifts();
});
$('clearLocationFilter')?.addEventListener('click',()=>{
  selectedStartLocFilters.clear();
  selectedEndLocFilters.clear();
  startLocFilterMode='include';
  endLocFilterMode='include';
  selectedLocLineFilter='all';
  renderShifts();
});
$('payslipMonth').value=getActiveAppMonth();
$('payslipMonth').addEventListener('change',()=>{
  if($('payslipMonth').value) setActiveAppMonth($('payslipMonth').value);
});
$('openPayslipFromSummary')?.addEventListener('click',()=>{
  showAppTab('payslip');
});
$('savePayslip').addEventListener('click',savePayslipData);

renderShifts(); renderSummary(); renderPayslipComparison(); renderTodayDashboard(); renderLeaveBalanceUi();

/*
  ניווט התחלתי:
  - אם יש hash בכתובת (#shifts / #summary / #shift/<id> / #day/<date> וכו') — נשארים בדיוק באותו מסך גם אחרי רענון!
  - אחרת בודקים sessionStorage מאותה הפעלה.
  - בפתיחה חדשה: אם יש משמרת היום -> "היום", אחרת -> "ראשי".
*/
let initialRoute=parseRouteFromHash(location.hash);
if(!initialRoute){
  try{
    const savedRouteRaw=sessionStorage.getItem(LAST_ROUTE_SESSION_KEY);
    if(savedRouteRaw){
      const parsed=JSON.parse(savedRouteRaw);
      if(parsed && APP_TABS.includes(parsed.salaryAppTab)){
        initialRoute={tab:parsed.salaryAppTab,shiftId:parsed.shiftId||null,dayDate:parsed.dayDate||null};
      }
    }
  }catch(e){}
}
if(!initialRoute){
  let savedTab='';
  try{ savedTab=sessionStorage.getItem(ACTIVE_TAB_SESSION_KEY)||''; }catch(e){}
  if(APP_TABS.includes(savedTab)){
    initialRoute={tab:savedTab};
  }
}
if(!initialRoute){
  const hasShiftToday=shifts.some(sh=>sh.date===currentDate);
  initialRoute={tab:(hasShiftToday && getAppMode()!=='salary')?'todayDashboard':'mainDashboard'};
}
applyRouteObject(initialRoute,{historyMode:'replace'});
initModalBackGuard();
(function initAppModeControls(){
  applyAppMode(getAppMode());
  $('appModeBtnSalary')?.addEventListener('click',()=>setAppMode('salary'));
  $('appModeBtnFull')?.addEventListener('click',()=>setAppMode('full'));

  const modal=$('appModeOnboardingModal');
  let onboardStep=1;
  let onboardSelectedMode='full';
  const OB_FIELD_MAP=[
    ['obBaseRate','baseRate'],
    ['obTravelPerDay','travelPerDay'],
    ['obTravelMonthlyCap','travelMonthlyCap'],
    ['obPerDiemPerDay','perDiemPerDay'],
    ['obNightPct','nightPct'],
    ['obHolidayPct','holidayPct'],
    ['obCreditPoints','creditPoints'],
    ['obPensionPct','pensionPct'],
    ['obStudyFundPct','studyFundPct'],
    ['obStudyFundBaseMode','studyFundBaseMode'],
    ['obRosterDriverName','rosterDriverName']
  ];
  const onboardStepTitles={
    1:'שלב 1 מתוך 3 · בחירת ממשק',
    2:'שלב 2 מתוך 3 · מראה וצבע',
    3:'שלב 3 מתוך 3 · נתוני שכר (אופציונלי)'
  };
  const syncOnboardModeCards=()=>{
    $('onboardModeSalaryBtn')?.classList.toggle('selected',onboardSelectedMode==='salary');
    $('onboardModeFullBtn')?.classList.toggle('selected',onboardSelectedMode==='full');
    applyAppMode(onboardSelectedMode);
  };
  const renderOnboardStep=()=>{
    if(!modal) return;
    modal.querySelectorAll('[data-onboard-step]').forEach(el=>{
      el.classList.toggle('hidden', Number(el.dataset.onboardStep)!==onboardStep);
    });
    modal.querySelectorAll('[data-onboard-dot]').forEach(dot=>{
      const idx=Number(dot.dataset.onboardDot);
      dot.classList.toggle('active', idx===onboardStep);
      dot.classList.toggle('done', idx<onboardStep);
    });
    if($('onboardStepSub')) $('onboardStepSub').textContent=onboardStepTitles[onboardStep]||'';
    $('onboardBackBtn')?.classList.toggle('hidden', onboardStep<=1);
    $('onboardNextBtn')?.classList.toggle('hidden', onboardStep>=3);
    $('onboardSkipSalaryBtn')?.classList.toggle('hidden', onboardStep!==3);
    $('onboardFinishBtn')?.classList.toggle('hidden', onboardStep!==3);
    applyAppTheme();
    const body=modal.querySelector('.onboard-body');
    if(body) body.scrollTop=0;
  };
  const completeOnboardingWizard=(useDefaults)=>{
    if(!modal) return;
    if(useDefaults){
      applyValuesToSettingInputs(DEFAULT_SALARY_RATE_VALUES);
    }else{
      OB_FIELD_MAP.forEach(([obId,setId])=>{
        const src=$(obId), dst=$(setId);
        if(!src || !dst) return;
        const v=String(src.value??'').trim();
        const defVal=DEFAULT_SALARY_RATE_VALUES[setId] ?? DEFAULT_GENERAL_PREF_VALUES[setId] ?? '';
        dst.value=v!=='' ? v : String(defVal);
      });
    }
    saveSettings();
    clearSettingsDirty();
    setAppMode(onboardSelectedMode);
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden','true');
    document.body.classList.remove('modal-open');
    renderAll();
    if(typeof hapticFeedback==='function') hapticFeedback('success');
    setTimeout(()=>{ window.maybeShowAndroidUpgradePrompt?.(); }, 350);
  };
  if(modal && modal.dataset.wizardBound!=='1'){
    modal.dataset.wizardBound='1';
    $('onboardModeSalaryBtn')?.addEventListener('click',()=>{
      onboardSelectedMode='salary';
      syncOnboardModeCards();
      if(typeof hapticFeedback==='function') hapticFeedback('tick');
    });
    $('onboardModeFullBtn')?.addEventListener('click',()=>{
      onboardSelectedMode='full';
      syncOnboardModeCards();
      if(typeof hapticFeedback==='function') hapticFeedback('tick');
    });
    $('onboardNextBtn')?.addEventListener('click',()=>{
      if(onboardStep<3){
        onboardStep+=1;
        renderOnboardStep();
        if(typeof hapticFeedback==='function') hapticFeedback('tick');
      }
    });
    $('onboardBackBtn')?.addEventListener('click',()=>{
      if(onboardStep>1){
        onboardStep-=1;
        renderOnboardStep();
        if(typeof hapticFeedback==='function') hapticFeedback('tick');
      }
    });
    $('onboardSkipSalaryBtn')?.addEventListener('click',()=>completeOnboardingWizard(true));
    $('onboardFinishBtn')?.addEventListener('click',()=>completeOnboardingWizard(false));
  }
  const openOnboardingWizard=()=>{
    if(!modal) return;
    onboardStep=1;
    onboardSelectedMode=getStoredAppModeRaw()==='salary' ? 'salary' : 'full';
    const storedSettings=readStoredSettings();
    OB_FIELD_MAP.forEach(([obId,setId])=>{
      const el=$(obId);
      if(!el) return;
      const defVal=DEFAULT_SALARY_RATE_VALUES[setId] ?? DEFAULT_GENERAL_PREF_VALUES[setId] ?? '';
      el.value=storedSettings[setId]!==undefined && storedSettings[setId]!=='' ? String(storedSettings[setId]) : String(defVal);
    });
    syncOnboardModeCards();
    renderOnboardStep();
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden','false');
    document.body.classList.add('modal-open');
  };
  window.openOnboardingWizard=openOnboardingWizard;

  const stored=getStoredAppModeRaw();
  if(!stored){
    if(shifts.length>0){
      // Existing users stay on full mode seamlessly
      setAppMode('full',{silent:true});
    }else{
      openOnboardingWizard();
    }
  }
})();
const syncHapticsUi=()=>{
  const mainOn=!!$('hapticsEnabled')?.checked;
  if($('hapticsAllClicks')) $('hapticsAllClicks').disabled=!mainOn;
  if($('hapticsStrength')) $('hapticsStrength').disabled=!mainOn;
  if($('hapticsStrengthLabel')) $('hapticsStrengthLabel').textContent=hapticsStrengthText(getHapticsStrength());
};
syncHapticsUi();
$('hapticsEnabled')?.addEventListener('change',()=>{
  syncHapticsUi();
  saveSettings();
  if($('hapticsEnabled')?.checked) hapticFeedback('tap');
});
$('hapticsAllClicks')?.addEventListener('change',()=>{
  saveSettings();
  if($('hapticsAllClicks')?.checked) hapticFeedback('tick');
});
$('hapticsStrength')?.addEventListener('input',()=>{
  syncHapticsUi();
  hapticFeedback('tap');
});
$('hapticsStrength')?.addEventListener('change',()=>{
  syncHapticsUi();
  saveSettings();
  hapticFeedback('tap');
});
$('activeTripNotifEnabled')?.addEventListener('change',()=>{
  saveSettings();
  syncActiveTripNotification();
  window.dispatchEvent(new Event('salary-notification-settings-changed'));
  window.SalaryNativeBridge?.syncAll?.(true);
});
$('preTripNotifEnabled')?.addEventListener('change',()=>{
  saveSettings();
  checkPreTripNotification();
  window.dispatchEvent(new Event('salary-notification-settings-changed'));
  window.SalaryNativeBridge?.syncAll?.(true);
});
setTimeout(openDeepLinkFromUrl,0);
setTimeout(()=>{
  syncActiveTripNotification({alertOnNew:false,forceSilent:true});
  checkPreTripNotification();
},250);

// initBiometricLock ממתין לבדיקה אסינכרונית, ולכן קובעים את מצב הנעילה (וההתאוששות) כבר עכשיו.
showAppLockIfNeeded({autoAttempt:false});
initBiometricLock();


let pendingServiceWorker=null;
let remoteVersion=null;
let reloadingForUpdate=false;

function showUpdateBanner(worker,version=null,displayVersion=null){
  if(worker) pendingServiceWorker=worker;
  if(version) remoteVersion=version;
  const label=displayVersion || (version ? String(version) : null);
  const title=$('updateBannerTitle');
  if(title) title.textContent=label ? `גרסה ${label} זמינה` : 'גרסה חדשה זמינה';
  $('updateBanner').classList.remove('hidden');
}
function hideUpdateBanner(){ $('updateBanner').classList.add('hidden'); }

async function fetchRemoteVersionInfo(){
  try{
    const r=await fetch(`${VERSION_URL}?t=${Date.now()}`,{cache:'no-store'});
    if(!r.ok) return null;
    const info=await r.json();
    const version=Number(info.version||0);
    if(!Number.isFinite(version)) return null;
    return {version,displayVersion:String(info.displayVersion||version)};
  }catch(e){ return null; }
}
async function checkRemoteVersion(){
  if(window.SalaryNativeBridge?.isNative()) return null;
  const info=await fetchRemoteVersionInfo();
  if(info && info.version>APP_VERSION) showUpdateBanner(null,info.version,info.displayVersion);
  return info;
}
async function handleWaitingWorker(worker){
  if(!worker) return;
  const info=await fetchRemoteVersionInfo();
  if(info && info.version>APP_VERSION){
    showUpdateBanner(worker,info.version,info.displayVersion);
    return;
  }
  // A waiting worker for the same/older app version is not a user-visible update.
  // Activate it silently so the same update banner does not reappear on every launch.
  try{ worker.postMessage({type:'SKIP_WAITING'}); }catch(e){}
}

$('applyUpdate').onclick=async()=>{
  const btn=$('applyUpdate');
  btn.disabled=true;
  btn.textContent='מעדכן...';
  try{
    const reg=await navigator.serviceWorker?.getRegistration();
    if(reg){
      await reg.update().catch(()=>{});
      const waiting=reg.waiting || pendingServiceWorker;
      if(waiting){
        waiting.postMessage({type:'SKIP_WAITING'});
        return;
      }
    }
    // Cache-busting reload fallback when no waiting worker is available.
    const u=new URL(location.href);
    u.searchParams.set('appUpdate',String(Date.now()));
    location.replace(u.toString());
  }catch(e){
    location.reload();
  }
};
$('dismissUpdate').onclick=hideUpdateBanner;

if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(reloadingForUpdate) return;
    reloadingForUpdate=true;
    const u=new URL(location.href);
    u.searchParams.set('updated',String(Date.now()));
    location.replace(u.toString());
  });

  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
    if(reg.waiting) handleWaitingWorker(reg.waiting);
    reg.addEventListener('updatefound',()=>{
      const worker=reg.installing;
      if(!worker) return;
      worker.addEventListener('statechange',()=>{
        if(worker.state==='installed' && navigator.serviceWorker.controller){
          handleWaitingWorker(worker);
        }
      });
    });
    reg.update().catch(()=>{});
  }).catch(()=>{});
}

checkRemoteVersion();
setInterval(checkRemoteVersion,15*60*1000);
checkDdServerUpdate();
setInterval(checkDdServerUpdate,6*60*60*1000);

(function initShareAppSettings(){
  const INSTALL_URL='https://firasnajjar59.github.io/Salary-app/install.html';
  const SHARE_TEXT=
    'היי! הנה קישור להתקנת אפליקציית "מחברת" (שעות, שכר, רוסטר ותיעוד משמרות):\n'
    +INSTALL_URL+'\n\n'
    +'• אנדרואיד: מורידים ומתקינים ישירות מהכפתור.\n'
    +'• אייפון: חשוב לפתוח ב-Safari ולהוסיף למסך הבית (כדי שהנתונים לא יימחקו).\n'
    +'• מומלץ לחבר גיבוי Google Drive בהגדרות (הנתונים נשמרים רק בטלפון ובגוגל האישי שלך).';

  const statusEl=$('shareAppStatus');
  const setStatus=msg=>{
    if(!statusEl) return;
    statusEl.textContent=msg||'';
    statusEl.classList.toggle('hidden',!msg);
    clearTimeout(setStatus._t);
    if(msg) setStatus._t=setTimeout(()=>{ statusEl.classList.add('hidden'); },3500);
  };

  async function copyToClipboard(text,okMsg){
    try{
      if(navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(text);
        setStatus(okMsg);
        if(typeof hapticFeedback==='function') hapticFeedback('success');
        return true;
      }
    }catch(_){}
    try{
      const ta=document.createElement('textarea');
      ta.value=text;
      ta.style.position='fixed';
      ta.style.opacity='0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setStatus(okMsg);
      if(typeof hapticFeedback==='function') hapticFeedback('success');
      return true;
    }catch(_){
      setStatus('קישור ההתקנה: '+INSTALL_URL);
      return false;
    }
  }

  $('shareAppWhatsappBtn')?.addEventListener('click',()=>{
    if(typeof hapticFeedback==='function') hapticFeedback('tap');
    window.open('https://wa.me/?text='+encodeURIComponent(SHARE_TEXT),'_blank','noopener');
  });

  $('shareAppNativeBtn')?.addEventListener('click',async()=>{
    if(typeof hapticFeedback==='function') hapticFeedback('tap');
    if(typeof navigator.share==='function'){
      try{
        await navigator.share({
          title:'התקנת מחברת — שעות, שכר ותיעוד',
          text:SHARE_TEXT,
          url:INSTALL_URL
        });
        setStatus('✅ הקישור שותף בהצלחה!');
        return;
      }catch(err){
        if(err && err.name==='AbortError') return;
      }
    }
    await copyToClipboard(SHARE_TEXT,'✅ הודעת ההזמנה והקישור הועתקו — אפשר להדביק ולשלוח!');
  });

  $('copyAppInstallLinkBtn')?.addEventListener('click',()=>{
    copyToClipboard(INSTALL_URL,'✅ קישור ההתקנה הועתק ללוח!');
  });
})();

function isRunningNativeApp(){
  try{
    if(window.SalaryNativeBridge?.isNative?.()) return true;
    if(window.Capacitor?.isNativePlatform?.()) return true;
    if(window.Capacitor?.Plugins?.SalaryNative) return true;
  }catch(_){}
  return false;
}

(function initIosInstallBanner(){
  const banner=$('iosInstallBanner');
  if(!banner) return;
  const ua=navigator.userAgent||'';
  const isIos=/iPad|iPhone|iPod/i.test(ua) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  const isStandalone=Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone===true);
  const dismissed=(()=>{ try{ return sessionStorage.getItem('salaryApp.iosBannerDismissed.v1')==='1'; }catch(_){ return false; } })();

  $('dismissIosInstallBanner')?.addEventListener('click',()=>{
    banner.classList.add('hidden');
    try{ sessionStorage.setItem('salaryApp.iosBannerDismissed.v1','1'); }catch(_){}
  });

  $('iosBannerGoDriveBtn')?.addEventListener('click',()=>{
    if(typeof showAppTab==='function') showAppTab('settings');
    setTimeout(()=>{
      const btn=$('connectDriveBtn');
      const det=btn?.closest('details');
      if(det) det.open=true;
      btn?.scrollIntoView({behavior:'smooth',block:'center'});
    },80);
  });

  setTimeout(()=>{
    if(isIos && !isStandalone && !isRunningNativeApp() && !dismissed){
      banner.classList.remove('hidden');
    }
  },120);
})();

(function initAndroidPwaUpgradePrompt(){
  const PROMPT_KEY='salaryApp.androidAppPromptDismissed.v1';
  const ua=navigator.userAgent||'';
  const isAndroid=/Android/i.test(ua);
  const settingsCard=$('androidAppDownloadSettingsCard');
  const modal=$('androidAppUpgradeModal');

  const isDismissed=()=>{
    try{ return localStorage.getItem(PROMPT_KEY)==='1'; }catch(_){ return false; }
  };
  const saveDismissed=()=>{
    try{ localStorage.setItem(PROMPT_KEY,'1'); }catch(_){}
  };
  const closeModal=()=>{
    if(!modal) return;
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden','true');
    document.body.classList.remove('modal-open');
  };
  const openModal=()=>{
    if(!isAndroid || isRunningNativeApp() || !modal || isDismissed()) return;
    // Do not overlap with first-run onboarding wizard
    const onboard=$('appModeOnboardingModal');
    if(onboard && !onboard.classList.contains('hidden')) return;
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden','false');
    document.body.classList.add('modal-open');
  };
  window.maybeShowAndroidUpgradePrompt=openModal;

  const declineAndRemember=()=>{
    saveDismissed();
    closeModal();
    if(typeof hapticFeedback==='function') hapticFeedback('tap');
  };

  $('androidUpgradeAcceptBtn')?.addEventListener('click',()=>{
    saveDismissed();
    closeModal();
    if(typeof hapticFeedback==='function') hapticFeedback('success');
  });
  $('androidUpgradeDeclineBtn')?.addEventListener('click',declineAndRemember);
  $('closeAndroidUpgradeModal')?.addEventListener('click',declineAndRemember);
  $('androidAppUpgradeBackdrop')?.addEventListener('click',declineAndRemember);

  $('androidUpgradeBackupFirstBtn')?.addEventListener('click',()=>{
    closeModal();
    if(typeof showAppTab==='function') showAppTab('settings');
    setTimeout(()=>{
      const btn=$('connectDriveBtn');
      const det=btn?.closest('details');
      if(det) det.open=true;
      btn?.scrollIntoView({behavior:'smooth',block:'center'});
    },80);
  });

  setTimeout(()=>{
    if(!isAndroid || isRunningNativeApp()){
      settingsCard?.classList.add('hidden');
      return;
    }
    // Always show the Android native app download card in Settings for Android PWA/browser users
    settingsCard?.classList.remove('hidden');
    if(!isDismissed()){
      setTimeout(openModal,350);
    }
  },150);
})();

/* =====================================================================
   גרסאות קודמות של גיבוי Google Drive — ממשק בלבד (T-17)
   קורא אך ורק ל-window.driveVersions לפי docs/DRIVE-VERSIONS-CONTRACT.md
   ===================================================================== */
(function initDriveVersionsUi(){
  const PAGE_SIZE=10;
  const IC_RESTORE='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>';
  const IC_SPIN='<svg class="dv-spin" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>';
  const IC_WARN='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>';
  const IC_INFO='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>';
  const IC_OK='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/></svg>';
  const IC_PLUS='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>';
  const IC_CHECK='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  const IC_DL='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
  const IC_HIST='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';

  const state={
    items:[],
    visibleCount:PAGE_SIZE,
    partialError:'',
    listLoading:false,
    listError:null,       // {code, message, retryKind, retryId}
    verifyingId:'',
    compareToken:'',
    comparison:null,
    compareBanner:null,   // {tone, code, message, retryKind}
    showAllOnlyHere:false,
    restoring:false,
    reqSeq:0
  };

  function pad2(n){ return String(n).padStart(2,'0'); }
  function fmtDateTimeHe(iso){
    const ms=Date.parse(String(iso||''));
    if(!Number.isFinite(ms)) return 'תאריך לא ידוע';
    const d=new Date(ms);
    const now=new Date();
    const hm=`${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    const sameDay=d.getFullYear()===now.getFullYear() && d.getMonth()===now.getMonth() && d.getDate()===now.getDate();
    if(sameDay) return `היום, ${hm}`;
    return `${pad2(d.getDate())}/${pad2(d.getMonth()+1)}/${d.getFullYear()}, ${hm}`;
  }
  function fmtDateOnlyHe(iso){
    const ms=Date.parse(String(iso||''));
    if(!Number.isFinite(ms)) return '';
    const d=new Date(ms);
    return `${pad2(d.getDate())}/${pad2(d.getMonth()+1)}/${d.getFullYear()}`;
  }
  function fmtIsoYmd(ymd, withYear=true){
    const m=String(ymd||'').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if(!m) return String(ymd||'');
    return withYear ? `${m[3]}/${m[2]}/${m[1]}` : `${m[3]}/${m[2]}`;
  }
  function fmtRange(r){
    if(!r || (!r.from && !r.to)) return '—';
    const y1=String(r.from||'').slice(0,4), y2=String(r.to||'').slice(0,4);
    const showYr=!!(y1 && y2 && y1!==y2);
    return `${fmtIsoYmd(r.from,showYr)} עד ${fmtIsoYmd(r.to,showYr)}`;
  }
  function fmtPlatformHe(raw){
    if(!raw) return 'מקור לא ידוע';
    const s=String(raw).trim();
    if(!s) return 'מקור לא ידוע';
    const low=s.toLowerCase();
    if(low==='אפליקציית אנדרואיד' || low==='android (apk)' || low==='android apk' || low==='android native' || low==='android app') return 'אפליקציית אנדרואיד';
    if(low==='דפדפן / pwa (אנדרואיד)' || low==='android (pwa)' || low==='android pwa') return 'דפדפן אנדרואיד (PWA)';
    if(low==='אייפון (pwa)' || low==='iphone safari' || low==='iphone (pwa)' || low==='ios (pwa)' || low==='ios safari') return 'אייפון (PWA)';
    if(low==='chrome desktop' || low==='desktop' || low==='desktop browser') return 'דפדפן מחשב (PWA)';
    if(low==='דפדפן / pwa' || low==='web' || low==='pwa') return 'דפדפן (PWA)';
    return s;
  }
  function fmtShiftMeta(item){
    const cnt=item.shiftCount===null || item.shiftCount===undefined
      ? 'מספר המשמרות לא ידוע'
      : (item.shiftCount===1 ? 'משמרת אחת' : `${item.shiftCount} משמרות`);
    const plat=fmtPlatformHe(item.platform);
    return `${cnt} · ${plat}`;
  }
  function fmtShiftLine(s){
    const parts=[fmtIsoYmd(s.date,true)];
    if(s.leaveLabel) parts.push(s.leaveLabel);
    else if(s.hours) parts.push(s.hours);
    if(s.trips>0) parts.push(s.trips===1 ? 'סיבוב אחד' : `${s.trips} סיבובים`);
    if(s.reports>0) parts.push(s.reports===1 ? 'דוח נהג' : `${s.reports} דוחות נהג`);
    if(s.approvals>0) parts.push(s.approvals===1 ? 'אישור' : `${s.approvals} אישורים`);
    if(s.hasNote) parts.push('הערה');
    return parts.filter(Boolean).join(' · ');
  }
  function setModalVisible(id, open){
    const el=$(id);
    if(!el) return;
    if(open && typeof closeLiveQuickMenu==='function') closeLiveQuickMenu();
    el.classList.toggle('hidden', !open);
    el.setAttribute('aria-hidden', open ? 'false' : 'true');
  }

  function closeVersionsModal(){
    if(state.restoring) return;
    state.reqSeq++;
    state.listLoading=false;
    state.verifyingId='';
    setModalVisible('driveVersionsModal', false);
  }
  function closeCompareModal(){
    if(state.restoring) return;
    state.compareToken='';
    state.comparison=null;
    state.compareBanner=null;
    state.showAllOnlyHere=false;
    setModalVisible('driveCompareModal', false);
  }
  function closeAllDriveModals(){
    state.restoring=false;
    closeCompareModal();
    closeVersionsModal();
  }
  window.closeDriveVersionsModal=closeVersionsModal;
  window.closeDriveCompareModal=closeCompareModal;

  function renderErrorBanner(err){
    if(!err) return '';
    const isWarn=err.code==='offline' || err.code==='auth' || err.code==='not_found' || err.code==='stale' || err.code==='changed';
    const cls=isWarn ? 'dv-banner dv-banner-warn' : 'dv-banner dv-banner-err';
    let btnHtml='';
    if(err.code==='auth'){
      btnHtml=`<button type="button" class="dv-pill-btn dv-btn-pri" data-dv-action="retry-auth">התחבר מחדש</button>`;
    }else if(err.code==='offline'){
      btnHtml=`<button type="button" class="dv-pill-btn dv-btn-surf" data-dv-action="retry">נסה שוב</button>`;
    }else if(err.code==='not_found' || err.code==='stale'){
      btnHtml=`<button type="button" class="dv-pill-btn dv-btn-surf" data-dv-action="refresh-list">רענן רשימה</button>`;
    }
    return `<div role="alert" class="${cls}">
      <div class="dv-banner-msg">${IC_WARN}<span>${escapeHtml(err.message||'אירעה שגיאה.')}</span></div>
      ${btnHtml}
    </div>`;
  }

  function renderVersionsList(){
    const host=$('driveVersionsBody');
    if(!host) return;
    const closeBtn=$('closeDriveVersionsBtn');
    if(closeBtn) closeBtn.disabled=state.restoring;

    if(state.listLoading){
      host.innerHTML=`
        <div class="dv-loading-card">
          <div class="dv-loading-row">${IC_SPIN}<span>טוען את רשימת הגיבויים…</span></div>
          <div class="dv-skel" aria-hidden="true"></div>
          <div class="dv-skel dv-skel-sm" aria-hidden="true"></div>
        </div>`;
      return;
    }

    const parts=[];
    if(state.listError) parts.push(renderErrorBanner(state.listError));
    if(state.partialError){
      parts.push(`<div role="alert" class="dv-banner dv-banner-warn"><div class="dv-banner-msg">${IC_WARN}<span>חלק מהרשימה לא נטען: ${escapeHtml(state.partialError)}</span></div></div>`);
    }

    if(!state.items.length && !state.listError){
      parts.push(`<div class="dv-empty-card">
        <div class="dv-empty-start">${IC_HIST}<span>עדיין אין גיבויים ב-Google Drive</span></div>
        <button type="button" class="dv-pill-btn dv-btn-pri" data-dv-action="backup-now">גבה עכשיו</button>
      </div>`);
    }else if(state.items.length){
      const slice=state.items.slice(0, state.visibleCount);
      const anyVerifying=!!state.verifyingId;
      parts.push(`<div class="dv-list">${slice.map(item=>{
        const isVerifying=state.verifyingId===item.id;
        const dateStr=fmtDateTimeHe(item.modifiedAt);
        const metaStr=fmtShiftMeta(item);
        if(!item.readable){
          return `<article class="dv-card dv-card-err" data-dv-card-id="${escapeHtml(item.id)}">
            <div class="dv-card-err-row">
              ${IC_WARN}
              <div class="dv-card-copy">
                <h3>${escapeHtml(dateStr)}</h3>
                <p class="dv-card-meta">${escapeHtml(metaStr)}</p>
                <p class="dv-card-err-msg">לא ניתן לקרוא את הגיבוי הזה, ולכן אי אפשר לשחזר אותו</p>
              </div>
            </div>
          </article>`;
        }
        const chips=[];
        if(item.isLatest) chips.push(`<span class="dv-chip dv-chip-pri">הגיבוי האחרון</span>`);
        if(item.device==='this') chips.push(`<span class="dv-chip dv-chip-muted">המכשיר הזה</span>`);
        else if(item.device==='other') chips.push(`<span class="dv-chip dv-chip-sec">מכשיר אחר</span>`);
        if(item.keptUntil){
          const until=fmtDateOnlyHe(item.keptUntil);
          if(until) chips.push(`<span class="dv-chip dv-chip-pri">נשמר לפחות עד ${escapeHtml(until)}</span>`);
        }
        if(item.partial){
          chips.push(`<span class="dv-chip dv-chip-warn">${IC_WARN}<span>נשמר כשחלק מהנתונים היו פגומים</span></span>`);
        }
        const btnCls=item.partial ? 'dv-restore-btn dv-btn-warn' : 'dv-restore-btn dv-btn-pri-c';
        return `<article class="dv-card${isVerifying?' is-verifying':''}" data-dv-card-id="${escapeHtml(item.id)}">
          <div class="dv-card-top">
            <div class="dv-card-copy">
              <h3>${escapeHtml(dateStr)}</h3>
              <p class="dv-card-meta">${escapeHtml(metaStr)}</p>
            </div>
            <button type="button" class="${btnCls}" data-dv-action="compare" data-dv-id="${escapeHtml(item.id)}" ${anyVerifying?'disabled':''}>
              ${isVerifying ? `${IC_SPIN}<span>בודק…</span>` : `${IC_RESTORE}<span>שחזר</span>`}
            </button>
          </div>
          ${chips.length ? `<div class="dv-chips">${chips.join('')}</div>` : ''}
        </article>`;
      }).join('')}</div>`);

      if(state.items.length > state.visibleCount){
        parts.push(`<button type="button" class="dv-load-more" data-dv-action="load-more" ${anyVerifying?'disabled':''}>הצג עוד</button>`);
      }
    }

    host.innerHTML=parts.join('');
  }

  function renderCompareModal(){
    const subEl=$('driveCompareSub');
    const bodyEl=$('driveCompareBody');
    const footEl=$('driveCompareFooter');
    const closeBtn=$('closeDriveCompareBtn');
    if(!bodyEl || !footEl || !state.comparison) return;

    const c=state.comparison;
    const item=c.item||{};
    if(closeBtn) closeBtn.disabled=state.restoring;

    const subParts=[`גיבוי מ-${fmtDateTimeHe(item.modifiedAt)}`];
    if(item.platform) subParts.push(fmtPlatformHe(item.platform));
    if(item.device==='this') subParts.push('המכשיר הזה');
    else if(item.device==='other') subParts.push('מכשיר אחר');
    if(subEl) subEl.textContent=subParts.join(' · ');

    const blocks=[];
    if(state.compareBanner){
      blocks.push(renderErrorBanner(state.compareBanner));
    }

    if(c.warnings?.emptyBackup){
      blocks.push(`<div role="alert" class="dv-banner dv-banner-err"><div class="dv-banner-msg">${IC_WARN}<span>הגיבוי ריק, וכל המשמרות במכשיר יימחקו</span></div></div>`);
    }
    if(c.warnings?.partialBackup){
      blocks.push(`<div role="alert" class="dv-banner dv-banner-warn"><div class="dv-banner-msg">${IC_WARN}<span>הגיבוי נשמר כשחלק מהנתונים היו פגומים</span></div></div>`);
    }
    if(c.warnings?.localDamaged){
      blocks.push(`<div class="dv-damaged-box">
        <div class="dv-damaged-head">
          <strong>נתוני המכשיר: לא ניתן לקריאה</strong>
          ${c.downloadBlocked ? `<span class="dv-chip dv-chip-err">הורדת גיבוי מושבתת</span>` : ''}
        </div>
        <p>עותק מהנתונים הפגומים יישמר לפני השחזור.</p>
      </div>`);
    }
    if(c.identical){
      blocks.push(`<div class="dv-banner dv-banner-suc"><div class="dv-banner-msg">${IC_OK}<span>אין הבדלים בין הגיבוי לנתונים במכשיר</span></div></div>`);
    }

    // 3-column comparison table (row 5 titled "הגדרות" per requirement)
    const nowShiftsTxt=c.shiftCount?.now===null ? 'לא ניתן לקריאה' : String(c.shiftCount?.now ?? 0);
    const afterShiftsTxt=String(c.shiftCount?.after ?? 0);
    const shiftsDiffCls=c.shiftCount?.now!==c.shiftCount?.after ? 'dv-val-pill dv-val-pri' : 'dv-val-plain';

    const nowRangeTxt=c.dateRange?.now===null ? 'לא ניתן לקריאה' : fmtRange(c.dateRange?.now);
    const afterRangeTxt=fmtRange(c.dateRange?.after);
    const rangeDiff=nowRangeTxt!==afterRangeTxt;

    const fmtGroupAfter=(g)=>{
      if(!g?.inBackup) return `<span class="dv-val-muted">לא בגיבוי, לא ישתנו</span>`;
      const cls=g.changed ? 'dv-val-pill dv-val-pri' : 'dv-val-plain';
      return `<span class="${cls}" dir="ltr">${escapeHtml(String(g.after ?? 0))}</span>`;
    };

    const settingsAfter=c.settingsChanged>0
      ? `<span class="dv-val-pill dv-val-warn">${c.settingsChanged===1 ? 'ערך אחד שונה' : `${c.settingsChanged} ערכים שונים`}</span>`
      : `<span class="dv-val-muted">ללא שינוי</span>`;

    const ddAfter=c.ddTables==='different'
      ? `<span class="dv-val-pill dv-val-warn">שונות</span>`
      : (c.ddTables==='not_in_backup'
        ? `<span class="dv-val-muted">לא בגיבוי, לא ישתנו</span>`
        : `<span class="dv-val-muted">ללא שינוי</span>`);

    const prefsAfter=c.preferences?.changed>0
      ? `<span class="dv-val-pill dv-val-pri">${c.preferences.changed===1 ? 'שינוי אחד' : `${c.preferences.changed} שינויים`}</span>`
      : (c.preferences?.notInBackup>0 && c.preferences?.changed===0
        ? `<span class="dv-val-muted">ללא שינוי</span>`
        : `<span class="dv-val-muted">ללא שינוי</span>`);

    blocks.push(`<div class="dv-table-card">
      <div class="dv-t-row dv-t-head">
        <span>רכיב</span>
        <span class="dv-t-center">עכשיו במכשיר</span>
        <span class="dv-t-end dv-t-pri">אחרי השחזור</span>
      </div>
      <div class="dv-t-row">
        <span class="dv-t-lbl">משמרות</span>
        <span class="dv-t-center dv-t-muted" ${c.shiftCount?.now!==null?'dir="ltr"':''}>${escapeHtml(nowShiftsTxt)}</span>
        <span class="dv-t-end"><span class="${shiftsDiffCls}" dir="ltr">${escapeHtml(afterShiftsTxt)}</span></span>
      </div>
      <div class="dv-t-row">
        <span class="dv-t-lbl">טווח תאריכים</span>
        <span class="dv-t-center dv-t-muted dv-t-sm">${escapeHtml(nowRangeTxt)}</span>
        <span class="dv-t-end"><span class="${rangeDiff?'dv-val-box dv-val-pri':'dv-val-muted'} dv-t-sm">${escapeHtml(afterRangeTxt)}</span></span>
      </div>
      <div class="dv-t-row">
        <span class="dv-t-lbl">תלושים</span>
        <span class="dv-t-center dv-t-muted" dir="ltr">${escapeHtml(String(c.payslips?.now ?? 0))}</span>
        <span class="dv-t-end">${fmtGroupAfter(c.payslips)}</span>
      </div>
      <div class="dv-t-row">
        <span class="dv-t-lbl">אירועים אישיים</span>
        <span class="dv-t-center dv-t-muted" dir="ltr">${escapeHtml(String(c.personalEvents?.now ?? 0))}</span>
        <span class="dv-t-end">${fmtGroupAfter(c.personalEvents)}</span>
      </div>
      <div class="dv-t-row">
        <span class="dv-t-lbl">הגדרות</span>
        <span class="dv-t-center dv-t-muted dv-t-sm">קיימות</span>
        <span class="dv-t-end">${settingsAfter}</span>
      </div>
      <div class="dv-t-row">
        <span class="dv-t-lbl">טבלאות DD</span>
        <span class="dv-t-center dv-t-muted dv-t-sm">מעודכנות</span>
        <span class="dv-t-end">${ddAfter}</span>
      </div>
      <div class="dv-t-row dv-t-last">
        <span class="dv-t-lbl">העדפות</span>
        <span class="dv-t-center dv-t-muted dv-t-sm">נוכחיות</span>
        <span class="dv-t-end">${prefsAfter}</span>
      </div>
      <p class="dv-table-note">העדפות כוללות ערכת נושא, גופנים, יעד נטו, יתרות, תבניות דוח ומצב אפליקציה.</p>
    </div>`);

    // Destructive changes: shifts.onlyHere
    const onlyHere=c.shifts?.onlyHere||[];
    if(onlyHere.length){
      const shown=state.showAllOnlyHere ? onlyHere : onlyHere.slice(0,3);
      const heading=onlyHere.length===1
        ? 'משמרת אחת קיימת רק במכשיר ותימחק'
        : `${onlyHere.length} משמרות קיימות רק במכשיר ויימחקו`;
      blocks.push(`<div role="alert" class="dv-danger-card">
        <div class="dv-danger-row">
          ${IC_WARN}
          <div class="dv-danger-copy">
            <h3>${escapeHtml(heading)}</h3>
            <ul class="dv-shift-lines">${shown.map(s=>`<li>${escapeHtml(fmtShiftLine(s))}</li>`).join('')}</ul>
            ${onlyHere.length>3 ? `<button type="button" class="dv-link-btn" data-dv-action="toggle-only-here">${state.showAllOnlyHere ? 'הצג פחות' : `הצג את כולן (${onlyHere.length})`}</button>` : ''}
          </div>
        </div>
      </div>`);
    }

    // Restore summary: added, changed, same
    if(c.shifts){
      const summaryRows=[];
      if(c.shifts.added.length){
        const txt=c.shifts.added.length===1 ? 'משמרת אחת תתווסף' : `${c.shifts.added.length} משמרות יתווספו`;
        summaryRows.push(`<div class="dv-sum-item dv-sum-suc">${IC_PLUS}<span>${escapeHtml(txt)}</span></div>`);
      }
      if(c.shifts.changed.length){
        const txt=c.shifts.changed.length===1 ? 'משמרת אחת תוחזר לגרסה שבגיבוי' : `${c.shifts.changed.length} משמרות יוחזרו לגרסה שבגיבוי`;
        const details=c.shifts.changed.slice(0,5).map(ch=>{
          const nowLbl=ch.now?.leaveLabel || ch.now?.hours || '—';
          const afterLbl=ch.after?.leaveLabel || ch.after?.hours || '—';
          const flds=Array.isArray(ch.fields) && ch.fields.length ? ` (${ch.fields.join(', ')})` : '';
          return `<p class="dv-sum-sub">${escapeHtml(fmtIsoYmd(ch.date,true))} · <span dir="ltr">${escapeHtml(nowLbl)} → ${escapeHtml(afterLbl)}</span>${escapeHtml(flds)}</p>`;
        }).join('');
        summaryRows.push(`<div class="dv-sum-block"><div class="dv-sum-item dv-sum-warn">${IC_RESTORE}<span>${escapeHtml(txt)}</span></div>${details}</div>`);
      }
      if(c.shifts.same>0){
        const txt=c.shifts.same===1 ? 'משמרת אחת זהה' : `${c.shifts.same} משמרות זהות`;
        summaryRows.push(`<div class="dv-sum-item dv-sum-muted">${IC_CHECK}<span>${escapeHtml(txt)}</span></div>`);
      }
      if(summaryRows.length){
        blocks.push(`<div class="dv-summary-card">${summaryRows.join('')}</div>`);
      }
    }

    // Safety info box
    blocks.push(`<div class="dv-safety-box">${IC_INFO}<p>השחזור מחליף את הנתונים במכשיר. אם משהו נכשל באמצע, הנתונים הקיימים חוזרים.</p></div>`);

    bodyEl.innerHTML=blocks.join('');

    // Sticky Footer Actions
    const destructive=!!(c.warnings?.emptyBackup || onlyHere.length>0);
    const footParts=[];
    if(!c.identical){
      const restoreBtnCls=destructive ? 'dv-foot-btn dv-foot-err' : 'dv-foot-btn dv-foot-pri';
      footParts.push(`<button type="button" class="${restoreBtnCls}" data-dv-action="confirm-restore" ${state.restoring?'disabled':''}>
        ${state.restoring ? `${IC_SPIN}<span>משחזר…</span>` : `${IC_RESTORE}<span>שחזר את הגיבוי הזה</span>`}
      </button>`);
    }
    const dlBlocked=!!c.downloadBlocked;
    if(!c.identical){
      footParts.push(`<button type="button" class="dv-foot-btn dv-foot-pri-c" data-dv-action="download-current" ${(state.restoring||dlBlocked)?'disabled':''} ${dlBlocked?`title="${escapeHtml(c.downloadBlocked)}"`:''}>
        ${IC_DL}<span>הורד קודם גיבוי של הנתונים הנוכחיים</span>
      </button>`);
      if(dlBlocked){
        footParts.push(`<p class="dv-dl-blocked">${escapeHtml(c.downloadBlocked)}</p>`);
      }
    }
    footParts.push(`<button type="button" class="dv-foot-btn dv-foot-surf" data-dv-action="back-to-list" ${state.restoring?'disabled':''}>חזרה לרשימה</button>`);
    footEl.innerHTML=footParts.join('');
  }

  // Must be called directly from click handler with NO await before window.driveVersions.list()
  function runList(){
    if(!window.driveVersions) return;
    const seq=++state.reqSeq;
    state.listLoading=true;
    state.listError=null;
    state.partialError='';
    state.verifyingId='';
    setModalVisible('driveVersionsModal', true);
    renderVersionsList();
    const p=window.driveVersions.list();
    Promise.resolve(p).then(res=>{
      if(seq!==state.reqSeq) return;
      state.listLoading=false;
      if(!res || !res.ok){
        const code=res?.code||'failed';
        if(code==='locked' || code==='not_connected'){
          closeAllDriveModals();
          if(res?.message) renderCloudBackupStatus(res.message);
          return;
        }
        state.items=[];
        state.listError={code, message:res?.message||'טעינת הגיבויים נכשלה.', retryKind:'list'};
        renderVersionsList();
        return;
      }
      state.items=Array.isArray(res.items) ? res.items : [];
      state.visibleCount=PAGE_SIZE;
      state.partialError=String(res.partialError||'');
      state.listError=null;
      renderVersionsList();
    });
  }

  // Must be called directly from click handler with NO await before window.driveVersions.compare(id)
  function runCompare(id){
    if(!window.driveVersions || !id || state.verifyingId || state.restoring) return;
    const seq=++state.reqSeq;
    state.verifyingId=id;
    state.listError=null;
    renderVersionsList();
    const p=window.driveVersions.compare(id);
    Promise.resolve(p).then(res=>{
      if(seq!==state.reqSeq) return;
      state.verifyingId='';
      if(!res || !res.ok){
        const code=res?.code||'failed';
        if(code==='locked' || code==='not_connected'){
          closeAllDriveModals();
          if(res?.message) renderCloudBackupStatus(res.message);
          return;
        }
        if(code==='unreadable' || code==='bad_record'){
          state.items=state.items.map(it=>it.id===id ? {...it, readable:false} : it);
        }
        state.listError={code, message:res?.message||'בדיקת הגיבוי נכשלה.', retryKind:'compare', retryId:id};
        renderVersionsList();
        return;
      }
      state.compareToken=res.token||'';
      state.comparison=res.comparison||null;
      state.compareBanner=null;
      state.showAllOnlyHere=false;
      setModalVisible('driveCompareModal', true);
      renderVersionsList();
      renderCompareModal();
    });
  }

  function runRestore(){
    if(!window.driveVersions || !state.compareToken || state.restoring) return;
    state.restoring=true;
    state.compareBanner=null;
    renderCompareModal();
    const p=window.driveVersions.restore(state.compareToken);
    Promise.resolve(p).then(res=>{
      if(res && res.ok){
        // Logic alerts and reloads page
        return;
      }
      state.restoring=false;
      const code=res?.code||'failed';
      if(code==='locked' || code==='not_connected'){
        closeAllDriveModals();
        if(res?.message) renderCloudBackupStatus(res.message);
        return;
      }
      if(code==='changed' && res.comparison){
        state.compareToken=res.token||state.compareToken;
        state.comparison=res.comparison;
        state.compareBanner={code:'changed', message:res.message||'הנתונים במכשיר השתנו, וההשוואה עודכנה.'};
        renderCompareModal();
        return;
      }
      if(code==='stale'){
        closeCompareModal();
        state.listError={code:'stale', message:res?.message||'צריך לפתוח את ההשוואה מחדש.', retryKind:'list'};
        renderVersionsList();
        return;
      }
      state.compareBanner={code, message:res?.message||'השחזור נכשל.', retryKind:'restore'};
      renderCompareModal();
    });
  }

  // Event wiring (delegated — zero inline onclick with data!)
  $('cloudVersionsBtn')?.addEventListener('click', ()=>{
    runList();
  });
  $('closeDriveVersionsBtn')?.addEventListener('click', closeVersionsModal);
  $('driveVersionsBackdrop')?.addEventListener('click', closeVersionsModal);
  $('closeDriveCompareBtn')?.addEventListener('click', closeCompareModal);
  $('driveCompareBackdrop')?.addEventListener('click', closeCompareModal);

  $('driveVersionsBody')?.addEventListener('click', (e)=>{
    const btn=e.target.closest('button[data-dv-action]');
    if(!btn || btn.disabled) return;
    const act=btn.dataset.dvAction;
    if(act==='compare'){
      runCompare(btn.dataset.dvId);
    }else if(act==='load-more'){
      state.visibleCount+=PAGE_SIZE;
      renderVersionsList();
    }else if(act==='backup-now'){
      closeVersionsModal();
      $('cloudBackupBtn')?.click();
    }else if(act==='refresh-list'){
      runList();
    }else if(act==='retry' || act==='retry-auth'){
      const err=state.listError;
      if(err?.retryKind==='compare' && err.retryId) runCompare(err.retryId);
      else runList();
    }
  });

  $('driveCompareBody')?.addEventListener('click', (e)=>{
    const btn=e.target.closest('button[data-dv-action]');
    if(!btn || btn.disabled) return;
    const act=btn.dataset.dvAction;
    if(act==='toggle-only-here'){
      state.showAllOnlyHere=!state.showAllOnlyHere;
      renderCompareModal();
    }else if(act==='retry' || act==='retry-auth'){
      runRestore();
    }else if(act==='refresh-list'){
      closeCompareModal();
      runList();
    }
  });

  $('driveCompareFooter')?.addEventListener('click', (e)=>{
    const btn=e.target.closest('button[data-dv-action]');
    if(!btn || btn.disabled) return;
    const act=btn.dataset.dvAction;
    if(act==='confirm-restore'){
      runRestore();
    }else if(act==='download-current'){
      window.driveVersions?.downloadCurrent?.();
    }else if(act==='back-to-list'){
      closeCompareModal();
    }
  });

  document.addEventListener('keydown', (e)=>{
    if(e.key!=='Escape' || state.restoring) return;
    if(!$('driveCompareModal')?.classList.contains('hidden')) closeCompareModal();
    else if(!$('driveVersionsModal')?.classList.contains('hidden')) closeVersionsModal();
  });
})();



