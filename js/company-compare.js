/* Company Attendance Report Comparison (Synerion PDF local parser + AI/JSON fallback + Diff + Filters + HR PDF Export) */
(function(){
  'use strict';

  const STORAGE_SESSION_KEY = 'salaryApp.companyReport.v1';
  const HOUR_TOLERANCE = 0.04; // ~2.4 minutes (covers 2-decimal rounding)
  const TIME_TOLERANCE_MIN = 3; // 3 minutes tolerance for clock-in/out punches

  const METRIC_DEFS = [
    { key: 'total',   label: 'סה"כ שעות',     short: 'סה"כ' },
    { key: 'regular', label: 'רגילות 100%',   short: 'רגילות' },
    { key: 'ot125',   label: 'ש"נ 125%',      short: '125%' },
    { key: 'ot150',   label: 'ש"נ 150%',      short: '150%' },
    { key: 'sat225',  label: 'שבת 225%',      short: 'שבת 225%' },
    { key: 'night25', label: 'לילה 25%',      short: 'לילה 25%' }
  ];

  const FILTER_METRIC_CHIPS = [
    { key: 'times',   label: 'שעות כניסה/יציאה' },
    { key: 'total',   label: 'סה"כ שעות' },
    { key: 'regular', label: 'רגילות 100%' },
    { key: 'ot125',   label: 'ש"נ 125%' },
    { key: 'ot150',   label: 'ש"נ 150%' },
    { key: 'sat225',  label: 'שבת 225%' },
    { key: 'night25', label: 'לילה 25%' },
    { key: 'leave',   label: 'מחלה / חופשה' }
  ];

  const HE_DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'שבת'];

  let pdfJsPromise = null;
  let currentReport = null;
  let currentValidation = null;
  let currentComparison = null;
  let activeSourceTab = 'pdf'; // 'pdf' | 'ai'
  let activeStatusTab = 'diffs'; // 'diffs' | 'company_short' | 'match' | 'all'
  let activeMetricFilter = 'all'; // 'all' | 'missing' | 'extra' | 'times' | 'total' | 'regular' | 'ot125' | 'ot150' | 'sat225' | 'night25' | 'leave' | 'pending'
  let activeDirectionFilter = 'any'; // 'any' | 'short' | 'over'
  let selectedDates = new Set();

  function esc(str){
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function round2(n){
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function fmtDec(n){
    const v = Number(n || 0);
    if(Math.abs(v) < 0.005) return '0.00';
    return v.toFixed(2);
  }

  function fmtHmFromHours(h){
    const totalMin = Math.round(Math.abs(Number(h) || 0) * 60);
    const hh = Math.floor(totalMin / 60);
    const mm = totalMin % 60;
    const sign = (Number(h) || 0) < -0.005 ? '-' : '';
    return `${sign}${hh}:${String(mm).padStart(2, '0')}`;
  }

  function fmtDelta(d){
    const v = Number(d || 0);
    if(Math.abs(v) < 0.005) return '0.00';
    return `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
  }

  function fmtDateShort(iso){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if(!m) return String(iso || '');
    return `${m[3]}/${m[2]}/${m[1]}`;
  }

  function dayNameHe(iso){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if(!m) return '';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return HE_DAYS[d.getDay()] || '';
  }

  function monthLabelHe(ym){
    if(typeof window !== 'undefined' && typeof window.formatMonthLabelHe === 'function'){
      return window.formatMonthLabelHe(ym);
    }
    const m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    if(!m) return String(ym || '');
    return `${m[2]}/${m[1]}`;
  }

  function normalizeClockTime(raw){
    if(raw === null || raw === undefined) return '';
    const s = String(raw).trim();
    if(!s) return '';
    // Matches "7.05", "14.51", "24.53", "07:05", "25:45"
    const m = /^(\d{1,2})[.:](\d{2})$/.exec(s);
    if(!m) return '';
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if(hh < 0 || hh > 36 || mm < 0 || mm > 59) return '';
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  function clockToMinutes(hm, refStartMin = null){
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
    if(!m) return null;
    let total = Number(m[1]) * 60 + Number(m[2]);
    if(refStartMin !== null && total < refStartMin && Number(m[1]) < 24){
      total += 1440;
    }
    return total;
  }

  function displayClock(hm){
    if(!hm) return '—';
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm));
    if(!m) return hm;
    const hh = Number(m[1]);
    const mm = m[2];
    if(hh >= 24) return `${String(hh - 24).padStart(2, '0')}:${mm} (+1)`;
    return `${String(hh).padStart(2, '0')}:${mm}`;
  }

  function parseHourNumber(raw, isDecimal = true){
    if(raw === null || raw === undefined || raw === '') return 0;
    if(typeof raw === 'number') return Number.isFinite(raw) ? round2(raw) : 0;
    const s = String(raw).trim().replace(/,/g, '.');
    if(!s) return 0;
    if(s.includes(':')){
      const m = /^(-?)(\d{1,3}):(\d{2})$/.exec(s);
      if(m){
        const sign = m[1] === '-' ? -1 : 1;
        return round2(sign * (Number(m[2]) + Number(m[3]) / 60));
      }
    }
    const n = Number(s);
    if(!Number.isFinite(n)) return 0;
    if(!isDecimal){
      // HH.MM non-decimal mode
      const sign = n < 0 ? -1 : 1;
      const abs = Math.abs(n);
      const h = Math.floor(abs);
      const mins = Math.round((abs - h) * 100);
      return round2(sign * (h + mins / 60));
    }
    return round2(n);
  }

  function normalizeIsoDate(raw){
    const s = String(raw || '').trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if(m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
    if(m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return '';
  }

  function classifyActivity(rawActivity){
    const act = String(rawActivity || '').replace(/\s+/g, ' ').trim();
    const res = {
      activity: act,
      isOptionalDay: /אופציונ/.test(act),
      unexcused: /העדרות\s*ללא/.test(act),
      leaveType: '',
      leavePct: null,
      leaveLabel: ''
    };
    if(/מחלה/.test(act)){
      res.leaveType = 'sick';
      if(/יום\s*ר/.test(act)){
        res.leavePct = 0;
        res.leaveLabel = 'מחלה יום 1 (0%)';
      }else{
        const pm = /(\d{1,3})\s*%/.exec(act);
        if(pm){
          res.leavePct = Number(pm[1]);
          res.leaveLabel = `מחלה ${res.leavePct}%`;
        }else{
          res.leavePct = null;
          res.leaveLabel = 'מחלה';
        }
      }
    }else if(/חופש/.test(act)){
      res.leaveType = 'vacation';
      res.leavePct = /ללא\s*תש/.test(act) ? 0 : 100;
      res.leaveLabel = res.leavePct === 0 ? 'חופשה ללא תשלום' : 'חופשה';
    }else if(/מילואים/.test(act)){
      res.leaveType = 'miluim';
      res.leavePct = 100;
      res.leaveLabel = 'מילואים';
    }else if(/^#?\s*חג\b/.test(act)){
      res.leaveType = 'holiday';
      res.leavePct = 100;
      res.leaveLabel = 'חג';
    }
    return res;
  }

  function isCompanyRowReported(row){
    if(!row) return false;
    const hasHours = (Number(row.total || 0) > 0) ||
      (Number(row.regular || 0) > 0) ||
      (Number(row.ot125 || 0) > 0) ||
      (Number(row.ot150 || 0) > 0) ||
      (Number(row.sat225 || 0) > 0) ||
      (Number(row.night25 || 0) > 0) ||
      (Number(row.ot100 || 0) > 0);
    const hasClock = !!(row.start || row.end || row.start2 || row.end2);
    const hasLeave = !!row.leaveType;
    return hasHours || hasClock || hasLeave;
  }

  /* ---------------- Local PDF Parser (Synerion 1.3.2.1 & similar RTL attendance sheets) ---------------- */

  function loadPdfJs(){
    if(window.pdfjsLib){
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = './js/vendor/pdf.worker.min.js';
      return Promise.resolve(window.pdfjsLib);
    }
    if(pdfJsPromise) return pdfJsPromise;
    pdfJsPromise = new Promise((resolve, reject)=>{
      const s = document.createElement('script');
      s.src = './js/vendor/pdf.min.js';
      s.async = true;
      s.onload = ()=>{
        if(window.pdfjsLib){
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = './js/vendor/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        }else{
          pdfJsPromise = null;
          reject(new Error('ספריית קריאת PDF לא נטענה'));
        }
      };
      s.onerror = ()=>{
        pdfJsPromise = null;
        reject(new Error('שגיאה בטעינת ספריית קריאת PDF'));
      };
      document.head.appendChild(s);
    });
    return pdfJsPromise;
  }

  function groupItemsIntoRows(items, yTolerance = 3.6){
    const clean = (items || [])
      .filter(it => it && String(it.str || '').trim() !== '')
      .map(it => ({
        str: String(it.str).trim(),
        x: Number(it.x || 0),
        y: Number(it.y || 0),
        width: Number(it.width || 0),
        cx: Number(it.x || 0) + Number(it.width || 0) / 2
      }));
    clean.sort((a, b) => a.y - b.y || b.x - a.x);
    const rows = [];
    for(const it of clean){
      let row = rows.find(r => Math.abs(r.y - it.y) <= yTolerance);
      if(!row){
        row = { y: it.y, items: [] };
        rows.push(row);
      }
      row.items.push(it);
    }
    rows.forEach(r => r.items.sort((a, b) => b.x - a.x));
    return rows;
  }

  function detectHeaderColumns(rows){
    // Find header rows containing 'תאריך' and 'רגילות' / 'סה''כ' / '125%'
    let lowerIdx = -1;
    for(let i = 0; i < Math.min(rows.length, 15); i++){
      const lineText = rows[i].items.map(it => it.str).join(' ');
      if(/תאריך/.test(lineText) && (/125%/.test(lineText) || /נוכח/.test(lineText) || /<1>/.test(lineText))){
        lowerIdx = i;
        break;
      }
    }
    if(lowerIdx < 0) return null;
    const upperRow = lowerIdx > 0 ? rows[lowerIdx - 1] : { y: rows[lowerIdx].y - 10, items: [] };
    const lowerRow = rows[lowerIdx];

    // Pair upper & lower tokens by X proximity
    const cols = {
      headerBottomY: lowerRow.y,
      dateX: null,
      dayX: null,
      activityX: null,
      seg1X: null,
      seg2X: null,
      onDutyX: null,
      numericCols: [] // [{ key, x }]
    };

    const usedUpper = new Set();
    const findUpperNear = (x, maxDist = 20) => {
      let best = null, bestIdx = -1, bestD = maxDist;
      upperRow.items.forEach((u, idx) => {
        if(usedUpper.has(idx)) return;
        const d = Math.abs(u.x - x);
        if(d < bestD){ bestD = d; best = u; bestIdx = idx; }
      });
      if(bestIdx >= 0) usedUpper.add(bestIdx);
      return best;
    };

    // Inspect lowerRow tokens
    lowerRow.items.forEach(l => {
      const t = l.str;
      if(/^תאריך$/.test(t)){ cols.dateX = l.x; return; }
      if(/^יום$/.test(t)){ cols.dayX = l.x; return; }
      if(/^חריגה$/.test(t)){ cols.activityX = l.x; return; }
      if(t === '<1>'){
        const u = findUpperNear(l.x, 26);
        if(u && /ON\s*DUTY/i.test(u.str)){
          cols.onDutyX = l.x;
        }else if(cols.seg1X === null){
          cols.seg1X = l.x;
        }else{
          cols.onDutyX = l.x;
        }
        return;
      }
      if(t === '<2>'){ cols.seg2X = l.x; return; }

      const u = findUpperNear(l.x, 18);
      const combo = `${u ? u.str : ''} ${t}`.trim();
      const colX = u ? (u.x + l.x) / 2 : l.x;

      if(/נוכח/.test(t) || /סה.?כ/.test(combo)) cols.numericCols.push({ key: 'total', x: colX });
      else if(/100%/.test(t)) cols.numericCols.push({ key: 'ot100', x: colX });
      else if(/בחירו/.test(combo)) cols.numericCols.push({ key: 'emergency125', x: colX });
      else if(/125%/.test(t)) cols.numericCols.push({ key: 'ot125', x: colX });
      else if(/150%/.test(t)) cols.numericCols.push({ key: 'ot150', x: colX });
      else if(/156%/.test(t)) cols.numericCols.push({ key: 'ot156', x: colX });
      else if(/187\.5/.test(t)) cols.numericCols.push({ key: 'ot1875', x: colX });
      else if(/200%/.test(t)) cols.numericCols.push({ key: 'ot200', x: colX });
      else if(/225%/.test(t)) cols.numericCols.push({ key: 'sat225', x: colX });
      else if(/234%/.test(t)) cols.numericCols.push({ key: 'ot234', x: colX });
      else if(/300%/.test(t)) cols.numericCols.push({ key: 'ot300', x: colX });
      else if(/מוצ.?ש/.test(combo)) cols.numericCols.push({ key: 'motzash50', x: colX });
      else if(/ליל/.test(combo) && /25%/.test(t)) cols.numericCols.push({ key: 'night25', x: colX });
      else if(/ליל/.test(combo) && /50%/.test(t)) cols.numericCols.push({ key: 'night50', x: colX });
      else if(/תוספת/.test(combo)) cols.numericCols.push({ key: 'weekendExtra', x: colX });
      else if(/כוננות/.test(combo) && /סופ/.test(t)) cols.numericCols.push({ key: 'standbyWeekend', x: colX });
    });

    // Check remaining upperRow tokens that had no lower token (like 'רגילות', 'כוננות')
    upperRow.items.forEach((u, idx) => {
      if(usedUpper.has(idx)) return;
      if(/רגילות/.test(u.str)) cols.numericCols.push({ key: 'regular', x: u.x });
      else if(/כוננות/.test(u.str)) cols.numericCols.push({ key: 'standby', x: u.x });
      else if(/פעילות/.test(u.str) && cols.activityX === null) cols.activityX = u.x;
    });

    if(cols.dateX === null || cols.numericCols.length < 3) return null;
    cols.numericCols.sort((a, b) => b.x - a.x);
    return cols;
  }

  function parseCountersFromFooter(footerRows){
    const counters = {};
    for(const r of footerRows){
      const items = r.items;
      for(let i = 0; i < items.length; i++){
        const txt = items[i].str;
        // Find numeric value immediately to the left (lower X) within 70px
        const nextNum = items.find(o => o.x < items[i].x && (items[i].x - o.x) <= 75 && /^-?\d+(?:\.\d+)?$/.test(o.str));
        if(!nextNum) continue;
        const val = Number(nextNum.str);
        if(!Number.isFinite(val)) continue;
        if(/מונה קיזוז/.test(txt)) counters.offsetHours = val;
        else if(/עזר משמרת/.test(txt)) counters.shiftHelperCount = val;
        else if(/תקן חודשי/.test(txt)) counters.monthlyStandard = val;
        else if(/נוכח לשכר/.test(txt)) counters.presentForPay = val;
        else if(/סה.?כ לשכר/.test(txt)) counters.totalForPay = val;
        else if(/ימי עבודה בפועל/.test(txt)) counters.actualWorkDays = val;
        else if(/ימי עבודה תקניים/.test(txt)) counters.standardWorkDays = val;
        else if(/ריכוז ניצול מחלה/.test(txt)) counters.sickUsedDays = val;
        else if(/ריכוז מחלה לתשלום/.test(txt)) counters.sickPaidDays = val;
        else if(/העדרות ללא סיבה/.test(txt)) counters.unexcusedDays = val;
      }
    }
    return counters;
  }

  function parseSynerionReportPages(pages){
    const meta = {
      source: 'pdf',
      format: 'synerion',
      month: '',
      periodLabel: '',
      employeeName: '',
      agreement: '',
      generatedDate: '',
      generatedTime: '',
      isDecimal: true,
      reportTotals: null,
      counters: {}
    };

    const parsedRows = [];
    let lastTableCols = null;

    for(const page of (pages || [])){
      const rows = groupItemsIntoRows(page.items, 3.6);
      if(!rows.length) continue;

      // Extract metadata from top rows
      for(let i = 0; i < Math.min(rows.length, 6); i++){
        const line = rows[i].items.map(it => it.str).join(' ');
        if(!meta.month){
          const pm = /\b(0?[1-9]|1[0-2])\/(20\d{2})\b/.exec(line);
          if(pm){
            meta.month = `${pm[2]}-${pm[1].padStart(2, '0')}`;
            meta.periodLabel = `${pm[1].padStart(2, '0')}/${pm[2]}`;
          }
        }
        if(/שעות:דקות/.test(line)) meta.isDecimal = false;
        if(/עשרוני/.test(line)) meta.isDecimal = true;
        if(/תאריך הפקה/.test(line)){
          const dm = /\b(\d{1,2}\/\d{1,2}\/20\d{2})\b/.exec(line);
          if(dm) meta.generatedDate = dm[1];
        }
        if(/שעת הפקה/.test(line)){
          const tm = /\b(\d{1,2}:\d{2})\b/.exec(line);
          if(tm) meta.generatedTime = tm[1];
        }
        if(/עובד/.test(line) && !meta.employeeName){
          // Employee row: [עובד] [ID] [Hebrew Name] [הסכם] ...
          const items = rows[i].items;
          const empIdx = items.findIndex(it => /^עובד$/.test(it.str));
          if(empIdx >= 0){
            for(let k = empIdx + 1; k < items.length; k++){
              const s = items[k].str;
              if(/^הסכם$/.test(s)) break;
              if(/^\d{5,}$/.test(s)) continue; // skip employee ID
              if(/[א-תA-Za-z]/.test(s)){
                meta.employeeName = s.trim();
                break;
              }
            }
          }
          const agrIdx = items.findIndex(it => /^הסכם$/.test(it.str));
          if(agrIdx >= 0){
            for(let k = agrIdx + 1; k < items.length; k++){
              const s = items[k].str;
              if(/תאריך/.test(s) || /וותק/.test(s)) break;
              if(/^\d+$/.test(s)) continue;
              if(/[א-ת]/.test(s)){ meta.agreement = s.trim(); break; }
            }
          }
        }
      }

      const cols = detectHeaderColumns(rows) || lastTableCols;
      if(!cols) continue;
      lastTableCols = cols;

      const footerRows = [];
      let seenAnyDateRow = false;

      for(const row of rows){
        if(row.y <= cols.headerBottomY + 2) continue;

        // Check if this row starts with a DD/MM/YYYY date near dateX
        const dateItem = row.items.find(it =>
          Math.abs(it.x - cols.dateX) <= 32 && /^\d{1,2}\/\d{1,2}\/20\d{2}$/.test(it.str)
        );

        if(dateItem){
          seenAnyDateRow = true;
          const isoDate = normalizeIsoDate(dateItem.str);
          if(!isoDate) continue;

          const rec = {
            date: isoDate,
            start: '',
            end: '',
            start2: '',
            end2: '',
            total: 0,
            regular: 0,
            ot100: 0,
            ot125: 0,
            ot150: 0,
            sat225: 0,
            night25: 0,
            otherHours: {},
            activity: '',
            isOptionalDay: false,
            unexcused: false,
            leaveType: '',
            leavePct: null,
            leaveLabel: ''
          };

          const activityParts = [];
          const seg1Times = [];
          const seg2Times = [];

          // Determine boundary X between activity, seg1, seg2, onDuty, numericCols
          const numMaxX = cols.numericCols.length ? cols.numericCols[0].x + 18 : 520;

          for(const it of row.items){
            if(it === dateItem) continue;
            if(cols.dayX !== null && Math.abs(it.x - cols.dayX) <= 10) continue;
            if(it.str === '*') continue;

            // Segment 1 IN/OUT (<1>)
            if(cols.seg1X !== null && Math.abs(it.x - cols.seg1X) <= 28 && /^\d{1,2}[.:]\d{2}$/.test(it.str)){
              seg1Times.push(it);
              continue;
            }
            // Segment 2 IN/OUT (<2>)
            if(cols.seg2X !== null && Math.abs(it.x - cols.seg2X) <= 28 && /^\d{1,2}[.:]\d{2}$/.test(it.str)){
              seg2Times.push(it);
              continue;
            }
            // Activity / Exception column
            if(cols.activityX !== null && Math.abs(it.x - cols.activityX) <= 36 && !/^\d{1,2}[.:]\d{2}$/.test(it.str)){
              activityParts.push(it.str);
              continue;
            }

            // Numeric hour columns
            if(it.x <= numMaxX && /^-?\d+(?:[.:]\d+)?$/.test(it.str)){
              let bestCol = null;
              let bestDist = 17;
              for(const c of cols.numericCols){
                const d = Math.abs(it.x - c.x);
                if(d < bestDist){ bestDist = d; bestCol = c; }
              }
              if(bestCol){
                const val = parseHourNumber(it.str, meta.isDecimal);
                if(['total', 'regular', 'ot100', 'ot125', 'ot150', 'sat225', 'night25'].includes(bestCol.key)){
                  rec[bestCol.key] = round2((rec[bestCol.key] || 0) + val);
                }else if(val !== 0){
                  rec.otherHours[bestCol.key] = round2((rec.otherHours[bestCol.key] || 0) + val);
                }
              }
            }
          }

          // Assign seg1 IN (right / higher X) & OUT (left / lower X)
          if(seg1Times.length >= 2){
            seg1Times.sort((a, b) => b.x - a.x);
            rec.start = normalizeClockTime(seg1Times[0].str);
            rec.end = normalizeClockTime(seg1Times[1].str);
          }else if(seg1Times.length === 1){
            const t = seg1Times[0];
            if(t.x >= cols.seg1X) rec.start = normalizeClockTime(t.str);
            else rec.end = normalizeClockTime(t.str);
          }

          if(seg2Times.length >= 2){
            seg2Times.sort((a, b) => b.x - a.x);
            rec.start2 = normalizeClockTime(seg2Times[0].str);
            rec.end2 = normalizeClockTime(seg2Times[1].str);
          }

          const actInfo = classifyActivity(activityParts.join(' '));
          Object.assign(rec, actInfo);

          parsedRows.push(rec);
        }else if(seenAnyDateRow){
          // Check if this is the table totals row (aligned numbers right below date rows, no Hebrew text)
          const hasHebrew = row.items.some(it => /[א-ת]/.test(it.str));
          if(!hasHebrew && !meta.reportTotals){
            const totObj = {};
            let matched = 0;
            for(const it of row.items){
              if(!/^-?\d+(?:[.:]\d+)?$/.test(it.str)) continue;
              let bestCol = null, bestDist = 17;
              for(const c of cols.numericCols){
                const d = Math.abs(it.x - c.x);
                if(d < bestDist){ bestDist = d; bestCol = c; }
              }
              if(bestCol){
                totObj[bestCol.key] = parseHourNumber(it.str, meta.isDecimal);
                matched++;
              }
            }
            if(matched >= 2 && totObj.total !== undefined){
              meta.reportTotals = totObj;
              continue;
            }
          }
          footerRows.push(row);
        }
      }

      if(footerRows.length){
        Object.assign(meta.counters, parseCountersFromFooter(footerRows));
      }
    }

    // Infer month if not in header
    if(!meta.month && parsedRows.length){
      const counts = {};
      parsedRows.forEach(r => {
        const ym = r.date.slice(0, 7);
        counts[ym] = (counts[ym] || 0) + 1;
      });
      meta.month = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    }

    return {
      ...meta,
      rows: parsedRows
    };
  }

  async function extractPdfFile(file){
    const pdfjsLib = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const pages = [];
    for(let p = 1; p <= doc.numPages; p++){
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = (tc.items || []).map(it => ({
        str: it.str,
        x: it.transform[4],
        y: vp.height - it.transform[5],
        width: it.width || 0
      }));
      pages.push({ pageNum: p, width: vp.width, height: vp.height, items });
    }
    const report = parseSynerionReportPages(pages);
    report.fileName = file.name || '';
    return report;
  }

  /* ---------------- Validation ---------------- */

  function validateCompanyReport(report){
    const errors = [];
    const warnings = [];

    if(!report || typeof report !== 'object'){
      return { valid: false, errors: ['לא התקבלו נתונים תקינים מהקובץ.'], warnings: [], stats: null, totalsVerified: false };
    }
    const rows = Array.isArray(report.rows) ? report.rows : [];
    if(!rows.length){
      errors.push('לא נמצאו שורות נוכחות בקובץ. ייתכן שזהו PDF סרוק, תמונה או פורמט שונה — אפשר לעבור לייבוא דרך AI / JSON.');
    }

    const validRows = [];
    let invalidDateCount = 0;
    for(const r of rows){
      const iso = normalizeIsoDate(r.date);
      if(!iso){ invalidDateCount++; continue; }
      validRows.push({ ...r, date: iso });
    }
    if(invalidDateCount > 0){
      warnings.push(`${invalidDateCount} שורות עם תאריך לא תקין דולגו.`);
    }

    let month = String(report.month || '').trim();
    if(!/^\d{4}-\d{2}$/.test(month) && validRows.length){
      const counts = {};
      validRows.forEach(r => {
        const ym = r.date.slice(0, 7);
        counts[ym] = (counts[ym] || 0) + 1;
      });
      month = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    }
    if(!/^\d{4}-\d{2}$/.test(month)){
      errors.push('לא זוהה חודש תקין בדוח (YYYY-MM).');
    }

    let workDays = 0;
    let leaveDays = 0;
    let unexcusedDays = 0;
    let lastReportedDate = '';
    const sum = { total: 0, regular: 0, ot125: 0, ot150: 0, sat225: 0, night25: 0 };

    validRows.forEach(r => {
      const reported = isCompanyRowReported(r);
      if(reported){
        if(!lastReportedDate || r.date > lastReportedDate) lastReportedDate = r.date;
        if(r.leaveType && !(Number(r.total || 0) > 0)) leaveDays++;
        else workDays++;
      }else if(r.unexcused){
        unexcusedDays++;
      }
      sum.total = round2(sum.total + Number(r.total || 0));
      sum.regular = round2(sum.regular + Number(r.regular || 0));
      sum.ot125 = round2(sum.ot125 + Number(r.ot125 || 0));
      sum.ot150 = round2(sum.ot150 + Number(r.ot150 || 0));
      sum.sat225 = round2(sum.sat225 + Number(r.sat225 || 0));
      sum.night25 = round2(sum.night25 + Number(r.night25 || 0));
    });

    if(workDays === 0 && leaveDays === 0 && validRows.length > 0){
      errors.push('לא נמצאו ימי עבודה או היעדרות מאושרת בקובץ.');
    }

    let totalsVerified = false;
    if(report.reportTotals && typeof report.reportTotals === 'object'){
      const rt = report.reportTotals;
      const checkKeys = ['total', 'regular', 'ot125', 'ot150', 'sat225', 'night25'];
      const mismatches = [];
      checkKeys.forEach(k => {
        if(rt[k] !== undefined && Math.abs(Number(rt[k]) - sum[k]) > 0.08){
          mismatches.push(`${k}: שורות ${sum[k].toFixed(2)} ≠ סיכום ${Number(rt[k]).toFixed(2)}`);
        }
      });
      if(mismatches.length === 0){
        totalsVerified = true;
      }else{
        warnings.push(`הפרש קל בין סכום השורות לשורת הסיכום בקובץ (${mismatches.join(', ')}).`);
      }
    }

    if(report.counters && typeof report.counters.offsetHours === 'number' && report.counters.offsetHours < 0){
      warnings.push(`שים לב: בדוח החברה קיים מונה קיזוז של ${report.counters.offsetHours.toFixed(2)} שעות (עשוי להשפיע על חלוקת שעות נוספות/רגילות בחברה).`);
    }

    const trailingUnexcused = validRows.filter(r => !isCompanyRowReported(r) && r.unexcused && lastReportedDate && r.date > lastReportedDate).length;

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      totalsVerified,
      stats: {
        month,
        totalRows: validRows.length,
        workDays,
        leaveDays,
        unexcusedDays,
        trailingUnexcused,
        lastReportedDate,
        sums: sum
      }
    };
  }

  /* ---------------- AI Prompt & JSON Import ---------------- */

  function buildCompanyReportAiPrompt(monthKey = ''){
    const monthHint = /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : 'YYYY-MM';
    return [
      'אתה עוזר לחילוץ נתונים מדוח נוכחות חודשי של חברה (כגון Synerion / גליון מורחב לעובד לתקופה, PDF, צילום מסך או טבלה).',
      'חלץ את כל שורות התאריכים מהקובץ המצורף והחזר אך ורק JSON תקין בתוך בלוק קוד להעתקה (או כקובץ json להורדה), ללא הסברים לפני או אחרי.',
      '',
      'חוקים חשובים:',
      '1. תאריכים בפורמט YYYY-MM-DD.',
      '2. שעות כניסה ויציאה (start, end) בפורמט HH:MM (אם משמרת עוברת חצות, אפשר 24:53 או 00:53; אם יש משמרת מפוצלת עם <2>, מלא גם start2 ו-end2).',
      '3. כל שדות השעות (total, regular, ot125, ot150, sat225, night25) במספר עשרוני (למשל 8.40, 2.00, 0.97). אם הדוח בשעות:דקות, המר לעשרוני.',
      '4. אם יש ימי מחלה (#מחלה יום ר = 0, #מחלה 50% = 50, #מחלה 100% = 100), חופשה (vacation, 100), חג (holiday, 100) או מילואים (miluim, 100) — ציין leaveType ו-leavePct.',
      '5. אם מופיעה שורת "העדרות ללא" ללא שעות עבודה — סמן "unexcused": true.',
      '6. אל תדלג על אף שורה שמופיעה בטבלה.',
      '',
      'מבנה ה-JSON הנדרש:',
      '{',
      `  "month": "${monthHint}",`,
      '  "employeeName": "פראס נגאר",',
      '  "generatedDate": "28/12/2026",',
      '  "rows": [',
      '    {',
      '      "date": "2026-12-01",',
      '      "start": "07:05",',
      '      "end": "14:51",',
      '      "total": 7.77,',
      '      "regular": 7.77,',
      '      "ot125": 0,',
      '      "ot150": 0,',
      '      "sat225": 0,',
      '      "night25": 0,',
      '      "leaveType": "",',
      '      "leavePct": null,',
      '      "unexcused": false,',
      '      "activity": ""',
      '    }',
      '  ]',
      '}'
    ].join('\n');
  }

  function extractJsonBlock(rawText){
    const s = String(rawText || '').trim();
    if(!s) throw new Error('לא הודבק טקסט JSON.');
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
    const candidate = fenced ? fenced[1].trim() : s;
    try{
      return JSON.parse(candidate);
    }catch(_){
      const startObj = candidate.indexOf('{');
      const endObj = candidate.lastIndexOf('}');
      if(startObj >= 0 && endObj > startObj){
        return JSON.parse(candidate.slice(startObj, endObj + 1));
      }
      const startArr = candidate.indexOf('[');
      const endArr = candidate.lastIndexOf(']');
      if(startArr >= 0 && endArr > startArr){
        return { rows: JSON.parse(candidate.slice(startArr, endArr + 1)) };
      }
      throw new Error('לא ניתן לפענח JSON. ודא שהעתקת את כל התשובה מה-AI.');
    }
  }

  function parseCompanyReportJson(rawText){
    const obj = extractJsonBlock(rawText);
    const rawRows = Array.isArray(obj) ? obj : (Array.isArray(obj?.rows) ? obj.rows : (Array.isArray(obj?.days) ? obj.days : []));
    const rows = rawRows.map(r => {
      const date = normalizeIsoDate(r.date || r.day || '');
      const actInfo = classifyActivity(r.activity || r.note || '');
      const leaveType = String(r.leaveType || actInfo.leaveType || '').trim();
      const leavePct = (r.leavePct !== undefined && r.leavePct !== null && r.leavePct !== '')
        ? Number(r.leavePct)
        : actInfo.leavePct;
      const unexcused = Boolean(r.unexcused || actInfo.unexcused);
      return {
        date,
        start: normalizeClockTime(r.start || r.in || ''),
        end: normalizeClockTime(r.end || r.out || ''),
        start2: normalizeClockTime(r.start2 || ''),
        end2: normalizeClockTime(r.end2 || ''),
        total: parseHourNumber(r.total ?? r.totalHours ?? 0, true),
        regular: parseHourNumber(r.regular ?? r.regularHours ?? 0, true),
        ot100: parseHourNumber(r.ot100 ?? 0, true),
        ot125: parseHourNumber(r.ot125 ?? r.hours125 ?? 0, true),
        ot150: parseHourNumber(r.ot150 ?? r.hours150 ?? 0, true),
        sat225: parseHourNumber(r.sat225 ?? r.hours225 ?? r.saturday ?? 0, true),
        night25: parseHourNumber(r.night25 ?? r.night ?? r.nightHours ?? 0, true),
        otherHours: (r.otherHours && typeof r.otherHours === 'object') ? r.otherHours : {},
        activity: String(r.activity || '').trim(),
        isOptionalDay: Boolean(r.isOptionalDay || actInfo.isOptionalDay),
        unexcused,
        leaveType,
        leavePct,
        leaveLabel: actInfo.leaveLabel || (leaveType === 'sick' ? `מחלה${leavePct !== null ? ' ' + leavePct + '%' : ''}` : leaveType === 'vacation' ? 'חופשה' : leaveType)
      };
    }).filter(r => !!r.date);

    let month = String(obj?.month || '').trim();
    if(!/^\d{4}-\d{2}$/.test(month) && rows.length){
      const counts = {};
      rows.forEach(r => { const ym = r.date.slice(0, 7); counts[ym] = (counts[ym] || 0) + 1; });
      month = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    }

    return {
      source: 'ai-json',
      format: 'json',
      month,
      periodLabel: /^\d{4}-\d{2}$/.test(month) ? `${month.slice(5, 7)}/${month.slice(0, 4)}` : '',
      employeeName: String(obj?.employeeName || obj?.employee || '').trim(),
      agreement: String(obj?.agreement || '').trim(),
      generatedDate: String(obj?.generatedDate || '').trim(),
      generatedTime: String(obj?.generatedTime || '').trim(),
      isDecimal: true,
      reportTotals: obj?.reportTotals || null,
      counters: obj?.counters || {},
      rows
    };
  }

  /* ---------------- Comparison Engine ---------------- */

  function summarizeAppDay(dayShifts, calcShiftFn){
    if(!dayShifts || !dayShifts.length) return null;
    const agg = {
      shifts: dayShifts,
      ddLabels: [],
      start: '',
      end: '',
      start2: '',
      end2: '',
      isSplit: false,
      splitBonusHours: 0,
      total: 0,
      grossTotal: 0,
      regular: 0,
      ot125: 0,
      ot150: 0,
      sat225: 0,
      night25: 0,
      leaveType: '',
      leavePct: null,
      leaveLabel: '',
      dayType: '',
      notes: []
    };

    dayShifts.forEach((sh, idx) => {
      const c = calcShiftFn(sh);
      if(sh.ddNumber){
        agg.ddLabels.push(`${String(sh.ddType || 'DD').toUpperCase()}${sh.ddNumber}`);
      }
      if(sh.notes) agg.notes.push(String(sh.notes).trim());

      if(c.isLeave){
        agg.leaveType = sh.dayType || c.type || '';
        agg.leavePct = Number(c.leavePayPct ?? 0);
        agg.leaveLabel = agg.leaveType === 'sick'
          ? `מחלה ${agg.leavePct}%`
          : (agg.leaveType === 'vacation' ? 'חופשה' : agg.leaveType);
        agg.dayType = agg.leaveType;
      }else{
        if(idx === 0){
          if(c.isSplit){
            agg.isSplit = true;
            agg.start = normalizeClockTime(sh.splitStart1 || sh.start || '');
            agg.end = normalizeClockTime(sh.splitEnd1 || sh.end || '');
            agg.start2 = normalizeClockTime(sh.splitStart2 || '');
            agg.end2 = normalizeClockTime(sh.splitEnd2 || '');
          }else{
            agg.start = normalizeClockTime(sh.start || '');
            agg.end = normalizeClockTime(sh.end || '');
          }
          agg.dayType = c.type || '';
        }
        agg.splitBonusHours = round2(agg.splitBonusHours + (c.splitBonusMinutes || 0) / 60);
        agg.total = round2(agg.total + (c.workedMinutes || 0) / 60);
        agg.grossTotal = round2(agg.grossTotal + (c.grossMinutes || 0) / 60);
        if(c.type === 'saturday'){
          agg.sat225 = round2(agg.sat225 + (c.grossMinutes || 0) / 60);
        }else{
          agg.regular = round2(agg.regular + (c.regMin || 0) / 60);
          agg.ot125 = round2(agg.ot125 + (c.ot1Min || 0) / 60);
          agg.ot150 = round2(agg.ot150 + (c.ot2Min || 0) / 60);
        }
        agg.night25 = round2(agg.night25 + (c.nightMin || 0) / 60);
      }
    });

    return agg;
  }

  function mergeCompanyDayRows(rows){
    if(!rows || !rows.length) return null;
    const base = { ...rows[0], otherHours: { ...(rows[0].otherHours || {}) } };
    for(let i = 1; i < rows.length; i++){
      const r = rows[i];
      if(!base.start && r.start) base.start = r.start;
      if(!base.end && r.end) base.end = r.end;
      if(!base.start2 && r.start2) base.start2 = r.start2;
      if(!base.end2 && r.end2) base.end2 = r.end2;
      base.total = round2(base.total + Number(r.total || 0));
      base.regular = round2(base.regular + Number(r.regular || 0));
      base.ot100 = round2(base.ot100 + Number(r.ot100 || 0));
      base.ot125 = round2(base.ot125 + Number(r.ot125 || 0));
      base.ot150 = round2(base.ot150 + Number(r.ot150 || 0));
      base.sat225 = round2(base.sat225 + Number(r.sat225 || 0));
      base.night25 = round2(base.night25 + Number(r.night25 || 0));
      if(!base.leaveType && r.leaveType){
        base.leaveType = r.leaveType;
        base.leavePct = r.leavePct;
        base.leaveLabel = r.leaveLabel;
      }
      base.unexcused = base.unexcused && r.unexcused;
      if(r.activity && !base.activity.includes(r.activity)){
        base.activity = [base.activity, r.activity].filter(Boolean).join(' · ');
      }
    }
    return base;
  }

  function compareCompanyReportToApp(report, allAppShifts, calcShiftFn){
    const month = report.month;
    const appByDate = new Map();
    (allAppShifts || []).forEach(sh => {
      if(!sh?.date || !String(sh.date).startsWith(month + '-')) return;
      if(!appByDate.has(sh.date)) appByDate.set(sh.date, []);
      appByDate.get(sh.date).push(sh);
    });

    const compByDate = new Map();
    (report.rows || []).forEach(r => {
      if(!r?.date || !String(r.date).startsWith(month + '-')) return;
      if(!compByDate.has(r.date)) compByDate.set(r.date, []);
      compByDate.get(r.date).push(r);
    });

    // Determine lastReportedDate = max date with actual reported work or recognized leave (NOT 'העדרות ללא')
    let lastReportedDate = '';
    for(const [dt, rList] of compByDate.entries()){
      const merged = mergeCompanyDayRows(rList);
      if(isCompanyRowReported(merged)){
        if(!lastReportedDate || dt > lastReportedDate) lastReportedDate = dt;
      }
    }

    const allDates = [...new Set([...appByDate.keys(), ...compByDate.keys()])].sort();
    const items = [];

    const totals = {
      app: { total: 0, regular: 0, ot125: 0, ot150: 0, sat225: 0, night25: 0, workDays: 0, leaveDays: 0 },
      company: { total: 0, regular: 0, ot125: 0, ot150: 0, sat225: 0, night25: 0, workDays: 0, leaveDays: 0 },
      delta: { total: 0, regular: 0, ot125: 0, ot150: 0, sat225: 0, night25: 0 }
    };

    const counts = {
      totalCompared: 0,
      diffs: 0,
      companyShort: 0,
      companyOver: 0,
      missingCompany: 0,
      extraCompany: 0,
      match: 0,
      pending: 0
    };

    for(const date of allDates){
      const appDay = summarizeAppDay(appByDate.get(date), calcShiftFn);
      const compDay = mergeCompanyDayRows(compByDate.get(date));
      const compReported = isCompanyRowReported(compDay);

      // If neither app nor company reported work/leave on this day (e.g. unexcused day when user didn't work), skip
      if(!appDay && !compReported) continue;

      const metricDeltas = {};
      const metricDiffs = new Set();
      const reasons = [];
      let hasCompanyShort = false;
      let hasCompanyOver = false;
      let status = 'match';
      let startDiffMin = 0;
      let endDiffMin = 0;

      // Case A: App has shift, company has NO reported work/leave
      if(appDay && !compReported){
        const isTrailingPending = !!(lastReportedDate && date > lastReportedDate);
        if(isTrailingPending){
          status = 'pending';
          reasons.push(`טרם דווח בחברה (הדוח מעודכן עד ${fmtDateShort(lastReportedDate)})`);
        }else{
          status = 'missing_company';
          hasCompanyShort = true;
          metricDiffs.add('missing');
          if(appDay.leaveType){
            metricDiffs.add('leave');
            reasons.push(`חסר דיווח ${appDay.leaveLabel} בחברה${compDay?.unexcused ? ' (סומן העדרות ללא סיבה)' : ''}`);
          }else{
            reasons.push(`חסר דיווח משמרת בחברה${compDay?.unexcused ? ' (סומן העדרות ללא סיבה)' : ''}`);
          }
          METRIC_DEFS.forEach(m => {
            const av = Number(appDay[m.key] || 0);
            const delta = round2(0 - av);
            const state = av > HOUR_TOLERANCE ? 'short' : 'ok';
            if(state === 'short') metricDiffs.add(m.key);
            metricDeltas[m.key] = { app: av, company: 0, delta, state };
          });
        }
      }
      // Case B: Company reported work/leave, App has NO shift
      else if(!appDay && compReported){
        status = 'extra_company';
        hasCompanyOver = true;
        metricDiffs.add('extra');
        if(compDay.leaveType && !(compDay.total > 0)){
          metricDiffs.add('leave');
          reasons.push(`קיים דיווח ${compDay.leaveLabel || 'היעדרות'} בחברה ללא רישום באפליקציה`);
        }else{
          reasons.push(`קיים דיווח בחברה (${fmtDec(compDay.total)} שע׳) ללא רישום באפליקציה`);
        }
        METRIC_DEFS.forEach(m => {
          const cv = Number(compDay[m.key] || 0);
          const delta = round2(cv);
          const state = cv > HOUR_TOLERANCE ? 'over' : 'ok';
          if(state === 'over') metricDiffs.add(m.key);
          metricDeltas[m.key] = { app: 0, company: cv, delta, state };
        });
      }
      // Case C: Both App and Company have reported data on this date
      else if(appDay && compReported){
        // 1. Leave comparison
        if(appDay.leaveType || compDay.leaveType){
          if(appDay.leaveType !== compDay.leaveType){
            metricDiffs.add('leave');
            reasons.push(`סוג יום שונה: אצלך ${appDay.leaveLabel || 'עבודה'} · בחברה ${compDay.leaveLabel || 'עבודה'}`);
            if(appDay.total > compDay.total + HOUR_TOLERANCE) hasCompanyShort = true;
            if(compDay.total > appDay.total + HOUR_TOLERANCE) hasCompanyOver = true;
            if(appDay.leaveType && !compDay.leaveType) hasCompanyOver = true;
            if(!appDay.leaveType && compDay.leaveType) hasCompanyShort = true;
          }else if(appDay.leavePct !== null && compDay.leavePct !== null && Math.abs(appDay.leavePct - compDay.leavePct) > 0){
            metricDiffs.add('leave');
            reasons.push(`אחוז ${appDay.leaveType === 'sick' ? 'מחלה' : 'חופשה'} שונה: אצלך ${appDay.leavePct}% · בחברה ${compDay.leavePct}%`);
            if(compDay.leavePct < appDay.leavePct) hasCompanyShort = true;
            else hasCompanyOver = true;
          }
        }

        // 2. Clock start/end comparison (when both are work shifts with times)
        if(appDay.start && compDay.start){
          const aS = clockToMinutes(appDay.start);
          const cS = clockToMinutes(compDay.start);
          if(aS !== null && cS !== null){
            startDiffMin = cS - aS;
            if(Math.abs(startDiffMin) >= TIME_TOLERANCE_MIN){
              metricDiffs.add('times');
              reasons.push(`שעת כניסה שונה: אצלך ${displayClock(appDay.start)} · בחברה ${displayClock(compDay.start)} (${startDiffMin > 0 ? '+' : ''}${startDiffMin} דק׳)`);
            }
          }
        }
        if(appDay.end && compDay.end){
          const aS = clockToMinutes(appDay.start);
          const cS = clockToMinutes(compDay.start);
          const aE = clockToMinutes(appDay.end, aS);
          const cE = clockToMinutes(compDay.end, cS);
          if(aE !== null && cE !== null){
            endDiffMin = cE - aE;
            if(Math.abs(endDiffMin) >= TIME_TOLERANCE_MIN){
              metricDiffs.add('times');
              reasons.push(`שעת יציאה שונה: אצלך ${displayClock(appDay.end)} · בחברה ${displayClock(compDay.end)} (${endDiffMin > 0 ? '+' : ''}${endDiffMin} דק׳)`);
            }
          }
        }

        // 3. Hour buckets comparison
        METRIC_DEFS.forEach(m => {
          const av = Number(appDay[m.key] || 0);
          const cv = Number(compDay[m.key] || 0);
          const delta = round2(cv - av);
          let state = 'ok';
          if(delta < -HOUR_TOLERANCE){
            state = 'short';
            hasCompanyShort = true;
            metricDiffs.add(m.key);
            reasons.push(`חוסר בחברה ב${m.label}: ${fmtDec(cv)} לעומת ${fmtDec(av)} (${fmtDelta(delta)} שע׳)`);
          }else if(delta > HOUR_TOLERANCE){
            state = 'over';
            hasCompanyOver = true;
            metricDiffs.add(m.key);
            const satNightNote = (m.key === 'night25' && compDay.sat225 > 0 && av === 0)
              ? ' (החברה נתנה גם ת.לילה בשבת)'
              : '';
            reasons.push(`עודף בחברה ב${m.label}: ${fmtDec(cv)} לעומת ${fmtDec(av)} (${fmtDelta(delta)} שע׳)${satNightNote}`);
          }
          metricDeltas[m.key] = { app: av, company: cv, delta, state };
        });

        // Determine primary status
        if(hasCompanyShort){
          status = 'company_short';
        }else if(hasCompanyOver){
          status = 'company_over';
        }else if(metricDiffs.has('times') || metricDiffs.has('leave')){
          status = 'time_diff';
        }else{
          status = 'match';
        }
      }

      // Accumulate monthly totals (EXCLUDING trailing pending days!)
      if(status !== 'pending'){
        counts.totalCompared++;
        if(status === 'match') counts.match++;
        else counts.diffs++;
        if(status === 'missing_company') counts.missingCompany++;
        if(status === 'extra_company') counts.extraCompany++;
        if(hasCompanyShort) counts.companyShort++;
        if(hasCompanyOver) counts.companyOver++;

        if(appDay){
          if(appDay.leaveType) totals.app.leaveDays++;
          else totals.app.workDays++;
          METRIC_DEFS.forEach(m => { totals.app[m.key] = round2(totals.app[m.key] + Number(appDay[m.key] || 0)); });
        }
        if(compReported && compDay){
          if(compDay.leaveType && !(compDay.total > 0)) totals.company.leaveDays++;
          else totals.company.workDays++;
          METRIC_DEFS.forEach(m => { totals.company[m.key] = round2(totals.company[m.key] + Number(compDay[m.key] || 0)); });
        }
      }else{
        counts.pending++;
        // Populate metricDeltas for display on pending rows too
        METRIC_DEFS.forEach(m => {
          const av = Number(appDay?.[m.key] || 0);
          metricDeltas[m.key] = { app: av, company: 0, delta: 0, state: 'pending' };
        });
      }

      items.push({
        date,
        dayHe: dayNameHe(date),
        status,
        hasCompanyShort,
        hasCompanyOver,
        app: appDay,
        company: compDay,
        compReported,
        metricDeltas,
        metricDiffs: [...metricDiffs],
        startDiffMin,
        endDiffMin,
        reasons
      });
    }

    METRIC_DEFS.forEach(m => {
      totals.delta[m.key] = round2(totals.company[m.key] - totals.app[m.key]);
    });

    return {
      month,
      lastReportedDate,
      items,
      totals,
      counts
    };
  }

  /* ---------------- Filtering Logic ---------------- */

  function getFilteredItems(comparison){
    if(!comparison || !Array.isArray(comparison.items)) return [];

    return comparison.items.filter(item => {
      // Special metric option: trailing unreported days
      if(activeMetricFilter === 'pending'){
        return item.status === 'pending';
      }

      // Status tab filter (never mix pending trailing days unless explicitly chosen in metric select)
      if(item.status === 'pending') return false;
      if(activeStatusTab === 'diffs' && item.status === 'match') return false;
      if(activeStatusTab === 'company_short' && !item.hasCompanyShort) return false;
      if(activeStatusTab === 'match' && item.status !== 'match') return false;

      // Metric dropdown filter
      if(activeMetricFilter === 'missing'){
        if(item.status !== 'missing_company') return false;
      }else if(activeMetricFilter === 'extra'){
        if(item.status !== 'extra_company') return false;
      }else if(activeMetricFilter !== 'all'){
        if(!item.metricDiffs.includes(activeMetricFilter)) return false;
        if(activeDirectionFilter !== 'any'){
          if(activeMetricFilter === 'times' || activeMetricFilter === 'leave'){
            if(activeDirectionFilter === 'short' && !item.hasCompanyShort) return false;
            if(activeDirectionFilter === 'over' && !item.hasCompanyOver) return false;
          }else{
            const md = item.metricDeltas[activeMetricFilter];
            if(!md) return false;
            if(activeDirectionFilter === 'short' && md.state !== 'short') return false;
            if(activeDirectionFilter === 'over' && md.state !== 'over') return false;
          }
        }
        return true;
      }

      // Direction dropdown filter when metric is 'all' / 'missing' / 'extra'
      if(activeDirectionFilter === 'short' && !item.hasCompanyShort) return false;
      if(activeDirectionFilter === 'over' && !item.hasCompanyOver) return false;

      return true;
    });
  }

  /* ---------------- Status Badge Helpers ---------------- */

  function statusBadgeInfo(item){
    switch(item.status){
      case 'missing_company': return { label: 'חסר דיווח', cls: 'danger' };
      case 'extra_company':   return { label: 'דווח רק בחברה', cls: 'info' };
      case 'company_short':   return { label: 'חוסר בחברה', cls: 'danger' };
      case 'company_over':    return { label: 'עודף בחברה', cls: 'info' };
      case 'time_diff':       return { label: 'שינוי שעות', cls: 'warn' };
      case 'pending':         return { label: 'טרם דווח', cls: 'muted' };
      case 'match':           return { label: 'תקין', cls: 'ok' };
      default:                return { label: item.status, cls: 'muted' };
    }
  }

  function activeFilterDescription(){
    const tabMap = {
      diffs: 'פערים בלבד',
      company_short: 'חוסר בחברה',
      match: 'תקינים בלבד',
      all: 'כל ימי הדיווח'
    };
    const metricMap = {
      all: '',
      missing: 'חסר דיווח (יום שלם)',
      extra: 'דיווח חברה בלי רישום שלי',
      times: 'שעות כניסה/יציאה',
      total: 'סה"כ שעות',
      regular: 'רגילות 100%',
      ot125: 'ש"נ 125%',
      ot150: 'ש"נ 150%',
      sat225: 'שבת 225%',
      night25: 'לילה 25%',
      leave: 'מחלה/חופשה',
      pending: 'טרם דווח (סוף חודש)'
    };
    const parts = [activeMetricFilter === 'pending' ? 'טרם דווח (סוף חודש)' : (tabMap[activeStatusTab] || 'הכול')];
    if(activeMetricFilter !== 'all' && activeMetricFilter !== 'pending'){
      parts.push(metricMap[activeMetricFilter] || activeMetricFilter);
    }
    if(activeDirectionFilter === 'short') parts.push('חוסר בחברה בלבד');
    if(activeDirectionFilter === 'over') parts.push('עודף בחברה בלבד');
    return parts.join(' · ');
  }

  /* ---------------- HR PDF Export ---------------- */

  function buildHrComparisonReportHtml(itemsToExport, modeLabel){
    const rep = currentReport || {};
    const comp = currentComparison || {};
    const empName = rep.employeeName || (typeof getSettings === 'function' ? getSettings()?.rosterDriverName : '') || '';
    const todayStr = new Date().toLocaleDateString('he-IL');

    // Compute totals specifically for the exported rows
    const subApp = { total: 0, regular: 0, ot125: 0, ot150: 0, sat225: 0, night25: 0 };
    const subComp = { total: 0, regular: 0, ot125: 0, ot150: 0, sat225: 0, night25: 0 };
    itemsToExport.forEach(it => {
      METRIC_DEFS.forEach(m => {
        subApp[m.key] = round2(subApp[m.key] + Number(it.app?.[m.key] || 0));
        subComp[m.key] = round2(subComp[m.key] + Number((it.compReported ? it.company?.[m.key] : 0) || 0));
      });
    });

    const summaryBoxes = METRIC_DEFS.map(m => {
      const av = subApp[m.key], cv = subComp[m.key], d = round2(cv - av);
      const cls = d < -HOUR_TOLERANCE ? 'short' : (d > HOUR_TOLERANCE ? 'over' : 'ok');
      return `<div class="sum-box ${cls}">
        <div class="sum-lbl">${esc(m.label)}</div>
        <div class="sum-vals">רישום: <b>${fmtDec(av)}</b> · חברה: <b>${fmtDec(cv)}</b></div>
        <div class="sum-delta">פער: <strong>${fmtDelta(d)} שע׳</strong></div>
      </div>`;
    }).join('');

    const rowsHtml = itemsToExport.map(it => {
      const badge = statusBadgeInfo(it);
      const ddTxt = (it.app?.ddLabels || []).join(', ');
      const appTime = it.app?.leaveType
        ? esc(it.app.leaveLabel)
        : (it.app?.start || it.app?.end ? `${esc(displayClock(it.app.start))}–${esc(displayClock(it.app.end))}${it.app.start2 ? `<br><small>${esc(displayClock(it.app.start2))}–${esc(displayClock(it.app.end2))}</small>` : ''}` : '—');
      const compTime = (it.compReported && it.company?.leaveType && !(it.company?.total > 0))
        ? esc(it.company.leaveLabel)
        : (it.compReported && (it.company?.start || it.company?.end)
          ? `${esc(displayClock(it.company.start))}–${esc(displayClock(it.company.end))}${it.company.start2 ? `<br><small>${esc(displayClock(it.company.start2))}–${esc(displayClock(it.company.end2))}</small>` : ''}`
          : (it.company?.unexcused ? '<span class="neg">העדרות ללא סיבה</span>' : '—'));

      const cell = (key) => {
        const md = it.metricDeltas[key] || { app: 0, company: 0, delta: 0, state: 'ok' };
        if(md.app === 0 && md.company === 0) return '<td class="num muted">—</td>';
        const dCls = md.state === 'short' ? 'neg' : (md.state === 'over' ? 'pos' : '');
        const deltaHtml = Math.abs(md.delta) > HOUR_TOLERANCE
          ? `<div class="delta ${dCls}">${fmtDelta(md.delta)}</div>`
          : '';
        return `<td class="num">
          <div><small>ר:</small> ${fmtDec(md.app)}</div>
          <div><small>ח:</small> ${fmtDec(md.company)}</div>
          ${deltaHtml}
        </td>`;
      };

      const reasonsHtml = it.reasons.length
        ? it.reasons.map(r => `<div>• ${esc(r)}</div>`).join('')
        : '<div class="muted">תקין ותואם</div>';

      return `<tr>
        <td><b>${esc(fmtDateShort(it.date))}</b><div class="sub">${esc(it.dayHe)}${ddTxt ? ' · ' + esc(ddTxt) : ''}</div></td>
        <td><span class="badge ${badge.cls}">${esc(badge.label)}</span></td>
        <td class="times">${appTime}</td>
        <td class="times">${compTime}</td>
        ${cell('total')}
        ${cell('regular')}
        ${cell('ot125')}
        ${cell('ot150')}
        ${cell('sat225')}
        ${cell('night25')}
        <td class="reasons">${reasonsHtml}</td>
      </tr>`;
    }).join('');

    return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<title>דוח השוואת שעות נוכחות — ${esc(monthLabelHe(comp.month || rep.month || ''))}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 16px; font-size: 11.5px; line-height: 1.45; }
  .print-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 14px; margin-bottom: 14px; }
  .print-bar button { background: #2563eb; color: #fff; border: 0; border-radius: 8px; padding: 8px 16px; font-weight: 700; cursor: pointer; font-size: 13px; }
  .print-bar button.sec { background: #e2e8f0; color: #0f172a; }
  @media print { .print-bar { display: none !important; } body { padding: 0; } }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; }
  .header h1 { margin: 0 0 4px; font-size: 18px; color: #0f172a; }
  .meta { font-size: 11.5px; color: #334155; }
  .meta span { display: inline-block; margin-left: 14px; }
  .sum-grid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-bottom: 14px; }
  .sum-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 9px; background: #f8fafc; }
  .sum-box.short { border-color: #fca5a5; background: #fef2f2; }
  .sum-box.over { border-color: #93c5fd; background: #eff6ff; }
  .sum-lbl { font-weight: 700; font-size: 11px; color: #334155; margin-bottom: 3px; }
  .sum-vals { font-size: 10.5px; color: #475569; }
  .sum-delta { margin-top: 3px; font-size: 11.5px; }
  .sum-box.short .sum-delta strong { color: #b91c1c; }
  .sum-box.over .sum-delta strong { color: #1d4ed8; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 6px; vertical-align: top; text-align: right; }
  th { background: #0f172a; color: #fff; font-weight: 700; font-size: 11px; white-space: nowrap; }
  tr:nth-child(even) td { background: #f8fafc; }
  .sub { font-size: 10px; color: #64748b; }
  .num { text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .times { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .reasons { font-size: 10.5px; min-width: 185px; }
  .delta { font-weight: 700; font-size: 10.5px; margin-top: 2px; }
  .neg { color: #b91c1c; font-weight: 700; }
  .pos { color: #1d4ed8; font-weight: 700; }
  .muted { color: #64748b; }
  .badge { display: inline-block; padding: 2px 6px; border-radius: 999px; font-size: 10px; font-weight: 700; white-space: nowrap; }
  .badge.danger { background: #fee2e2; color: #b91c1c; }
  .badge.info { background: #dbeafe; color: #1d4ed8; }
  .badge.warn { background: #fef3c7; color: #92400e; }
  .badge.ok { background: #dcfce7; color: #166534; }
  .badge.muted { background: #e2e8f0; color: #475569; }
  .footer-sign { display: flex; justify-content: space-between; margin-top: 18px; padding-top: 10px; border-top: 1px dashed #94a3b8; font-size: 11px; color: #334155; }
</style>
</head>
<body>
  <div class="print-bar">
    <div><strong>דוח מוכן לשמירה כ-PDF / הדפסה למשאבי אנוש</strong> (${itemsToExport.length} משמרות)</div>
    <div style="display:flex;gap:8px">
      <button type="button" onclick="window.print()">🖨️ הדפס / שמור PDF</button>
      <button type="button" class="sec" onclick="window.close()">סגור</button>
    </div>
  </div>
  <div class="header">
    <div>
      <h1>דוח השוואת נוכחות — בקשה לבדיקה ועדכון</h1>
      <div class="meta">
        ${empName ? `<span><strong>עובד:</strong> ${esc(empName)}</span>` : ''}
        <span><strong>תקופה:</strong> ${esc(monthLabelHe(comp.month || rep.month || ''))}</span>
        ${rep.generatedDate ? `<span><strong>דוח חברה מתאריך:</strong> ${esc(rep.generatedDate)}</span>` : ''}
        ${comp.lastReportedDate ? `<span><strong>דיווח חברה מעודכן עד:</strong> ${esc(fmtDateShort(comp.lastReportedDate))}</span>` : ''}
      </div>
      <div class="meta" style="margin-top:3px">
        <span><strong>טווח הדוח:</strong> ${esc(modeLabel)} (${itemsToExport.length} ימים)</span>
        <span><strong>סינון:</strong> ${esc(activeFilterDescription())}</span>
      </div>
    </div>
    <div class="meta" style="text-align:left">
      <div><strong>תאריך הפקה:</strong> ${esc(todayStr)}</div>
      <div>הופק ממחברת נהג</div>
    </div>
  </div>

  <div class="sum-grid">${summaryBoxes}</div>

  <table>
    <thead>
      <tr>
        <th>תאריך</th>
        <th>סטטוס</th>
        <th>רישום שלי</th>
        <th>דיווח חברה</th>
        <th>סה"כ</th>
        <th>רגילות</th>
        <th>125%</th>
        <th>150%</th>
        <th>שבת 225%</th>
        <th>לילה 25%</th>
        <th>פירוט פערים והערות</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="footer-sign">
    <div>מקרא: <b>ר:</b> רישום אישי · <b>ח:</b> דיווח חברה · פער שלילי (<span class="neg">-</span>) = חוסר בדיווח החברה · פער חיובי (<span class="pos">+</span>) = עודף בדיווח החברה</div>
    <div>חתימת עובד: ____________________ &nbsp;&nbsp; טיפול משאבי אנוש: ____________________</div>
  </div>
  <script>window.onload=()=>{ setTimeout(()=>window.print(), 280); };</script>
</body>
</html>`;
  }

  function exportCompanyComparePdf(){
    if(!currentComparison) return;
    const filtered = getFilteredItems(currentComparison);
    let targetItems = filtered;
    let modeLabel = 'כל המשמרות המסוננות';
    if(selectedDates.size > 0){
      const picked = filtered.filter(it => selectedDates.has(it.date));
      if(picked.length > 0){
        targetItems = picked;
        modeLabel = 'משמרות שנבחרו ידנית';
      }
    }
    if(!targetItems.length){
      alert('אין משמרות לייצוא לפי הסינון הנוכחי.');
      return;
    }
    if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tap');
    const html = buildHrComparisonReportHtml(targetItems, modeLabel);
    const jobTitle = `השוואת-נוכחות-${currentComparison.month || 'דוח'}`;
    if(typeof window.openPdfReportPreview === 'function'){
      window.openPdfReportPreview(html, jobTitle);
      return;
    }
    if(window.SalaryNativeBridge?.printHtml && window.SalaryNativeBridge.printHtml(html, jobTitle)){
      return;
    }
    const win = window.open('', '_blank');
    if(!win){
      // Fallback: download standalone printable HTML file
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `attendance-compare-${currentComparison.month || 'report'}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  /* ---------------- UI Rendering & Events ---------------- */

  function el(id){ return document.getElementById(id); }

  function saveReportToSession(report){
    try{
      if(report) sessionStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(report));
      else sessionStorage.removeItem(STORAGE_SESSION_KEY);
    }catch(_){}
  }

  function loadReportFromSession(){
    try{
      const raw = sessionStorage.getItem(STORAGE_SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    }catch(_){ return null; }
  }

  function switchSourceTab(tab){
    activeSourceTab = tab === 'ai' ? 'ai' : 'pdf';
    el('ccTabPdf')?.classList.toggle('active', activeSourceTab === 'pdf');
    el('ccTabAi')?.classList.toggle('active', activeSourceTab === 'ai');
    el('ccPanePdf')?.classList.toggle('hidden', activeSourceTab !== 'pdf');
    el('ccPaneAi')?.classList.toggle('hidden', activeSourceTab !== 'ai');
    if(activeSourceTab === 'ai'){
      const month = (typeof window.getActiveAppMonth === 'function' ? window.getActiveAppMonth() : '') || '';
      const pre = el('ccAiPromptPreview');
      if(pre) pre.textContent = buildCompanyReportAiPrompt(month);
    }
  }

  function applyLoadedReport(report, { autoSyncMonth = true } = {}){
    const val = validateCompanyReport(report);
    currentValidation = val;

    const uploadCard = el('ccUploadCard');
    const errBanner = el('ccErrorBanner');
    const validBanner = el('ccValidationBanner');
    const resultsWrap = el('ccResultsSection');

    if(!val.valid){
      currentReport = null;
      currentComparison = null;
      selectedDates.clear();
      saveReportToSession(null);
      uploadCard?.classList.remove('hidden');
      resultsWrap?.classList.add('hidden');
      if(errBanner){
        errBanner.className = 'cc-valid-banner error';
        errBanner.innerHTML = `
          <div class="cc-valid-head">❌ לא ניתן לפענח את הקובץ</div>
          <ul class="cc-valid-list">${val.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>
          <div style="margin-top:8px">
            <button type="button" class="secondary" id="ccFallbackToAiBtn">🤖 עבור לייבוא דרך AI / JSON</button>
          </div>`;
        el('ccFallbackToAiBtn')?.addEventListener('click', () => switchSourceTab('ai'));
      }
      return false;
    }

    errBanner?.classList.add('hidden');
    report.month = val.stats.month;
    currentReport = report;
    saveReportToSession(report);

    if(autoSyncMonth && report.month && typeof window.setActiveAppMonth === 'function'){
      const curM = typeof window.getActiveAppMonth === 'function' ? window.getActiveAppMonth() : '';
      if(curM !== report.month){
        window.setActiveAppMonth(report.month);
      }
    }

    const appShifts = typeof window.getAllShifts === 'function'
      ? window.getAllShifts()
      : (typeof shifts !== 'undefined' ? shifts : []);
    const calcFn = typeof calcShift === 'function' ? calcShift : window.calcShift;
    currentComparison = compareCompanyReportToApp(report, appShifts, calcFn);

    activeStatusTab = currentComparison.counts.diffs > 0 ? 'diffs' : 'all';
    activeMetricFilter = 'all';
    activeDirectionFilter = 'any';
    selectedDates.clear();
    if(el('ccMetricSelect')) el('ccMetricSelect').value = 'all';
    if(el('ccDirSelect')) el('ccDirSelect').value = 'any';

    // Render sleek 1-block GREEN validation banner with "החלף קובץ" button
    if(validBanner){
      const st = val.stats;
      const subParts = [
        monthLabelHe(st.month),
        report.employeeName || '',
        st.lastReportedDate ? `מעודכן עד ${fmtDateShort(st.lastReportedDate)}` : '',
        val.totalsVerified ? 'סיכומים אומתו ✓' : ''
      ].filter(Boolean);

      const warnHtml = val.warnings.length
        ? `<div class="cc-valid-warns">${val.warnings.map(w => `<div>⚠️ ${esc(w)}</div>`).join('')}</div>`
        : '';

      validBanner.className = 'cc-valid-banner ok';
      validBanner.innerHTML = `
        <div class="cc-valid-row">
          <div class="cc-valid-info">
            <div class="cc-valid-head">✅ הקובץ תקין</div>
            <div class="cc-valid-meta">${esc(subParts.join(' · '))}</div>
          </div>
          <button type="button" class="cc-change-file-btn" id="ccResetReportBtn">החלף קובץ</button>
        </div>
        ${warnHtml}`;
      el('ccResetReportBtn')?.addEventListener('click', resetLoadedReport);
    }

    uploadCard?.classList.add('hidden');
    resultsWrap?.classList.remove('hidden');
    renderComparisonUi();
    if(typeof window.hapticFeedback === 'function') window.hapticFeedback('success');
    return true;
  }

  function resetLoadedReport(){
    currentReport = null;
    currentValidation = null;
    currentComparison = null;
    selectedDates.clear();
    saveReportToSession(null);
    el('ccResultsSection')?.classList.add('hidden');
    el('ccUploadCard')?.classList.remove('hidden');
    el('ccErrorBanner')?.classList.add('hidden');
    el('ccFloatingBar')?.classList.add('hidden');
  }

  function updateSelectionUi(filteredList){
    const filtered = filteredList || getFilteredItems(currentComparison);
    const fSet = new Set(filtered.map(x => x.date));
    const visibleSelectedCount = [...selectedDates].filter(d => fSet.has(d)).length;

    const listCountEl = el('ccListCount');
    if(listCountEl){
      listCountEl.textContent = `מוצגות ${filtered.length} משמרות`;
    }
    const expBtn = el('ccExportPdfBtn');
    if(expBtn){
      expBtn.disabled = filtered.length === 0;
      expBtn.textContent = visibleSelectedCount > 0 ? `📄 PDF (${visibleSelectedCount})` : `📄 ייצוא PDF`;
    }
    const selAllBtn = el('ccSelectAllFilteredBtn');
    if(selAllBtn){
      const allSel = filtered.length > 0 && visibleSelectedCount === filtered.length;
      selAllBtn.textContent = allSel ? '☐ בטל סימון' : '☑ סמן הכול';
      selAllBtn.disabled = filtered.length === 0;
    }

    const floatBar = el('ccFloatingBar');
    if(floatBar){
      floatBar.classList.toggle('hidden', visibleSelectedCount === 0);
      if(el('ccSelectedCount')) el('ccSelectedCount').textContent = String(visibleSelectedCount);
      if(el('ccExportSelectedBtn')){
        el('ccExportSelectedBtn').textContent = `📄 ייצא ${visibleSelectedCount} ל־PDF`;
      }
    }
  }

  function renderDayCard(it){
    const badge = statusBadgeInfo(it);
    const checked = selectedDates.has(it.date);
    const ddLabel = (it.app?.ddLabels || []).join(', ');
    const shortDate = fmtDateShort(it.date).slice(0, 5); // DD/MM

    // Format compact start-end strings (wrapped in LTR bdi for clock ranges)
    const fmtRangeHtml = (s, e, s2, e2) => {
      const p1 = `<bdi dir="ltr">${esc(displayClock(s))}–${esc(displayClock(e))}</bdi>`;
      return s2 ? `${p1} / <bdi dir="ltr">${esc(displayClock(s2))}–${esc(displayClock(e2))}</bdi>` : p1;
    };
    const appTimeHtml = it.app
      ? (it.app.leaveType
          ? esc(it.app.leaveLabel)
          : fmtRangeHtml(it.app.start, it.app.end, it.app.start2, it.app.end2))
      : '—';
    const compTimeHtml = (it.compReported && it.company)
      ? (it.company.leaveType && !(it.company.total > 0)
          ? esc(it.company.leaveLabel)
          : fmtRangeHtml(it.company.start, it.company.end, it.company.start2, it.company.end2))
      : (it.status === 'pending' ? 'טרם הוזן' : (it.company?.unexcused ? 'העדרות ללא סיבה' : 'חסר דיווח'));

    let bodyHtml = '';

    if(it.status === 'pending'){
      bodyHtml = `<div class="cc-card-line muted">
        <span>שלי: <strong>${appTimeHtml}</strong>${it.app?.total ? ` (${fmtDec(it.app.total)} שע׳)` : ''}</span>
        <span>טרם דווח בחברה</span>
      </div>`;
    }else if(it.status === 'match'){
      const hrs = it.app?.total || it.company?.total || 0;
      bodyHtml = `<div class="cc-card-line ok">
        <span>${appTimeHtml}</span>
        <span>${hrs > 0 ? `${fmtDec(hrs)} שע׳` : ''} ✓ תואם</span>
      </div>`;
    }else if(it.status === 'missing_company'){
      bodyHtml = `<div class="cc-card-callout danger">
        <div><strong>שלי:</strong> ${appTimeHtml}${it.app?.total ? ` (${fmtDec(it.app.total)} שע׳)` : ''}</div>
        <div><strong>חברה:</strong> ${compTimeHtml}</div>
      </div>`;
    }else if(it.status === 'extra_company'){
      bodyHtml = `<div class="cc-card-callout info">
        <div><strong>חברה:</strong> ${compTimeHtml}${it.company?.total ? ` (${fmtDec(it.company.total)} שע׳)` : ''}</div>
        <div><strong>שלי:</strong> אין משמרת רשומה באפליקציה</div>
      </div>`;
    }else{
      // Both exist with at least one diff — show clean 1-line times + compact table of ONLY differing rows!
      const timeDiffCls = it.metricDiffs.includes('times') ? ' diff' : '';
      const timesRow = `<div class="cc-card-times${timeDiffCls}">
        <div><span class="cc-tl">שלי</span> <strong>${appTimeHtml}</strong></div>
        <div><span class="cc-tl">חברה</span> <strong>${compTimeHtml}</strong></div>
      </div>`;

      const diffRows = [];
      const okRows = [];

      if(it.metricDiffs.includes('leave')){
        diffRows.push(`<tr>
          <td>סוג יום</td>
          <td>${esc(it.app?.leaveLabel || 'עבודה')}</td>
          <td>${esc(it.company?.leaveLabel || 'עבודה')}</td>
          <td class="cc-td-delta warn">שונה</td>
        </tr>`);
      }

      METRIC_DEFS.forEach(m => {
        const md = it.metricDeltas[m.key];
        if(!md || (md.app === 0 && md.company === 0)) return;
        const rowHtml = `<tr>
          <td>${esc(m.short)}</td>
          <td>${fmtDec(md.app)}</td>
          <td>${fmtDec(md.company)}</td>
          <td class="cc-td-delta ${md.state}">${md.state === 'ok' ? '✓' : fmtDelta(md.delta)}</td>
        </tr>`;
        if(md.state === 'short' || md.state === 'over') diffRows.push(rowHtml);
        else okRows.push(rowHtml);
      });

      const diffTable = diffRows.length
        ? `<table class="cc-mini-table">
            <thead><tr><th>רכיב</th><th>שלי</th><th>חברה</th><th>פער</th></tr></thead>
            <tbody>${diffRows.join('')}</tbody>
          </table>`
        : '';

      const moreDetails = okRows.length
        ? `<details class="cc-more-hours">
            <summary>שעות תואמות נוספות (${okRows.length})</summary>
            <table class="cc-mini-table compact">
              <tbody>${okRows.join('')}</tbody>
            </table>
          </details>`
        : '';

      bodyHtml = timesRow + diffTable + moreDetails;
    }

    return `<article class="cc-row-card status-${it.status} ${checked ? 'selected' : ''}" data-cc-card-date="${esc(it.date)}">
      <div class="cc-row-head">
        <label class="cc-check-wrap">
          <input type="checkbox" class="cc-row-check" data-cc-check="${esc(it.date)}" ${checked ? 'checked' : ''}>
          <span class="cc-date-title">${esc(shortDate)}</span>
          <span class="cc-day-sub">יום ${esc(it.dayHe)}</span>
          ${ddLabel ? `<span class="cc-dd-tag">${esc(ddLabel)}</span>` : ''}
        </label>
        <span class="cc-badge ${badge.cls}">${esc(badge.label)}</span>
      </div>
      ${bodyHtml}
    </article>`;
  }

  function renderComparisonUi(){
    if(!currentComparison) return;
    const comp = currentComparison;
    const t = comp.totals;
    const c = comp.counts;

    // 1. Clean 3-number KPI strip (clickable quick filters)
    const kpiEl = el('ccKpiStrip');
    if(kpiEl){
      kpiEl.innerHTML = `
        <button type="button" class="cc-kpi ${c.diffs ? 'danger' : 'ok'}" data-kpi-tab="diffs">
          <strong>${c.diffs}</strong>
          <span>ימים עם פער</span>
        </button>
        <button type="button" class="cc-kpi ${c.companyShort ? 'warn' : 'ok'}" data-kpi-tab="company_short">
          <strong>${c.companyShort}</strong>
          <span>חוסר בחברה</span>
        </button>
        <button type="button" class="cc-kpi ok" data-kpi-tab="match">
          <strong>${c.match}</strong>
          <span>תקינים</span>
        </button>`;
      kpiEl.querySelectorAll('[data-kpi-tab]').forEach(b => {
        b.addEventListener('click', () => {
          activeStatusTab = b.dataset.kpiTab;
          if(activeMetricFilter === 'pending') activeMetricFilter = 'all';
          if(el('ccMetricSelect')) el('ccMetricSelect').value = activeMetricFilter;
          renderComparisonUi();
        });
      });
    }

    // Subtle pending note if trailing days exist
    const pendingEl = el('ccPendingNote');
    if(pendingEl){
      if(c.pending > 0){
        pendingEl.classList.remove('hidden');
        pendingEl.innerHTML = `ℹ️ ${c.pending} ימי סוף חודש (אחרי ${esc(fmtDateShort(comp.lastReportedDate))}) טרם דווחו בחברה — לא נספרים כחוסר.`;
      }else{
        pendingEl.classList.add('hidden');
      }
    }

    // 2. Clean 4-column monthly totals table inside collapsible accordion
    const summaryEl = el('ccTotalsSummary');
    if(summaryEl){
      const rows = METRIC_DEFS.map(m => {
        const av = t.app[m.key], cv = t.company[m.key], d = t.delta[m.key];
        const cls = d < -HOUR_TOLERANCE ? 'short' : (d > HOUR_TOLERANCE ? 'over' : 'ok');
        return `<tr>
          <td><strong>${esc(m.label)}</strong></td>
          <td>${fmtDec(av)}</td>
          <td>${fmtDec(cv)}</td>
          <td class="cc-td-delta ${cls}">${Math.abs(d) <= HOUR_TOLERANCE ? '✓' : fmtDelta(d)}</td>
        </tr>`;
      }).join('');
      summaryEl.innerHTML = `
        <table class="cc-mini-table monthly">
          <thead><tr><th>סוג שעות</th><th>שלי</th><th>חברה</th><th>פער</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>`;
    }

    // 3. Clean 4-tab segmented bar
    const tabsEl = el('ccStatusTabs');
    if(tabsEl){
      const tabs = [
        { key: 'diffs',         label: 'פערים',  count: c.diffs },
        { key: 'company_short', label: 'חוסר',   count: c.companyShort },
        { key: 'match',         label: 'תקין',   count: c.match },
        { key: 'all',           label: 'הכול',   count: c.totalCompared }
      ];
      tabsEl.innerHTML = tabs.map(tb => `
        <button type="button" class="cc-seg-btn ${activeStatusTab === tb.key && activeMetricFilter !== 'pending' ? 'active' : ''}" data-cc-tab="${tb.key}">
          ${esc(tb.label)} <span>(${tb.count})</span>
        </button>`).join('');
      tabsEl.querySelectorAll('[data-cc-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
          activeStatusTab = btn.dataset.ccTab;
          if(activeMetricFilter === 'pending'){
            activeMetricFilter = 'all';
            if(el('ccMetricSelect')) el('ccMetricSelect').value = 'all';
          }
          if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
          renderComparisonUi();
        });
      });
    }

    if(el('ccMetricSelect')) el('ccMetricSelect').value = activeMetricFilter;
    if(el('ccDirSelect')) el('ccDirSelect').value = activeDirectionFilter;

    // 4. Filter rows & update toolbar + floating selection bar
    const filtered = getFilteredItems(comp);
    updateSelectionUi(filtered);

    // 5. Render clean day cards
    const listEl = el('ccRowsList');
    if(!listEl) return;

    if(!filtered.length){
      listEl.innerHTML = `<div class="card muted" style="text-align:center;padding:24px 16px">
        אין משמרות שתואמות לסינון הנוכחי.
      </div>`;
      return;
    }

    listEl.innerHTML = filtered.map(renderDayCard).join('');

    listEl.querySelectorAll('.cc-row-check').forEach(chk => {
      chk.addEventListener('change', () => {
        const dt = chk.dataset.ccCheck;
        if(chk.checked) selectedDates.add(dt);
        else selectedDates.delete(dt);
        chk.closest('.cc-row-card')?.classList.toggle('selected', chk.checked);
        if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
        updateSelectionUi();
      });
    });
  }

  async function handlePdfInputFile(file){
    if(!file) return;
    const statusEl = el('ccPdfStatus');
    const name = String(file.name || '').toLowerCase();
    const isPdf = name.endsWith('.pdf') || file.type === 'application/pdf';
    if(!isPdf){
      if(statusEl){
        statusEl.textContent = 'קובץ שאינו PDF (תמונה/צילום מסך) — עוברים לחילוץ דרך AI / JSON.';
        statusEl.style.color = 'var(--warn)';
      }
      switchSourceTab('ai');
      return;
    }

    if(statusEl){
      statusEl.textContent = `מפענח את "${file.name}"...`;
      statusEl.style.color = 'var(--muted)';
    }
    try{
      const report = await extractPdfFile(file);
      const ok = applyLoadedReport(report, { autoSyncMonth: true });
      if(statusEl){
        statusEl.textContent = ok ? '' : 'הקובץ לא פוענח אוטומטית — אפשר להשתמש בלשונית AI / JSON.';
        statusEl.style.color = ok ? 'var(--ok)' : 'var(--danger)';
      }
    }catch(err){
      console.warn('Company PDF extraction failed:', err);
      if(statusEl){
        statusEl.textContent = `שגיאה בקריאת ה־PDF (${err?.message || err}). עוברים ל־AI / JSON.`;
        statusEl.style.color = 'var(--danger)';
      }
      switchSourceTab('ai');
    }
  }

  function handleJsonImportText(raw){
    const statusEl = el('ccJsonStatus');
    try{
      const report = parseCompanyReportJson(raw);
      const ok = applyLoadedReport(report, { autoSyncMonth: true });
      if(statusEl){
        statusEl.textContent = ok ? '' : 'נמצאו שגיאות ב־JSON.';
        statusEl.style.color = ok ? 'var(--ok)' : 'var(--danger)';
      }
    }catch(err){
      if(statusEl){
        statusEl.textContent = `שגיאה בפענוח ה־JSON: ${err?.message || err}`;
        statusEl.style.color = 'var(--danger)';
      }
    }
  }

  function copyAiPromptToClipboard(){
    const month = (typeof window.getActiveAppMonth === 'function' ? window.getActiveAppMonth() : '') || '';
    const prompt = buildCompanyReportAiPrompt(month);
    const statusEl = el('ccPromptCopyStatus');
    const done = () => {
      if(statusEl){
        statusEl.textContent = '✓ הפרומפט הועתק! שלח אותו עם הדוח ל־ChatGPT / Gemini והדבק כאן את ה־JSON.';
        statusEl.style.color = 'var(--ok)';
      }
      if(typeof window.hapticFeedback === 'function') window.hapticFeedback('success');
    };
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(prompt).then(done).catch(() => fallbackCopy(prompt, done));
    }else{
      fallbackCopy(prompt, done);
    }
  }

  function fallbackCopy(text, cb){
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try{ document.execCommand('copy'); }catch(_){}
    ta.remove();
    if(cb) cb();
  }

  function refreshComparisonIfLoaded(){
    if(!currentReport) return;
    const appShifts = typeof window.getAllShifts === 'function'
      ? window.getAllShifts()
      : (typeof shifts !== 'undefined' ? shifts : []);
    const calcFn = typeof calcShift === 'function' ? calcShift : window.calcShift;
    currentComparison = compareCompanyReportToApp(currentReport, appShifts, calcFn);
    renderComparisonUi();
  }

  function openCompanyComparePage(){
    if(typeof window.showAppTab === 'function'){
      window.showAppTab('companyComparePage');
    }
    if(currentReport){
      refreshComparisonIfLoaded();
    }else{
      const saved = loadReportFromSession();
      if(saved && Array.isArray(saved.rows) && saved.rows.length){
        applyLoadedReport(saved, { autoSyncMonth: false });
      }
    }
  }

  function initCompanyCompareUi(){
    el('openCompanyCompareFromSummary')?.addEventListener('click', openCompanyComparePage);
    el('ccBackToSummaryBtn')?.addEventListener('click', () => {
      if(typeof window.showAppTab === 'function') window.showAppTab('summary');
    });

    el('ccTabPdf')?.addEventListener('click', () => switchSourceTab('pdf'));
    el('ccTabAi')?.addEventListener('click', () => switchSourceTab('ai'));

    const fileInput = el('ccPdfFileInput');
    el('ccPickPdfBtn')?.addEventListener('click', () => fileInput?.click());
    fileInput?.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if(f) handlePdfInputFile(f);
      fileInput.value = '';
    });

    const dz = el('ccDropzone');
    if(dz){
      dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('dragover'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
      dz.addEventListener('drop', e => {
        e.preventDefault();
        dz.classList.remove('dragover');
        const f = e.dataTransfer?.files?.[0];
        if(f) handlePdfInputFile(f);
      });
    }

    el('ccCopyPromptBtn')?.addEventListener('click', copyAiPromptToClipboard);
    el('ccCopyPromptInnerBtn')?.addEventListener('click', copyAiPromptToClipboard);
    el('ccParseJsonBtn')?.addEventListener('click', () => handleJsonImportText(el('ccJsonInput')?.value || ''));

    const jsonFileInput = el('ccJsonFileInput');
    el('ccJsonFileBtn')?.addEventListener('click', () => jsonFileInput?.click());
    jsonFileInput?.addEventListener('change', async () => {
      const f = jsonFileInput.files?.[0];
      if(!f) return;
      try{
        const txt = await f.text();
        if(el('ccJsonInput')) el('ccJsonInput').value = txt;
        handleJsonImportText(txt);
      }catch(err){
        if(el('ccJsonStatus')){
          el('ccJsonStatus').textContent = 'שגיאה בקריאת קובץ ה־JSON.';
          el('ccJsonStatus').style.color = 'var(--danger)';
        }
      }
      jsonFileInput.value = '';
    });

    el('ccMetricSelect')?.addEventListener('change', e => {
      activeMetricFilter = e.target.value || 'all';
      if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
      renderComparisonUi();
    });

    el('ccDirSelect')?.addEventListener('change', e => {
      activeDirectionFilter = e.target.value || 'any';
      if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
      renderComparisonUi();
    });

    el('ccSelectAllFilteredBtn')?.addEventListener('click', () => {
      if(!currentComparison) return;
      const filtered = getFilteredItems(currentComparison);
      const allSel = filtered.length > 0 && filtered.every(it => selectedDates.has(it.date));
      if(allSel) filtered.forEach(it => selectedDates.delete(it.date));
      else filtered.forEach(it => selectedDates.add(it.date));
      if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tap');
      renderComparisonUi();
    });

    el('ccUnselectAllBtn')?.addEventListener('click', () => {
      selectedDates.clear();
      if(typeof window.hapticFeedback === 'function') window.hapticFeedback('tick');
      renderComparisonUi();
    });

    el('ccExportPdfBtn')?.addEventListener('click', exportCompanyComparePdf);
    el('ccExportSelectedBtn')?.addEventListener('click', exportCompanyComparePdf);

    // Restore from session if page was reloaded while on #compare
    const saved = loadReportFromSession();
    if(saved && Array.isArray(saved.rows) && saved.rows.length){
      applyLoadedReport(saved, { autoSyncMonth: false });
    }
  }

  if(typeof document !== 'undefined'){
    if(document.readyState === 'loading'){
      document.addEventListener('DOMContentLoaded', initCompanyCompareUi);
    }else{
      initCompanyCompareUi();
    }
  }

  async function importSharedPayload({ file, text } = {}){
    openCompanyComparePage();
    if(file){
      const name = String(file.name || '').toLowerCase();
      const isJson = name.endsWith('.json') || file.type === 'application/json';
      if(isJson){
        switchSourceTab('ai');
        try{
          const txt = await file.text();
          if(el('ccJsonInput')) el('ccJsonInput').value = txt;
          handleJsonImportText(txt);
        }catch(_){
          if(el('ccJsonStatus')){
            el('ccJsonStatus').textContent = 'שגיאה בקריאת קובץ ה־JSON.';
            el('ccJsonStatus').style.color = 'var(--danger)';
          }
        }
        return true;
      }
      switchSourceTab('pdf');
      await handlePdfInputFile(file);
      return true;
    }
    if(text){
      switchSourceTab('ai');
      if(el('ccJsonInput')) el('ccJsonInput').value = text;
      handleJsonImportText(text);
      return true;
    }
    return false;
  }

  // Expose API for app.js integration and automated testing
  const api = {
    parseSynerionReportPages,
    validateCompanyReport,
    parseCompanyReportJson,
    buildCompanyReportAiPrompt,
    compareCompanyReportToApp,
    buildHrComparisonReportHtml,
    openCompanyComparePage,
    refreshComparisonIfLoaded,
    applyLoadedReport,
    importSharedPayload,
    getState: () => ({ currentReport, currentValidation, currentComparison, activeStatusTab, activeMetricFilter, activeDirectionFilter, selectedDates: [...selectedDates] })
  };

  if(typeof window !== 'undefined'){
    window.CompanyCompare = api;
    window.openCompanyComparePage = openCompanyComparePage;
    window.refreshCompanyCompareIfLoaded = refreshComparisonIfLoaded;
  }
  if(typeof module !== 'undefined' && module.exports){
    module.exports = api;
  }
})();
