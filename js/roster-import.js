/* Roster Importer (PDF local parser + AI prompt / JSON import) — v2.2 */
(function(){
  'use strict';

  const ROSTER_DATE_COL_RE = /^(\d{1,2})\.(\d{1,2})$/;

  function escapeRegexLiteral(s){
    return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function getDynamicRosterLineConfig(){
    const tables = typeof getDdTables === 'function' ? getDdTables() : null;
    const linesObj = (tables && tables.lines && typeof tables.lines === 'object') ? tables.lines : {};
    const fallbackCodes = { red: 'L1', yellow: 'L3', green: 'L4' };
    const fallbackLabels = { red: 'אדום', yellow: 'צהוב', green: 'ירוק' };

    const rawEntries = Object.keys(linesObj).length
      ? Object.entries(linesObj)
      : [
          ['red', { label: 'אדום', code: 'L1' }],
          ['yellow', { label: 'צהוב', code: 'L3' }],
          ['green', { label: 'ירוק', code: 'L4' }]
        ];

    let defaultLineKey = (tables?.defaultLine && linesObj[tables.defaultLine])
      ? tables.defaultLine
      : (linesObj.red ? 'red' : rawEntries[0][0]);

    const byPrefix = new Map();
    const byLine = new Map();
    const list = [];

    rawEntries.forEach(([key, cfg]) => {
      const rawCode = cfg?.code ?? cfg?.rosterCode ?? cfg?.prefix;
      const normCode = (rawCode !== undefined && rawCode !== null)
        ? String(rawCode).trim().toUpperCase().replace(/_+$/, '')
        : (fallbackCodes[key] || '');
      const isDefault = cfg?.rosterDefault === true || key === defaultLineKey;
      if(cfg?.rosterDefault === true) defaultLineKey = key;
      const label = String(cfg?.label || fallbackLabels[key] || key).trim();
      const rec = { key, label, code: normCode, isDefault };
      byLine.set(key, rec);
      list.push(rec);
      if(normCode) byPrefix.set(normCode, key);
    });

    // Ensure only the final defaultLineKey has isDefault=true when rosterDefault overrides defaultLine
    list.forEach(rec => { rec.isDefault = (rec.key === defaultLineKey); });

    // Dynamic regex: matches any configured line code prefix (e.g. L1_, L3_, L4_, L5_, EXP_) plus generic L\d+_ fallback
    const prefixes = [...byPrefix.keys()].sort((a, b) => b.length - a.length).map(escapeRegexLiteral);
    const prefixAlt = prefixes.length ? `${prefixes.join('|')}|L\\d+` : 'L\\d+';
    const ddRe = new RegExp(`^(?:(${prefixAlt})_)?(DDR?)(\\d+[A-Za-z]?)$`, 'i');

    return { byPrefix, byLine, defaultLineKey, ddRe, list };
  }

  let pdfJsPromise = null;
  let lastParsedPdf = null; // { fileName, drivers, legend }
  let activePreviewItems = []; // [{ date, code, line, ddType, ddNumber, start, end, isSplit, source, hasExisting, checked, resolvable, existingSummary }]
  let activeDriverLabel = '';
  let activeRosterTab = 'pdf';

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
          reject(new Error('ספריית PDF לא נטענה'));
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

  function normalizeHeName(str){
    return String(str || '')
      .replace(/['"׳״`’‘\-.,_/()]/g, ' ')
      .replace(/ך/g, 'כ').replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function scoreDriverNameMatch(query, candidate){
    const q = normalizeHeName(query);
    const c = normalizeHeName(candidate);
    if(!q || !c) return 0;
    if(q === c) return 100;
    const qToks = q.split(' ').filter(Boolean);
    const cToks = c.split(' ').filter(Boolean);
    if(!qToks.length || !cToks.length) return 0;
    // Same set of words regardless of order (e.g. "פראס נגאר" vs "נגאר פראס")
    if(qToks.length === cToks.length && qToks.every(t => cToks.includes(t))) return 95;
    // All query words appear as full tokens in candidate
    if(qToks.length >= 2 && qToks.every(t => cToks.includes(t))) return 88;
    // All query words match prefix of distinct tokens
    if(qToks.length >= 2 && qToks.every(t => cToks.some(ct => ct.startsWith(t)))) return 80;
    if(c.includes(q)) return 60;
    if(qToks.every(t => c.includes(t))) return 50;
    return 0;
  }

  function parseDutyCode(rawCode, explicitLine='', cfg=null){
    const lineCfg = cfg || getDynamicRosterLineConfig();
    const cleaned = String(rawCode || '').trim().toUpperCase().replace(/\s+/g, '').replace(/-/g, '_');
    const m = lineCfg.ddRe.exec(cleaned);
    if(!m) return null;
    const prefix = m[1] ? m[1].toUpperCase() : '';
    const expLn = explicitLine ? String(explicitLine).trim() : '';
    let line = '';
    if(prefix && lineCfg.byPrefix.has(prefix)){
      line = lineCfg.byPrefix.get(prefix);
    }else if(expLn && lineCfg.byLine.has(expLn)){
      line = expLn;
    }else if(prefix){
      // Unknown future line prefix not yet defined in dd.json — preserve prefix as line key so it isn't misfiled
      line = prefix.toLowerCase();
    }else{
      line = lineCfg.defaultLineKey;
    }
    const ddType = m[2].toUpperCase() === 'DDR' ? 'DDR' : 'DD';
    const ddNumber = m[3];
    const lineRec = lineCfg.byLine.get(line);
    const outPrefix = lineRec
      ? (lineRec.isDefault ? '' : (lineRec.code ? `${lineRec.code}_` : ''))
      : (prefix ? `${prefix}_` : '');
    const canonicalCode = `${outPrefix}${ddType}${ddNumber}`;
    return { line, ddType, ddNumber, code: canonicalCode };
  }

  function clusterRows(items, tol=5){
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

  function parseRosterPages(pagesData){
    const lineCfg = getDynamicRosterLineConfig();
    const ddRe = lineCfg.ddRe;
    const fullDates = [];
    const years = [];
    for(const pg of pagesData){
      for(const it of pg.items){
        const txt = String(it.str || '');
        const dm = txt.matchAll(/(\d{1,2})\.(\d{1,2})\.(20\d{2})/g);
        for(const m of dm) fullDates.push({ d: +m[1], m: +m[2], y: +m[3] });
        const ym = txt.matchAll(/\b(20\d{2})\b/g);
        for(const m of ym) years.push(+m[1]);
      }
    }
    const primaryYear = fullDates.length ? fullDates[fullDates.length - 1].y : (years[0] || new Date().getFullYear());
    const minYear = fullDates.length ? Math.min(...fullDates.map(x => x.y)) : primaryYear;
    const maxYear = fullDates.length ? Math.max(...fullDates.map(x => x.y)) : primaryYear;

    const resolveIso = (dd, mm, monthsSet)=>{
      let y = primaryYear;
      if(minYear !== maxYear && monthsSet.has(12) && monthsSet.has(1)){
        y = mm >= 11 ? minYear : maxYear;
      }else if(fullDates.length >= 2){
        const first = fullDates[0], last = fullDates[fullDates.length - 1];
        if(first.y !== last.y) y = mm === first.m ? first.y : last.y;
      }
      return `${y}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;
    };

    const legend = {};
    let activeDateCols = null;
    const driversByNo = new Map();

    for(const pg of pagesData){
      const pageText = pg.items.map(i => i.str).join(' ');
      if(/Duties\s+legend/i.test(pageText) || (/Duty\s+name/i.test(pageText) && /Start\s+time/i.test(pageText))){
        const lRows = clusterRows(pg.items, 4);
        for(const r of lRows){
          const sorted = r.items.slice().sort((a, b) => a.x - b.x);
          const codeIt = sorted.find(i => ddRe.test(i.str.trim()));
          const times = sorted.filter(i => /^\d{1,2}:\d{2}$/.test(i.str.trim())).map(i => i.str.trim());
          if(codeIt && times.length >= 2){
            const typeIt = sorted.find(i => /^(Morning|Afternoon|Night|Split)$/i.test(i.str.trim()));
            legend[codeIt.str.trim().toUpperCase()] = {
              start: times[0],
              end: times[1],
              isSplit: typeIt ? /split/i.test(typeIt.str) : false
            };
          }
        }
        continue;
      }

      const tokens = [];
      for(const it of pg.items){
        const raw = String(it.str || '');
        if(!raw.trim()) continue;
        const parts = raw.trim().split(/\s+/);
        const allSplitable = parts.length > 1 && parts.every(p => ddRe.test(p) || ROSTER_DATE_COL_RE.test(p) || /^\d+$/.test(p));
        if(allSplitable){
          let pos = 0;
          for(const part of parts){
            const idx = raw.indexOf(part, pos);
            const subX = it.x + (idx / Math.max(1, raw.length)) * it.w;
            const subW = (part.length / Math.max(1, raw.length)) * it.w;
            tokens.push({ x: subX, w: subW, cx: subX + subW / 2, y: it.y, str: part });
            pos = idx + part.length;
          }
        }else{
          tokens.push({ x: it.x, w: it.w, cx: it.x + it.w / 2, y: it.y, str: raw.trim() });
        }
      }

      const rows = clusterRows(tokens, 5);
      let dateHeaderRow = null;
      for(const r of rows){
        const dateToks = r.items.filter(t => ROSTER_DATE_COL_RE.test(t.str));
        if(dateToks.length >= 2){
          dateHeaderRow = { y: r.y, toks: dateToks.sort((a, b) => a.cx - b.cx) };
          break;
        }
      }

      let headerBottomY = 0;
      if(dateHeaderRow){
        const monthsSet = new Set(dateHeaderRow.toks.map(t => +ROSTER_DATE_COL_RE.exec(t.str)[2]));
        activeDateCols = dateHeaderRow.toks.map(t => {
          const m = ROSTER_DATE_COL_RE.exec(t.str);
          const d = +m[1], mo = +m[2];
          return { cx: t.cx, x: t.x, w: t.w, dd: d, mm: mo, iso: resolveIso(d, mo, monthsSet) };
        });
        headerBottomY = dateHeaderRow.y + 12;
      }

      if(!activeDateCols || !activeDateCols.length) continue;

      const diffs = [];
      for(let i = 1; i < activeDateCols.length; i++){
        const d = activeDateCols[i].cx - activeDateCols[i - 1].cx;
        if(d > 15 && d < 90) diffs.push(d);
      }
      const minColGap = diffs.length ? Math.min(...diffs) : 35;
      const maxSnapDist = minColGap * 0.58;
      const firstDateX = activeDateCols[0].x - maxSnapDist;

      const hebrewLeftCount = rows.filter(r => r.y > headerBottomY && r.items.some(t => t.x < firstDateX && /[א-ת]/.test(t.str))).length;
      const hasDriverCol = hebrewLeftCount >= 2;

      for(const r of rows){
        if(r.y <= headerBottomY) continue;
        if(r.items.some(t => /^Page$/i.test(t.str))) continue;
        const ddToks = r.items.filter(t => ddRe.test(t.str));
        if(!ddToks.length) continue;

        let rowNo = null;
        let driverName = '';
        if(hasDriverCol){
          const leftItems = r.items.filter(t => t.x < firstDateX).sort((a, b) => a.x - b.x);
          const hebItems = leftItems.filter(t => /[א-ת]/.test(t.str));
          if(!hebItems.length) continue;
          const firstHebX = hebItems[0].x;
          const noItem = leftItems.find(t => t.x < firstHebX && /^\d{1,4}$/.test(t.str));
          if(noItem) rowNo = Number(noItem.str);
          driverName = hebItems.length === 1
            ? hebItems[0].str.replace(/\s+/g, ' ').trim()
            : hebItems.slice().sort((a, b) => b.x - a.x).map(t => t.str).join(' ').replace(/\s+/g, ' ').trim();
        }else{
          const numItems = r.items.filter(t => /^\d{1,4}$/.test(t.str));
          const sepNums = numItems.filter(t => activeDateCols.every(c => Math.abs(t.cx - c.cx) > 10));
          if(sepNums.length){
            const freq = new Map();
            for(const n of sepNums) freq.set(n.str, (freq.get(n.str) || 0) + 1);
            const best = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
            rowNo = Number(best[0]);
          }
        }

        if(rowNo === null) continue;
        if(!driversByNo.has(rowNo)){
          driversByNo.set(rowNo, { no: rowNo, name: driverName, shifts: new Map() });
        }
        const rec = driversByNo.get(rowNo);
        if(driverName && !rec.name) rec.name = driverName;

        for(const dt of ddToks){
          let bestCol = null, bestDist = Infinity;
          for(const c of activeDateCols){
            const dist = Math.abs(dt.cx - c.cx);
            if(dist < bestDist){ bestDist = dist; bestCol = c; }
          }
          if(bestCol && bestDist <= maxSnapDist){
            rec.shifts.set(bestCol.iso, dt.str.toUpperCase());
          }
        }
      }
    }

    const drivers = [...driversByNo.values()]
      .filter(d => d.name && d.shifts.size > 0)
      .sort((a, b) => a.no - b.no);

    return { drivers, legend };
  }

  async function extractRosterFromPdfFile(file){
    const pdfjsLib = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    const pagesData = [];
    for(let p = 1; p <= doc.numPages; p++){
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = tc.items.map(it => ({
        str: it.str || '',
        x: it.transform[4],
        y: vp.height - it.transform[5],
        w: it.width || 0
      }));
      pagesData.push({ page: p, width: vp.width, height: vp.height, items });
    }
    return parseRosterPages(pagesData);
  }

  function describeDynamicLinesForUi(lineCfg){
    return lineCfg.list.map(rec => {
      if(rec.isDefault){
        return rec.code
          ? `${rec.label} (DD/DDR או ${rec.code}_DD)`
          : `${rec.label} (DD/DDR)`;
      }
      return rec.code ? `${rec.label} (${rec.code}_DD)` : `${rec.label} (${rec.key})`;
    }).join(', ');
  }

  function updateDynamicRosterHelpNote(){
    const el = $('rosterPdfHelpNote');
    if(!el) return;
    const lineCfg = getDynamicRosterLineConfig();
    el.textContent = `קריאה מקומית ישירות במכשיר (בלי אינטרנט ובלי API). מזהה אוטומטית לפי dd.json: ${describeDynamicLinesForUi(lineCfg)}.`;
  }

  function buildAiRosterPrompt(driverName){
    const who = String(driverName || '').trim() || '[הכנס כאן את שמך כפי שהוא מופיע ברוסטר]';
    const lineCfg = getDynamicRosterLineConfig();

    const codeExamples = [];
    const mappingParts = [];
    const schemaRows = [];
    let dayNum = 1;

    lineCfg.list.forEach(rec => {
      if(rec.isDefault){
        const alt = rec.code ? ` (או ${rec.code}_)` : '';
        mappingParts.push(`ללא קידומת${alt} = קו ${rec.label} (${rec.key})`);
        codeExamples.push('DD4', 'DDR1');
        schemaRows.push(`    { "date": "2026-12-${String(dayNum++).padStart(2,'0')}", "code": "DD10" }`);
      }else if(rec.code){
        mappingParts.push(`קידומת ${rec.code}_ = קו ${rec.label} (${rec.key})`);
        codeExamples.push(`${rec.code}_DD3`);
        schemaRows.push(`    { "date": "2026-12-${String(dayNum++).padStart(2,'0')}", "code": "${rec.code}_DD3" }`);
      }else{
        mappingParts.push(`קו ${rec.label} (${rec.key})`);
        schemaRows.push(`    { "date": "2026-12-${String(dayNum++).padStart(2,'0')}", "line": "${rec.key}", "ddType": "DD", "ddNumber": "3" }`);
      }
    });

    const sampleCodesText = [...new Set(codeExamples)].slice(0, 6).join(', ');
    const mappingText = mappingParts.join(', ');
    const schemaExamples = schemaRows.slice(0, 5).join(',\n');

    return `אני שולח לך קובץ או תמונה של רוסטר (סידור עבודה חודשי של נהגים).
חלץ מתוך הרוסטר אך ורק את המשמרות של הנהג: "${who}"

כללים חשובים:
1. מצא את השורה של הנהג (שים לב: השם עשוי להופיע בסדר "שם משפחה שם פרטי" או הפוך, ולעיתים הסידור מפוצל על פני כמה עמודים לפי אותו מספר שורה).
2. חלץ כל יום עבודה שבו מופיע קוד משמרת (למשל ${sampleCodesText}). דלג על ימים ריקים או ימי חופש ללא קוד.
3. התאם לכל קוד את התאריך המלא בפורמט YYYY-MM-DD (לפי החודש והשנה בכותרת הרוסטר; שים לב לתאריכים מסוף החודש הקודם אם יש).
4. מיפוי קווים (לפי הגדרת הקווים במערכת): ${mappingText}. שמור את הקוד המדויק כפי שמופיע ברוסטר (כולל הקידומת אם יש).
5. החזר את התשובה אך ורק בתוך תיבת קוד (Code Block) של JSON מוכנה להעתקה בלחיצה אחת, או כקובץ .json להורדה (roster.json) — ללא שום הסבר או טקסט נוסף לפני או אחרי.

השתמש בדיוק בסכמה הבאה:
\`\`\`json
{
  "driver": "${who}",
  "shifts": [
${schemaExamples}
  ]
}
\`\`\``;
  }

  function parseAiRosterJson(rawText){
    const lineCfg = getDynamicRosterLineConfig();
    let text = String(rawText || '').trim();
    if(!text) throw new Error('לא הודבק JSON.');
    // Strip markdown fences if the user copied the whole AI reply
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
    if(fence) text = fence[1].trim();
    // Fallback: extract outermost {...} or [...]
    if(!(text.startsWith('{') || text.startsWith('['))){
      const iObj = text.indexOf('{'), iArr = text.indexOf('[');
      const start = (iObj >= 0 && (iArr < 0 || iObj < iArr)) ? iObj : iArr;
      const end = start === iObj ? text.lastIndexOf('}') : text.lastIndexOf(']');
      if(start >= 0 && end > start) text = text.slice(start, end + 1);
    }
    let parsed;
    try{ parsed = JSON.parse(text); }
    catch(e){ throw new Error('הטקסט אינו JSON תקין. ודא שהעתקת את כל בלוק ה-JSON.'); }

    const driver = typeof parsed === 'object' && !Array.isArray(parsed) ? String(parsed.driver || '').trim() : '';
    const rawList = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.shifts) ? parsed.shifts : null);
    if(!rawList || !rawList.length) throw new Error('לא נמצאה רשימת shifts ב-JSON.');

    const map = new Map();
    for(const item of rawList){
      if(!item || typeof item !== 'object') continue;
      const dateStr = normalizeIsoDate(item.date);
      if(!dateStr) continue;
      let parsedCode = null;
      if(item.code){
        parsedCode = parseDutyCode(item.code, item.line || '', lineCfg);
      }else if(item.ddNumber !== undefined && item.ddNumber !== ''){
        const lineKey = String(item.line || '').trim();
        const lineRec = lineCfg.byLine.get(lineKey);
        const prefix = (lineRec && !lineRec.isDefault && lineRec.code) ? `${lineRec.code}_` : '';
        const t = String(item.ddType || 'DD').toUpperCase() === 'DDR' ? 'DDR' : 'DD';
        parsedCode = parseDutyCode(`${prefix}${t}${item.ddNumber}`, lineKey, lineCfg);
      }
      if(!parsedCode) continue;
      map.set(dateStr, {
        ...parsedCode,
        fallbackStart: item.start ? String(item.start).trim() : '',
        fallbackEnd: item.end ? String(item.end).trim() : ''
      });
    }
    if(!map.size) throw new Error('לא נמצאו משמרות תקינות (נדרשים date בפורמט YYYY-MM-DD ו-code כמו DD10 או L3_DD3).');
    return { driver, entries: [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])) };
  }

  function normalizeIsoDate(val){
    const s = String(val || '').trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m = /^(\d{1,2})[./-](\d{1,2})[./-](20\d{2})$/.exec(s);
    if(m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
    return '';
  }

  function buildPreviewItems(entries, legend={}){
    const existingByDate = new Map();
    shifts.forEach(sh => {
      if(!sh || !sh.date) return;
      if(!existingByDate.has(sh.date)) existingByDate.set(sh.date, []);
      existingByDate.get(sh.date).push(sh);
    });

    return entries.map(([date, info]) => {
      const parsed = typeof info === 'string' ? parseDutyCode(info) : info;
      if(!parsed) return null;
      const ctx = typeof resolveDdContext === 'function' ? resolveDdContext(date, parsed.line) : null;
      const tpl = resolveDdTemplate(date, parsed.ddType, parsed.ddNumber, parsed.line);
      const leg = legend[parsed.code] || null;
      let start = '', end = '', isSplit = false, source = 'missing', resolvable = false;
      let ddPeriod = tpl?.ddPeriod || ctx?.period || null;
      let ddSource = tpl?.ddSource || ctx?.source || 'current';
      let ddSourceVersion = tpl?.ddSourceVersion || ctx?.tables?.sourceVersion || 0;
      let outOfPeriod = false;
      if(tpl){
        start = operationalToClock(tpl.start);
        end = operationalToClock(tpl.end);
        isSplit = ddLooksLikeSplit(tpl);
        source = 'dd';
        resolvable = true;
        outOfPeriod = !!(ddPeriod && (date < ddPeriod.start || date > ddPeriod.end));
      }else if(leg && leg.start && leg.end){
        start = operationalToClock(leg.start);
        end = operationalToClock(leg.end);
        isSplit = !!leg.isSplit;
        source = 'legend';
        resolvable = true;
      }else if(parsed.fallbackStart && parsed.fallbackEnd){
        start = operationalToClock(parsed.fallbackStart);
        end = operationalToClock(parsed.fallbackEnd);
        source = 'json';
        resolvable = true;
      }
      const existing = existingByDate.get(date) || [];
      const hasExisting = existing.length > 0;
      const existingSummary = hasExisting
        ? existing.map(sh => {
            if(isLeaveShift(sh)) return leaveTypeLabel(sh.dayType);
            const dd = (sh.ddType && sh.ddNumber !== '') ? displayShiftDd(sh) : `${sh.start||''}–${sh.end||''}`;
            return dd;
          }).join(', ')
        : '';

      return {
        date,
        code: parsed.code,
        line: parsed.line,
        ddType: parsed.ddType,
        ddNumber: parsed.ddNumber,
        start,
        end,
        isSplit,
        source,
        ddPeriod,
        ddSource,
        ddSourceVersion,
        outOfPeriod,
        resolvable,
        hasExisting,
        existingSummary,
        checked: resolvable && !hasExisting
      };
    }).filter(Boolean);
  }

  function syncSavedRosterName(val){
    const v = String(val || '').trim();
    const settingsInp = $('rosterDriverName');
    const modalInp = $('rosterModalDriverName');
    if(settingsInp && settingsInp.value !== v) settingsInp.value = v;
    if(modalInp && modalInp.value !== v) modalInp.value = v;
    if(typeof saveSettings === 'function') saveSettings();
    updatePromptPreview();
  }

  function updatePromptPreview(){
    const name = $('rosterModalDriverName')?.value || $('rosterDriverName')?.value || '';
    const pre = $('rosterPromptPreview');
    if(pre) pre.textContent = buildAiRosterPrompt(name);
  }

  function renderDriverPicker(query=''){
    const box = $('rosterDriverPickerBox');
    const sel = $('rosterDriverSelect');
    const matchMsg = $('rosterDriverMatchMsg');
    const saveNameBtn = $('rosterSavePickedNameBtn');
    if(!box || !sel || !lastParsedPdf) return;

    const allDrivers = lastParsedPdf.drivers;
    const q = String(query || '').trim();
    const filtered = q
      ? allDrivers.filter(d => scoreDriverNameMatch(q, d.name) > 0 || String(d.no) === q)
      : allDrivers;
    const list = filtered.length ? filtered : allDrivers;

    const prevSelectedNo = sel.value;
    sel.innerHTML = `<option value="">— בחר נהג מהרוסטר (${allDrivers.length} נהגים) —</option>` +
      list.map(d => `<option value="${d.no}">#${d.no} · ${escapeHtml(d.name)} (${d.shifts.size} משמרות)</option>`).join('');

    if(prevSelectedNo && list.some(d => String(d.no) === prevSelectedNo)){
      sel.value = prevSelectedNo;
    }
    box.classList.remove('hidden');
    if(saveNameBtn){
      const picked = allDrivers.find(d => String(d.no) === sel.value);
      const saved = String($('rosterDriverName')?.value || '').trim();
      saveNameBtn.classList.toggle('hidden', !picked || normalizeHeName(picked.name) === normalizeHeName(saved));
    }
    if(matchMsg && !sel.value){
      matchMsg.textContent = 'בחר את השם שלך מהרשימה כדי לראות את המשמרות.';
      matchMsg.className = 'roster-match-banner warn';
    }
  }

  function selectPdfDriverByNo(noStr, autoMatched=false){
    if(!lastParsedPdf) return;
    const driver = lastParsedPdf.drivers.find(d => String(d.no) === String(noStr));
    const sel = $('rosterDriverSelect');
    const matchMsg = $('rosterDriverMatchMsg');
    const saveNameBtn = $('rosterSavePickedNameBtn');
    if(!driver){
      activePreviewItems = [];
      activeDriverLabel = '';
      renderRosterPreview();
      return;
    }
    if(sel) sel.value = String(driver.no);
    activeDriverLabel = `${driver.name} (#${driver.no})`;
    const entries = [...driver.shifts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    activePreviewItems = buildPreviewItems(entries, lastParsedPdf.legend);

    if(matchMsg){
      matchMsg.textContent = autoMatched
        ? `✓ זוהה אוטומטית ברוסטר: ${driver.name} (שורה #${driver.no})`
        : `נבחר: ${driver.name} (שורה #${driver.no})`;
      matchMsg.className = 'roster-match-banner ok';
    }
    if(saveNameBtn){
      const saved = String($('rosterDriverName')?.value || '').trim();
      saveNameBtn.classList.toggle('hidden', normalizeHeName(driver.name) === normalizeHeName(saved));
    }
    renderRosterPreview();
  }

  function autoSelectDriverFromSavedName(){
    if(!lastParsedPdf || !lastParsedPdf.drivers.length) return;
    const query = String($('rosterModalDriverName')?.value || $('rosterDriverName')?.value || '').trim();
    renderDriverPicker('');
    const matchMsg = $('rosterDriverMatchMsg');
    if(!query){
      if(matchMsg){
        matchMsg.textContent = `נמצאו ${lastParsedPdf.drivers.length} נהגים ברוסטר. הזן את שמך או בחר מהרשימה:`;
        matchMsg.className = 'roster-match-banner warn';
      }
      activePreviewItems = [];
      renderRosterPreview();
      return;
    }
    const scored = lastParsedPdf.drivers
      .map(d => ({ d, score: scoreDriverNameMatch(query, d.name) }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || a.d.no - b.d.no);

    if(scored.length && scored[0].score >= 80 && (scored.length === 1 || scored[0].score > scored[1].score)){
      selectPdfDriverByNo(scored[0].d.no, true);
    }else{
      if($('rosterDriverSearch')) $('rosterDriverSearch').value = query;
      renderDriverPicker(query);
      if(matchMsg){
        matchMsg.textContent = scored.length
          ? `נמצאו ${scored.length} התאמות חלקיות ל-"${query}" — בחר את השורה המדויקת:`
          : `השם "${query}" לא נמצא בדיוק ברוסטר — בחר מהרשימה (אפשר לשמור אותו להגדרות):`;
        matchMsg.className = 'roster-match-banner warn';
      }
      activePreviewItems = [];
      renderRosterPreview();
    }
  }

  function renderRosterPreview(){
    const box = $('rosterPreviewBox');
    const summaryEl = $('rosterPreviewSummary');
    const noticeEl = $('rosterExistingNotice');
    const listEl = $('rosterPreviewList');
    const btn = $('confirmRosterImportBtn');
    if(!box || !listEl || !btn) return;

    if(!activePreviewItems.length){
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');

    const total = activePreviewItems.length;
    const checkedCount = activePreviewItems.filter(x => x.checked).length;
    const existingCount = activePreviewItems.filter(x => x.hasExisting).length;
    const missingCount = activePreviewItems.filter(x => !x.resolvable).length;
    const firstDate = formatDateHe(activePreviewItems[0].date);
    const lastDate = formatDateHe(activePreviewItems[total - 1].date);

    if(summaryEl){
      summaryEl.innerHTML = `
        <div class="roster-sum-head">
          <strong>${escapeHtml(activeDriverLabel || 'תצוגה מקדימה')}</strong>
          <span class="muted">${escapeHtml(firstDate)} – ${escapeHtml(lastDate)}</span>
        </div>
        <div class="roster-sum-pills">
          <span class="pill">סה״כ ${total}</span>
          <span class="pill roster-pill-new">לייבוא: ${checkedCount}</span>
          ${existingCount ? `<span class="pill roster-pill-skip">קיימות (ידולגו): ${existingCount}</span>` : ''}
          ${missingCount ? `<span class="pill roster-pill-err">חסרות ב-DD: ${missingCount}</span>` : ''}
        </div>`;
    }

    const periodBanner = $('rosterPeriodBanner');
    const fallbackLineHe = { red: 'אדום', yellow: 'צהוב', green: 'ירוק' };
    const lineDisplayHe = ln => {
      const raw = typeof lineLabel === 'function' ? lineLabel(ln) : ln;
      return fallbackLineHe[String(raw || '').toLowerCase()] || raw || ln;
    };

    const ddItems = activePreviewItems.filter(x => x.source === 'dd');
    const outItems = ddItems.filter(x => x.outOfPeriod);
    const prevItems = ddItems.filter(x => x.ddSource === 'prev');
    const versions = [...new Set(ddItems.map(x => x.ddSourceVersion).filter(Boolean))];
    const verLabel = versions.length ? ` (גרסה ${versions.join('/')})` : '';

    // Group unique periods by label so banner clearly shows e.g. "אדום, צהוב: 01/11/2026–31/12/2026 · ירוק: 17/11/2026–31/12/2026"
    const periodGroups = new Map();
    ddItems.forEach(x => {
      if(!x.ddPeriod) return;
      const lbl = x.ddPeriod.label || `${x.ddPeriod.startHe}–${x.ddPeriod.endHe}`;
      if(!periodGroups.has(lbl)) periodGroups.set(lbl, new Set());
      periodGroups.get(lbl).add(lineDisplayHe(x.line));
    });
    const periodsText = [...periodGroups.entries()]
      .map(([lbl, lnSet]) => periodGroups.size > 1 ? `${[...lnSet].join('/')}: ${lbl}` : lbl)
      .join(' · ');

    if(periodBanner){
      if(outItems.length){
        periodBanner.className = 'dd-sync-banner warn';
        periodBanner.textContent = `⚠ התראת תוקף DD: הטבלה הזמינה${verLabel} תקפה ל־${periodsText || 'טווח אחר'}. ${outItems.length} ${outItems.length===1?'משמרת היא':'משמרות הן'} מחוץ לתוקף ה-DD — תתבקש לאשר לפני הייבוא, ותוכל לסנכרן בלחיצה אחת כשה-DD החדש יתעדכן.`;
      }else if(prevItems.length){
        periodBanner.className = 'dd-sync-banner info';
        periodBanner.textContent = `ℹ נעשה שימוש אוטומטי בגרסה הקודמת של ה-DD עבור ${prevItems.length} משמרות (${periodsText}).`;
      }else if(periodsText){
        periodBanner.className = 'dd-sync-banner info';
        periodBanner.textContent = `✓ תוקף קובץ ה-DD בשימוש${verLabel}: ${periodsText}.`;
      }else{
        periodBanner.className = 'dd-sync-banner hidden';
        periodBanner.textContent = '';
      }
    }

    if(noticeEl){
      if(existingCount){
        noticeEl.textContent = `⚠ ב־${existingCount} ${existingCount===1?'תאריך כבר קיימת משמרת':'תאריכים כבר קיימות משמרות'} — הן הוסרו מהסימון כדי לדלג עליהן ולא לדרוס נתונים.`;
        noticeEl.classList.remove('hidden');
      }else{
        noticeEl.classList.add('hidden');
      }
    }

    listEl.innerHTML = activePreviewItems.map((it, idx) => {
      const lnName = lineDisplayHe(it.line);
      let statusBadge = '<span class="roster-status new">חדש</span>';
      if(!it.resolvable) statusBadge = '<span class="roster-status err">לא נמצא ב-DD</span>';
      else if(it.hasExisting) statusBadge = `<span class="roster-status skip" title="קיים: ${escapeHtml(it.existingSummary)}">כבר קיים — ידולג</span>`;
      else if(it.source === 'legend') statusBadge = '<span class="roster-status warn">ממקרא הרוסטר</span>';

      const periodBadge = it.outOfPeriod && it.ddPeriod
        ? `<span class="roster-status skip" title="תוקף DD: ${escapeHtml(it.ddPeriod.startHe)}–${escapeHtml(it.ddPeriod.endHe)}">מחוץ לתוקף DD</span>`
        : (it.ddSource === 'prev' ? '<span class="roster-status warn">DD קודם</span>' : '');

      const timeText = it.resolvable
        ? `${escapeHtml(it.start)}–${escapeHtml(it.end)}${it.isSplit ? ' · פיצול' : ''}`
        : '—';

      return `<label class="roster-row${it.hasExisting?' is-existing':''}${!it.resolvable?' is-missing':''}">
        <input type="checkbox" data-roster-idx="${idx}" ${it.checked?'checked':''} ${!it.resolvable?'disabled':''}>
        <div class="roster-row-main">
          <div class="roster-row-top">
            <strong>${escapeHtml(it.date.slice(8,10))}/${escapeHtml(it.date.slice(5,7))} · ${escapeHtml(dayNameHe(it.date))}</strong>
            <span class="roster-line-pill line-${escapeHtml(it.line)}">${escapeHtml(lnName)}</span>
            <span class="roster-code">${escapeHtml(it.code)}</span>
          </div>
          <div class="roster-row-sub">
            <span>${timeText}</span>
            <span style="display:inline-flex;gap:4px;flex-wrap:wrap;justify-content:flex-end">${periodBadge}${statusBadge}</span>
          </div>
        </div>
      </label>`;
    }).join('');

    listEl.querySelectorAll('[data-roster-idx]').forEach(cb => {
      cb.onchange = () => {
        const idx = Number(cb.dataset.rosterIdx);
        if(activePreviewItems[idx]) activePreviewItems[idx].checked = !!cb.checked;
        updateRosterConfirmBtn();
      };
    });

    updateRosterConfirmBtn();
  }

  function updateRosterConfirmBtn(){
    const btn = $('confirmRosterImportBtn');
    if(!btn) return;
    const n = activePreviewItems.filter(x => x.checked && x.resolvable).length;
    btn.disabled = n === 0;
    btn.textContent = n > 0
      ? `ייבא ${n} ${n===1?'משמרת':'משמרות'}`
      : 'אין משמרות מסומנות לייבוא';
  }

  function confirmRosterImport(){
    const toImport = activePreviewItems.filter(x => x.checked && x.resolvable);
    const skippedExisting = activePreviewItems.filter(x => x.hasExisting && !x.checked);
    const missingItems = activePreviewItems.filter(x => !x.resolvable);
    if(!toImport.length){
      alert('לא נבחרו משמרות לייבוא.');
      return;
    }

    const outTargets = toImport.filter(x => x.outOfPeriod);
    if(outTargets.length){
      const sample = outTargets[0];
      const p = sample.ddPeriod;
      const beforeAfter = p && sample.date < p.start ? 'לפני תאריך ההתחלה' : 'אחרי תאריך הסיום';
      const verStr = sample.ddSourceVersion ? ` (גרסה ${sample.ddSourceVersion})` : '';
      const msg = `⚠️ התראת תאריך תוקף DD\n\nקובץ ה־DD הזמין${verStr} תקף מתאריך ${p ? p.startHe : '—'} עד ${p ? p.endHe : '—'}, אך ${outTargets.length} ${outTargets.length===1?'משמרת שנבחרה היא':'משמרות שנבחרו הן'} ${beforeAfter} (למשל ${formatDateHe(sample.date)} · ${sample.code}).\n\nהמשמרות יתווספו לפי טבלת ה־DD הזמינה כרגע, וכאשר ה־DD החדש יתעדכן תוכל לסנכרן אותן בלחיצה אחת דרך "סנכרן DD לחודש".\n\nהאם אתה בטוח שברצונך להמשיך?`;
      if(!confirm(msg)) return;
    }

    const legendTargets = toImport.filter(x => x.source === 'legend');
    if(legendTargets.length){
      if(!confirm(`⚠️ שים לב: ${legendTargets.length} ${legendTargets.length===1?'משמרת אינה קיימת':'משמרות אינן קיימות'} עדיין בטבלת ה־DD המקומית ותיובא ממקרא הרוסטר (שעות התחלה/סיום ללא פירוט סיבובים).\n\nלהמשיך?`)) return;
    }

    let added = 0;
    let skippedExact = 0;
    const monthCounts = new Map();

    toImport.forEach(item => {
      let data;
      if(item.source === 'dd'){
        const tpl = resolveDdTemplate(item.date, item.ddType, item.ddNumber, item.line);
        if(!tpl) return;
        const plan = snapshotDdPlan(item.date, item.ddType, item.ddNumber, item.line);
        data = {
          id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
          date: item.date,
          start: operationalToClock(tpl.start),
          end: operationalToClock(tpl.end),
          breakMin: '0',
          notes: '',
          dayType: ddLooksLikeSplit(tpl) ? 'split' : 'auto',
          bonus: '0',
          extraLoopType: 'none',
          nightLineType: 'none',
          ddType: item.ddType,
          ddNumber: item.ddNumber,
          line: item.line,
          trips: plan.trips,
          plannedEvents: plan.plannedEvents,
          ddPlanSnapshot: plan.ddPlanSnapshot
        };
      }else{
        data = {
          id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
          date: item.date,
          start: item.start,
          end: item.end,
          breakMin: '0',
          notes: item.source === 'legend' ? 'יובא ממקרא הרוסטר (טרם עודכן קובץ DD)' : 'יובא מ-JSON רוסטר',
          dayType: item.isSplit ? 'split' : 'auto',
          bonus: '0',
          extraLoopType: 'none',
          nightLineType: 'none',
          ddType: item.ddType,
          ddNumber: item.ddNumber,
          line: item.line,
          trips: [],
          plannedEvents: [],
          ddPlanSnapshot: null
        };
      }

      const exactExists = shifts.some(sh =>
        sh.date === data.date &&
        shiftLine(sh) === data.line &&
        sh.ddType === data.ddType &&
        String(sh.ddNumber || '') === String(data.ddNumber || '') &&
        sh.start === data.start &&
        sh.end === data.end
      );
      if(exactExists){
        skippedExact++;
        return;
      }
      shifts.push(data);
      added++;
      const ym = item.date.slice(0, 7);
      monthCounts.set(ym, (monthCounts.get(ym) || 0) + 1);
    });

    shifts = dedupeShifts(shifts);
    localStorage.setItem(KEY_SHIFTS, JSON.stringify(shifts));
    if(added > 0){
      window.dispatchEvent(new CustomEvent('salary-notification-settings-changed'));
    }

    // Jump to the primary imported month
    if(monthCounts.size){
      const topMonth = [...monthCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      if(typeof window.setActiveAppMonth === 'function') window.setActiveAppMonth(topMonth, { render: false });
      else if($('shiftMonthFilter')) $('shiftMonthFilter').value = topMonth;
      if($('shiftSpecialFilter')) $('shiftSpecialFilter').value = 'all';
    }

    renderShifts();
    renderSummary();
    renderTodayDashboard();
    if(typeof renderPayslipComparison === 'function') renderPayslipComparison();
    closeRosterImportModal();

    const msg = [`נוספו ${added} ${added===1?'משמרת חדשה':'משמרות חדשות'} מהרוסטר.`];
    const totalSkipped = skippedExisting.length + skippedExact;
    if(totalSkipped){
      const sampleDates = skippedExisting.slice(0, 5).map(x => formatDateHe(x.date)).join(', ');
      msg.push(`דולגו ${totalSkipped} ${totalSkipped===1?'משמרת שכבר קיימת':'משמרות שכבר קיימות'}${sampleDates ? ` (${sampleDates}${skippedExisting.length > 5 ? '…' : ''})` : ''}.`);
    }
    if(missingItems.length){
      msg.push(`${missingItems.length} משמרות לא נמצאו בטבלת ה-DD הנוכחית ודולגו.`);
    }
    alert(msg.join('\n'));
  }

  function setRosterTab(tab){
    activeRosterTab = tab === 'ai' ? 'ai' : 'pdf';
    document.querySelectorAll('[data-roster-tab]').forEach(btn => {
      const on = btn.dataset.rosterTab === activeRosterTab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('rosterPanePdf')?.classList.toggle('hidden', activeRosterTab !== 'pdf');
    $('rosterPaneAi')?.classList.toggle('hidden', activeRosterTab !== 'ai');
    if(activeRosterTab === 'ai') updatePromptPreview();
  }

  function openRosterImportModal(){
    const savedName = String($('rosterDriverName')?.value || readStoredSettings()?.rosterDriverName || '').trim();
    if($('rosterModalDriverName')) $('rosterModalDriverName').value = savedName;
    updateDynamicRosterHelpNote();
    updatePromptPreview();
    setRosterTab(activeRosterTab);
    $('rosterImportModal')?.classList.remove('hidden');
    $('rosterImportModal')?.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
  }

  function closeRosterImportModal(){
    $('rosterImportModal')?.classList.add('hidden');
    $('rosterImportModal')?.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
  }

  async function processRosterFile(file){
    if(!file) return;
    const isImage = (file.type && file.type.startsWith('image/')) || /\.(png|jpe?g|webp|heic|gif|bmp)$/i.test(file.name || '');
    const isJson = (file.type && /json|text\/plain/i.test(file.type)) || /\.(json|txt)$/i.test(file.name || '');

    if(isImage){
      setRosterTab('ai');
      const aiSt = $('rosterAiStatus');
      if(aiSt){
        aiSt.textContent = `התקבלה תמונה ("${file.name || 'רוסטר'}") — העתק את הפרומפט למטה, שלח אותו יחד עם התמונה ל-AI, והדבק כאן את ה-JSON.`;
        aiSt.className = 'note roster-status-ok';
      }
      return;
    }
    if(isJson){
      setRosterTab('ai');
      try{
        const txt = await file.text();
        if($('rosterJsonInput')) $('rosterJsonInput').value = txt;
        $('parseRosterJsonBtn')?.click();
      }catch(err){
        const aiSt = $('rosterAiStatus');
        if(aiSt){ aiSt.textContent = `שגיאה בקריאת הקובץ: ${err?.message || err}`; aiSt.className = 'note roster-status-err'; }
      }
      return;
    }

    setRosterTab('pdf');
    const status = $('rosterPdfStatus');
    if(status){ status.textContent = `קורא את "${file.name || 'רוסטר.pdf'}"...`; status.className = 'note'; }
    activePreviewItems = [];
    renderRosterPreview();
    try{
      const parsed = await extractRosterFromPdfFile(file);
      if(!parsed.drivers.length){
        throw new Error('לא זוהו טבלאות רוסטר עם תאריכים ונהגים בקובץ זה. אם הקובץ סרוק או תמונה, עבור ללשונית "פרומפט ל-AI".');
      }
      lastParsedPdf = { fileName: file.name || 'roster.pdf', ...parsed };
      if(status){
        status.textContent = `✓ נקרא "${file.name || 'רוסטר.pdf'}" — נמצאו ${parsed.drivers.length} נהגים.`;
        status.className = 'note roster-status-ok';
      }
      autoSelectDriverFromSavedName();
      if(typeof window.hapticFeedback === 'function') window.hapticFeedback('success');
    }catch(err){
      lastParsedPdf = null;
      $('rosterDriverPickerBox')?.classList.add('hidden');
      if(status){
        status.textContent = `שגיאה: ${err?.message || err}`;
        status.className = 'note roster-status-err';
      }
    }
  }

  async function importSharedPayload({ file, text } = {}){
    openRosterImportModal();
    if(file){
      await processRosterFile(file);
      return true;
    }
    if(text){
      setRosterTab('ai');
      if($('rosterJsonInput')) $('rosterJsonInput').value = text;
      $('parseRosterJsonBtn')?.click();
      return true;
    }
    return false;
  }

  async function handleSharedRosterFromCache(){
    if(typeof caches === 'undefined') return false;
    try{
      const cache = await caches.open('salary-shared-roster-v1');
      const base = new URL('./', location.href).href;
      const metaReq = new Request(new URL('./__shared_roster_meta__', base).href);
      const fileReq = new Request(new URL('./__shared_roster_file__', base).href);
      const metaRes = await cache.match(metaReq);
      if(!metaRes) return false;
      const meta = await metaRes.json();
      const fileRes = await cache.match(fileReq);
      await cache.delete(metaReq);
      if(fileRes) await cache.delete(fileReq);

      let file = null;
      let fileName = meta?.name || '';
      let mimeType = meta?.type || '';
      if(fileRes){
        const blob = await fileRes.blob();
        fileName = fileName || (mimeType.includes('pdf') ? 'shared-roster.pdf' : 'shared-file');
        mimeType = mimeType || blob.type || 'application/pdf';
        file = new File([blob], fileName, { type: mimeType });
      }
      const payload = { file, text: meta?.text || '', name: fileName, mimeType };
      if(typeof window.openShareDestinationPicker === 'function'){
        window.openShareDestinationPicker(payload);
        return true;
      }
      return await importSharedPayload(payload);
    }catch(err){
      console.warn('Shared roster load failed', err);
      return false;
    }
  }

  function initRosterImport(){
    $('openRosterImportBtn')?.addEventListener('click', openRosterImportModal);
    $('openRosterImportFromSettings')?.addEventListener('click', openRosterImportModal);
    $('closeRosterImport')?.addEventListener('click', closeRosterImportModal);
    $('rosterImportBackdrop')?.addEventListener('click', closeRosterImportModal);

    document.querySelectorAll('[data-roster-tab]').forEach(btn => {
      btn.addEventListener('click', () => setRosterTab(btn.dataset.rosterTab));
    });

    $('rosterDriverName')?.addEventListener('change', e => syncSavedRosterName(e.target.value));
    $('rosterModalDriverName')?.addEventListener('input', e => {
      updatePromptPreview();
    });
    $('rosterModalDriverName')?.addEventListener('change', e => {
      syncSavedRosterName(e.target.value);
      if(lastParsedPdf) autoSelectDriverFromSavedName();
    });

    $('rosterPickPdfBtn')?.addEventListener('click', () => $('rosterPdfFileInput')?.click());

    $('rosterPdfFileInput')?.addEventListener('change', async e => {
      const file = e.target.files?.[0];
      if(!file) return;
      try{
        await processRosterFile(file);
      }finally{
        e.target.value = '';
      }
    });

    $('rosterDriverSearch')?.addEventListener('input', e => {
      renderDriverPicker(e.target.value);
    });

    $('rosterDriverSelect')?.addEventListener('change', e => {
      selectPdfDriverByNo(e.target.value, false);
    });

    $('rosterSavePickedNameBtn')?.addEventListener('click', () => {
      if(!lastParsedPdf) return;
      const selNo = $('rosterDriverSelect')?.value;
      const d = lastParsedPdf.drivers.find(x => String(x.no) === String(selNo));
      if(!d) return;
      syncSavedRosterName(d.name);
      $('rosterSavePickedNameBtn')?.classList.add('hidden');
      const msg = $('rosterDriverMatchMsg');
      if(msg) msg.textContent = `✓ השם "${d.name}" נשמר בהגדרות לזיהוי אוטומטי בחודשים הבאים.`;
    });

    // AI Prompt + JSON tab
    async function copyTextToClipboard(text){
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

    async function handleCopyRosterPrompt(triggerBtn){
      const name = $('rosterModalDriverName')?.value || $('rosterDriverName')?.value || '';
      const promptText = buildAiRosterPrompt(name);
      const ok = await copyTextToClipboard(promptText);
      const statusEl = $('rosterPromptCopyStatus');
      if(ok){
        if(triggerBtn){
          const orig = triggerBtn.dataset.origLabel || triggerBtn.textContent;
          triggerBtn.dataset.origLabel = orig;
          triggerBtn.textContent = '✓ הפרומפט הועתק!';
          setTimeout(() => { triggerBtn.textContent = orig; }, 2400);
        }
        if(statusEl){
          statusEl.textContent = '✓ הפרומפט הועתק ללוח — הדבק ב-ChatGPT / Gemini יחד עם קובץ או צילום הרוסטר.';
          statusEl.className = 'note roster-status-ok';
        }
      }else{
        const det = $('rosterPromptDetails');
        if(det) det.open = true;
        if(statusEl){
          statusEl.textContent = 'הדפדפן חסם העתקה אוטומטית — הפרומפט נפתח למטה להעתקה.';
          statusEl.className = 'note roster-status-err';
        }
      }
    }

    $('copyRosterPromptBtn')?.addEventListener('click', e => handleCopyRosterPrompt(e.currentTarget));
    $('copyRosterPromptInnerBtn')?.addEventListener('click', e => handleCopyRosterPrompt(e.currentTarget));

    $('parseRosterJsonBtn')?.addEventListener('click', () => {
      const status = $('rosterJsonStatus');
      try{
        const res = parseAiRosterJson($('rosterJsonInput')?.value || '');
        activeDriverLabel = res.driver ? `${res.driver} (JSON)` : 'ייבוא מ-JSON';
        activePreviewItems = buildPreviewItems(res.entries, {});
        if(status){
          status.textContent = `✓ נטענו ${activePreviewItems.length} משמרות מה-JSON.`;
          status.className = 'note roster-status-ok';
        }
        renderRosterPreview();
      }catch(err){
        activePreviewItems = [];
        renderRosterPreview();
        if(status){
          status.textContent = `שגיאה: ${err?.message || err}`;
          status.className = 'note roster-status-err';
        }
      }
    });

    $('rosterJsonFileBtn')?.addEventListener('click', () => $('rosterJsonFileInput')?.click());
    $('rosterJsonFileInput')?.addEventListener('change', async e => {
      const file = e.target.files?.[0];
      if(!file) return;
      try{
        const txt = await file.text();
        if($('rosterJsonInput')) $('rosterJsonInput').value = txt;
        $('parseRosterJsonBtn')?.click();
      }finally{
        e.target.value = '';
      }
    });

    $('rosterSelectNewBtn')?.addEventListener('click', () => {
      activePreviewItems.forEach(x => { x.checked = x.resolvable && !x.hasExisting; });
      renderRosterPreview();
    });
    $('rosterUnselectAllBtn')?.addEventListener('click', () => {
      activePreviewItems.forEach(x => { x.checked = false; });
      renderRosterPreview();
    });

    $('confirmRosterImportBtn')?.addEventListener('click', confirmRosterImport);

    document.addEventListener('keydown', e => {
      if(e.key === 'Escape' && $('rosterImportModal') && !$('rosterImportModal').classList.contains('hidden')){
        closeRosterImportModal();
      }
    });
  }

  // Expose helpers for shortcuts, Share Target, Back-button guard, and testing
  window.openRosterImportModal = openRosterImportModal;
  window.closeRosterImportModal = closeRosterImportModal;
  window.handleSharedRosterFromCache = handleSharedRosterFromCache;
  window.RosterImport = {
    parseRosterPages,
    parseDutyCode,
    scoreDriverNameMatch,
    parseAiRosterJson,
    buildAiRosterPrompt,
    openRosterImportModal,
    closeRosterImportModal,
    processRosterFile,
    importSharedPayload,
    handleSharedRosterFromCache
  };

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRosterImport);
  else initRosterImport();
})();
