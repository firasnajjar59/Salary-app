/* Android Native Bridge (Capacitor) — transparent no-op on Web/PWA/iOS */
(function(){
  'use strict';

  function getPlugin(){
    try{
      if(typeof window === 'undefined') return null;
      const cap = window.Capacitor;
      if(!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
      return cap.Plugins?.SalaryNative || null;
    }catch(_){
      return null;
    }
  }

  function isNative(){
    return !!getPlugin();
  }

  let _lastSyncHash = '';
  let _lastAlarmsHash = '';
  let _permissionsRequested = false;
  let _lastActionKey = '';
  let _lastActionAt = 0;
  let _storageSyncTimer = null;

  function haptic(kind = 'tap', strength = 3){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.haptic !== 'function') return false;
    const clamped = Math.max(1, Math.min(10, Math.round(Number(strength) || 3)));
    try{
      plugin.haptic({ kind: String(kind || 'tap'), strength: clamped }).catch(()=>{});
      return true;
    }catch(_){
      return false;
    }
  }

  function printHtml(html, title = 'מחברת — דוח PDF'){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.printHtml !== 'function') return false;
    try{
      // Remove auto-window.print script so Android PrintManager controls printing cleanly
      const cleanHtml = String(html || '').replace(/<script>[\s\S]*?window\.print\(\)[\s\S]*?<\/script>/gi, '');
      plugin.printHtml({ html: cleanHtml, title: String(title || 'מחברת — דוח PDF') }).catch(err => {
        console.warn('Native print failed:', err);
      });
      return true;
    }catch(_){
      return false;
    }
  }

  async function exportPdfFromHtml(html, title = 'mahberet-report', action = 'view'){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.exportPdfFromHtml !== 'function') return { ok: false, error: 'unavailable' };
    try{
      const cleanHtml = String(html || '').replace(/<script>[\s\S]*?window\.print\(\)[\s\S]*?<\/script>/gi, '');
      return await plugin.exportPdfFromHtml({
        html: cleanHtml,
        title: String(title || 'mahberet-report'),
        action: String(action || 'view')
      });
    }catch(err){
      return { ok: false, error: String(err?.message || err || 'pdf_failed') };
    }
  }

  async function biometricAvailable(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.biometricCheck !== 'function') return false;
    try{
      const res = await plugin.biometricCheck();
      return !!(res && res.available);
    }catch(_){
      return false;
    }
  }

  async function biometricAuthenticate(title = 'פתיחת מחברת', subtitle = 'אמת זהות באמצעות טביעת אצבע, זיהוי פנים או קוד מכשיר'){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.biometricAuthenticate !== 'function') return { ok: false, reason: 'unavailable' };
    try{
      return await plugin.biometricAuthenticate({ title, subtitle });
    }catch(err){
      return { ok: false, reason: String(err?.message || err || 'cancelled') };
    }
  }

  async function getAppVersion(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.getAppVersion !== 'function') return null;
    try{
      return await plugin.getAppVersion();
    }catch(_){
      return null;
    }
  }

  async function checkForUpdate(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.checkForUpdate !== 'function') return null;
    try{
      return await plugin.checkForUpdate({});
    }catch(err){
      return { hasUpdate: false, error: String(err?.message || err || 'check_failed') };
    }
  }

  async function downloadAndInstallApk(url){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.downloadAndInstallApk !== 'function') return { started: false, error: 'unavailable' };
    try{
      return await plugin.downloadAndInstallApk(url ? { url } : {});
    }catch(err){
      return { started: false, error: String(err?.message || err || 'download_failed') };
    }
  }

  async function saveAndShareFile(filename, content, mimeType = 'application/json', opts = {}){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.saveAndShareFile !== 'function') return null;
    try{
      return await plugin.saveAndShareFile({
        filename: String(filename || 'export.json'),
        content: String(content || ''),
        mimeType: String(mimeType || 'application/octet-stream'),
        share: opts.share !== false,
        saveToDownloads: opts.saveToDownloads !== false
      });
    }catch(err){
      return { ok: false, error: String(err?.message || err || 'save_failed') };
    }
  }

  async function googleDriveAuth(opts = {}){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.googleDriveAuth !== 'function') return { ok: false, reason: 'unavailable' };
    try{
      return await plugin.googleDriveAuth({
        interactive: opts.interactive !== false,
        forceConsent: !!opts.forceConsent,
        scope: opts.scope || 'https://www.googleapis.com/auth/drive.appdata'
      });
    }catch(err){
      return { ok: false, reason: String(err?.message || err || 'auth_failed') };
    }
  }

  async function googleDriveClearToken(full = false){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.googleDriveClearToken !== 'function') return;
    try{
      await plugin.googleDriveClearToken({ full: !!full });
    }catch(_){}
  }

  async function checkWebOtaUpdate(currentWebVersion){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.checkWebOtaUpdate !== 'function') return null;
    try{
      const ver = Number(currentWebVersion || window.APP_VERSION || 0) || 0;
      return await plugin.checkWebOtaUpdate({ currentWebVersion: ver });
    }catch(err){
      return { hasUpdate: false, error: String(err?.message || err || 'ota_check_failed') };
    }
  }

  async function applyWebOtaUpdate(info){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.applyWebOtaUpdate !== 'function') return { ok: false, error: 'unavailable' };
    try{
      return await plugin.applyWebOtaUpdate({
        remoteWebVersion: Number(info?.remoteWebVersion || 0),
        remoteDisplayVersion: String(info?.remoteDisplayVersion || ''),
        baseUrl: String(info?.baseUrl || ''),
        otaFiles: Array.isArray(info?.otaFiles) ? info.otaFiles : []
      });
    }catch(err){
      return { ok: false, error: String(err?.message || err || 'ota_failed') };
    }
  }

  async function resetWebOta(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.resetWebOta !== 'function') return { ok: false };
    try{
      return await plugin.resetWebOta({});
    }catch(_){
      return { ok: false };
    }
  }

  function ltrRange(a, b){
    if(!a && !b) return '';
    return `\u2066${a || ''}–${b || ''}\u2069`;
  }

  function buildLiveStateSnapshot(){
    const shiftsList = typeof window.getAllShifts === 'function' ? window.getAllShifts() : [];
    const todayIso = typeof window.localDateIso === 'function'
      ? window.localDateIso()
      : new Date().toISOString().slice(0, 10);
    const yesterdayIso = typeof window.localDateIso === 'function'
      ? window.localDateIso(new Date(Date.now() - 86400000))
      : new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    const activeRec = typeof window.activeTripRecord === 'function' ? window.activeTripRecord() : null;
    const liveNow = typeof window.currentLiveShift === 'function' ? window.currentLiveShift() : null;

    // Exact same priority as #todayDashboard:
    // 1. Shift with an actively running trip
    // 2. Shift that is currently live right now (handles 2 shifts on the same day!)
    // 3. Today's shift that still has an unstarted planned trip
    // 4. First non-leave shift today / any shift today / overnight yesterday shift with unstarted trip
    let sh = activeRec?.shift || liveNow || null;
    if(!sh){
      const todays = shiftsList
        .filter(x => x && x.date === todayIso && !(x.dayType === 'sick' || x.dayType === 'vacation'))
        .sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
      const withUpcomingTrip = todays.find(x => typeof window.nextUnstartedPlannedTrip === 'function' && window.nextUnstartedPlannedTrip(x));
      sh = withUpcomingTrip || todays[todays.length - 1] || shiftsList.find(x => x && x.date === todayIso) || null;
    }
    if(!sh){
      const yShift = shiftsList.find(x => x && x.date === yesterdayIso && typeof window.nextUnstartedPlannedTrip === 'function' && window.nextUnstartedPlannedTrip(x));
      if(yShift) sh = yShift;
    }

    const activeTripNotifEnabled = typeof window.isActiveTripNotifEnabled === 'function'
      ? window.isActiveTripNotifEnabled()
      : true;
    const tileStats = typeof window.getWidgetTileStats === 'function'
      ? window.getWidgetTileStats()
      : {};

    if(!sh){
      return {
        hasShift: false,
        shiftLiveNow: false,
        shiftId: '',
        shiftDate: todayIso,
        shiftLabel: 'אין משמרת היום',
        shiftTimes: '',
        lineLabel: '',
        extraLoopType: 'none',
        nightLineType: 'none',
        activeTrip: null,
        nextTrip: null,
        upcomingTrips: [],
        completedTrips: 0,
        totalTrips: 0,
        activeTripNotifEnabled,
        tileStats
      };
    }

    const trips = typeof window.normalizedTrips === 'function' ? window.normalizedTrips(sh) : (Array.isArray(sh.trips) ? sh.trips : []);
    const active = activeRec && activeRec.shift?.id === sh.id
      ? activeRec.trip
      : (trips.find(t => t && t.active && !t.endTime) || null);
    const next = typeof window.nextUnstartedPlannedTrip === 'function' ? window.nextUnstartedPlannedTrip(sh) : null;
    const completedTrips = trips.filter(t => t && t.endTime && !t.active).length;

    const ddLabel = sh.ddNumber ? `${String(sh.ddType || 'DD').toUpperCase()}${sh.ddNumber}` : '';
    const shiftTimes = (sh.start || sh.end) ? ltrRange(sh.start, sh.end) : '';
    const shiftLabel = [ddLabel, shiftTimes].filter(Boolean).join(' · ') || 'משמרת היום';
    const lineLabel = typeof window.lineLabelHe === 'function' && typeof window.shiftLine === 'function'
      ? window.lineLabelHe(window.shiftLine(sh))
      : '';
    const extraLoopType = sh.extraLoopType || (sh.extraLoop ? 'full' : 'none');
    const nightLineType = sh.nightLineType || (sh.nightLine2 ? 'to2' : (sh.nightLine3 ? 'to3' : 'none'));

    const toEpochMs = (dateStr, hm, shiftStartHm) => {
      if(!dateStr || !hm) return 0;
      const [y, m, d] = String(dateStr).split('-').map(Number);
      const [hh, mm] = String(hm).split(':').map(Number);
      if(!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return 0;
      const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
      dt.setMinutes(hh * 60 + mm);
      const sMin = typeof window.hmToMinutes === 'function' ? window.hmToMinutes(shiftStartHm) : null;
      const tMin = hh * 60 + mm;
      if(sMin !== null && tMin < sMin && hh < 12){
        dt.setDate(dt.getDate() + 1);
      }
      return dt.getTime();
    };

    const nowMs = Date.now();
    const shiftStartMs = toEpochMs(sh.date, sh.start, sh.start);
    const shiftEndMs = toEpochMs(sh.date, sh.end, sh.start);
    const shiftLiveNow = Boolean(
      active
      || (liveNow && liveNow.id === sh.id)
      || (shiftStartMs > 0 && nowMs >= (shiftStartMs - 45 * 60000) && (shiftEndMs <= 0 || nowMs <= (shiftEndMs + 30 * 60000)))
    );

    const serializeTrip = (t) => ({
      id: String(t.id || ''),
      plannedStart: String(t.plannedStart || ''),
      plannedEnd: String(t.plannedEnd || ''),
      plannedStartEpochMs: toEpochMs(sh.date, t.plannedStart, sh.start),
      plannedEndEpochMs: toEpochMs(sh.date, t.plannedEnd, sh.start),
      startPoint: String(t.startPoint || ''),
      endPoint: String(t.endPoint || ''),
      route: [t.startPoint, t.endPoint].filter(Boolean).join(' ← '),
      rb: String(t.rb || t.plannedRb || ''),
      trainNumber: String(t.trainNumber || ''),
      isEmpty: typeof window.isEmptyTrip === 'function' ? window.isEmptyTrip(t) : false
    });

    const activeObj = active ? {
      ...serializeTrip(active),
      startTime: String(active.startTime || ''),
      startEpochMs: toEpochMs(sh.date, active.startTime, sh.start)
    } : null;

    const upcomingTrips = trips
      .filter(t => t && !t.startTime && !t.endTime && !t.active && (!active || t.id !== active.id))
      .map(serializeTrip);

    const nextObj = next ? serializeTrip(next) : (upcomingTrips[0] || null);

    return {
      hasShift: true,
      shiftLiveNow,
      shiftId: String(sh.id || ''),
      shiftDate: String(sh.date || todayIso),
      shiftLabel,
      shiftTimes,
      lineLabel,
      extraLoopType,
      nightLineType,
      activeTrip: activeObj,
      nextTrip: nextObj,
      upcomingTrips,
      completedTrips,
      totalTrips: trips.length,
      activeTripNotifEnabled,
      tileStats
    };
  }

  function buildUpcomingAlarms(){
    const shiftsList = typeof window.getAllShifts === 'function' ? window.getAllShifts() : [];
    const settings = typeof window.readStoredSettings === 'function' ? window.readStoredSettings() : {};
    const notifPrefs = settings.notificationPreferences || {};
    const shiftReminderOn = !!notifPrefs.shift?.enabled;
    const shiftLeadMin = Math.max(1, Number(notifPrefs.shift?.leadMinutes || 60));
    const isSalaryOnly = typeof window.getAppMode === 'function' && window.getAppMode() === 'salary';
    const preTripOn = !isSalaryOnly && (typeof window.isPreTripNotifEnabled === 'function'
      ? window.isPreTripNotifEnabled()
      : (settings.preTripNotifEnabled !== false));

    const now = Date.now();
    const horizonShift = now + 14 * 86400 * 1000;
    const horizonTrip = now + 48 * 3600 * 1000;
    const alarms = [];

    const parseLocalDateTime = (dateStr, hm, refShiftStartHm = null) => {
      if(!dateStr || !hm) return null;
      const [y, m, d] = String(dateStr).split('-').map(Number);
      const [hh, mm] = String(hm).split(':').map(Number);
      if(!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return null;
      const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
      const mins = hh * 60 + mm;
      dt.setMinutes(mins);
      if(refShiftStartHm){
        const sMin = typeof window.hmToMinutes === 'function' ? window.hmToMinutes(refShiftStartHm) : null;
        if(sMin !== null && mins < sMin && hh < 12){
          dt.setDate(dt.getDate() + 1);
        }
      }
      return Number.isNaN(dt.getTime()) ? null : dt;
    };

    for(const sh of shiftsList){
      if(!sh || sh.dayType === 'sick' || sh.dayType === 'vacation') continue;

      if(shiftReminderOn && sh.date && sh.start){
        const startDt = parseLocalDateTime(sh.date, sh.start);
        if(startDt){
          const fireAt = startDt.getTime() - shiftLeadMin * 60000;
          if(fireAt > now + 5000 && fireAt <= horizonShift){
            const dd = sh.ddNumber ? `${String(sh.ddType || 'DD').toUpperCase()}${sh.ddNumber}` : '';
            const leadText = shiftLeadMin < 60
              ? `${shiftLeadMin} דקות`
              : (shiftLeadMin === 60 ? 'שעה' : (shiftLeadMin % 60 === 0 ? `${shiftLeadMin / 60} שעות` : `${shiftLeadMin} דקות`));
            alarms.push({
              id: `shift_${sh.id}`,
              kind: 'pre-shift',
              fireAtMs: fireAt,
              title: 'תזכורת למשמרת',
              body: `המשמרת שלך מתחילה בעוד ${leadText}${dd ? ' · ' + dd : ''} · ${sh.start}`,
              shiftId: String(sh.id || ''),
              tripId: ''
            });
          }
        }
      }

      if(preTripOn){
        const trips = typeof window.normalizedTrips === 'function' ? window.normalizedTrips(sh) : (Array.isArray(sh.trips) ? sh.trips : []);
        for(const t of trips){
          if(!t || !t.plannedStart || t.startTime || t.endTime) continue;
          const tDt = parseLocalDateTime(sh.date, t.plannedStart, sh.start);
          if(!tDt) continue;
          const fireAt = tDt.getTime() - 10 * 60000;
          if(fireAt > now + 5000 && fireAt <= horizonTrip){
            const route = [t.startPoint, t.endPoint].filter(Boolean).join(' ← ');
            const rb = t.rb || t.plannedRb || '';
            const bodyParts = [];
            if(route) bodyParts.push(route);
            if(t.plannedEnd) bodyParts.push(`עד ${t.plannedEnd}`);
            if(rb) bodyParts.push(rb);
            alarms.push({
              id: `trip_${sh.id}_${t.id}`,
              kind: 'pre-trip',
              fireAtMs: fireAt,
              title: `סיבוב מתחיל בעוד 10 דק׳ (${t.plannedStart})`,
              body: bodyParts.join(' · ') || 'הקש להתחלת הסיבוב המתוכנן',
              shiftId: String(sh.id || ''),
              tripId: String(t.id || '')
            });
          }
        }
      }
    }

    alarms.sort((a, b) => a.fireAtMs - b.fireAtMs);
    return alarms.slice(0, 60);
  }

  function syncLiveState(force = false){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.syncLiveState !== 'function') return false;
    try{
      const snap = buildLiveStateSnapshot();
      const hash = JSON.stringify(snap);
      if(!force && hash === _lastSyncHash) return true;
      _lastSyncHash = hash;
      plugin.syncLiveState(snap).catch(()=>{});
      return true;
    }catch(_){
      return false;
    }
  }

  function syncAlarms(force = false){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.syncAlarms !== 'function') return false;
    try{
      const alarms = buildUpcomingAlarms();
      const hash = JSON.stringify(alarms);
      if(!force && hash === _lastAlarmsHash) return true;
      _lastAlarmsHash = hash;
      plugin.syncAlarms({ alarms }).catch(()=>{});
      return true;
    }catch(_){
      return false;
    }
  }

  function syncAll(force = false){
    if(!isNative()) return false;
    syncLiveState(force);
    syncAlarms(force);
    return true;
  }

  function scheduleStorageSync(){
    if(_storageSyncTimer) clearTimeout(_storageSyncTimer);
    _storageSyncTimer = setTimeout(() => {
      _storageSyncTimer = null;
      syncAll(true);
    }, 45);
  }

  function installStorageAutoSync(){
    try{
      const origSetItem = Storage.prototype.setItem;
      if(origSetItem.__salaryNativeWrapped) return;
      const wrapped = function(key, val){
        origSetItem.call(this, key, val);
        if(this === window.localStorage && (key === 'salaryApp.shifts.v1' || key === 'salaryApp.settings.v1')){
          scheduleStorageSync();
          if(key === 'salaryApp.shifts.v1'){
            window.NativeCalendarSync?.scheduleAutoSync?.(false);
          }
        }
      };
      wrapped.__salaryNativeWrapped = true;
      Storage.prototype.setItem = wrapped;
    }catch(_){}
  }

  function handleNativeAction(payload){
    if(!payload || typeof payload !== 'object') return;
    const action = String(payload.action || '').trim();
    const shiftId = String(payload.shiftId || '').trim();
    const tripId = String(payload.tripId || '').trim();
    if(!action) return;

    // Deduplicate identical actions delivered within 2.5 seconds (prevents double-start alert!)
    const key = `${action}|${shiftId}|${tripId}`;
    const now = Date.now();
    if(key === _lastActionKey && (now - _lastActionAt) < 2500){
      return;
    }
    _lastActionKey = key;
    _lastActionAt = now;

    const run = () => {
      if(action === 'start-trip' && shiftId && tripId){
        // If this exact trip is already active, just open today cleanly without alert
        const active = typeof window.activeTripRecord === 'function' ? window.activeTripRecord() : null;
        if(active && active.shift?.id === shiftId && active.trip?.id === tripId){
          if(typeof window.showAppTab === 'function') window.showAppTab('todayDashboard');
          syncAll(true);
          return;
        }
        if(typeof window.startPlannedTripNow === 'function'){
          window.startPlannedTripNow(shiftId, tripId);
        }
      }else if(action === 'finish-trip' && shiftId && tripId){
        if(typeof window.finishActiveTripNow === 'function'){
          window.finishActiveTripNow(shiftId, tripId);
        }
      }else if(action === 'edit-trip' && shiftId){
        if(typeof window.showAppTab === 'function') window.showAppTab('todayDashboard');
        if(typeof window.openTripModal === 'function'){
          window.openTripModal(shiftId, tripId || '');
          setTimeout(() => {
            const trainInp = document.getElementById('tripTrainNumber');
            if(trainInp){
              try{ trainInp.focus(); trainInp.select(); }catch(_){}
            }
          }, 180);
        }
      }else if(action === 'open-report' && shiftId){
        if(typeof window.showAppTab === 'function') window.showAppTab('todayDashboard');
        if(typeof window.openReportModal === 'function'){
          setTimeout(() => window.openReportModal(shiftId, '', tripId || ''), 80);
        }
      }else if(action === 'open-approval' && shiftId){
        if(typeof window.showAppTab === 'function') window.showAppTab('todayDashboard');
        if(typeof window.openApprovalModal === 'function'){
          setTimeout(() => window.openApprovalModal(shiftId, '', tripId || ''), 80);
        }
      }else if(action === 'open-summary'){
        if(typeof window.showAppTab === 'function') window.showAppTab('summary');
      }else if(action === 'open-shifts'){
        if(typeof window.showAppTab === 'function') window.showAppTab('shifts');
      }else if(action === 'open-today'){
        if(typeof window.showAppTab === 'function') window.showAppTab('todayDashboard');
      }
      setTimeout(() => syncAll(true), 120);
    };

    if(document.readyState === 'complete') run();
    else setTimeout(run, 250);
  }

  async function initNativeBridge(){
    const plugin = getPlugin();
    if(!plugin) return;

    document.documentElement.classList.add('is-native-android');
    installStorageAutoSync();

    if(!_permissionsRequested && typeof plugin.requestPermissions === 'function'){
      _permissionsRequested = true;
      try{ await plugin.requestPermissions(); }catch(_){}
    }

    if(typeof plugin.addListener === 'function'){
      try{
        plugin.addListener('nativeAction', payload => handleNativeAction(payload));
      }catch(_){}
    }

    window.addEventListener('salaryNativeAction', ev => handleNativeAction(ev?.detail));

    try{
      if(typeof plugin.confirmWebOtaBoot === 'function'){
        plugin.confirmWebOtaBoot().catch(()=>{});
      }
    }catch(_){}

    let _pendingUpdateInfo = null;
    let _pendingOtaInfo = null;
    let _updateDownloading = false;
    let _lastUpdateCheckAt = 0;

    function setUpdateProgress(pct, noteText){
      const wrap = document.getElementById('updateProgressWrap');
      const fill = document.getElementById('updateProgressFill');
      const note = document.getElementById('updateBannerNote');
      const settingsStatus = document.getElementById('nativeAppUpdateStatus');
      if(wrap){
        if(pct >= 0) wrap.classList.remove('hidden');
        else wrap.classList.add('hidden');
      }
      if(fill && pct >= 0) fill.style.width = `${Math.max(2, Math.min(100, pct))}%`;
      if(note && noteText) note.textContent = noteText;
      if(settingsStatus && noteText) settingsStatus.textContent = noteText;
    }

    async function runApkInstall(){
      if(_updateDownloading) return;
      _updateDownloading = true;
      const btn = document.getElementById('applyUpdate');
      const settingsBtn = document.getElementById('installNativeUpdateBtn');
      if(btn){ btn.disabled = true; btn.textContent = 'מוריד עדכון...'; }
      if(settingsBtn){ settingsBtn.disabled = true; settingsBtn.textContent = 'מוריד עדכון...'; }
      setUpdateProgress(4, 'מוריד את העדכון החדש — כל הנתונים והמשמרות יישמרו...');
      try{
        const res = await downloadAndInstallApk(_pendingUpdateInfo?.apkUrl || '');
        if(res?.needsInstallPermission){
          setUpdateProgress(-1, 'אשר בהגדרות שנפתחו התקנת עדכונים מ״מחברת״, חזור לכאן ולחץ שוב על «עדכן עכשיו».');
        }else if(res?.started){
          setUpdateProgress(100, 'העדכון ירד! לחץ «עדכן» בחלון ההתקנה של אנדרואיד.');
        }else{
          setUpdateProgress(-1, 'שגיאה בהורדת העדכון. בדוק חיבור אינטרנט ונסה שוב.');
        }
      }finally{
        _updateDownloading = false;
        if(btn){ btn.disabled = false; btn.textContent = 'עדכן עכשיו'; }
        if(settingsBtn){ settingsBtn.disabled = false; settingsBtn.textContent = 'הורד והתקן עדכון'; }
      }
    }

    async function runWebOtaInstall(){
      if(_updateDownloading || !_pendingOtaInfo) return;
      _updateDownloading = true;
      const btn = document.getElementById('applyUpdate');
      const settingsBtn = document.getElementById('installNativeUpdateBtn');
      if(btn){ btn.disabled = true; btn.textContent = 'מעדכן...'; }
      if(settingsBtn){ settingsBtn.disabled = true; settingsBtn.textContent = 'מעדכן...'; }
      setUpdateProgress(8, 'מוריד עדכון מהיר (OTA) — כל הנתונים והמשמרות יישמרו...');
      try{
        const res = await applyWebOtaUpdate(_pendingOtaInfo);
        if(res?.ok){
          setUpdateProgress(100, 'העדכון הותקן! טוען מחדש את מחברת...');
        }else{
          setUpdateProgress(-1, 'שגיאה בעדכון המהיר. בדוק חיבור אינטרנט ונסה שוב.');
        }
      }finally{
        _updateDownloading = false;
        if(btn){ btn.disabled = false; btn.textContent = 'עדכן עכשיו'; }
        if(settingsBtn){ settingsBtn.disabled = false; settingsBtn.textContent = 'עדכן עכשיו (OTA)'; }
      }
    }

    async function checkNativeAppUpdate(interactive = false){
      _lastUpdateCheckAt = Date.now();
      const statusEl = document.getElementById('nativeAppUpdateStatus');
      const installBtn = document.getElementById('installNativeUpdateBtn');
      const checkBtn = document.getElementById('checkNativeUpdateBtn');
      if(interactive && statusEl) statusEl.textContent = 'בודק אם קיימת גרסה חדשה...';
      if(interactive && checkBtn) checkBtn.disabled = true;
      try{
        const [apkInfo, otaInfo] = await Promise.all([
          checkForUpdate(),
          checkWebOtaUpdate(window.APP_VERSION || 0)
        ]);
        const webLabel = window.APP_VERSION_LABEL || apkInfo?.localVersionName || '';
        const verEl = document.getElementById('nativeAppVersionText');
        if(verEl && (webLabel || apkInfo?.localVersionCode)){
          verEl.textContent = `גרסה מותקנת: v${webLabel}${apkInfo?.localVersionCode ? ` (בנייה ${apkInfo.localVersionCode})` : ''}`;
        }

        if(apkInfo?.hasUpdate){
          _pendingUpdateInfo = apkInfo;
          _pendingOtaInfo = null;
          const banner = document.getElementById('updateBanner');
          const title = document.getElementById('updateBannerTitle');
          const note = document.getElementById('updateBannerNote');
          const applyBtn = document.getElementById('applyUpdate');
          if(title) title.textContent = `גרסת אנדרואיד ${apkInfo.remoteVersionName || ''} זמינה`;
          if(note) note.textContent = apkInfo.notes || 'העדכון מותקן על גבי האפליקציה בלי למחוק משמרות והגדרות.';
          if(applyBtn){
            applyBtn.textContent = 'עדכן עכשיו';
            applyBtn.disabled = false;
            applyBtn.onclick = runApkInstall;
          }
          if(banner) banner.classList.remove('hidden');
          if(statusEl) statusEl.textContent = `זמינה גרסת מערכת חדשה v${apkInfo.remoteVersionName} (בנייה ${apkInfo.remoteVersionCode}).`;
          if(installBtn){
            installBtn.textContent = 'הורד והתקן עדכון';
            installBtn.classList.remove('hidden');
            installBtn.onclick = runApkInstall;
          }
          return apkInfo;
        }

        if(otaInfo?.hasUpdate){
          _pendingOtaInfo = otaInfo;
          _pendingUpdateInfo = null;
          const banner = document.getElementById('updateBanner');
          const title = document.getElementById('updateBannerTitle');
          const note = document.getElementById('updateBannerNote');
          const applyBtn = document.getElementById('applyUpdate');
          if(title) title.textContent = `עדכון מהיר v${otaInfo.remoteDisplayVersion || otaInfo.remoteWebVersion} זמין`;
          if(note) note.textContent = 'מתעדכן ישירות בתוך האפליקציה תוך שניות — ללא התקנת APK וללא מחיקת נתונים.';
          if(applyBtn){
            applyBtn.textContent = 'עדכן עכשיו';
            applyBtn.disabled = false;
            applyBtn.onclick = runWebOtaInstall;
          }
          if(banner) banner.classList.remove('hidden');
          if(statusEl) statusEl.textContent = `זמין עדכון מהיר (OTA) לגרסה v${otaInfo.remoteDisplayVersion || otaInfo.remoteWebVersion}.`;
          if(installBtn){
            installBtn.textContent = 'עדכן עכשיו (OTA)';
            installBtn.classList.remove('hidden');
            installBtn.onclick = runWebOtaInstall;
          }
          return otaInfo;
        }

        if(installBtn) installBtn.classList.add('hidden');
        if(interactive && statusEl){
          if((!apkInfo || apkInfo.error) && (!otaInfo || otaInfo.error)){
            statusEl.textContent = 'לא ניתן לבדוק עדכונים כרגע (אין חיבור לרשת).';
          }else{
            statusEl.textContent = `האפליקציה מעודכנת לגרסה האחרונה (v${webLabel}).`;
          }
        }
        return apkInfo || otaInfo;
      }finally{
        if(interactive && checkBtn) checkBtn.disabled = false;
      }
    }

    try{
      if(typeof plugin.addListener === 'function'){
        plugin.addListener('apkDownloadProgress', (p) => {
          const pct = Math.max(0, Math.min(100, Number(p?.percent || 0)));
          setUpdateProgress(pct, `מוריד עדכון... ${pct}%`);
        });
        plugin.addListener('otaDownloadProgress', (p) => {
          const pct = Math.max(0, Math.min(100, Number(p?.percent || 0)));
          setUpdateProgress(pct, pct >= 100 ? 'העדכון הותקן! טוען מחדש...' : `מעדכן קבצים... ${pct}%`);
        });
      }
    }catch(_){}

    // Reveal native-only update card in Settings
    const nativeUpdateCard = document.getElementById('nativeAppUpdateCard');
    if(nativeUpdateCard){
      nativeUpdateCard.classList.remove('hidden');
      getAppVersion().then(v => {
        const verEl = document.getElementById('nativeAppVersionText');
        const webLabel = window.APP_VERSION_LABEL || v?.versionName || '';
        if(verEl && (webLabel || v?.versionCode)){
          verEl.textContent = `גרסה מותקנת: v${webLabel}${v?.versionCode ? ` (בנייה ${v.versionCode})` : ''}`;
        }
      });
      const checkBtn = document.getElementById('checkNativeUpdateBtn');
      if(checkBtn) checkBtn.onclick = () => checkNativeAppUpdate(true);
    }

    function base64ToFile(base64, name, mimeType){
      const bin = atob(base64);
      const len = bin.length;
      const bytes = new Uint8Array(len);
      for(let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
      return new File([bytes], name || 'shared-file', { type: mimeType || 'application/octet-stream' });
    }

    let _consumingShare = false;
    async function consumePendingShare(){
      if(_consumingShare || typeof plugin.consumePendingShare !== 'function') return;
      _consumingShare = true;
      try{
        const res = await plugin.consumePendingShare();
        if(!res || !res.hasShare) return;
        let file = null;
        if(res.base64){
          const fileName = res.name || (String(res.mimeType||'').includes('pdf') ? 'shared-document.pdf' : 'shared-file');
          file = base64ToFile(res.base64, fileName, res.mimeType || 'application/pdf');
        }
        const payload = {
          file,
          text: res.text || '',
          name: res.name || file?.name || '',
          mimeType: res.mimeType || file?.type || ''
        };
        if(typeof window.openShareDestinationPicker === 'function'){
          window.openShareDestinationPicker(payload);
        }else if(window.RosterImport?.importSharedPayload){
          window.RosterImport.importSharedPayload(payload);
        }
      }catch(err){
        console.warn('consumePendingShare failed:', err);
      }finally{
        _consumingShare = false;
      }
    }

    let _consumingDispatcher = false;
    async function consumePendingDispatcher(){
      if(_consumingDispatcher || typeof plugin.consumePendingDispatcherMessage !== 'function') return;
      _consumingDispatcher = true;
      try{
        const res = await plugin.consumePendingDispatcherMessage();
        if(!res || !res.hasMessage || !res.text) return;
        if(window.DispatcherImport?.importSharedPayload){
          window.DispatcherImport.importSharedPayload({ text: res.text, sender: res.sender || '', source: 'notification' });
        }else{
          setTimeout(() => {
            window.DispatcherImport?.importSharedPayload?.({ text: res.text, sender: res.sender || '', source: 'notification' });
          }, 300);
        }
      }catch(err){
        console.warn('consumePendingDispatcher failed:', err);
      }finally{
        _consumingDispatcher = false;
      }
    }

    let _consumingMutations = false;
    async function consumeAndApplyWidgetMutations(){
      if(_consumingMutations || typeof plugin.consumeWidgetMutations !== 'function') return false;
      _consumingMutations = true;
      try{
        const res = await plugin.consumeWidgetMutations();
        const list = Array.isArray(res?.mutations) ? res.mutations : [];
        if(list.length > 0 && typeof window.applyNativeWidgetMutations === 'function'){
          window.applyNativeWidgetMutations(list);
          return true;
        }
        return false;
      }catch(err){
        console.warn('consumeWidgetMutations failed:', err);
        return false;
      }finally{
        _consumingMutations = false;
      }
    }

    try{
      if(typeof plugin.addListener === 'function'){
        plugin.addListener('salarySharedFile', () => setTimeout(consumePendingShare, 80));
        plugin.addListener('dispatcherMessageReceived', () => setTimeout(consumePendingDispatcher, 80));
        plugin.addListener('widgetMutationAvailable', () => {
          setTimeout(async () => {
            await consumeAndApplyWidgetMutations();
            syncAll(true);
          }, 60);
        });
        plugin.addListener('hostWindowFocused', () => {
          setTimeout(() => {
            window.DispatcherImport?.checkClipboardForDispatcher?.('native-focus');
            window.DispatcherImport?.refreshNativeListenerUi?.();
          }, 180);
        });
      }
    }catch(_){}

    try{
      const capApp = window.Capacitor?.Plugins?.App;
      if(capApp && typeof capApp.addListener === 'function'){
        capApp.addListener('backButton', ({ canGoBack }) => {
          if(typeof window.closeTopOpenAppModal === 'function' && window.closeTopOpenAppModal()){
            return;
          }
          if(canGoBack || window.history.length > 1){
            window.history.back();
          }else if(typeof capApp.minimizeApp === 'function'){
            capApp.minimizeApp();
          }
        });
        capApp.addListener('appStateChange', async ({ isActive }) => {
          if(isActive){
            await consumeAndApplyWidgetMutations();
            await consumePending();
            consumePendingShare();
            consumePendingDispatcher();
            syncAll(true);
            setTimeout(() => {
              window.DispatcherImport?.checkClipboardForDispatcher?.('native-resume');
              window.DispatcherImport?.refreshNativeListenerUi?.();
              window.NativeCalendarSync?.refreshUi?.();
            }, 320);
            if(Date.now() - _lastUpdateCheckAt > 30 * 60 * 1000){
              checkNativeAppUpdate(false);
            }
          }
        });
      }
    }catch(_){}

    window.addEventListener('salary-shift-changed', () => setTimeout(() => syncAll(true), 80));
    window.addEventListener('salary-notification-settings-changed', () => setTimeout(() => syncAll(true), 80));

    async function consumePending(){
      if(typeof plugin.consumePendingAction !== 'function') return;
      try{
        const res = await plugin.consumePendingAction();
        if(res && res.action) handleNativeAction(res);
      }catch(_){}
    }

    // Drain widget background mutations FIRST so localStorage is up-to-date before syncAll!
    await consumeAndApplyWidgetMutations();
    await consumePending();
    await consumePendingShare();
    await consumePendingDispatcher();
    if(typeof window.initBiometricLock === 'function'){
      window.initBiometricLock();
    }
    setTimeout(() => {
      window.DispatcherImport?.refreshNativeListenerUi?.();
      window.DispatcherImport?.checkClipboardForDispatcher?.('native-launch');
      window.NativeCalendarSync?.refreshUi?.();
    }, 550);
    setTimeout(() => syncAll(true), 350);
    setTimeout(() => checkNativeAppUpdate(false), 1800);
  }

  async function readClipboardText(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.readClipboardText !== 'function') return '';
    try{
      const res = await plugin.readClipboardText();
      return String(res?.text || '');
    }catch(_){
      return '';
    }
  }

  async function getNotificationListenerStatus(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.getNotificationListenerStatus !== 'function'){
      return { supported: false, granted: false, enabled: false, senderFilter: '' };
    }
    try{
      const res = await plugin.getNotificationListenerStatus();
      return {
        supported: true,
        granted: !!res?.granted,
        enabled: res?.enabled !== false,
        senderFilter: String(res?.senderFilter || '')
      };
    }catch(_){
      return { supported: false, granted: false, enabled: false, senderFilter: '' };
    }
  }

  async function openNotificationListenerSettings(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.openNotificationListenerSettings !== 'function'){
      return { ok: false };
    }
    try{
      return await plugin.openNotificationListenerSettings();
    }catch(_){
      return { ok: false };
    }
  }

  async function setDispatcherListenerConfig(cfg = {}){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.setDispatcherListenerConfig !== 'function'){
      return { ok: false, supported: false, granted: false, enabled: false, senderFilter: '' };
    }
    try{
      const res = await plugin.setDispatcherListenerConfig({
        enabled: cfg.enabled !== false,
        senderFilter: String(cfg.senderFilter || '')
      });
      return {
        ok: !!res?.ok,
        supported: true,
        granted: !!res?.granted,
        enabled: res?.enabled !== false,
        senderFilter: String(res?.senderFilter || '')
      };
    }catch(_){
      return { ok: false, supported: true, granted: false, enabled: false, senderFilter: '' };
    }
  }

  async function consumePendingDispatcherMessage(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.consumePendingDispatcherMessage !== 'function'){
      return { hasMessage: false, text: '', sender: '' };
    }
    try{
      return await plugin.consumePendingDispatcherMessage();
    }catch(_){
      return { hasMessage: false, text: '', sender: '' };
    }
  }

  function isCalendarSyncSupported(){
    const plugin = getPlugin();
    return !!(isNative() && plugin && typeof plugin.calendarStatus === 'function' && typeof plugin.calendarSyncEvents === 'function');
  }

  async function calendarStatus(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.calendarStatus !== 'function'){
      return { supported: false, granted: false };
    }
    try{
      const res = await plugin.calendarStatus();
      return { supported: !!res?.supported, granted: !!res?.granted };
    }catch(_){
      return { supported: false, granted: false };
    }
  }

  async function calendarRequestPermission(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.calendarRequestPermission !== 'function'){
      return { supported: false, granted: false };
    }
    try{
      const res = await plugin.calendarRequestPermission();
      return { supported: !!res?.supported, granted: !!res?.granted };
    }catch(_){
      return { supported: true, granted: false };
    }
  }

  async function calendarListCalendars(){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.calendarListCalendars !== 'function'){
      return { ok: false, granted: false, calendars: [] };
    }
    try{
      const res = await plugin.calendarListCalendars();
      return {
        ok: !!res?.ok,
        granted: !!res?.granted,
        calendars: Array.isArray(res?.calendars) ? res.calendars : []
      };
    }catch(e){
      return { ok: false, granted: false, calendars: [], error: String(e?.message || e) };
    }
  }

  async function calendarSyncEvents(payload = {}){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.calendarSyncEvents !== 'function'){
      return { ok: false, error: 'unsupported' };
    }
    try{
      return await plugin.calendarSyncEvents({
        calendarId: String(payload.calendarId || ''),
        events: Array.isArray(payload.events) ? payload.events : [],
        pruneMissing: payload.pruneMissing !== false,
        forceUpdate: !!payload.forceUpdate
      });
    }catch(e){
      return { ok: false, error: String(e?.message || e) };
    }
  }

  async function calendarClearAll(calendarId){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.calendarClearAll !== 'function'){
      return { ok: false, deleted: 0 };
    }
    try{
      return await plugin.calendarClearAll({ calendarId: String(calendarId || '') });
    }catch(e){
      return { ok: false, deleted: 0, error: String(e?.message || e) };
    }
  }

  async function calendarForgetMapping(calendarId){
    const plugin = getPlugin();
    if(!plugin || typeof plugin.calendarForgetMapping !== 'function'){
      return { ok: false };
    }
    try{
      return await plugin.calendarForgetMapping({ calendarId: String(calendarId || '') });
    }catch(_){
      return { ok: false };
    }
  }

  window.SalaryNativeBridge = {
    isNative,
    haptic,
    printHtml,
    exportPdfFromHtml,
    biometricAvailable,
    biometricAuthenticate,
    getAppVersion,
    checkForUpdate,
    downloadAndInstallApk,
    saveAndShareFile,
    googleDriveAuth,
    googleDriveClearToken,
    checkWebOtaUpdate,
    applyWebOtaUpdate,
    resetWebOta,
    readClipboardText,
    getNotificationListenerStatus,
    openNotificationListenerSettings,
    setDispatcherListenerConfig,
    consumePendingDispatcherMessage,
    isCalendarSyncSupported,
    calendarStatus,
    calendarRequestPermission,
    calendarListCalendars,
    calendarSyncEvents,
    calendarClearAll,
    calendarForgetMapping,
    syncLiveState,
    syncAlarms,
    syncAll,
    handleNativeAction
  };

  if(typeof document !== 'undefined'){
    if(document.readyState === 'loading'){
      document.addEventListener('DOMContentLoaded', () => setTimeout(initNativeBridge, 100));
    }else{
      setTimeout(initNativeBridge, 100);
    }
  }
})();
