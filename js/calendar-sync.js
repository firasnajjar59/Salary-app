// Native Android Direct Calendar Sync (CalendarContract via SalaryNativeBridge)
(function(){
  const STORAGE_KEY = 'salaryApp.nativeCalendar.v1';
  const SHIFTS_KEY = 'salaryApp.shifts.v1';

  let _autoSyncTimer = null;
  let _syncInFlight = false;
  let _pendingAutoSync = false;
  let _lastPayloadHash = '';
  let _cachedCalendars = [];
  let _awaitingPickerConnect = false;
  let _awaitingDisconnectConfirm = false;

  function loadConfig(){
    try{
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        connected: !!raw.connected,
        calendarId: String(raw.calendarId || ''),
        calendarName: String(raw.calendarName || ''),
        accountName: String(raw.accountName || ''),
        autoSync: raw.autoSync !== false,
        lastSyncAt: Number(raw.lastSyncAt || 0),
        lastSyncCount: Number(raw.lastSyncCount || 0),
        lastSyncSummary: String(raw.lastSyncSummary || '')
      };
    }catch(_){
      return {
        connected: false,
        calendarId: '',
        calendarName: '',
        accountName: '',
        autoSync: true,
        lastSyncAt: 0,
        lastSyncCount: 0,
        lastSyncSummary: ''
      };
    }
  }

  function saveConfig(cfg){
    try{
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    }catch(_){}
  }

  function getBridge(){
    return window.SalaryNativeBridge || null;
  }

  function isNativeEnv(){
    const b = getBridge();
    return !!(b && typeof b.isNative === 'function' && b.isNative());
  }

  function isSupported(){
    const b = getBridge();
    return !!(b && typeof b.isCalendarSyncSupported === 'function' && b.isCalendarSyncSupported());
  }

  function readShiftsList(){
    try{
      if(typeof window.shifts !== 'undefined' && Array.isArray(window.shifts)){
        return window.shifts;
      }
      const raw = JSON.parse(localStorage.getItem(SHIFTS_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    }catch(_){
      return [];
    }
  }

  function parseHmTotalMinutes(hm){
    const m = String(hm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if(!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if(Number.isNaN(h) || Number.isNaN(min) || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  function datePlusMinutesMs(dateIso, totalMinutes){
    const parts = String(dateIso || '').split('-').map(Number);
    if(parts.length !== 3 || parts.some(Number.isNaN)) return 0;
    const dt = new Date(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0);
    dt.setMinutes(totalMinutes);
    const ms = dt.getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }

  function buildRangeMs(dateIso, startHm, endHm){
    const sMin = parseHmTotalMinutes(startHm);
    let eMin = parseHmTotalMinutes(endHm);
    if(sMin === null) return null;
    if(eMin === null) eMin = sMin + 60;
    if(eMin <= sMin){
      eMin += 24 * 60;
    }
    const startMs = datePlusMinutesMs(dateIso, sMin);
    const endMs = datePlusMinutesMs(dateIso, eMin);
    if(!startMs || !endMs || endMs <= startMs) return null;
    return { startMs, endMs };
  }

  function fmtDisplayHm(hm){
    const total = parseHmTotalMinutes(hm);
    if(total === null) return String(hm || '');
    const norm = ((total % 1440) + 1440) % 1440;
    const h = Math.floor(norm / 60);
    const m = norm % 60;
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
  }

  function buildCalendarEvents(shiftsList){
    const out = [];
    const list = Array.isArray(shiftsList) ? shiftsList : [];

    for(const sh of list){
      if(!sh || !sh.id || !sh.date) continue;
      const isLeave = (typeof window.isLeaveShift === 'function')
        ? window.isLeaveShift(sh)
        : (sh.dayType === 'sick' || sh.dayType === 'vacation');

      if(isLeave){
        // Sick & Vacation days: 1-hour event from 08:00 to 09:00, NO notifications
        const range = buildRangeMs(sh.date, '08:00', '09:00');
        if(!range) continue;
        const lbl = (typeof window.leaveTypeLabel === 'function')
          ? window.leaveTypeLabel(sh.dayType)
          : (sh.dayType === 'sick' ? 'יום מחלה' : 'יום חופש');
        const icon = sh.dayType === 'sick' ? '🩺' : '🌴';
        let pctText = '';
        try{
          if(typeof window.calcShift === 'function'){
            const c = window.calcShift(sh);
            if(c && Number.isFinite(Number(c.leavePayPct))){
              pctText = ` · תשלום ${c.leavePayPct}%`;
            }
          }
        }catch(_){}
        const descLines = [`סוג: ${lbl}${pctText}`];
        if(sh.notes) descLines.push(`הערות: ${sh.notes}`);

        out.push({
          syncKey: String(sh.id),
          title: `${icon} ${lbl}`,
          location: '',
          description: descLines.join('\n'),
          startMs: range.startMs,
          endMs: range.endMs
        });
        continue;
      }

      const dd = (sh.ddType && sh.ddNumber !== '' && sh.ddNumber !== undefined && sh.ddNumber !== null)
        ? (typeof window.displayDdNumber === 'function'
            ? window.displayDdNumber(sh.ddType, sh.ddNumber)
            : `${String(sh.ddType).toUpperCase()}${sh.ddNumber}`)
        : '';
      const lineKey = typeof window.shiftLine === 'function' ? window.shiftLine(sh) : (sh.line || 'red');
      const lineName = typeof window.lineLabel === 'function' ? window.lineLabel(lineKey) : lineKey;
      const route = typeof window.shiftRouteEndpoints === 'function'
        ? window.shiftRouteEndpoints(sh)
        : { start: sh.startPoint || '', end: sh.endPoint || '' };
      const location = (route?.start && route?.end)
        ? `${route.start} ← ${route.end}`
        : (route?.start || route?.end || '');

      const hasTwoSplitParts = sh.dayType === 'split'
        && !sh.splitDidNotReturn
        && !!sh.splitEnd1
        && !!sh.splitStart2
        && !!sh.splitEnd2;

      if(hasTwoSplitParts){
        const r1 = buildRangeMs(sh.date, sh.start || '06:00', sh.splitEnd1);
        const r2 = buildRangeMs(sh.date, sh.splitStart2, sh.splitEnd2);
        const baseTitle = dd ? `משמרת ${dd}` : 'משמרת';
        const splitSummary = `משמרת פיצול: ${fmtDisplayHm(sh.start)}–${fmtDisplayHm(sh.splitEnd1)} / ${fmtDisplayHm(sh.splitStart2)}–${fmtDisplayHm(sh.splitEnd2)}`;

        if(r1){
          const desc1 = [];
          if(dd) desc1.push(`סידור: ${dd} (קו ${lineName})`);
          desc1.push(splitSummary);
          if(location) desc1.push(`מסלול: ${location}`);
          if(sh.notes) desc1.push(`הערות: ${sh.notes}`);
          out.push({
            syncKey: `${sh.id}:p1`,
            title: `${baseTitle} (חלק א׳ · קו ${lineName})`,
            location,
            description: desc1.join('\n'),
            startMs: r1.startMs,
            endMs: r1.endMs
          });
        }
        if(r2){
          const desc2 = [];
          if(dd) desc2.push(`סידור: ${dd} (קו ${lineName})`);
          desc2.push(splitSummary);
          if(location) desc2.push(`מסלול: ${location}`);
          if(sh.notes) desc2.push(`הערות: ${sh.notes}`);
          out.push({
            syncKey: `${sh.id}:p2`,
            title: `${baseTitle} (חלק ב׳ · קו ${lineName})`,
            location,
            description: desc2.join('\n'),
            startMs: r2.startMs,
            endMs: r2.endMs
          });
        }
        continue;
      }

      const startHm = sh.start || '08:00';
      const endHm = (sh.dayType === 'split' && sh.splitEnd1) ? sh.splitEnd1 : (sh.end || startHm);
      const range = buildRangeMs(sh.date, startHm, endHm);
      if(!range) continue;

      const title = dd ? `משמרת ${dd} (קו ${lineName})` : `משמרת · קו ${lineName}`;
      const descLines = [];
      if(dd) descLines.push(`סידור: ${dd} (קו ${lineName})`);
      descLines.push(`שעות: ${fmtDisplayHm(startHm)}–${fmtDisplayHm(endHm)}`);
      if(location) descLines.push(`מסלול: ${location}`);
      if(sh.notes) descLines.push(`הערות: ${sh.notes}`);

      out.push({
        syncKey: String(sh.id),
        title,
        location,
        description: descLines.join('\n'),
        startMs: range.startMs,
        endMs: range.endMs
      });
    }

    return out;
  }

  function formatSyncTimestamp(ts){
    if(!ts) return '';
    try{
      const d = new Date(ts);
      return d.toLocaleString('he-IL', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    }catch(_){
      return '';
    }
  }

  function calendarOptionLabel(cal){
    const name = String(cal.displayName || `יומן #${cal.id}`);
    const acct = String(cal.accountName || '');
    const primary = cal.isPrimary ? ' · ראשי' : '';
    if(acct && acct.toLowerCase() !== name.toLowerCase()){
      return `${name} (${acct})${primary}`;
    }
    return `${name}${primary}`;
  }

  function setStatusMessage(msg, isError = false){
    const el = document.getElementById('nativeCalendarStatusText');
    if(!el) return;
    el.textContent = msg;
    el.style.color = isError ? 'var(--danger)' : '';
  }

  function populateCalendarSelect(selectEl, calendars, selectedId){
    if(!selectEl) return;
    selectEl.innerHTML = '';
    for(const cal of calendars){
      const opt = document.createElement('option');
      opt.value = String(cal.id);
      opt.textContent = calendarOptionLabel(cal);
      if(selectedId && String(cal.id) === String(selectedId)){
        opt.selected = true;
      }
      selectEl.appendChild(opt);
    }
  }

  async function refreshUi(){
    const card = document.getElementById('nativeCalendarSettingsCard');
    if(!card) return;

    const nativeEnv = isNativeEnv();
    if(!nativeEnv){
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');

    const badge = document.getElementById('nativeCalendarBadge');
    const upgradeNotice = document.getElementById('nativeCalendarUpgradeNotice');
    const bodyControls = document.getElementById('nativeCalendarControlsWrap');
    const connectBtn = document.getElementById('nativeCalendarConnectBtn');
    const pickerWrap = document.getElementById('nativeCalendarPickerWrap');
    const pickerSelect = document.getElementById('nativeCalendarPickerSelect');
    const connectedWrap = document.getElementById('nativeCalendarConnectedWrap');
    const activeCalSelect = document.getElementById('nativeCalendarActiveSelect');
    const autoToggle = document.getElementById('nativeCalendarAutoToggle');
    const disconnectConfirm = document.getElementById('nativeCalendarDisconnectConfirm');

    if(!isSupported()){
      if(upgradeNotice) upgradeNotice.classList.remove('hidden');
      if(bodyControls) bodyControls.classList.add('hidden');
      if(badge){
        badge.textContent = 'נדרש עדכון APK';
        badge.className = 'filter-count';
      }
      return;
    }

    if(upgradeNotice) upgradeNotice.classList.add('hidden');
    if(bodyControls) bodyControls.classList.remove('hidden');

    const cfg = loadConfig();

    if(cfg.connected && cfg.calendarId){
      _awaitingPickerConnect = false;
      if(connectBtn) connectBtn.classList.add('hidden');
      if(pickerWrap) pickerWrap.classList.add('hidden');
      if(connectedWrap) connectedWrap.classList.remove('hidden');
      if(disconnectConfirm){
        disconnectConfirm.classList.toggle('hidden', !_awaitingDisconnectConfirm);
      }
      if(autoToggle) autoToggle.checked = cfg.autoSync !== false;

      if(badge){
        badge.textContent = cfg.autoSync !== false ? 'מחובר · אוטומטי' : 'מחובר · ידני';
        badge.className = 'filter-count';
      }

      if(activeCalSelect){
        const cals = _cachedCalendars.length
          ? _cachedCalendars
          : [{ id: cfg.calendarId, displayName: cfg.calendarName || `יומן #${cfg.calendarId}`, accountName: cfg.accountName || '' }];
        populateCalendarSelect(activeCalSelect, cals, cfg.calendarId);
      }

      const modeLabel = cfg.autoSync !== false ? 'סנכרון אוטומטי פעיל' : 'מצב ידני (ללא סנכרון אוטומטי)';
      const when = formatSyncTimestamp(cfg.lastSyncAt);
      const calLabel = cfg.calendarName || `יומן #${cfg.calendarId}`;
      const details = [
        `יומן מחובר: ${calLabel}`,
        modeLabel,
        when ? `סנכרון אחרון: ${when} (${cfg.lastSyncCount} אירועים)` : ''
      ].filter(Boolean).join(' · ');
      setStatusMessage(details, false);

      // Refresh calendar list quietly in background if empty
      if(!_cachedCalendars.length){
        const b = getBridge();
        b.calendarListCalendars().then(res => {
          if(res?.ok && Array.isArray(res.calendars) && res.calendars.length){
            _cachedCalendars = res.calendars;
            if(activeCalSelect){
              populateCalendarSelect(activeCalSelect, _cachedCalendars, loadConfig().calendarId);
            }
          }
        }).catch(()=>{});
      }
    }else{
      _awaitingDisconnectConfirm = false;
      if(connectedWrap) connectedWrap.classList.add('hidden');
      if(disconnectConfirm) disconnectConfirm.classList.add('hidden');
      if(badge){
        badge.textContent = 'לא מחובר';
        badge.className = 'filter-count';
      }

      if(_awaitingPickerConnect && _cachedCalendars.length){
        if(connectBtn) connectBtn.classList.add('hidden');
        if(pickerWrap) pickerWrap.classList.remove('hidden');
        populateCalendarSelect(pickerSelect, _cachedCalendars, _cachedCalendars[0]?.id || '');
        setStatusMessage('בחר את היומן שאליו תרצה לסנכרן את המשמרות ולחץ «אשר וחבר».', false);
      }else{
        if(connectBtn) connectBtn.classList.remove('hidden');
        if(pickerWrap) pickerWrap.classList.add('hidden');
        setStatusMessage('היומן עדיין לא מחובר. בחיבור היומן הסנכרון האוטומטי מופעל כברירת מחדל (ניתן לעבור למצב ידני בכל עת).', false);
      }
    }
  }

  async function syncNow(opts = {}){
    const interactive = !!opts.interactive;
    const forceUpdate = !!opts.forceUpdate;
    const cfg = loadConfig();
    if(!cfg.connected || !cfg.calendarId){
      if(interactive) setStatusMessage('חבר קודם יומן כדי לסנכרן.', true);
      return { ok: false, reason: 'not_connected' };
    }
    if(!isSupported()){
      return { ok: false, reason: 'unsupported' };
    }

    const events = buildCalendarEvents(readShiftsList());
    const payloadHash = `${cfg.calendarId}|${JSON.stringify(events)}`;
    if(!interactive && !forceUpdate && payloadHash === _lastPayloadHash){
      return { ok: true, skipped: true };
    }

    if(_syncInFlight){
      _pendingAutoSync = true;
      return { ok: true, queued: true };
    }

    _syncInFlight = true;
    const syncBtn = document.getElementById('nativeCalendarSyncNowBtn');
    if(interactive && syncBtn){
      syncBtn.disabled = true;
      syncBtn.textContent = '⏳ מסנכרן...';
    }
    if(interactive){
      setStatusMessage('מסנכרן משמרות ליומן...', false);
    }

    try{
      const b = getBridge();
      let st = await b.calendarStatus();
      if(!st?.granted){
        if(!interactive){
          setStatusMessage('הרשאת היומן בוטלה בהגדרות הטלפון — לחץ «סנכרן עכשיו» כדי לאשר מחדש.', true);
          return { ok: false, reason: 'permission_denied' };
        }
        st = await b.calendarRequestPermission();
        if(!st?.granted){
          setStatusMessage('לא ניתנה הרשאת גישה ליומן במכשיר.', true);
          return { ok: false, reason: 'permission_denied' };
        }
      }

      const res = await b.calendarSyncEvents({
        calendarId: cfg.calendarId,
        events,
        pruneMissing: true,
        forceUpdate
      });

      if(res?.ok){
        _lastPayloadHash = payloadHash;
        const nextCfg = loadConfig();
        nextCfg.lastSyncAt = Date.now();
        nextCfg.lastSyncCount = Number(res.total || events.length);
        const parts = [];
        if(res.created) parts.push(`${res.created} נוספו`);
        if(res.updated) parts.push(`${res.updated} עודכנו`);
        if(res.deleted) parts.push(`${res.deleted} הוסרו`);
        nextCfg.lastSyncSummary = parts.length ? parts.join(' · ') : 'הכל מעודכן';
        saveConfig(nextCfg);
        refreshUi();

        if(interactive){
          if(typeof window.hapticFeedback === 'function') window.hapticFeedback('success');
          setStatusMessage(`סונכרנו ${nextCfg.lastSyncCount} אירועים ליומן (${nextCfg.lastSyncSummary}).`, false);
        }
        return res;
      }else{
        const err = res?.error || 'שגיאה בסנכרון היומן';
        if(interactive) setStatusMessage(`שגיאה בסנכרון: ${err}`, true);
        return { ok: false, error: err };
      }
    }catch(e){
      if(interactive) setStatusMessage('אירעה שגיאה בסנכרון ליומן.', true);
      return { ok: false, error: String(e?.message || e) };
    }finally{
      _syncInFlight = false;
      if(interactive && syncBtn){
        syncBtn.disabled = false;
        syncBtn.textContent = '🔄 סנכרן עכשיו';
      }
      if(_pendingAutoSync){
        _pendingAutoSync = false;
        scheduleAutoSync(true);
      }
    }
  }

  function scheduleAutoSync(immediate = false){
    const cfg = loadConfig();
    if(!cfg.connected || !cfg.calendarId || cfg.autoSync === false) return;
    if(!isSupported()) return;
    if(_autoSyncTimer) clearTimeout(_autoSyncTimer);
    _autoSyncTimer = setTimeout(() => {
      _autoSyncTimer = null;
      syncNow({ interactive: false, forceUpdate: false });
    }, immediate ? 150 : 900);
  }

  async function finalizeConnect(calendarId){
    const cal = _cachedCalendars.find(c => String(c.id) === String(calendarId))
      || { id: String(calendarId), displayName: `יומן #${calendarId}`, accountName: '' };

    const cfg = {
      connected: true,
      calendarId: String(cal.id),
      calendarName: String(cal.displayName || `יומן #${cal.id}`),
      accountName: String(cal.accountName || ''),
      autoSync: true, // Default ON when connecting!
      lastSyncAt: 0,
      lastSyncCount: 0,
      lastSyncSummary: ''
    };
    _awaitingPickerConnect = false;
    _awaitingDisconnectConfirm = false;
    _lastPayloadHash = '';
    saveConfig(cfg);
    refreshUi();
    await syncNow({ interactive: true, forceUpdate: false });
  }

  async function startConnectFlow(){
    if(!isSupported()){
      refreshUi();
      return;
    }
    const b = getBridge();
    setStatusMessage('מבקש הרשאת גישה ליומן...', false);
    const perm = await b.calendarRequestPermission();
    if(!perm?.granted){
      setStatusMessage('יש לאשר גישה ליומן כדי לחבר את המשמרות ליומן הטלפון.', true);
      return;
    }

    setStatusMessage('טוען יומנים זמינים במכשיר...', false);
    const listRes = await b.calendarListCalendars();
    const calendars = Array.isArray(listRes?.calendars) ? listRes.calendars : [];
    _cachedCalendars = calendars;

    if(!calendars.length){
      setStatusMessage('לא נמצא יומן שניתן לכתוב אליו במכשיר. ודא שחשבון Google Calendar מסונכרן במכשיר.', true);
      return;
    }

    if(calendars.length === 1){
      await finalizeConnect(calendars[0].id);
      return;
    }

    _awaitingPickerConnect = true;
    refreshUi();
  }

  async function switchCalendar(newCalendarId){
    const cfg = loadConfig();
    if(!cfg.connected || !newCalendarId || String(newCalendarId) === String(cfg.calendarId)) return;
    const oldCalendarId = cfg.calendarId;
    const cal = _cachedCalendars.find(c => String(c.id) === String(newCalendarId));

    // Cleanly remove Mahberet events from previous calendar before switching
    const b = getBridge();
    if(oldCalendarId){
      await b.calendarClearAll(oldCalendarId).catch(()=>{});
    }

    cfg.calendarId = String(newCalendarId);
    cfg.calendarName = String(cal?.displayName || `יומן #${newCalendarId}`);
    cfg.accountName = String(cal?.accountName || '');
    cfg.lastSyncAt = 0;
    _lastPayloadHash = '';
    saveConfig(cfg);
    refreshUi();
    await syncNow({ interactive: true, forceUpdate: true });
  }

  function setAutoSyncEnabled(enabled){
    const cfg = loadConfig();
    if(!cfg.connected) return;
    cfg.autoSync = !!enabled;
    saveConfig(cfg);
    refreshUi();
    if(cfg.autoSync){
      scheduleAutoSync(true);
    }
  }

  async function disconnectCalendar(removeEvents){
    const cfg = loadConfig();
    const oldCalId = cfg.calendarId;
    const b = getBridge();
    let deletedCount = 0;

    if(oldCalId && isSupported()){
      if(removeEvents){
        setStatusMessage('מוחק אירועי מחברת מהיומן ומנתק...', false);
        const res = await b.calendarClearAll(oldCalId).catch(() => ({ ok: false }));
        deletedCount = Number(res?.deleted || 0);
      }else{
        await b.calendarForgetMapping(oldCalId).catch(()=>{});
      }
    }

    _awaitingDisconnectConfirm = false;
    _awaitingPickerConnect = false;
    _lastPayloadHash = '';
    saveConfig({
      connected: false,
      calendarId: '',
      calendarName: '',
      accountName: '',
      autoSync: true,
      lastSyncAt: 0,
      lastSyncCount: 0,
      lastSyncSummary: ''
    });
    refreshUi();
    if(typeof window.hapticFeedback === 'function') window.hapticFeedback('light');
    if(removeEvents){
      setStatusMessage(`היומן נותק והוסרו ${deletedCount} אירועים שנוצרו מ"מחברת".`, false);
    }else{
      setStatusMessage('היומן נותק. האירועים הקיימים נשארו ביומן הטלפון.', false);
    }
  }

  function bindUi(){
    const connectBtn = document.getElementById('nativeCalendarConnectBtn');
    const pickerConfirmBtn = document.getElementById('nativeCalendarPickerConfirmBtn');
    const pickerCancelBtn = document.getElementById('nativeCalendarPickerCancelBtn');
    const pickerSelect = document.getElementById('nativeCalendarPickerSelect');
    const activeCalSelect = document.getElementById('nativeCalendarActiveSelect');
    const autoToggle = document.getElementById('nativeCalendarAutoToggle');
    const syncNowBtn = document.getElementById('nativeCalendarSyncNowBtn');
    const disconnectBtn = document.getElementById('nativeCalendarDisconnectBtn');
    const disconnectKeepBtn = document.getElementById('nativeCalendarDisconnectKeepBtn');
    const disconnectDeleteBtn = document.getElementById('nativeCalendarDisconnectDeleteBtn');
    const disconnectCancelBtn = document.getElementById('nativeCalendarDisconnectCancelBtn');

    if(connectBtn && !connectBtn.__bound){
      connectBtn.__bound = true;
      connectBtn.addEventListener('click', () => startConnectFlow());
    }
    if(pickerConfirmBtn && !pickerConfirmBtn.__bound){
      pickerConfirmBtn.__bound = true;
      pickerConfirmBtn.addEventListener('click', () => {
        const id = pickerSelect?.value || _cachedCalendars[0]?.id || '';
        if(id) finalizeConnect(id);
      });
    }
    if(pickerCancelBtn && !pickerCancelBtn.__bound){
      pickerCancelBtn.__bound = true;
      pickerCancelBtn.addEventListener('click', () => {
        _awaitingPickerConnect = false;
        refreshUi();
      });
    }
    if(activeCalSelect && !activeCalSelect.__bound){
      activeCalSelect.__bound = true;
      activeCalSelect.addEventListener('change', () => {
        switchCalendar(activeCalSelect.value);
      });
    }
    if(autoToggle && !autoToggle.__bound){
      autoToggle.__bound = true;
      autoToggle.addEventListener('change', () => {
        setAutoSyncEnabled(autoToggle.checked);
      });
    }
    if(syncNowBtn && !syncNowBtn.__bound){
      syncNowBtn.__bound = true;
      syncNowBtn.addEventListener('click', () => {
        syncNow({ interactive: true, forceUpdate: false });
      });
    }
    if(disconnectBtn && !disconnectBtn.__bound){
      disconnectBtn.__bound = true;
      disconnectBtn.addEventListener('click', () => {
        _awaitingDisconnectConfirm = true;
        refreshUi();
      });
    }
    if(disconnectKeepBtn && !disconnectKeepBtn.__bound){
      disconnectKeepBtn.__bound = true;
      disconnectKeepBtn.addEventListener('click', () => disconnectCalendar(false));
    }
    if(disconnectDeleteBtn && !disconnectDeleteBtn.__bound){
      disconnectDeleteBtn.__bound = true;
      disconnectDeleteBtn.addEventListener('click', () => disconnectCalendar(true));
    }
    if(disconnectCancelBtn && !disconnectCancelBtn.__bound){
      disconnectCancelBtn.__bound = true;
      disconnectCancelBtn.addEventListener('click', () => {
        _awaitingDisconnectConfirm = false;
        refreshUi();
      });
    }
  }

  function init(){
    bindUi();
    refreshUi();
    window.addEventListener('salary-shift-changed', () => scheduleAutoSync(false));
  }

  window.NativeCalendarSync = {
    init,
    refreshUi,
    loadConfig,
    buildCalendarEvents,
    startConnectFlow,
    syncNow,
    scheduleAutoSync,
    setAutoSyncEnabled,
    disconnectCalendar
  };

  if(typeof document !== 'undefined'){
    if(document.readyState === 'loading'){
      document.addEventListener('DOMContentLoaded', () => setTimeout(init, 140));
    }else{
      setTimeout(init, 140);
    }
  }
})();
