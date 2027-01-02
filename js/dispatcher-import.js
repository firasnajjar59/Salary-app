/* WhatsApp Dispatcher Message Shift Importer (Hebrew RTL) */
(function(){
  'use strict';

  const $ = id => document.getElementById(id);

  const BIDI_RE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\uFEFF]/g;

  const PLACE_STEMS = [
    'נווה','נוה','דיפו','הדסה','מלחה','טורים','גבעת','ג\\.','תחנ','פסגת',
    'הר ','חיל','מרכז','עיריי','שער','גילו','קרית','קריית','שדרות','צומת',
    'יפו','רמות','תלפיות','אגריפס','בנייני','רכבת','בית החולים','שערי','עין כרם',
    'הר הרצל','הר הצופים','מוצא','ירושלים','דמשק','שכם','יפו מרכז'
  ];
  const PLACE_PREFIX_RE = new RegExp('^(?:מ|ב|ל)(?=(?:' + PLACE_STEMS.join('|') + '))');

  const GREETING_ONLY_RE = /^(?:יום\s+טוב|בוקר\s+טוב|ערב\s+טוב|לילה\s+טוב|שבת\s+שלום|שבוע\s+טוב|חג\s+שמח|תודה(?:\s+רבה)?|בברכה|בהצלחה|נסיעה\s+טובה|שמרו\s+על\s+עצמכם)[\s.!?,:״"]*$/;

  const DAY_PATTERNS = [
    { re: /(?:^|[\s,*:-])(מוצ(?:["״']?ש|אי\s+שבת))(?=$|[\s,*:.,-])/i, weekday: 6, label: 'מוצ"ש', dayType: 'saturday' },
    { re: /(?:^|[\s,*:-])(ערב\s+שבת)(?=$|[\s,*:.,-])/i, weekday: 5, label: 'יום שישי', dayType: 'friday' },
    { re: /(?:^|[\s,*:-])(?:יום\s+)?(ראשון|א['׳])(?=$|[\s,*:.,-])/i, weekday: 0, label: 'יום ראשון', dayType: 'regular' },
    { re: /(?:^|[\s,*:-])(?:יום\s+)?(שני|ב['׳])(?=$|[\s,*:.,-])/i, weekday: 1, label: 'יום שני', dayType: 'regular' },
    { re: /(?:^|[\s,*:-])(?:יום\s+)?(שלישי|ג['׳])(?=$|[\s,*:.,-])/i, weekday: 2, label: 'יום שלישי', dayType: 'regular' },
    { re: /(?:^|[\s,*:-])(?:יום\s+)?(רביעי|ד['׳])(?=$|[\s,*:.,-])/i, weekday: 3, label: 'יום רביעי', dayType: 'regular' },
    { re: /(?:^|[\s,*:-])(?:יום\s+)?(חמישי|ה['׳])(?=$|[\s,*:.,-])/i, weekday: 4, label: 'יום חמישי', dayType: 'regular' },
    { re: /(?:^|[\s,*:-])(?:יום\s+)?(שישי|ו['׳])(?=$|[\s,*:.,-])/i, weekday: 5, label: 'יום שישי', dayType: 'friday' },
    { re: /(?:^|[\s,*:-])(?:יום\s+)?(שבת)(?=$|[\s,*:.,-])/i, weekday: 6, label: 'שבת', dayType: 'saturday' }
  ];

  function toIsoLocal(d){
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function addDays(baseDate, delta){
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    d.setDate(d.getDate() + delta);
    return d;
  }

  function normalizeClock(raw){
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw || '').trim());
    if(!m) return { clock: '', raw: '', overnight: false };
    const h = Number(m[1]);
    const min = Number(m[2]);
    if(!Number.isFinite(h) || !Number.isFinite(min) || min < 0 || min > 59 || h < 0 || h > 36){
      return { clock: '', raw: '', overnight: false };
    }
    const overnight = h >= 24;
    const normH = h % 24;
    return {
      clock: `${String(normH).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      raw: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
      overnight
    };
  }

  function clockToMinutes(hhmm){
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if(!m) return null;
    return (Number(m[1]) % 24) * 60 + Number(m[2]);
  }

  function cleanLocation(raw){
    let s = String(raw || '')
      .replace(BIDI_RE, '')
      .replace(/[*_`~]/g, '')
      .replace(/^\s*(?:ב-|מ-|ל-|ב\s+|מ\s+)/, '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,.:;+-]+|[\s,.:;+-]+$/g, '')
      .trim();
    if(!s) return '';
    // Strip trailing time/keyword artifacts if any slipped in
    s = s.replace(/\s*(?:בשעה|שעה|ב-?)\s*\d{1,2}:\d{2}.*$/i, '').trim();
    s = s.replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '').trim();
    if(!s) return '';
    if(PLACE_PREFIX_RE.test(s)){
      s = s.replace(PLACE_PREFIX_RE, '').trim();
    }
    return s;
  }

  function extractExplicitDate(text, refDate){
    const m = /(?:^|[\s,(*-])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?=$|[\s,)*.-])/.exec(text);
    if(!m) return null;
    const day = Number(m[1]);
    const month = Number(m[2]);
    if(day < 1 || day > 31 || month < 1 || month > 12) return null;
    let year = refDate.getFullYear();
    if(m[3]){
      year = m[3].length === 2 ? (2000 + Number(m[3])) : Number(m[3]);
    }else{
      // If month/day is >60 days in the past, assume next year (e.g., Dec -> Jan)
      const candidate = new Date(year, month - 1, day);
      const diffDays = (candidate - new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate())) / 86400000;
      if(diffDays < -60) year += 1;
    }
    const d = new Date(year, month - 1, day);
    if(d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    const wd = d.getDay();
    return {
      date: toIsoLocal(d),
      weekday: wd,
      dayType: wd === 5 ? 'friday' : (wd === 6 ? 'saturday' : 'regular'),
      matchedToken: m[0]
    };
  }

  function extractDayInfo(text, refDate){
    const explicit = extractExplicitDate(text, refDate);
    if(explicit) return explicit;

    if(/(?:^|[\s,*:-])מחרתיים(?=$|[\s,*:.,-])/.test(text)){
      const d = addDays(refDate, 2);
      const wd = d.getDay();
      return { date: toIsoLocal(d), weekday: wd, dayType: wd === 5 ? 'friday' : (wd === 6 ? 'saturday' : 'regular'), matchedToken: 'מחרתיים' };
    }
    if(/(?:^|[\s,*:-])מחר(?=$|[\s,*:.,-])/.test(text)){
      const d = addDays(refDate, 1);
      const wd = d.getDay();
      return { date: toIsoLocal(d), weekday: wd, dayType: wd === 5 ? 'friday' : (wd === 6 ? 'saturday' : 'regular'), matchedToken: 'מחר' };
    }
    if(/(?:^|[\s,*:-])היום(?=$|[\s,*:.,-])/.test(text)){
      const d = addDays(refDate, 0);
      const wd = d.getDay();
      return { date: toIsoLocal(d), weekday: wd, dayType: wd === 5 ? 'friday' : (wd === 6 ? 'saturday' : 'regular'), matchedToken: 'היום' };
    }

    for(const dp of DAY_PATTERNS){
      const m = dp.re.exec(text);
      if(m){
        const todayWd = refDate.getDay();
        const delta = (dp.weekday - todayWd + 7) % 7;
        const d = addDays(refDate, delta);
        return {
          date: toIsoLocal(d),
          weekday: dp.weekday,
          dayType: dp.dayType,
          matchedToken: m[0]
        };
      }
    }
    return null;
  }

  function hasDayCue(line){
    if(/(?:^|[\s,(*-])\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?=$|[\s,)*.-])/.test(line)) return true;
    if(/(?:^|[\s,*:-])(?:היום|מחר|מחרתיים)(?=$|[\s,*:.,-])/.test(line)) return true;
    return DAY_PATTERNS.some(dp => dp.re.test(line));
  }

  function hasTimeCue(line){
    return /\b\d{1,2}:\d{2}\b/.test(line) || /(?:בשעה|שעה)\s*\d{1,2}:\d{2}/.test(line);
  }

  function splitIntoSegments(rawText){
    const cleaned = String(rawText || '')
      .replace(BIDI_RE, '')
      .replace(/\r\n?/g, '\n');

    const rawLines = cleaned.split('\n');
    const preSegments = [];

    for(const rl of rawLines){
      const line = rl.replace(/^\s*[*_`•\-]+\s*|\s*[*_`]+\s*$/g, '').trim();
      if(!line) continue;
      if(GREETING_ONLY_RE.test(line)) continue;

      // If a single line contains multiple starred blocks like "*יום חמישי ...* *יום שישי ...*"
      const starBlocks = rl.match(/\*[^*]+\*/g);
      if(starBlocks && starBlocks.length > 1){
        starBlocks.forEach(b => {
          const inner = b.replace(/^\*|\*$/g, '').trim();
          if(inner && !GREETING_ONLY_RE.test(inner)) preSegments.push(inner);
        });
        continue;
      }

      preSegments.push(line);
    }

    // Merge continuation lines that lack a day cue (e.g., end time on next line) into previous shift
    const segments = [];
    for(const seg of preSegments){
      const dayCue = hasDayCue(seg);
      const timeCue = hasTimeCue(seg);
      const isShiftWord = /(?:התייצבות|איסוף|סיום|התחלה|גמר|סידור|תורן|כוננות|משמרת)/.test(seg);
      if(!dayCue && !timeCue && !isShiftWord) continue;
      if(!dayCue && segments.length && !/(?:סיום|גמר)/.test(segments[segments.length - 1])){
        segments[segments.length - 1] = `${segments[segments.length - 1]} , ${seg}`;
      }else{
        segments.push(seg);
      }
    }
    return segments;
  }

  function parseSingleSegment(segment, refDate){
    const clean = segment
      .replace(BIDI_RE, '')
      .replace(/[*_`]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const dayInfo = extractDayInfo(clean, refDate);
    const todayIso = toIsoLocal(refDate);
    const todayWd = refDate.getDay();

    // Extract pickup (איסוף) clause
    const pickupRe = /איסוף(?:\s+(.*?))?(?=(?:\s*(?:התייצבות|סיום|גמר|,|$)))/i;
    const pickupMatch = pickupRe.exec(clean);
    let pickupLoc = '';
    let pickupTime = null;
    if(pickupMatch){
      const body = String(pickupMatch[1] || '').trim();
      const tm = /(?:בשעה\s*|שעה\s*|ב-?\s*)?(\d{1,2}:\d{2})/.exec(body);
      if(tm) pickupTime = normalizeClock(tm[1]);
      const locPart = tm ? body.slice(0, tm.index).trim() : body;
      pickupLoc = cleanLocation(locPart);
    }

    // Extract report/start (התייצבות / התחלה) clause
    const reportRe = /(?:התייצבות|התחלה)(?:\s+(.*?))?(?=(?:\s*(?:סיום|גמר|,|$)))/i;
    const reportMatch = reportRe.exec(clean);
    let reportLoc = '';
    let reportTime = null;
    if(reportMatch){
      const body = String(reportMatch[1] || '').trim();
      const tm = /(?:בשעה\s*|שעה\s*|ב-?\s*)?(\d{1,2}:\d{2})/.exec(body);
      if(tm) reportTime = normalizeClock(tm[1]);
      const locPart = tm ? body.slice(0, tm.index).trim() : body;
      reportLoc = cleanLocation(locPart);
    }

    // Extract end (סיום / גמר) clause
    const endRe = /(?:סיום|גמר)(?:\s+(.*?))?(?=(?:\s*(?:,|$)))/i;
    const endMatch = endRe.exec(clean);
    let endLoc = '';
    let endTime = null;
    if(endMatch){
      const body = String(endMatch[1] || '').trim();
      const tm = /(?:בשעה\s*|שעה\s*|ב-?\s*)?(\d{1,2}:\d{2})/.exec(body);
      if(tm) endTime = normalizeClock(tm[1]);
      const locPart = tm ? body.slice(0, tm.index).trim() : body;
      endLoc = cleanLocation(locPart);
    }

    // Fallback: collect all HH:MM occurrences in order if start/end not found by keyword
    const allTimes = [];
    const timeScanRe = /(\d{1,2}:\d{2})/g;
    let m;
    while((m = timeScanRe.exec(clean)) !== null){
      const norm = normalizeClock(m[1]);
      if(norm.clock) allTimes.push(norm);
    }

    // Start time priority: איסוף or התייצבות (whichever appears earliest / pickup first)
    let startObj = null;
    if(pickupTime?.clock && reportTime?.clock){
      startObj = pickupTime;
    }else if(pickupTime?.clock){
      startObj = pickupTime;
    }else if(reportTime?.clock){
      startObj = reportTime;
    }else if(allTimes.length >= 1){
      startObj = allTimes[0];
    }

    let endObj = endTime?.clock ? endTime : null;
    if(!endObj && allTimes.length >= 2){
      endObj = allTimes[allTimes.length - 1];
    }

    if(!startObj?.clock && !endObj?.clock) return null;

    // Compose clean start location (for "מתחיל")
    let startLocation = '';
    if(pickupLoc && reportLoc){
      startLocation = `איסוף מ${pickupLoc} · ${reportLoc}`;
    }else if(reportLoc){
      startLocation = reportLoc;
    }else if(pickupLoc){
      startLocation = pickupLoc;
    }
    const endLocation = endLoc || '';

    // Extract extra comma-separated trailing remarks (e.g., "סידור+המשך תורן")
    const extraParts = [];
    const commaChunks = clean.split(/\s*,\s*/);
    for(const chunk of commaChunks){
      const t = chunk.trim();
      if(!t) continue;
      if(/(?:התייצבות|איסוף|סיום|גמר|התחלה)/.test(t)) continue;
      if(GREETING_ONLY_RE.test(t)) continue;
      // Ignore pure day-only chunk
      let withoutDay = t;
      DAY_PATTERNS.forEach(dp => { withoutDay = withoutDay.replace(dp.re, ' '); });
      withoutDay = withoutDay.replace(/(?:יום\s+|היום|מחר|מחרתיים|\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?)/g, '').trim();
      if(!withoutDay) continue;
      extraParts.push(t);
    }

    // Build clear, helpful note string (includes locations + any extra dispatcher remarks)
    const noteParts = [];
    if(pickupLoc && pickupTime?.clock && reportLoc){
      noteParts.push(`איסוף מ${pickupLoc} (${pickupTime.raw}) · התייצבות: ${reportLoc}`);
    }else if(pickupLoc){
      noteParts.push(`איסוף: ${pickupLoc}`);
    }else if(reportLoc){
      noteParts.push(`התייצבות: ${reportLoc}`);
    }
    if(endLocation){
      noteParts.push(`סיום: ${endLocation}`);
    }
    if(extraParts.length){
      noteParts.push(extraParts.join(' · '));
    }

    const resolvedDate = dayInfo ? dayInfo.date : todayIso;
    const resolvedDayType = dayInfo
      ? dayInfo.dayType
      : (todayWd === 5 ? 'friday' : (todayWd === 6 ? 'saturday' : 'regular'));

    return {
      selected: true,
      date: resolvedDate,
      dateGuessed: !dayInfo,
      dayType: resolvedDayType,
      start: startObj?.clock || '',
      end: endObj?.clock || '',
      rawEnd: endObj?.raw || '',
      endOvernight: !!endObj?.overnight,
      startLocation,
      endLocation,
      notes: noteParts.join(' | '),
      rawLine: segment
    };
  }

  function parseDispatcherMessage(rawText, refDate){
    const base = refDate instanceof Date && !Number.isNaN(refDate.getTime()) ? refDate : new Date();
    const segments = splitIntoSegments(rawText);
    const items = [];
    for(const seg of segments){
      const parsed = parseSingleSegment(seg, base);
      if(parsed) items.push(parsed);
    }
    return items;
  }

  function looksLikeDispatcherMessage(rawText){
    const t = String(rawText || '').replace(BIDI_RE, '').trim();
    if(!t || t.length < 8) return false;
    // Ignore JSON backups/payloads
    if(t.startsWith('{') || t.startsWith('[')) return false;
    const hasTime = hasTimeCue(t);
    const hasKeyword = /(?:התייצבות|איסוף|סיום|מוצ["״']?ש|יום\s+(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת))/.test(t);
    return hasTime && hasKeyword;
  }

  function findMatchingDdHints(dateStr, startClock, endClock){
    if(!dateStr || !startClock || !endClock) return [];
    const sMin = clockToMinutes(startClock);
    const eMin = clockToMinutes(endClock);
    if(sMin === null || eMin === null) return [];

    const wd = new Date(dateStr + 'T12:00:00').getDay();
    if(Number.isNaN(wd)) return [];

    const tables = typeof window.getDdTablesForDate === 'function'
      ? (window.getDdTablesForDate(dateStr, 'red')?.tables || null)
      : (typeof window.getDdTables === 'function' ? window.getDdTables() : null);
    if(!tables || !tables.lines) return [];

    const matches = [];
    const opToClock = typeof window.operationalToClock === 'function'
      ? window.operationalToClock
      : (v => normalizeClock(v).clock);

    Object.entries(tables.lines).forEach(([lineKey, lineObj]) => {
      if(!lineObj || typeof lineObj !== 'object') return;
      const lineLabel = lineObj.label || lineKey;
      const dayList = Array.isArray(lineObj.days?.[String(wd)]) ? lineObj.days[String(wd)] : [];
      const ddrList = Array.isArray(lineObj.ddr) ? lineObj.ddr : [];
      const pool = [...dayList, ...ddrList];

      for(const item of pool){
        if(!item || !item.start || !item.end) continue;
        const ds = clockToMinutes(opToClock(item.start));
        const de = clockToMinutes(opToClock(item.end));
        if(ds === null || de === null) continue;
        const diffStart = Math.min(Math.abs(ds - sMin), 1440 - Math.abs(ds - sMin));
        const diffEnd = Math.min(Math.abs(de - eMin), 1440 - Math.abs(de - eMin));
        if(diffStart <= 2 && diffEnd <= 2){
          const exact = diffStart === 0 && diffEnd === 0;
          const kind = String(item.type || 'DD').toUpperCase();
          const num = String(item.number ?? '').trim();
          matches.push({
            exact,
            diff: diffStart + diffEnd,
            label: `${kind}${num} (קו ${lineLabel}, ${opToClock(item.start)}–${opToClock(item.end)})`
          });
        }
      }
    });

    matches.sort((a, b) => a.diff - b.diff);
    return matches.slice(0, 3);
  }

  /* ---- UI Modal Controller ---- */
  let _draftItems = [];
  let _rawSourceText = '';

  function esc(v){
    return String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function findExistingShiftsOnDate(dateStr){
    if(typeof window.getShiftsOnDate === 'function') return window.getShiftsOnDate(dateStr) || [];
    try{
      const all = JSON.parse(localStorage.getItem('salaryApp.shifts.v1') || '[]');
      return Array.isArray(all) ? all.filter(s => s && s.date === dateStr) : [];
    }catch(_){ return []; }
  }

  // בוחר לאיזו משמרת קיימת שייכת כל משמרת מההודעה. מעדכן מראש רק כשההתאמה חד-משמעית.
  // אחרת אין פעולה (action ריק) ויש סיבה, והפריט לא נשמר עד שהמשתמש בוחר.
  function planActions(items){
    const byDate = new Map();
    items.forEach(it => {
      if(!byDate.has(it.date)) byDate.set(it.date, []);
      byDate.get(it.date).push(it);
    });
    byDate.forEach((group, date) => {
      const existing = findExistingShiftsOnDate(date);
      const isLeave = sh => !!window.isLeaveShift?.(sh);
      const set = (it, action, target = null, reason = '') => {
        it.action = action;
        it.targetShiftId = target ? target.id : '';
        it.reason = reason;
        if(!action){ it.selected = false; it.selectedByUser = false; }
        else if(!it.selectedByUser) it.selected = true;
      };
      const ids = new Set(existing.map(sh => sh.id));
      const sameHours = (it, sh) => !isLeave(sh) && sh.start === it.start && sh.end === it.end;
      const pending = group.filter(it => {
        // בחירה של המשתמש נשמרת, כל עוד המשמרת שבחר קיימת
        if(it.actionByUser && (it.action === 'add' || ids.has(it.targetShiftId))) return false;
        it.actionByUser = false;
        return true;
      });
      const claimed = group.filter(it => it.actionByUser && it.action === 'update');
      const taken = new Set(claimed.map(it => it.targetShiftId));
      const claimedByChoice = claimed.some(it => !existing.some(sh => sh.id === it.targetShiftId && sameHours(it, sh)));
      const free = existing.filter(sh => !taken.has(sh.id));
      const rest = [];
      pending.forEach(it => {
        const same = free.filter(sh => sameHours(it, sh));
        const rivals = pending.filter(other => other.start === it.start && other.end === it.end);
        if(same.length === 1 && rivals.length === 1){
          set(it, 'update', same[0]);
          taken.add(same[0].id);
        }else{
          rest.push(it);
        }
      });
      const left = free.filter(sh => !taken.has(sh.id));
      rest.forEach(it => {
        const only = left[0];
        if(!existing.length) set(it, 'add');
        else if(!left.length && claimedByChoice) set(it, '', null, 'המשמרת הקיימת כבר נבחרה לעדכון ממשמרת אחרת בהודעה.');
        else if(!left.length && window.dispatcherOverlapsExisting?.(it)) set(it, '', null, 'השעות חופפות למשמרת שכבר קיימת ביום זה.');
        else if(!left.length) set(it, 'add');
        else if(it.dateGuessed) set(it, '', null, 'בהודעה אין תאריך, ולכן נבחר היום. בדוק את התאריך לפני הבחירה.');
        else if(left.length > 1) set(it, '', null, `יש ${existing.length} רישומים ביום זה, ולא ברור לאיזה מהם ההודעה שייכת.`);
        else if(rest.length > 1) set(it, '', null, 'כמה משמרות בהודעה יכולות להתאים לאותה משמרת קיימת.');
        else if(isLeave(only)) set(it, '', null, `ביום זה רשום ${existingLabel(only)}.`);
        else if(window.hasSplitTimes?.(only)) set(it, '', null, 'המשמרת הקיימת מפוצלת, וההודעה כוללת שעות אחרות, בלי פיצול.');
        else set(it, 'update', only);
      });
    });
  }

  function existingLabel(sh){
    return window.shiftHoursLabel ? window.shiftHoursLabel(sh) : `${sh.start || '—'}–${sh.end || '—'}`;
  }

  // מה ישתנה ומה יישמר, לפי הבחירה הנוכחית בכרטיס
  function descriptionHtml(it){
    const line = (label, text) => `<div><strong>${esc(label)}</strong> ${esc(text)}</div>`;
    if(!it.action) return `<div>${esc(it.reason)}</div><div><strong>המשמרת מההודעה לא תישמר עד שתבחר.</strong></div>`;
    if(it.action === 'add'){
      return line('תתווסף:', 'משמרת נפרדת. הרישומים הקיימים ביום זה לא ישתנו.')
        + (window.dispatcherOverlapsExisting?.(it) ? '<div class="disp-warn-line">⚠ השעות חופפות למשמרת קיימת, ושתיהן ייספרו בשכר.</div>' : '');
    }
    const d = window.describeDispatcherUpdate?.(it.targetShiftId, it);
    if(!d) return '<div>יש להשלים שעות התחלה וסיום.</div>';
    const conv = d.conversion;
    return (d.changes.length ? `<div><strong>ישתנה:</strong><ul>${d.changes.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : line('ישתנה:', 'שום דבר. המשמרת כבר מעודכנת.'))
      + (d.kept.length ? line('יישמר:', d.kept.join(' · ')) : '')
      + (conv ? `<div class="disp-warn-line"><strong>⚠ ${esc(conv.from)} יהפוך למשמרת רגילה:</strong><ul>${[...conv.lost, conv.pay].map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : '')
      + d.warnings.map(t => `<div class="disp-warn-line">⚠ ${esc(t)}</div>`).join('');
  }

  function refreshDescription(idx){
    const el = document.querySelector(`[data-disp-desc="${idx}"]`);
    if(el && _draftItems[idx]) el.innerHTML = descriptionHtml(_draftItems[idx]);
  }

  function shownDayType(it){
    if(it.dayTypeEdited || it.action !== 'update') return it.dayType;
    const target = findExistingShiftsOnDate(it.date).find(sh => sh.id === it.targetShiftId);
    return ['regular', 'friday', 'saturday', 'holiday'].includes(target?.dayType) ? target.dayType : it.dayType;
  }

  function formatDateHeShort(iso){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if(!m) return iso || '';
    let wd = '';
    try{ wd = new Intl.DateTimeFormat('he-IL', { weekday: 'short' }).format(new Date(iso + 'T12:00:00')); }catch(_){}
    return `${wd ? wd + ' · ' : ''}${m[3]}/${m[2]}/${m[1]}`;
  }

  function updateConfirmButtonLabel(){
    const btn = $('confirmDispatcherImportBtn');
    if(!btn) return;
    const active = _draftItems.filter(it => it.selected && it.action && it.date && it.start && it.end);
    btn.disabled = active.length === 0;
    btn.textContent = active.length === 1
      ? 'אשר ושמור משמרת אחת'
      : `אשר ושמור ${active.length} משמרות`;
  }

  function renderDraftCards(){
    const listEl = $('dispatcherParsedList');
    const emptyEl = $('dispatcherParsedEmpty');
    if(!listEl) return;

    if(!_draftItems.length){
      listEl.innerHTML = '';
      if(emptyEl){
        emptyEl.classList.remove('hidden');
        emptyEl.textContent = _rawSourceText.trim()
          ? 'לא זוהו משמרות עם שעות בהודעה. בדוק את הטקסט או ערוך ונסה שוב.'
          : 'הדבק הודעת סדרן למעלה ולחץ «חלץ משמרות», או שתף הודעה ישירות מוואטסאפ.';
      }
      updateConfirmButtonLabel();
      return;
    }

    if(emptyEl) emptyEl.classList.add('hidden');

    planActions(_draftItems);
    listEl.innerHTML = _draftItems.map((it, idx) => {
      const dayType = shownDayType(it);
      const existing = findExistingShiftsOnDate(it.date);
      const firstExisting = existing[0] || null;

      const ddHints = findMatchingDdHints(it.date, it.start, it.end);
      const ddHintHtml = ddHints.length
        ? `<div class="disp-dd-hint">💡 <span>הערה: השעות תואמות ל־<strong>${esc(ddHints.map(h => h.label).join(' / '))}</strong> (לא משויך אוטומטית)</span></div>`
        : '';

      const target = existing.find(sh => sh.id === it.targetShiftId);
      const shownExisting = target || (existing.length === 1 ? firstExisting : null);
      const badge = !it.action
        ? '⚠ צריך להחליט: כבר קיים רישום ביום זה'
        : (shownExisting
          ? `🔄 קיימת משמרת ביום זה (${existingLabel(shownExisting)}${shownExisting.ddType && shownExisting.ddNumber ? ` · ${shownExisting.ddType}${shownExisting.ddNumber}` : ''})`
          : `🔄 קיימים ${existing.length} רישומים ביום זה`);
      const existingHtml = firstExisting
        ? `<div class="disp-existing-box">
             <div class="disp-existing-badge">${esc(badge)}</div>
             <div class="disp-change-list" data-disp-desc="${idx}">${descriptionHtml(it)}</div>
             <select class="disp-action-select" data-disp-field="action" data-idx="${idx}" aria-label="מה לעשות עם משמרת ${idx + 1}">
               ${it.action ? '' : '<option value="" selected disabled>בחר מה לעשות…</option>'}
               ${existing.map(ex => `<option value="update:${esc(ex.id)}" ${(it.action === 'update' && it.targetShiftId === ex.id) ? 'selected' : ''}>עדכן רישום קיים (${esc(existingLabel(ex))})</option>`).join('')}
               <option value="add" ${it.action === 'add' ? 'selected' : ''}>הוסף כמשמרת נוספת באותו יום</option>
             </select>
           </div>`
        : `<div class="disp-new-badge">➕ משמרת חדשה</div>`;
      // פיצול שנשאר פיצול: לא להציג בשדה סוג יום אחר ממה שיישמר
      const keepsSplit = target?.dayType === 'split' && it.action === 'update' && !it.dayTypeEdited
        && !window.describeDispatcherUpdate?.(target.id, it)?.conversion;

      const overnightBadge = it.endOvernight && it.rawEnd
        ? `<span class="disp-overnight-tag">סיום אחרי חצות (${esc(it.rawEnd)})</span>`
        : '';

      return `<div class="disp-shift-card ${it.selected ? '' : (it.action ? 'is-disabled' : 'needs-choice')}" data-disp-card="${idx}">
        <div class="disp-shift-head">
          <label class="disp-check-label">
            <input type="checkbox" data-disp-field="selected" data-idx="${idx}" ${it.selected ? 'checked' : ''} ${it.action ? '' : 'disabled'}>
            <strong>משמרת ${idx + 1} · ${esc(formatDateHeShort(it.date))}</strong>
          </label>
          ${overnightBadge}
        </div>
        ${existingHtml}
        ${ddHintHtml}
        <div class="disp-grid">
          <div>
            <label>תאריך</label>
            <input type="date" data-disp-field="date" data-idx="${idx}" value="${esc(it.date)}">
          </div>
          <div>
            <label>סוג יום</label>
            <select data-disp-field="dayType" data-idx="${idx}">
              ${keepsSplit ? '<option value="" selected disabled>פיצול (ללא שינוי)</option>' : ''}
              <option value="regular" ${dayType === 'regular' && !keepsSplit ? 'selected' : ''}>רגיל</option>
              <option value="friday" ${dayType === 'friday' ? 'selected' : ''}>שישי</option>
              <option value="saturday" ${dayType === 'saturday' ? 'selected' : ''}>שבת / מוצ״ש</option>
              <option value="holiday" ${dayType === 'holiday' ? 'selected' : ''}>חג</option>
            </select>
          </div>
          <div>
            <label>שעת התחלה</label>
            <input type="time" data-disp-field="start" data-idx="${idx}" value="${esc(it.start)}">
          </div>
          <div>
            <label>שעת סיום</label>
            <input type="time" data-disp-field="end" data-idx="${idx}" value="${esc(it.end)}">
          </div>
          <div>
            <label>מתחיל (מיקום)</label>
            <input type="text" data-disp-field="startLocation" data-idx="${idx}" value="${esc(it.startLocation)}" placeholder="למשל: נווה יעקב / דיפו">
          </div>
          <div>
            <label>מסיים (מיקום)</label>
            <input type="text" data-disp-field="endLocation" data-idx="${idx}" value="${esc(it.endLocation)}" placeholder="למשל: הדסה / נווה יעקב">
          </div>
        </div>
        <div style="margin-top:8px">
          <label>הערות</label>
          <input type="text" data-disp-field="notes" data-idx="${idx}" value="${esc(it.notes)}" placeholder="הערות מהסדרן">
        </div>
      </div>`;
    }).join('');

    listEl.querySelectorAll('[data-disp-field]').forEach(el => {
      const idx = Number(el.dataset.idx);
      const field = el.dataset.dispField;
      const item = _draftItems[idx];
      const handler = () => {
        // הסרת שדה פעיל מהמסך שולחת change מאוחר. אסור שייכתב למשמרת של הודעה חדשה
        if(!item || _draftItems[idx] !== item) return;
        if(field === 'selected'){
          item.selected = !!el.checked;
          item.selectedByUser = true;
          if(item.selected) item.actionByUser = true; // סימון מאשר את הפעולה שמוצגת עכשיו
          el.closest('.disp-shift-card')?.classList.toggle('is-disabled', !item.selected);
          updateConfirmButtonLabel();
          return;
        }
        if(field === 'action'){
          const val = String(el.value || 'add');
          if(val.startsWith('update:')){
            item.action = 'update';
            item.targetShiftId = val.slice(7);
          }else{
            item.action = 'add';
            item.targetShiftId = '';
          }
          item.actionByUser = true;
          item.selected = true;
          item.selectedByUser = true;
          // רישום קיים מתעדכן ממשמרת אחת בלבד: הבחירה האחרונה קובעת, והשנייה חוזרת להכרעה
          _draftItems.forEach(other => {
            if(other !== item && item.targetShiftId && other.targetShiftId === item.targetShiftId){
              other.actionByUser = false;
              other.selectedByUser = false;
            }
          });
          renderDraftCards();
          listEl.querySelector(`[data-disp-field="action"][data-idx="${idx}"]`)?.focus({ preventScroll: true });
          return;
        }
        item[field] = el.value;
        if(field === 'dayType') item.dayTypeEdited = true;
        if(field === 'date'){
          const d = new Date(item.date + 'T12:00:00');
          if(!Number.isNaN(d.getTime())){
            const wd = d.getDay();
            item.dayType = wd === 5 ? 'friday' : (wd === 6 ? 'saturday' : 'regular');
          }
          item.actionByUser = false;
          item.selectedByUser = false;
          item.dayTypeEdited = false;
          item.dateGuessed = false;
          renderDraftCards();
          return;
        }
        if(field === 'start' || field === 'end'){
          renderDraftCards();
          return;
        }
        refreshDescription(idx);
        updateConfirmButtonLabel();
      };
      el.addEventListener('change', handler);
      if(el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'time')){
        el.addEventListener('input', () => {
          if(!item || _draftItems[idx] !== item) return;
          item[field] = el.value;
          refreshDescription(idx);
          updateConfirmButtonLabel();
        });
      }
    });

    updateConfirmButtonLabel();
  }

  function runParseFromInput(){
    const ta = $('dispatcherMessageInput');
    _rawSourceText = ta ? String(ta.value || '') : '';
    const previewBox = $('dispatcherOriginalPreview');
    if(previewBox){
      previewBox.textContent = _rawSourceText.trim();
      previewBox.classList.toggle('hidden', !_rawSourceText.trim());
    }
    _draftItems = parseDispatcherMessage(_rawSourceText, new Date());
    renderDraftCards();
  }

  function closeModal(){
    const m = $('dispatcherImportModal');
    if(m){
      m.classList.add('hidden');
      m.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('modal-open');
  }

  function openModal(initialText = ''){
    const m = $('dispatcherImportModal');
    if(!m) return;
    const ta = $('dispatcherMessageInput');
    const previewWrap = $('dispatcherOriginalWrap');
    const inputWrap = $('dispatcherInputWrap');
    const hasInitial = Boolean(String(initialText || '').trim());

    if(ta) ta.value = String(initialText || '').trim();
    if(previewWrap) previewWrap.classList.toggle('hidden', !hasInitial);
    if(inputWrap) inputWrap.classList.toggle('hidden', hasInitial);

    runParseFromInput();

    m.classList.remove('hidden');
    m.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tap');
    if(!hasInitial && ta) setTimeout(() => ta.focus(), 80);
  }

  function importSharedPayload(payload){
    const text = String(payload?.text || '').trim();
    if(text){
      openModal(text);
      return;
    }
    if(payload?.file && typeof payload.file.text === 'function'){
      payload.file.text().then(t => openModal(t || '')).catch(() => openModal(''));
      return;
    }
    openModal('');
  }

  const LS_CLIPBOARD_ENABLED = 'salaryApp.dispatcherClipboardEnabled.v1';
  const LS_SEEN_HASHES = 'salaryApp.dispatcherSeenHashes.v1';
  let _bannerClipboardText = '';
  let _bannerClipboardHash = '';
  let _clipCheckInFlight = false;
  let _lastClipCheckAt = 0;

  function hashDispatcherText(text){
    const norm = String(text || '').replace(/\s+/g, ' ').trim();
    if(!norm) return '';
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for(let i = 0; i < norm.length; i++){
      const c = norm.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (c + i);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${norm.length}`;
  }

  function readSeenHashes(){
    try{
      const raw = localStorage.getItem(LS_SEEN_HASHES);
      const parsed = raw ? JSON.parse(raw) : {};
      return (parsed && typeof parsed === 'object') ? parsed : {};
    }catch(_){
      return {};
    }
  }

  function isHashSeen(hash){
    if(!hash) return false;
    const map = readSeenHashes();
    const ts = Number(map[hash] || 0);
    return ts > 0 && (Date.now() - ts) < 14 * 24 * 60 * 60 * 1000;
  }

  function markHashSeen(hash){
    if(!hash) return;
    try{
      const oldMap = readSeenHashes();
      const now = Date.now();
      const cutoff = now - (14 * 24 * 60 * 60 * 1000);
      const cleaned = {};
      for(const [k, v] of Object.entries(oldMap)){
        if(Number(v) >= cutoff) cleaned[k] = Number(v);
      }
      cleaned[hash] = now;
      localStorage.setItem(LS_SEEN_HASHES, JSON.stringify(cleaned));
    }catch(_){}
  }

  function isClipboardAutoEnabled(){
    try{
      const v = localStorage.getItem(LS_CLIPBOARD_ENABLED);
      return v === null ? true : v !== '0';
    }catch(_){
      return true;
    }
  }

  function setClipboardAutoEnabled(enabled){
    try{
      localStorage.setItem(LS_CLIPBOARD_ENABLED, enabled ? '1' : '0');
    }catch(_){}
    const badge = $('dispatcherClipboardStatusBadge');
    if(badge){
      badge.textContent = enabled ? '✅ פעיל' : '⏸️ כבוי';
      badge.className = `disp-status-pill ${enabled ? 'is-active' : ''}`;
    }
    if(!enabled) hideClipboardBanner(false);
  }

  function hideClipboardBanner(rememberCurrent = false){
    if(rememberCurrent && _bannerClipboardHash){
      markHashSeen(_bannerClipboardHash);
    }
    _bannerClipboardText = '';
    _bannerClipboardHash = '';
    $('dispatcherClipboardBanner')?.classList.add('hidden');
  }

  function showClipboardBannerForText(text){
    const raw = String(text || '').trim();
    if(!raw || !looksLikeDispatcherMessage(raw)) return false;
    const hash = hashDispatcherText(raw);
    if(!hash || isHashSeen(hash)) return false;
    const parsed = parseDispatcherMessage(raw, new Date());
    if(!parsed.length) return false;

    _bannerClipboardText = raw;
    _bannerClipboardHash = hash;

    const titleEl = $('dispatcherClipboardBannerTitle');
    const subEl = $('dispatcherClipboardBannerSub');
    if(titleEl){
      titleEl.textContent = parsed.length === 1
        ? '💬 זוהתה משמרת מהסדרן בלוח הגזירים'
        : `💬 זוהו ${parsed.length} משמרות מהסדרן בלוח הגזירים`;
    }
    if(subEl){
      const previews = parsed.slice(0, 2).map(s => {
        const loc = [s.startLocation, s.endLocation].filter(Boolean).join(' ← ');
        return `${formatDateHeShort(s.date)} · ${s.start}–${s.end}${loc ? ` (${loc})` : ''}`;
      });
      if(parsed.length > 2) previews.push(`ועוד ${parsed.length - 2}`);
      subEl.textContent = previews.join(' | ');
    }
    $('dispatcherClipboardBanner')?.classList.remove('hidden');
    return true;
  }

  async function readClipboardSafe(interactive = false){
    // 1. Android Native Capacitor bridge (reliable, zero browser permission prompt)
    if(window.SalaryNativeBridge?.isNative?.() && typeof window.SalaryNativeBridge.readClipboardText === 'function'){
      try{
        const txt = await window.SalaryNativeBridge.readClipboardText();
        return String(txt || '');
      }catch(_){
        return '';
      }
    }
    // 2. Web Clipboard API
    if(!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') return '';
    if(!interactive){
      if(!document.hasFocus()) return '';
      try{
        if(navigator.permissions && typeof navigator.permissions.query === 'function'){
          const st = await navigator.permissions.query({ name: 'clipboard-read' });
          if(st && st.state !== 'granted') return '';
        }else{
          // Avoid unexpected permission popups on background/auto checks on browsers without Permissions API
          return '';
        }
      }catch(_){
        return '';
      }
    }
    try{
      return String(await navigator.clipboard.readText() || '');
    }catch(_){
      return '';
    }
  }

  async function checkClipboardForDispatcher(){
    if(!isClipboardAutoEnabled()) return false;
    if(_clipCheckInFlight) return false;
    const now = Date.now();
    if(now - _lastClipCheckAt < 450) return false;
    const modal = $('dispatcherImportModal');
    if(modal && !modal.classList.contains('hidden')) return false;
    const onboarding = $('onboardingModal');
    if(onboarding && !onboarding.classList.contains('hidden')) return false;

    _clipCheckInFlight = true;
    _lastClipCheckAt = now;
    try{
      const txt = await readClipboardSafe(false);
      if(!txt) return false;
      return showClipboardBannerForText(txt);
    }finally{
      _clipCheckInFlight = false;
    }
  }

  async function refreshNativeListenerUi(){
    const nativeWrap = $('dispatcherNotifListenerWrap');
    const webNote = $('dispatcherNotifWebNote');
    const isNative = Boolean(window.SalaryNativeBridge?.isNative?.());
    if(!isNative){
      nativeWrap?.classList.add('hidden');
      webNote?.classList.remove('hidden');
      return;
    }
    nativeWrap?.classList.remove('hidden');
    webNote?.classList.add('hidden');

    if(typeof window.SalaryNativeBridge?.getNotificationListenerStatus !== 'function') return;
    const st = await window.SalaryNativeBridge.getNotificationListenerStatus();
    const badge = $('dispatcherListenerStatusBadge');
    const grantBtn = $('grantDispatcherNotifBtn');
    const enabledToggle = $('dispatcherNotifEnabledToggle');
    const filterInp = $('dispatcherSenderFilterInput');

    if(enabledToggle) enabledToggle.checked = st.enabled !== false;
    if(filterInp && document.activeElement !== filterInp){
      filterInp.value = st.senderFilter || '';
    }
    if(badge){
      if(st.granted && st.enabled){
        badge.textContent = '✅ פעיל (במקביל ללוח)';
        badge.className = 'disp-status-pill is-active';
      }else if(st.granted && !st.enabled){
        badge.textContent = '⏸️ מושהה (לוח הגזירים פעיל)';
        badge.className = 'disp-status-pill';
      }else{
        badge.textContent = '🔒 לא מאושר — משתמש בלוח בלבד';
        badge.className = 'disp-status-pill is-warn';
      }
    }
    if(grantBtn){
      grantBtn.textContent = st.granted
        ? '⚙️ נהל הרשאת גישה להתראות באנדרואיד'
        : '🔓 אשר גישה להתראות באנדרואיד';
      grantBtn.className = st.granted ? 'secondary' : 'primary';
    }
  }

  // פיצול, מחלה או חופשה שעומדים להפוך למשמרת רגילה: אישור מפורש. ביטול לא שומר דבר מכל ההודעה.
  function confirmConversions(items){
    const blocks = items.filter(it => it.action === 'update').map(it => {
      const d = window.describeDispatcherUpdate?.(it.targetShiftId, it);
      const c = d?.conversion;
      return c && [`${formatDateHeShort(it.date)}: מ-${c.from} ל-${c.to}`, ...c.lost.map(t => `• ${t}`), `• ${c.pay}`, d.kept.length ? `• יישמר: ${d.kept.join(' · ')}` : ''].filter(Boolean).join('\n');
    }).filter(Boolean);
    return !blocks.length || confirm(`⚠️ הרישום יהפוך למשמרת רגילה\n\n${blocks.join('\n\n')}\n\nלהמשיך? ביטול לא ישמור שום דבר מההודעה.`);
  }

  function confirmAndSave(){
    const toSave = _draftItems.filter(it => it.selected && it.action && it.date && it.start && it.end);
    if(!toSave.length){
      alert('אין משמרות מסומנות עם תאריך ושעות תקינות לשמירה.');
      return;
    }
    if(typeof window.applyDispatcherShifts !== 'function'){
      alert('שגיאה פנימית בשמירת המשמרות.');
      return;
    }
    if(!confirmConversions(toSave)) return;
    const total = _draftItems.length;
    const res = window.applyDispatcherShifts(toSave);
    if(_rawSourceText){
      markHashSeen(hashDispatcherText(_rawSourceText));
    }
    hideClipboardBanner(false);
    closeModal();
    if(typeof window.hapticFeedback === 'function') window.hapticFeedback('success');
    alert(`הייבוא הסתיים: נוספו ${res.added} · עודכנו ${res.updated} · לא נשמרו ${total - res.added - res.updated}.`);
  }

  function bindUi(){
    $('openDispatcherImportBtn')?.addEventListener('click', () => openModal(''));
    $('openDispatcherImportFromSettings')?.addEventListener('click', () => openModal(''));
    $('closeDispatcherImportModal')?.addEventListener('click', closeModal);
    $('dispatcherImportBackdrop')?.addEventListener('click', closeModal);
    $('cancelDispatcherImportBtn')?.addEventListener('click', closeModal);
    $('parseDispatcherMsgBtn')?.addEventListener('click', () => {
      runParseFromInput();
      if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
    });
    $('editDispatcherOriginalBtn')?.addEventListener('click', () => {
      $('dispatcherInputWrap')?.classList.remove('hidden');
      $('dispatcherOriginalWrap')?.classList.add('hidden');
      $('dispatcherMessageInput')?.focus();
    });
    $('pasteDispatcherMsgBtn')?.addEventListener('click', async () => {
      const txt = await readClipboardSafe(true);
      if(txt && $('dispatcherMessageInput')){
        $('dispatcherMessageInput').value = txt;
        runParseFromInput();
        if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
        return;
      }
      alert('הדבק את הודעת הוואטסאפ בתוך התיבה ולחץ «חלץ משמרות».');
    });
    $('confirmDispatcherImportBtn')?.addEventListener('click', confirmAndSave);

    // Option 1: Smart clipboard banner actions
    $('openDispatcherClipboardBtn')?.addEventListener('click', () => {
      const txt = _bannerClipboardText;
      hideClipboardBanner(true);
      if(txt) openModal(txt);
    });
    $('ignoreDispatcherClipboardBtn')?.addEventListener('click', () => {
      hideClipboardBanner(true);
      if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
    });
    $('dismissDispatcherClipboardBanner')?.addEventListener('click', () => {
      hideClipboardBanner(true);
    });

    // Settings controls (Option 1 + Option 3)
    const clipToggle = $('dispatcherClipboardToggle');
    if(clipToggle){
      const enabled = isClipboardAutoEnabled();
      clipToggle.checked = enabled;
      setClipboardAutoEnabled(enabled);
      clipToggle.addEventListener('change', () => {
        setClipboardAutoEnabled(!!clipToggle.checked);
        if(clipToggle.checked) checkClipboardForDispatcher();
      });
    }

    const saveNativeListenerCfg = async () => {
      if(!window.SalaryNativeBridge?.isNative?.()) return;
      const enabled = $('dispatcherNotifEnabledToggle')?.checked !== false;
      const senderFilter = String($('dispatcherSenderFilterInput')?.value || '').trim();
      await window.SalaryNativeBridge.setDispatcherListenerConfig({ enabled, senderFilter });
      refreshNativeListenerUi();
    };

    $('dispatcherNotifEnabledToggle')?.addEventListener('change', saveNativeListenerCfg);
    let _filterTimer = null;
    $('dispatcherSenderFilterInput')?.addEventListener('input', () => {
      if(_filterTimer) clearTimeout(_filterTimer);
      _filterTimer = setTimeout(saveNativeListenerCfg, 450);
    });
    $('dispatcherSenderFilterInput')?.addEventListener('blur', saveNativeListenerCfg);

    $('grantDispatcherNotifBtn')?.addEventListener('click', async () => {
      if(typeof window.SalaryNativeBridge?.openNotificationListenerSettings === 'function'){
        await window.SalaryNativeBridge.openNotificationListenerSettings();
      }
    });

    // Refresh Option 1 & Option 3 state when returning to app / tab
    document.addEventListener('visibilitychange', () => {
      if(document.visibilityState === 'visible'){
        setTimeout(() => {
          refreshNativeListenerUi();
          checkClipboardForDispatcher();
        }, 250);
      }
    });
    window.addEventListener('focus', () => {
      setTimeout(() => {
        refreshNativeListenerUi();
        checkClipboardForDispatcher();
      }, 250);
    });

    setTimeout(() => {
      refreshNativeListenerUi();
      checkClipboardForDispatcher();
    }, 650);
  }

  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', bindUi);
  }else{
    bindUi();
  }

  window.DispatcherImport = {
    parseDispatcherMessage,
    looksLikeDispatcherMessage,
    findMatchingDdHints,
    openModal,
    closeModal,
    importSharedPayload,
    checkClipboardForDispatcher,
    refreshNativeListenerUi,
    showClipboardBannerForText
  };
})();
