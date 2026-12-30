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
    const active = _draftItems.filter(it => it.selected && it.date && it.start && it.end);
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

    listEl.innerHTML = _draftItems.map((it, idx) => {
      const existing = findExistingShiftsOnDate(it.date);
      const firstExisting = existing[0] || null;
      if(firstExisting && !it.action){
        it.action = 'update';
        it.targetShiftId = firstExisting.id;
      }else if(!firstExisting){
        it.action = 'add';
        it.targetShiftId = '';
      }

      const ddHints = findMatchingDdHints(it.date, it.start, it.end);
      const ddHintHtml = ddHints.length
        ? `<div class="disp-dd-hint">💡 <span>הערה: השעות תואמות ל־<strong>${esc(ddHints.map(h => h.label).join(' / '))}</strong> (לא משויך אוטומטית)</span></div>`
        : '';

      const existingHtml = firstExisting
        ? `<div class="disp-existing-box">
             <div class="disp-existing-badge">🔄 קיימת משמרת ביום זה (${esc(firstExisting.start || '—')}–${esc(firstExisting.end || '—')}${firstExisting.ddType && firstExisting.ddNumber ? ` · ${esc(firstExisting.ddType)}${esc(firstExisting.ddNumber)}` : ''})</div>
             <select class="disp-action-select" data-disp-field="action" data-idx="${idx}">
               ${existing.map(ex => `<option value="update:${esc(ex.id)}" ${(it.action === 'update' && it.targetShiftId === ex.id) ? 'selected' : ''}>עדכן משמרת קיימת (${esc(ex.start || '—')}–${esc(ex.end || '—')})</option>`).join('')}
               <option value="add" ${it.action === 'add' ? 'selected' : ''}>הוסף כמשמרת נוספת באותו יום</option>
             </select>
           </div>`
        : `<div class="disp-new-badge">➕ משמרת חדשה</div>`;

      const overnightBadge = it.endOvernight && it.rawEnd
        ? `<span class="disp-overnight-tag">סיום אחרי חצות (${esc(it.rawEnd)})</span>`
        : '';

      return `<div class="disp-shift-card ${it.selected ? '' : 'is-disabled'}" data-disp-card="${idx}">
        <div class="disp-shift-head">
          <label class="disp-check-label">
            <input type="checkbox" data-disp-field="selected" data-idx="${idx}" ${it.selected ? 'checked' : ''}>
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
              <option value="regular" ${it.dayType === 'regular' ? 'selected' : ''}>רגיל</option>
              <option value="friday" ${it.dayType === 'friday' ? 'selected' : ''}>שישי</option>
              <option value="saturday" ${it.dayType === 'saturday' ? 'selected' : ''}>שבת / מוצ״ש</option>
              <option value="holiday" ${it.dayType === 'holiday' ? 'selected' : ''}>חג</option>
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
      const handler = () => {
        const item = _draftItems[idx];
        if(!item) return;
        if(field === 'selected'){
          item.selected = !!el.checked;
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
          return;
        }
        item[field] = el.value;
        if(field === 'date'){
          const d = new Date(item.date + 'T12:00:00');
          if(!Number.isNaN(d.getTime())){
            const wd = d.getDay();
            item.dayType = wd === 5 ? 'friday' : (wd === 6 ? 'saturday' : 'regular');
          }
          item.action = '';
          item.targetShiftId = '';
          renderDraftCards();
          return;
        }
        if(field === 'start' || field === 'end'){
          renderDraftCards();
          return;
        }
        updateConfirmButtonLabel();
      };
      el.addEventListener('change', handler);
      if(el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'time')){
        el.addEventListener('input', () => {
          const item = _draftItems[idx];
          if(item) item[field] = el.value;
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

  function confirmAndSave(){
    const toSave = _draftItems.filter(it => it.selected && it.date && it.start && it.end);
    if(!toSave.length){
      alert('אין משמרות מסומנות עם תאריך ושעות תקינות לשמירה.');
      return;
    }
    if(typeof window.applyDispatcherShifts !== 'function'){
      alert('שגיאה פנימית בשמירת המשמרות.');
      return;
    }
    const res = window.applyDispatcherShifts(toSave);
    closeModal();
    if(typeof window.hapticFeedback === 'function') window.hapticFeedback('success');
    const parts = [];
    if(res.added) parts.push(`נוספו ${res.added}`);
    if(res.updated) parts.push(`עודכנו ${res.updated}`);
    alert(`הושלם בהצלחה! ${parts.join(' · ')}.`);
  }

  function bindUi(){
    $('openDispatcherImportBtn')?.addEventListener('click', () => openModal(''));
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
      try{
        if(navigator.clipboard?.readText){
          const txt = await navigator.clipboard.readText();
          if(txt && $('dispatcherMessageInput')){
            $('dispatcherMessageInput').value = txt;
            runParseFromInput();
            if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
            return;
          }
        }
      }catch(_){}
      alert('הדבק את הודעת הוואטסאפ בתוך התיבה ולחץ «חלץ משמרות».');
    });
    $('confirmDispatcherImportBtn')?.addEventListener('click', confirmAndSave);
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
    importSharedPayload
  };
})();
