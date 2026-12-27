/* בניית סידורים — Dynamic dd.json Builder PWA (J-Net PDF + AI/JSON) */
(function(){
  'use strict';

  const DAY_LABELS = {
    '0': 'ימי חול / א׳–ד׳ (0)',
    '1': 'שני (1)',
    '2': 'שלישי (2)',
    '3': 'רביעי (3)',
    '4': 'חמישי (4)',
    '5': 'שישי (5)',
    '6': 'שבת (6)'
  };

  const DEFAULT_DDR = [
    { type: 'DDR', number: '1', start: '04:30', end: '12:54' },
    { type: 'DDR', number: '11', start: '08:12', end: '16:36' },
    { type: 'DDR', number: '2', start: '13:36', end: '22:00' },
    { type: 'DDR', number: '3', start: '17:30', end: '25:54' }
  ];

  const HEBREW_KEY_HINTS = {
    'אדום': 'red', 'האדום': 'red', 'קו אדום': 'red',
    'צהוב': 'yellow', 'הצהוב': 'yellow', 'קו צהוב': 'yellow',
    'ירוק': 'green', 'הירוק': 'green', 'קו ירוק': 'green',
    'כחול': 'blue', 'הכחול': 'blue', 'קו כחול': 'blue',
    'סגול': 'purple', 'הסגול': 'purple', 'קו סגול': 'purple',
    'כתום': 'orange', 'הכתום': 'orange', 'קו כתום': 'orange',
    'ורוד': 'pink', 'חום': 'brown', 'אפור': 'gray', 'תכלת': 'cyan', 'טורקיז': 'teal'
  };

  const $ = id => document.getElementById(id);
  let pdfJsPromise = null;
  let nextLineUid = 1;

  const state = {
    version: 11,
    updated: todayIso(),
    defaultLine: 'red',
    lines: []
  };

  function todayIso(){
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function escapeHtml(v){
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function emptyDaysObj(){
    return { '0': [], '1': [], '2': [], '3': [], '4': [], '5': [], '6': [] };
  }

  function emptySchedulesObj(){
    return { '0': {}, '1': {}, '2': {}, '3': {}, '4': {}, '5': {}, '6': {} };
  }

  function cloneDefaultDdr(){
    return DEFAULT_DDR.map(x => ({ ...x }));
  }

  function createLineModel(opts = {}){
    const uid = `ln_${nextLineUid++}`;
    return {
      uid,
      key: opts.key ?? `line_${nextLineUid - 1}`,
      keyEdited: !!opts.key,
      label: opts.label ?? '',
      code: opts.code ?? '',
      activeDay: opts.activeDay ?? '0',
      mode: 'upload', // 'upload' | 'ai'
      status: null, // { kind: 'ok'|'warn'|'err'|'info', text: '' }
      aiStatus: null,
      aiJsonDraft: '',
      ddrOpen: false,
      ddr: Array.isArray(opts.ddr) ? opts.ddr.map(x => ({
        type: 'DDR',
        number: String(x.number || '').trim(),
        start: String(x.start || '').trim(),
        end: String(x.end || '').trim()
      })) : cloneDefaultDdr(),
      days: opts.days || emptyDaysObj(),
      schedules: opts.schedules || emptySchedulesObj()
    };
  }

  function defaultStarterLines(){
    return [
      createLineModel({ key: 'red', label: 'אדום', code: 'L1' }),
      createLineModel({ key: 'yellow', label: 'צהוב', code: 'L3' }),
      createLineModel({ key: 'green', label: 'ירוק', code: 'L4' })
    ];
  }

  /* ---------------- PDF.js Lazy Loader ---------------- */
  function loadPdfJs(){
    if(window.pdfjsLib){
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = '../js/vendor/pdf.worker.min.js';
      return Promise.resolve(window.pdfjsLib);
    }
    if(pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '../js/vendor/pdf.min.js';
      s.async = true;
      s.onload = () => {
        if(window.pdfjsLib){
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = '../js/vendor/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        }else{
          pdfJsPromise = null;
          reject(new Error('ספריית קריאת PDF לא נטענה'));
        }
      };
      s.onerror = () => {
        pdfJsPromise = null;
        reject(new Error('שגיאה בטעינת ספריית PDF'));
      };
      document.head.appendChild(s);
    });
    return pdfJsPromise;
  }

  /* ---------------- J-Net Compact View PDF Parser ---------------- */
  function clusterRows(items, tol = 7){
    const sorted = items.slice().sort((a, b) => a.y - b.y);
    const rows = [];
    for(const it of sorted){
      const last = rows[rows.length - 1];
      if(last && Math.abs(it.y - last.y) <= tol){
        last.items.push(it);
        last.y = last.items.reduce((s, x) => s + x.y, 0) / last.items.length;
      }else{
        rows.push({ y: it.y, items: [it] });
      }
    }
    return rows;
  }

  function joinRtlCell(items){
    if(!items.length) return '';
    const hasHeb = items.some(i => /[א-ת]/.test(i.str));
    const ordered = items.slice().sort((a, b) => hasHeb ? (b.x - a.x) : (a.x - b.x));
    let txt = ordered.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim();
    txt = txt.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
    return txt;
  }

  function cleanStationName(s){
    return String(s || '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function parseJnetDdPages(pagesData){
    const duties = [];
    let currentDuty = null;
    const detectedPrefixes = new Set();

    for(const pg of pagesData){
      const rows = clusterRows(pg.items, 6);
      const fullText = rows.map(r => r.items.slice().sort((a, b) => a.x - b.x).map(i => i.str).join(' ')).join('\n');

      const dutyMatch = /Duty\s*Name:\s*([A-Za-z0-9_-]+)/i.exec(fullText);
      if(dutyMatch){
        const rawName = dutyMatch[1].trim();
        const prefMatch = /^([A-Za-z0-9]+)_(DDR?)(\d+[A-Za-z]?)$/i.exec(rawName);
        if(prefMatch) detectedPrefixes.add(prefMatch[1].toUpperCase());
        const numMatch = /(DDR?)(\d+[A-Za-z]?)$/i.exec(rawName);
        const ddType = numMatch ? numMatch[1].toUpperCase() : 'DD';
        const ddNumber = numMatch ? numMatch[2] : rawName;

        const pm = /Period:\s*(\d{2}\.\d{2}\.\d{4})\s*[-–]\s*(\d{2}\.\d{2}\.\d{4})/i.exec(fullText);
        const period = pm ? `${pm[1]} -${pm[2]}` : '';

        const sm = /Start\s*Time:\s*(\d{1,2}:\d{2})/i.exec(fullText);
        const em = /End\s*Time:\s*(\d{1,2}:\d{2})/i.exec(fullText);
        const start = sm ? sm[1] : '';
        const end = em ? em[1] : '';

        const summary = {};
        const headerRowIdx = rows.findIndex(r =>
          r.items.some(i => /^Duration$/i.test(i.str)) &&
          r.items.some(i => /Work\s*Time/i.test(i.str))
        );
        if(headerRowIdx >= 0 && headerRowIdx + 1 < rows.length){
          const hItems = rows[headerRowIdx].items.slice().sort((a, b) => a.x - b.x);
          const vItems = rows[headerRowIdx + 1].items.filter(i => /^\d{1,2}:\d{2}$/.test(i.str)).sort((a, b) => a.x - b.x);
          const colMap = [
            { re: /^Duration$/i, key: 'duration' },
            { re: /Work\s*Time/i, key: 'work' },
            { re: /Driving\s*Time/i, key: 'driving' },
            { re: /Paid\s*Time/i, key: 'paid' },
            { re: /Break\s*and\s*Refresh/i, key: 'breakRefresh' },
            { re: /Split\s*Break/i, key: 'splitBreak' }
          ];
          const cols = [];
          for(const h of hItems){
            const hit = colMap.find(c => c.re.test(h.str));
            if(hit) cols.push({ cx: h.x + (h.w || 30) / 2, key: hit.key });
          }
          for(const v of vItems){
            const vcx = v.x + (v.w || 20) / 2;
            let best = null, bestD = Infinity;
            for(const c of cols){
              const d = Math.abs(vcx - c.cx);
              if(d < bestD){ bestD = d; best = c; }
            }
            if(best && bestD < 80) summary[best.key] = v.str;
          }
        }
        if(period) summary.period = period;
        if(start) summary.sourceStart = start;
        if(end) summary.sourceEnd = end;

        currentDuty = {
          rawName,
          type: ddType,
          number: ddNumber,
          start,
          end,
          summary,
          activities: []
        };
        duties.push(currentDuty);
      }

      if(!currentDuty) continue;

      const tblHeaderRow = rows.find(r =>
        r.items.some(i => /Duty\s*Type/i.test(i.str)) &&
        r.items.some(i => /^Start$/i.test(i.str))
      );
      const tblY = tblHeaderRow ? tblHeaderRow.y + 8 : 0;

      const actRows = clusterRows(pg.items.filter(i => i.y > tblY), 7);
      for(const r of actRows){
        const timeToks = r.items
          .filter(i => /^\d{1,2}:\d{2}$/.test(i.str) && i.x >= 165 && i.x <= 258)
          .sort((a, b) => a.x - b.x);
        if(timeToks.length < 2) continue;

        const typeToks = r.items.filter(i => i.x < 105);
        const rbTok = r.items.find(i => i.x >= 105 && i.x < 138);
        const routeTok = r.items.find(i => i.x >= 138 && i.x < 180);
        const fromToks = r.items.filter(i => i.x >= 252 && i.x < 368);
        const toToks = r.items.filter(i => i.x >= 368 && i.x < 485);
        const durTok = r.items.find(i => i.x >= 485 && /^\d{1,2}:\d{2}:\d{2}$/.test(i.str));

        currentDuty.activities.push({
          type: joinRtlCell(typeToks),
          rb: rbTok ? rbTok.str : '',
          route: routeTok ? routeTok.str : '',
          start: timeToks[0].str,
          end: timeToks[1].str,
          from: cleanStationName(joinRtlCell(fromToks)),
          to: cleanStationName(joinRtlCell(toToks)),
          duration: durTok ? durTok.str : ''
        });
      }
    }

    return {
      duties,
      detectedPrefix: detectedPrefixes.size === 1 ? [...detectedPrefixes][0] : ''
    };
  }

  async function parseJnetDdPdfFile(file){
    const pdfjsLib = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const pagesData = [];
    let totalChars = 0;
    for(let p = 1; p <= doc.numPages; p++){
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = tc.items
        .filter(i => String(i.str || '').trim())
        .map(i => {
          const s = String(i.str).trim();
          totalChars += s.length;
          return { str: s, x: i.transform[4], y: vp.height - i.transform[5], w: i.width || 0 };
        });
      pagesData.push({ items });
    }
    const parsed = parseJnetDdPages(pagesData);
    return { ...parsed, pageCount: doc.numPages, totalChars };
  }

  /* ---------------- Normalize Duties into dd.json Line Day ---------------- */
  function normalizeDutyRecord(raw){
    if(!raw || typeof raw !== 'object') return null;
    let num = String(raw.number ?? raw.ddNumber ?? '').trim();
    let type = String(raw.type ?? raw.ddType ?? 'DD').trim().toUpperCase();
    if(!num && raw.name){
      const m = /(DDR?)(\d+[A-Za-z]?)$/i.exec(String(raw.name).trim());
      if(m){ type = m[1].toUpperCase(); num = m[2]; }
    }
    if(!num) return null;
    type = type === 'DDR' ? 'DDR' : 'DD';
    const start = String(raw.start || raw.sourceStart || raw.summary?.sourceStart || '').trim();
    const end = String(raw.end || raw.sourceEnd || raw.summary?.sourceEnd || '').trim();
    if(!start || !end) return null;

    const sIn = (raw.summary && typeof raw.summary === 'object') ? raw.summary : {};
    const summary = {};
    ['duration', 'work', 'driving', 'paid', 'breakRefresh', 'splitBreak', 'period', 'sourceStart', 'sourceEnd'].forEach(k => {
      if(sIn[k] !== undefined && sIn[k] !== null && String(sIn[k]).trim() !== ''){
        summary[k] = String(sIn[k]).trim();
      }
    });
    if(!summary.sourceStart) summary.sourceStart = start;
    if(!summary.sourceEnd) summary.sourceEnd = end;

    const activities = Array.isArray(raw.activities)
      ? raw.activities.filter(a => a && typeof a === 'object' && a.start && a.end).map(a => ({
          type: String(a.type || 'נסיעה מסחרית').trim(),
          rb: String(a.rb || '').trim(),
          route: String(a.route || '').trim(),
          start: String(a.start || '').trim(),
          end: String(a.end || '').trim(),
          from: cleanStationName(a.from),
          to: cleanStationName(a.to),
          duration: String(a.duration || '').trim()
        }))
      : [];

    return { type, number: num, start, end, summary, activities };
  }

  function applyDutiesToLineDay(line, dayKey, rawDuties){
    const byNum = new Map();
    const ddrList = [];
    rawDuties.forEach(r => {
      const d = normalizeDutyRecord(r);
      if(!d) return;
      if(d.type === 'DDR'){
        ddrList.push({ type: 'DDR', number: d.number, start: d.start, end: d.end });
      }else{
        byNum.set(d.number, d);
      }
    });

    const sortedNums = [...byNum.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const dayArr = [];
    const schedObj = {};
    sortedNums.forEach(num => {
      const d = byNum.get(num);
      dayArr.push({
        type: 'DD',
        number: d.number,
        start: d.start,
        end: d.end,
        summary: { ...d.summary }
      });
      schedObj[d.number] = {
        start: d.start,
        end: d.end,
        activities: d.activities,
        summary: { ...d.summary }
      };
    });

    line.days[dayKey] = dayArr;
    line.schedules[dayKey] = schedObj;
    if(ddrList.length) line.ddr = ddrList;
    return { count: dayArr.length, ddrCount: ddrList.length };
  }

  /* ---------------- AI Prompt & JSON Parser ---------------- */
  function buildLineAiPrompt(line){
    const name = line.label || line.key || 'הקו';
    const code = line.code || 'L1';
    const dayLbl = DAY_LABELS[line.activeDay] || `יום ${line.activeDay}`;
    return `אני שולח לך קובץ, PDF סרוק או צילומי מסך של סידורי עבודה (J-Net DD Compact View) עבור קו "${name}" (קוד: ${code}, טבלת ימים: ${dayLbl}).

חלץ את כל הסידורים (Duties) מהקובץ/תמונות ובנה JSON תקין בדיוק לפי המבנה הבא:

כללים חשובים:
1. לכל סידור (Duty) חלץ:
   - number: מספר הסידור בלבד (למשל "1", "10", "27" — בלי קידומת ${code}_DD).
   - start ו-end: שעת התחלה וסיום בפורמט HH:MM (שעות אחרי חצות לשמור כ-24:xx / 25:xx כפי שמופיע בסידור).
   - summary: duration, work, driving, paid, breakRefresh, splitBreak (רק אם יש פיצול), period (למשל "03.01.2027 -07.03.2027"), sourceStart, sourceEnd.
   - activities: כל שורות הנסיעות עם type ("נסיעה מסחרית" / "נסיעה ריקה"), rb, route, start, end, from, to, duration ("HH:MM:SS").
2. החזר את התשובה אך ורק בתוך תיבת קוד (Code Block) של JSON מוכנה להעתקה בלחיצה אחת, או כקובץ .json להורדה — ללא שום הסבר או טקסט נוסף לפני או אחרי.

השתמש בדיוק בסכמה הבאה:
\`\`\`json
{
  "duties": [
    {
      "type": "DD",
      "number": "1",
      "start": "04:33",
      "end": "14:01",
      "summary": {
        "duration": "09:28",
        "work": "09:28",
        "driving": "05:30",
        "paid": "09:28",
        "breakRefresh": "02:47",
        "period": "03.01.2027 -07.03.2027",
        "sourceStart": "04:33",
        "sourceEnd": "14:01"
      },
      "activities": [
        {
          "type": "נסיעה ריקה",
          "rb": "RB101",
          "route": "${code}",
          "start": "04:58",
          "end": "05:05",
          "from": "דיפו",
          "to": "גבעת המיבתר",
          "duration": "00:07:00"
        }
      ]
    }
  ]
}
\`\`\``;
  }

  function parseAiLineDutiesJson(rawText){
    let text = String(rawText || '').trim();
    if(!text) throw new Error('לא הודבק JSON.');
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
    if(fence) text = fence[1].trim();
    if(!(text.startsWith('{') || text.startsWith('['))){
      const iObj = text.indexOf('{'), iArr = text.indexOf('[');
      const start = (iObj >= 0 && (iArr < 0 || iObj < iArr)) ? iObj : iArr;
      const end = start === iObj ? text.lastIndexOf('}') : text.lastIndexOf(']');
      if(start >= 0 && end > start) text = text.slice(start, end + 1);
    }
    let parsed;
    try{ parsed = JSON.parse(text); }
    catch(_){ throw new Error('הטקסט אינו JSON תקין. ודא שהעתקת את כל בלוק ה-JSON.'); }

    let rawList = [];
    if(Array.isArray(parsed)){
      rawList = parsed;
    }else if(Array.isArray(parsed?.duties)){
      rawList = parsed.duties;
    }else if(parsed?.schedules && typeof parsed.schedules === 'object'){
      // Accept single-line dd.json slice { days, schedules }
      const firstDay = Object.keys(parsed.schedules).find(k => Object.keys(parsed.schedules[k] || {}).length > 0);
      if(firstDay){
        rawList = Object.entries(parsed.schedules[firstDay]).map(([num, obj]) => ({
          type: 'DD', number: num, ...obj
        }));
      }
    }else if(parsed?.days && typeof parsed.days === 'object'){
      const firstDay = Object.keys(parsed.days).find(k => Array.isArray(parsed.days[k]) && parsed.days[k].length > 0);
      if(firstDay) rawList = parsed.days[firstDay];
    }

    const valid = rawList.map(normalizeDutyRecord).filter(Boolean);
    if(!valid.length) throw new Error('לא נמצאו סידורים תקינים ב-JSON (נדרשים number, start, end).');
    return valid;
  }

  /* ---------------- Build Final dd.json ---------------- */
  function buildDdJsonPayload(){
    const linesOut = {};
    const errors = [];
    const warnings = [];
    const seenKeys = new Set();

    state.lines.forEach((ln, idx) => {
      const cleanKey = String(ln.key || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      const cleanLabel = String(ln.label || '').trim() || cleanKey || `קו ${idx + 1}`;
      const cleanCode = String(ln.code || '').trim().toUpperCase().replace(/_+$/, '');

      if(!cleanKey){
        errors.push(`קו #${idx + 1} (${cleanLabel}): חסר מזהה באנגלית (key).`);
        return;
      }
      if(seenKeys.has(cleanKey)){
        errors.push(`מזהה קו כפול: "${cleanKey}". שנה אחד מהמזהים.`);
        return;
      }
      seenKeys.add(cleanKey);

      const totalDuties = Object.values(ln.days).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
      if(totalDuties === 0){
        warnings.push(`קו "${cleanLabel}" (${cleanKey}) לא מכיל עדיין סידורי DD.`);
      }
      if(!cleanCode){
        warnings.push(`לקו "${cleanLabel}" (${cleanKey}) לא הוגדר קוד ברוסטר (code).`);
      }

      const cleanDdr = (ln.ddr || [])
        .filter(x => String(x.number || '').trim() && String(x.start || '').trim() && String(x.end || '').trim())
        .map(x => ({
          type: 'DDR',
          number: String(x.number).trim(),
          start: String(x.start).trim(),
          end: String(x.end).trim()
        }));

      const daysOut = emptyDaysObj();
      const schedulesOut = emptySchedulesObj();
      for(let d = 0; d <= 6; d++){
        const k = String(d);
        daysOut[k] = Array.isArray(ln.days[k]) ? ln.days[k] : [];
        schedulesOut[k] = (ln.schedules[k] && typeof ln.schedules[k] === 'object') ? ln.schedules[k] : {};
      }

      linesOut[cleanKey] = {
        label: cleanLabel,
        code: cleanCode,
        ddr: cleanDdr,
        days: daysOut,
        schedules: schedulesOut
      };
    });

    const lineKeys = Object.keys(linesOut);
    if(!lineKeys.length) errors.push('יש להוסיף לפחות קו אחד.');

    const defLine = lineKeys.includes(state.defaultLine) ? state.defaultLine : (lineKeys[0] || 'red');
    const version = Math.max(1, Math.round(Number(state.version) || 1));
    const updated = /^\d{4}-\d{2}-\d{2}$/.test(String(state.updated || '')) ? state.updated : todayIso();

    const payload = {
      version,
      updated,
      defaultLine: defLine,
      lines: linesOut
    };
    return { payload, errors, warnings };
  }

  function loadExistingDdJsonObject(data, sourceLabel = ''){
    if(!data || typeof data !== 'object' || !data.lines || typeof data.lines !== 'object'){
      throw new Error('הקובץ אינו בפורמט dd.json תקין (חסר שדה lines).');
    }
    const fallbackCodes = { red: 'L1', yellow: 'L3', green: 'L4' };
    const loadedLines = Object.entries(data.lines).map(([key, cfg]) => {
      const days = emptyDaysObj();
      const schedules = emptySchedulesObj();
      for(let d = 0; d <= 6; d++){
        const k = String(d);
        if(Array.isArray(cfg?.days?.[k])) days[k] = cfg.days[k];
        if(cfg?.schedules?.[k] && typeof cfg.schedules[k] === 'object'){
          const cleanedDay = {};
          Object.entries(cfg.schedules[k]).forEach(([num, duty]) => {
            if(!duty || typeof duty !== 'object') return;
            cleanedDay[num] = {
              ...duty,
              activities: Array.isArray(duty.activities)
                ? duty.activities.map(a => a && typeof a === 'object' ? { ...a, from: cleanStationName(a.from), to: cleanStationName(a.to) } : a)
                : []
            };
          });
          schedules[k] = cleanedDay;
        }
      }
      const rawCode = cfg?.code ?? cfg?.rosterCode ?? cfg?.prefix;
      const code = (rawCode !== undefined && rawCode !== null)
        ? String(rawCode).trim().toUpperCase().replace(/_+$/, '')
        : (fallbackCodes[key] || '');
      const ln = createLineModel({
        key,
        label: String(cfg?.label || key).trim(),
        code,
        ddr: Array.isArray(cfg?.ddr) ? cfg.ddr : cloneDefaultDdr(),
        days,
        schedules
      });
      const cnt = Object.values(days).reduce((s, a) => s + a.length, 0);
      if(cnt > 0){
        ln.status = { kind: 'info', text: `נטען מ־${sourceLabel || 'dd.json'}: ${cnt} סידורים קיימים (אפשר להעלות PDF חדש להחלפה).` };
      }
      return ln;
    });

    if(!loadedLines.length) throw new Error('לא נמצאו קווים בקובץ.');
    state.lines = loadedLines;
    const oldVer = Number(data.version || 0);
    state.version = oldVer > 0 ? oldVer + 1 : 1;
    state.updated = todayIso();
    state.defaultLine = data.defaultLine && data.lines[data.defaultLine] ? data.defaultLine : loadedLines[0].key;
    syncGlobalInputs();
    renderAll();
    return { oldVer, count: loadedLines.length };
  }

  /* ---------------- Clipboard Helper (iOS/Android safe) ---------------- */
  async function copyText(text){
    if(navigator.clipboard && typeof navigator.clipboard.writeText === 'function'){
      try{
        await navigator.clipboard.writeText(text);
        return true;
      }catch(_){}
    }
    try{
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      ta.style.fontSize = '16px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      ta.remove();
      return !!ok;
    }catch(_){
      return false;
    }
  }

  /* ---------------- Rendering ---------------- */
  function syncGlobalInputs(){
    if($('ddVersionInput')) $('ddVersionInput').value = String(state.version);
    if($('ddUpdatedInput')) $('ddUpdatedInput').value = state.updated;
    renderDefaultLineSelect();
  }

  function renderDefaultLineSelect(){
    const sel = $('ddDefaultLineSelect');
    if(!sel) return;
    const keys = state.lines.map(l => l.key).filter(Boolean);
    if(keys.length && !keys.includes(state.defaultLine)) state.defaultLine = keys[0];
    sel.innerHTML = state.lines.map((ln, i) => {
      const k = String(ln.key || '').trim();
      const lbl = ln.label || k || `קו ${i + 1}`;
      const codeStr = ln.code ? ` · ${ln.code}` : '';
      return `<option value="${escapeHtml(k)}" ${k === state.defaultLine ? 'selected' : ''}>${escapeHtml(lbl)} (${escapeHtml(k || '—')}${escapeHtml(codeStr)})</option>`;
    }).join('');
  }

  function linePeriodsSummary(ln, dayKey){
    const arr = ln.days[dayKey] || [];
    const ps = [...new Set(arr.map(x => x.summary?.period).filter(Boolean))];
    return ps.join(', ');
  }

  function renderLineCardHtml(ln, index){
    const totalDuties = Object.values(ln.days).reduce((s, a) => s + a.length, 0);
    const loadedDays = Object.entries(ln.days).filter(([, a]) => a.length > 0);
    const activeArr = ln.days[ln.activeDay] || [];
    const activeSched = ln.schedules[ln.activeDay] || {};
    const titleLabel = ln.label ? `קו ${ln.label}` : `קו #${index + 1}`;
    const colorHint = ['red','yellow','green','blue','purple','orange'].includes(ln.key) ? ln.key : '';

    return `<article class="line-card" data-line-uid="${ln.uid}" ${colorHint ? `data-color-hint="${colorHint}"` : ''}>
      <div class="line-card-head">
        <div class="line-card-title">
          <strong>${escapeHtml(titleLabel)}</strong>
          <span class="badge">${totalDuties} סידורים</span>
        </div>
        <div class="line-card-head-actions">
          <button type="button" class="btn secondary sm" data-action="move-up" ${index === 0 ? 'disabled' : ''} aria-label="הזז למעלה">↑</button>
          <button type="button" class="btn secondary sm" data-action="move-down" ${index === state.lines.length - 1 ? 'disabled' : ''} aria-label="הזז למטה">↓</button>
          <button type="button" class="btn danger sm" data-action="remove-line" aria-label="הסר קו">🗑</button>
        </div>
      </div>

      <div class="line-meta-grid">
        <div class="field">
          <label>שם הקו (בעברית)</label>
          <input type="text" data-field="label" value="${escapeHtml(ln.label)}" placeholder="למשל: ירוק">
        </div>
        <div class="field">
          <label>מזהה (באנגלית)</label>
          <input type="text" dir="ltr" data-field="key" value="${escapeHtml(ln.key)}" placeholder="green">
        </div>
        <div class="field field-code">
          <label>קוד ברוסטר (code)</label>
          <input type="text" dir="ltr" data-field="code" value="${escapeHtml(ln.code)}" placeholder="למשל: L4">
        </div>
      </div>

      <div class="day-selector-box">
        <div class="field">
          <label>לאיזו טבלת ימים להעלות את הסידור?</label>
          <select data-field="activeDay">
            ${Object.entries(DAY_LABELS).map(([k, v]) => `<option value="${k}" ${k === ln.activeDay ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('')}
          </select>
        </div>
        ${loadedDays.length ? `<div class="loaded-days-pills">
          ${loadedDays.map(([k, arr]) => {
            const per = linePeriodsSummary(ln, k);
            return `<span class="day-pill">
              <span>${escapeHtml(DAY_LABELS[k])}: ${arr.length}${per ? ` · ${escapeHtml(per)}` : ''}</span>
              <button type="button" class="day-pill-clear" data-clear-day="${k}" title="נקה טבלת יום זו">×</button>
            </span>`;
          }).join('')}
        </div>` : ''}
      </div>

      <div class="mode-tabs" role="tablist">
        <button type="button" class="mode-tab ${ln.mode === 'upload' ? 'active' : ''}" data-mode="upload" role="tab" aria-selected="${ln.mode === 'upload'}">📄 העלאת קובץ (PDF / תמונה)</button>
        <button type="button" class="mode-tab ${ln.mode === 'ai' ? 'active' : ''}" data-mode="ai" role="tab" aria-selected="${ln.mode === 'ai'}">🤖 פרומפט AI / JSON</button>
      </div>

      <div class="mode-pane ${ln.mode !== 'upload' ? 'hidden' : ''}" data-pane="upload">
        <input type="file" accept=".pdf,application/pdf,image/*" class="hidden" data-file-input>
        <button type="button" class="upload-drop-btn" data-action="pick-file">
          <span>📤 בחר קובץ סידור (PDF או תמונה)</span>
          <small>PDF טקסטואלי מחולץ אוטומטית · תמונה או סריקה מעבירה לפרומפט AI</small>
        </button>
        ${ln.status ? `<div class="status-note ${ln.status.kind}">${escapeHtml(ln.status.text)}</div>` : ''}
      </div>

      <div class="mode-pane ${ln.mode !== 'ai' ? 'hidden' : ''}" data-pane="ai">
        ${ln.status && ln.status.kind === 'warn' ? `<div class="status-note warn" style="margin-top:0;margin-bottom:8px">${escapeHtml(ln.status.text)}</div>` : ''}
        <button type="button" class="btn primary" style="width:100%" data-action="copy-ai-prompt">📋 העתק פרומפט ל-AI בלחיצה אחת</button>
        <div class="status-note hidden" data-copy-status></div>
        <details class="sub-accordion">
          <summary>צפייה בתוכן הפרומפט לקו זה</summary>
          <button type="button" class="btn secondary sm" style="width:100%;margin-top:8px" data-action="copy-ai-prompt">📋 העתק פרומפט</button>
          <pre class="prompt-pre">${escapeHtml(buildLineAiPrompt(ln))}</pre>
        </details>

        <div class="field" style="margin-top:10px">
          <label>הדבק כאן את ה-JSON מה-AI (או העלה קובץ JSON)</label>
          <textarea rows="4" dir="ltr" data-ai-json placeholder='{"duties":[{"number":"1","start":"04:33","end":"14:01",...}]}'>${escapeHtml(ln.aiJsonDraft)}</textarea>
        </div>
        <div class="ai-actions-row">
          <button type="button" class="btn primary" data-action="parse-ai-json">✓ טען סידורים לקו</button>
          <input type="file" accept=".json,application/json,text/plain" class="hidden" data-ai-json-file>
          <button type="button" class="btn secondary" data-action="pick-ai-json-file">📂 העלה קובץ JSON</button>
        </div>
        ${ln.aiStatus ? `<div class="status-note ${ln.aiStatus.kind}">${escapeHtml(ln.aiStatus.text)}</div>` : ''}
      </div>

      <details class="sub-accordion" data-ddr-accordion ${ln.ddrOpen ? 'open' : ''}>
        <summary>משמרות כוננות DDR (${ln.ddr.length})</summary>
        <div class="ddr-list">
          ${ln.ddr.map((d, di) => `<div class="ddr-row" data-ddr-idx="${di}">
            <input type="text" dir="ltr" data-ddr-field="number" value="${escapeHtml(d.number)}" placeholder="מס׳" aria-label="מספר DDR">
            <input type="text" dir="ltr" data-ddr-field="start" value="${escapeHtml(d.start)}" placeholder="04:30" aria-label="שעת התחלה">
            <input type="text" dir="ltr" data-ddr-field="end" value="${escapeHtml(d.end)}" placeholder="12:54" aria-label="שעת סיום">
            <button type="button" class="btn danger sm" data-ddr-del="${di}" aria-label="הסר">×</button>
          </div>`).join('')}
        </div>
        <div class="ddr-toolbar">
          <button type="button" class="btn secondary sm" data-action="add-ddr">＋ הוסף DDR</button>
          <button type="button" class="btn ghost sm" data-action="reset-ddr">טען ברירת מחדל</button>
        </div>
      </details>

      ${activeArr.length ? `<details class="sub-accordion">
        <summary>תצוגה מקדימה — ${escapeHtml(DAY_LABELS[ln.activeDay])} (${activeArr.length} סידורים)</summary>
        <div class="duties-preview-list">
          ${activeArr.map(d => {
            const acts = activeSched[d.number]?.activities?.length || 0;
            const splitTxt = d.summary?.splitBreak ? ` · פיצול ${d.summary.splitBreak}` : '';
            return `<div class="duty-preview-row">
              <span class="mono">${escapeHtml(ln.code ? `${ln.code}_DD${d.number}` : `DD${d.number}`)}</span>
              <span>${escapeHtml(d.start)}–${escapeHtml(d.end)} · ${acts} נסיעות${escapeHtml(splitTxt)}</span>
            </div>`;
          }).join('')}
        </div>
      </details>` : ''}
    </article>`;
  }

  function renderLines(){
    const host = $('linesContainer');
    if(!host) return;
    if($('linesCountBadge')) $('linesCountBadge').textContent = `${state.lines.length} ${state.lines.length === 1 ? 'קו' : 'קווים'}`;
    host.innerHTML = state.lines.map(renderLineCardHtml).join('');
    bindLineCardEvents(host);
  }

  function bindLineCardEvents(host){
    host.querySelectorAll('.line-card').forEach(card => {
      const uid = card.dataset.lineUid;
      const getLn = () => state.lines.find(x => x.uid === uid);

      card.querySelector('[data-field="label"]')?.addEventListener('input', e => {
        const ln = getLn(); if(!ln) return;
        ln.label = e.target.value;
        const hint = HEBREW_KEY_HINTS[ln.label.trim()];
        if(hint && !ln.keyEdited){
          ln.key = hint;
          const keyInp = card.querySelector('[data-field="key"]');
          if(keyInp) keyInp.value = hint;
        }
        const titleEl = card.querySelector('.line-card-title strong');
        if(titleEl) titleEl.textContent = ln.label ? `קו ${ln.label}` : 'קו חדש';
        renderDefaultLineSelect();
        renderExportSummary();
        refreshLinePromptPre(card, ln);
      });

      card.querySelector('[data-field="key"]')?.addEventListener('input', e => {
        const ln = getLn(); if(!ln) return;
        ln.key = e.target.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
        ln.keyEdited = true;
        renderDefaultLineSelect();
        renderExportSummary();
      });

      card.querySelector('[data-field="code"]')?.addEventListener('input', e => {
        const ln = getLn(); if(!ln) return;
        ln.code = e.target.value.trim().toUpperCase().replace(/_+$/, '');
        renderDefaultLineSelect();
        renderExportSummary();
        refreshLinePromptPre(card, ln);
      });

      card.querySelector('[data-field="activeDay"]')?.addEventListener('change', e => {
        const ln = getLn(); if(!ln) return;
        ln.activeDay = e.target.value;
        renderAll();
      });

      card.querySelectorAll('[data-clear-day]').forEach(btn => {
        btn.addEventListener('click', () => {
          const ln = getLn(); if(!ln) return;
          const dk = btn.dataset.clearDay;
          ln.days[dk] = [];
          ln.schedules[dk] = {};
          ln.status = { kind: 'info', text: `נוקתה טבלת ${DAY_LABELS[dk]}.` };
          renderAll();
        });
      });

      card.querySelectorAll('[data-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          const ln = getLn(); if(!ln) return;
          ln.mode = btn.dataset.mode === 'ai' ? 'ai' : 'upload';
          renderLines();
        });
      });

      card.querySelector('[data-action="move-up"]')?.addEventListener('click', () => {
        const i = state.lines.findIndex(x => x.uid === uid);
        if(i > 0){
          [state.lines[i - 1], state.lines[i]] = [state.lines[i], state.lines[i - 1]];
          renderAll();
        }
      });

      card.querySelector('[data-action="move-down"]')?.addEventListener('click', () => {
        const i = state.lines.findIndex(x => x.uid === uid);
        if(i >= 0 && i < state.lines.length - 1){
          [state.lines[i + 1], state.lines[i]] = [state.lines[i], state.lines[i + 1]];
          renderAll();
        }
      });

      card.querySelector('[data-action="remove-line"]')?.addEventListener('click', () => {
        const ln = getLn(); if(!ln) return;
        const cnt = Object.values(ln.days).reduce((s, a) => s + a.length, 0);
        if(cnt > 0 && !confirm(`להסיר את קו "${ln.label || ln.key}" (${cnt} סידורים)?`)) return;
        state.lines = state.lines.filter(x => x.uid !== uid);
        renderAll();
      });

      // Upload PDF or Image
      const fileInput = card.querySelector('[data-file-input]');
      card.querySelector('[data-action="pick-file"]')?.addEventListener('click', () => fileInput?.click());
      fileInput?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        const ln = getLn();
        if(!file || !ln) return;
        e.target.value = '';

        const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|heic|gif|bmp)$/i.test(file.name);
        if(isImage){
          ln.mode = 'ai';
          ln.status = {
            kind: 'warn',
            text: `זוהה קובץ תמונה ("${file.name}") — העברתי אותך לפרומפט ה-AI. העתק את הפרומפט, שלח אותו יחד עם התמונה ל-ChatGPT / Gemini, והדבק כאן את ה-JSON.`
          };
          renderAll();
          return;
        }

        ln.status = { kind: 'info', text: `קורא ומחלץ סידורים מתוך "${file.name}"...` };
        renderLines();

        try{
          const res = await parseJnetDdPdfFile(file);
          if(!res.duties.length){
            ln.mode = 'ai';
            ln.status = {
              kind: 'warn',
              text: res.totalChars < 40
                ? `ה-PDF "${file.name}" נראה סרוק / תמונה ללא טקסט — העברתי אותך לפרומפט ה-AI. העתק את הפרומפט ושלח ל-ChatGPT / Gemini יחד עם הקובץ.`
                : `לא זוהו סידורי J-Net בקובץ "${file.name}" — העברתי אותך לפרומפט ה-AI לחילוץ חכם.`
            };
            renderAll();
            return;
          }

          if(!ln.code && res.detectedPrefix){
            ln.code = res.detectedPrefix;
          }
          const applied = applyDutiesToLineDay(ln, ln.activeDay, res.duties);
          const splits = res.duties.filter(d => d.summary?.splitBreak).length;
          const period = linePeriodsSummary(ln, ln.activeDay);
          ln.status = {
            kind: 'ok',
            text: `✓ חולצו ${applied.count} סידורים מ-"${file.name}" (${DAY_LABELS[ln.activeDay]})${period ? ` · תקופה ${period}` : ''}${splits ? ` · ${splits} פיצולים` : ''}.`
          };
          renderAll();
        }catch(err){
          ln.mode = 'ai';
          ln.status = {
            kind: 'warn',
            text: `לא ניתן היה לקרוא את "${file.name}" מקומית (${err?.message || err}) — אפשר להשתמש בפרומפט ה-AI כאן.`
          };
          renderAll();
        }
      });

      // AI Prompt copy & JSON import
      card.querySelectorAll('[data-action="copy-ai-prompt"]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const ln = getLn(); if(!ln) return;
          const ok = await copyText(buildLineAiPrompt(ln));
          const st = card.querySelector('[data-copy-status]');
          if(ok){
            const orig = btn.dataset.orig || btn.textContent;
            btn.dataset.orig = orig;
            btn.textContent = '✓ הפרומפט הועתק!';
            setTimeout(() => { btn.textContent = orig; }, 2200);
            if(st){
              st.textContent = '✓ הפרומפט הועתק ללוח — שלח אותו ל-ChatGPT / Gemini יחד עם הקובץ או התמונה.';
              st.className = 'status-note ok';
            }
          }else if(st){
            st.textContent = 'הדפדפן חסם העתקה אוטומטית — פתח את "צפייה בתוכן הפרומפט" למטה להעתקה.';
            st.className = 'status-note err';
          }
        });
      });

      const aiTa = card.querySelector('[data-ai-json]');
      aiTa?.addEventListener('input', e => {
        const ln = getLn(); if(ln) ln.aiJsonDraft = e.target.value;
      });

      card.querySelector('[data-action="parse-ai-json"]')?.addEventListener('click', () => {
        const ln = getLn(); if(!ln) return;
        try{
          const duties = parseAiLineDutiesJson(ln.aiJsonDraft);
          const applied = applyDutiesToLineDay(ln, ln.activeDay, duties);
          ln.aiStatus = {
            kind: 'ok',
            text: `✓ נטענו ${applied.count} סידורים מה-JSON לטבלת ${DAY_LABELS[ln.activeDay]}.`
          };
          renderAll();
        }catch(err){
          ln.aiStatus = { kind: 'err', text: `שגיאה: ${err?.message || err}` };
          renderLines();
        }
      });

      const aiFileInp = card.querySelector('[data-ai-json-file]');
      card.querySelector('[data-action="pick-ai-json-file"]')?.addEventListener('click', () => aiFileInp?.click());
      aiFileInp?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        const ln = getLn();
        if(!file || !ln) return;
        e.target.value = '';
        try{
          ln.aiJsonDraft = await file.text();
          const duties = parseAiLineDutiesJson(ln.aiJsonDraft);
          const applied = applyDutiesToLineDay(ln, ln.activeDay, duties);
          ln.aiStatus = { kind: 'ok', text: `✓ נטענו ${applied.count} סידורים מ-"${file.name}".` };
          renderAll();
        }catch(err){
          ln.aiStatus = { kind: 'err', text: `שגיאה: ${err?.message || err}` };
          renderLines();
        }
      });

      // DDR editor
      card.querySelector('[data-ddr-accordion]')?.addEventListener('toggle', e => {
        const ln = getLn();
        if(ln) ln.ddrOpen = !!e.currentTarget.open;
      });

      card.querySelectorAll('[data-ddr-idx]').forEach(row => {
        const idx = Number(row.dataset.ddrIdx);
        row.querySelectorAll('[data-ddr-field]').forEach(inp => {
          inp.addEventListener('input', e => {
            const ln = getLn();
            if(ln && ln.ddr[idx]) ln.ddr[idx][inp.dataset.ddrField] = e.target.value.trim();
            renderExportSummary();
          });
        });
        row.querySelector('[data-ddr-del]')?.addEventListener('click', () => {
          const ln = getLn();
          if(!ln) return;
          ln.ddrOpen = true;
          ln.ddr.splice(idx, 1);
          renderAll();
        });
      });

      card.querySelector('[data-action="add-ddr"]')?.addEventListener('click', () => {
        const ln = getLn(); if(!ln) return;
        ln.ddrOpen = true;
        ln.ddr.push({ type: 'DDR', number: '', start: '04:30', end: '12:54' });
        renderAll();
        const newCard = $('linesContainer')?.querySelector(`.line-card[data-line-uid="${uid}"]`);
        const newInputs = newCard?.querySelectorAll('[data-ddr-field="number"]');
        if(newInputs && newInputs.length) newInputs[newInputs.length - 1].focus();
      });

      card.querySelector('[data-action="reset-ddr"]')?.addEventListener('click', () => {
        const ln = getLn(); if(!ln) return;
        ln.ddrOpen = true;
        ln.ddr = cloneDefaultDdr();
        renderAll();
      });
    });
  }

  function refreshLinePromptPre(card, ln){
    const pre = card.querySelector('.prompt-pre');
    if(pre) pre.textContent = buildLineAiPrompt(ln);
  }

  function renderExportSummary(){
    const { payload, errors, warnings } = buildDdJsonPayload();
    const pretty = !!$('prettyPrintToggle')?.checked;
    const jsonStr = JSON.stringify(payload, null, pretty ? 2 : 0);
    const kb = Math.max(1, Math.round(new Blob([jsonStr]).size / 1024));

    const lineCount = Object.keys(payload.lines).length;
    let totalDuties = 0;
    let totalActs = 0;
    Object.values(payload.lines).forEach(L => {
      Object.values(L.days).forEach(arr => { totalDuties += arr.length; });
      Object.values(L.schedules).forEach(dayObj => {
        Object.values(dayObj).forEach(d => { totalActs += (d.activities?.length || 0); });
      });
    });

    if($('globalSummaryBadge')) $('globalSummaryBadge').textContent = `${totalDuties} סידורים`;
    if($('exportSizeBadge')) $('exportSizeBadge').textContent = `${kb} KB`;
    if($('exportStatsGrid')){
      $('exportStatsGrid').innerHTML = `
        <div class="stat-box"><strong>v${payload.version}</strong><span>גרסה</span></div>
        <div class="stat-box"><strong>${lineCount}</strong><span>קווים</span></div>
        <div class="stat-box"><strong>${totalDuties}</strong><span>סידורי DD (${totalActs} נסיעות)</span></div>`;
    }

    const vBox = $('validationBox');
    if(vBox){
      const msgs = [...errors.map(e => `❌ ${e}`), ...warnings.map(w => `⚠ ${w}`)];
      if(msgs.length){
        vBox.innerHTML = msgs.map(m => `<div>${escapeHtml(m)}</div>`).join('');
        vBox.classList.remove('hidden');
      }else{
        vBox.classList.add('hidden');
      }
    }

    if($('downloadDdJsonBtn')) $('downloadDdJsonBtn').disabled = errors.length > 0;
    if($('previewDdJsonBtn')) $('previewDdJsonBtn').disabled = errors.length > 0;
  }

  function renderAll(){
    renderDefaultLineSelect();
    renderLines();
    renderExportSummary();
  }

  function downloadDdJson(){
    const { payload, errors } = buildDdJsonPayload();
    if(errors.length){
      alert(errors.join('\n'));
      return;
    }
    const pretty = !!$('prettyPrintToggle')?.checked;
    const jsonStr = JSON.stringify(payload, null, pretty ? 2 : 0);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dd.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function openJsonPreviewModal(){
    const { payload, errors } = buildDdJsonPayload();
    if(errors.length){ alert(errors.join('\n')); return; }
    const pretty = !!$('prettyPrintToggle')?.checked;
    const str = JSON.stringify(payload, null, pretty ? 2 : 0);
    if($('jsonPreviewPre')){
      // Display up to 120KB cleanly in <pre> so mobile stays smooth; copy still copies full JSON
      $('jsonPreviewPre').textContent = str.length > 120000
        ? str.slice(0, 120000) + `\n\n... (מוצגים 120KB הראשונים מתוך ${Math.round(str.length/1024)}KB — ההורדה וההעתקה כוללות את הקובץ המלא)`
        : str;
      $('jsonPreviewPre').dataset.fullJson = str;
    }
    $('copyBuiltJsonStatus')?.classList.add('hidden');
    $('jsonPreviewModal')?.classList.remove('hidden');
    $('jsonPreviewModal')?.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  }

  function closeJsonPreviewModal(){
    $('jsonPreviewModal')?.classList.add('hidden');
    $('jsonPreviewModal')?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
  }

  function setGlobalStatus(kind, text){
    const el = $('globalLoadStatus');
    if(!el) return;
    if(!text){ el.classList.add('hidden'); return; }
    el.textContent = text;
    el.className = `status-note ${kind}`;
  }

  /* ---------------- Theme ---------------- */
  function initTheme(){
    const key = 'ddBuilder.theme';
    const apply = t => {
      document.documentElement.dataset.theme = t;
      if($('themeToggleBtn')) $('themeToggleBtn').textContent = t === 'dark' ? '☀️' : '🌙';
    };
    let saved = 'light';
    try{ saved = localStorage.getItem(key) || 'light'; }catch(_){}
    apply(saved);
    $('themeToggleBtn')?.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      apply(next);
      try{ localStorage.setItem(key, next); }catch(_){}
    });
  }

  /* ---------------- Init ---------------- */
  function init(){
    initTheme();
    state.lines = defaultStarterLines();
    syncGlobalInputs();
    renderAll();

    $('ddVersionInput')?.addEventListener('input', e => {
      state.version = Math.max(1, Math.round(Number(e.target.value) || 1));
      renderExportSummary();
    });
    $('ddUpdatedInput')?.addEventListener('change', e => {
      state.updated = e.target.value || todayIso();
      renderExportSummary();
    });
    $('ddDefaultLineSelect')?.addEventListener('change', e => {
      state.defaultLine = e.target.value;
      renderExportSummary();
    });
    $('prettyPrintToggle')?.addEventListener('change', renderExportSummary);

    $('addLineBtn')?.addEventListener('click', () => {
      const ln = createLineModel({ key: `line_${state.lines.length + 1}`, label: '', code: '' });
      ln.keyEdited = false;
      state.lines.push(ln);
      renderAll();
      const cards = document.querySelectorAll('#linesContainer .line-card');
      cards[cards.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    $('loadServerDdBtn')?.addEventListener('click', async () => {
      setGlobalStatus('info', 'טוען את dd.json מהשרת...');
      try{
        const res = await fetch(`../dd.json?t=${Date.now()}`, { cache: 'no-store' });
        if(!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const info = loadExistingDdJsonObject(data, 'dd.json מהשרת');
        setGlobalStatus('ok', `✓ נטענו ${info.count} קווים מגרסה ${info.oldVer} — הגרסה החדשה קודמה אוטומטית ל־${state.version}.`);
      }catch(err){
        setGlobalStatus('err', `לא ניתן למשוך את dd.json מהשרת (${err?.message || err}). אפשר להעלות קובץ מהמכשיר.`);
      }
    });

    $('uploadExistingDdBtn')?.addEventListener('click', () => $('uploadExistingDdInput')?.click());
    $('uploadExistingDdInput')?.addEventListener('change', async e => {
      const file = e.target.files?.[0];
      if(!file) return;
      e.target.value = '';
      try{
        const data = JSON.parse(await file.text());
        const info = loadExistingDdJsonObject(data, file.name);
        setGlobalStatus('ok', `✓ נטענו ${info.count} קווים מ-"${file.name}" (גרסה קודמת ${info.oldVer} ← חדשה ${state.version}).`);
      }catch(err){
        setGlobalStatus('err', `שגיאה בטעינת הקובץ: ${err?.message || err}`);
      }
    });

    $('resetAllLinesBtn')?.addEventListener('click', () => {
      if(!confirm('לאפס את כל הקווים ולהתחיל מאפס?')) return;
      state.lines = [createLineModel({ key: 'red', label: 'אדום', code: 'L1' })];
      state.defaultLine = 'red';
      setGlobalStatus('', '');
      renderAll();
    });

    $('downloadDdJsonBtn')?.addEventListener('click', downloadDdJson);
    $('previewDdJsonBtn')?.addEventListener('click', openJsonPreviewModal);
    $('closeJsonPreview')?.addEventListener('click', closeJsonPreviewModal);
    $('jsonPreviewBackdrop')?.addEventListener('click', closeJsonPreviewModal);
    $('downloadFromModalBtn')?.addEventListener('click', downloadDdJson);
    $('copyBuiltJsonBtn')?.addEventListener('click', async () => {
      const str = $('jsonPreviewPre')?.dataset.fullJson || '';
      const ok = await copyText(str);
      const st = $('copyBuiltJsonStatus');
      if(st){
        st.textContent = ok ? '✓ ה-JSON המלא הועתק ללוח!' : 'לא ניתן להעתיק אוטומטית — השתמש בכפתור "הורד קובץ".';
        st.className = `status-note ${ok ? 'ok' : 'err'}`;
      }
    });

    document.addEventListener('keydown', e => {
      if(e.key === 'Escape' && !$('jsonPreviewModal')?.classList.contains('hidden')){
        closeJsonPreviewModal();
      }
    });

    if('serviceWorker' in navigator){
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    }
  }

  window.DdBuilder = {
    parseJnetDdPages,
    parseAiLineDutiesJson,
    buildDdJsonPayload,
    buildLineAiPrompt,
    state
  };

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
