// שמירה, עריכה ומחיקה של דוחות, אישורים, סיבובים ותוספות מהירות ללא מעבר מסך לא רצוי
const { test, expect, KEYS, storedShifts, set, visible } = require('../helpers/app');
const { shift } = require('../helpers/data');

const ACTIVE_TRIP = () => ({
  id: 't_active',
  source: 'manual',
  tripType: 'commercial',
  startPoint: 'פסגת זאב',
  endPoint: 'הר הרצל',
  rb: 'RB1',
  trainNumber: '101',
  plannedStart: '09:30',
  plannedEnd: '10:38',
  startTime: '09:30',
  endTime: '',
  active: true,
  timingStatus: 'active',
  varianceMinutes: 0,
});

const PLANNED_TRIP = () => ({
  id: 't_planned',
  source: 'dd',
  tripType: 'commercial',
  startPoint: 'הר הרצל',
  endPoint: 'פסגת זאב',
  plannedStart: '11:00',
  plannedEnd: '12:08',
  startTime: '',
  endTime: '',
  active: false,
  timingStatus: 'planned',
  varianceMinutes: 0,
});

const LIVE_SHIFT = (extra = {}) => shift({
  id: 'live_sh',
  date: '2026-12-16',
  start: '08:00',
  end: '16:00',
  trips: [ACTIVE_TRIP(), PLANNED_TRIP()],
  ...extra,
});

async function pickFirstReportType(page) {
  return page.evaluate(() => [...document.getElementById('reportType').options].map(o => o.value).find(Boolean));
}

test.describe('שמירה ללא מעבר מסך (דוחות, אישורים, סיבובים ותוספות)', () => {
  test('שמירה ועריכה של דוח נהג מתוך משמרת חיה משאירות במסך היום בלי איפוס סיבוב פעיל', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT()] });
    await page.evaluate(() => showAppTab('todayDashboard'));
    await expect(page.locator('#todayDashboard')).toBeVisible();

    // סגירת אקורדיון הנסיעות מראש כדי לוודא שמצב אקורדיון נשמר
    await page.evaluate(() => {
      const acc = document.querySelector('#todayDashboard .shift-trips-accordion');
      if (acc) acc.open = false;
      window.scrollTo({ top: 180, behavior: 'instant' });
    });
    const scrollBefore = await page.evaluate(() => window.scrollY);

    await page.evaluate(() => openReportModal('live_sh'));
    await expect(page.locator('#reportModal')).toBeVisible();
    await expect(page.locator('#liveQuickFabWrap')).toBeHidden();

    const type = await pickFirstReportType(page);
    await set(page, { reportEventTime: '10:05', reportType: type, reportDescription: 'עיכוב קצר בתחנה' });
    await page.click('#saveReportBtn');

    await expect(page.locator('#reportModal')).toBeHidden();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    await expect(page.locator('#appActionToast')).toBeVisible();
    await expect(page.locator('#appActionToast')).toHaveClass(/is-success/);
    await expect(page.locator('#liveQuickFabWrap')).toBeVisible();

    // הנתונים נשמרו פעם אחת, הסיבוב הפעיל לא התאפס ומצב האקורדיון והגלילה נשמרו
    const [sh1] = await storedShifts(page);
    expect(sh1.reports).toHaveLength(1);
    expect(sh1.reports[0]).toMatchObject({ eventTime: '10:05', type, description: 'עיכוב קצר בתחנה' });
    expect(sh1.trips.find(t => t.id === 't_active')).toMatchObject({ active: true, startTime: '09:30', endTime: '' });
    await expect(page.locator('#todayDashboard')).toContainText('עיכוב קצר בתחנה');

    const tripsAccOpen = await page.evaluate(() => document.querySelector('#todayDashboard .shift-trips-accordion')?.open);
    expect(tripsAccOpen).toBe(false);
    const scrollAfter = await page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThanOrEqual(5);

    // עריכת הדוח מתוך מסך היום
    await page.evaluate(id => openReportModal('live_sh', id), sh1.reports[0].id);
    await set(page, { reportDescription: 'עיכוב מעודכן' });
    await page.click('#saveReportBtn');

    await expect(page.locator('#reportModal')).toBeHidden();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    const [sh2] = await storedShifts(page);
    expect(sh2.reports).toHaveLength(1);
    expect(sh2.reports[0].description).toBe('עיכוב מעודכן');
    await expect(page.locator('#todayDashboard')).toContainText('עיכוב מעודכן');
    expect(page.errors).toEqual([]);
  });

  test('שמירה ועריכה של אישור משמרת מתוך משמרת חיה משאירות במסך היום ומחזירות את כפתור הברק', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT()] });
    await page.evaluate(() => showAppTab('todayDashboard'));
    await expect(page.locator('#liveQuickFabWrap')).toBeVisible();

    await page.evaluate(() => openApprovalModal('live_sh'));
    await expect(page.locator('#approvalModal')).toBeVisible();
    await expect(page.locator('#liveQuickFabWrap')).toBeHidden();

    await set(page, { approvalWhat: 'דילוג תחנה', approvalBy: 'מוקדן יוסי', approvalNote: 'עומס תנועה' });
    await page.click('#saveApprovalBtn');

    await expect(page.locator('#approvalModal')).toBeHidden();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    await expect(page.locator('#appActionToast')).toBeVisible();
    await expect(page.locator('#appActionToast')).toHaveClass(/is-success/);
    await expect(page.locator('#liveQuickFabWrap')).toBeVisible();

    const [sh1] = await storedShifts(page);
    expect(sh1.approvals).toHaveLength(1);
    expect(sh1.approvals[0]).toMatchObject({ what: 'דילוג תחנה', approvedBy: 'מוקדן יוסי', note: 'עומס תנועה' });
    expect(sh1.trips.find(t => t.id === 't_active')).toMatchObject({ active: true, startTime: '09:30' });
    await expect(page.locator('#todayDashboard')).toContainText('דילוג תחנה');

    // עריכת האישור
    await page.evaluate(id => openApprovalModal('live_sh', id), sh1.approvals[0].id);
    await set(page, { approvalWhat: 'דילוג שתי תחנות' });
    await page.click('#saveApprovalBtn');

    await expect(page.locator('#approvalModal')).toBeHidden();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    const [sh2] = await storedShifts(page);
    expect(sh2.approvals).toHaveLength(1);
    expect(sh2.approvals[0].what).toBe('דילוג שתי תחנות');
    await expect(page.locator('#todayDashboard')).toContainText('דילוג שתי תחנות');
    expect(page.errors).toEqual([]);
  });

  test('מחיקת דוח נהג, אישור וסיבוב מתוך משמרת חיה משאירות במסך היום ולא מעבירות לפרטי משמרת', async ({ boot }) => {
    const page = await boot({
      shifts: [LIVE_SHIFT({
        reports: [{ id: 'rep_1', eventTime: '09:40', type: 'אחר', description: 'דוח למחיקה', tripId: '' }],
        approvals: [{ id: 'app_1', what: 'אישור למחיקה', approvedBy: 'סדרן', note: '', tripId: '' }],
      })],
    });
    await page.evaluate(() => showAppTab('todayDashboard'));
    await expect(page.locator('#todayDashboard')).toBeVisible();

    await page.evaluate(() => deleteDriverReport('live_sh', 'rep_1'));
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    expect((await storedShifts(page))[0].reports).toHaveLength(0);

    await page.evaluate(() => deleteShiftApproval('live_sh', 'app_1'));
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    expect((await storedShifts(page))[0].approvals).toHaveLength(0);

    await page.evaluate(() => deleteTrip('live_sh', 't_planned'));
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    const [sh] = await storedShifts(page);
    expect(sh.trips.map(t => t.id)).toEqual(['t_active']);
    expect(sh.trips[0]).toMatchObject({ active: true, startTime: '09:30' });
    await expect(page.locator('#appActionToast')).toBeVisible();
    expect(page.errors).toEqual([]);
  });

  test('שמירה מתוך פרטי משמרת משאירה בפרטי משמרת ומשמרת אקורדיון פתוח ללא כפילויות', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT()] });
    await page.evaluate(() => openShiftDetails('live_sh'));
    await expect(page.locator('#shiftDetailsPage')).toBeVisible();

    // פתיחת אקורדיון ציר הזמן לפני הפעולות
    await page.evaluate(() => {
      const tl = document.querySelector('#shiftDetailsPageContent .shift-timeline-accordion');
      if (tl) tl.open = true;
    });

    // שמירת דוח
    await page.evaluate(() => openReportModal('live_sh'));
    const type = await pickFirstReportType(page);
    await set(page, { reportEventTime: '10:15', reportType: type, reportDescription: 'דוח מתוך פרטים' });
    await page.click('#saveReportBtn');

    await expect(page.locator('#reportModal')).toBeHidden();
    expect(await visible(page, 'shiftDetailsPage')).toBe(true);
    expect(await page.evaluate(() => document.querySelector('#shiftDetailsPageContent .shift-timeline-accordion')?.open)).toBe(true);
    await expect(page.locator('#shiftDetailsPageContent')).toContainText('דוח מתוך פרטים');

    // שמירת אישור
    await page.evaluate(() => openApprovalModal('live_sh'));
    await set(page, { approvalWhat: 'שינוי יציאה', approvalBy: 'מוקדן' });
    await page.click('#saveApprovalBtn');

    await expect(page.locator('#approvalModal')).toBeHidden();
    expect(await visible(page, 'shiftDetailsPage')).toBe(true);
    expect(await page.evaluate(() => document.querySelector('#shiftDetailsPageContent .shift-timeline-accordion')?.open)).toBe(true);
    await expect(page.locator('#shiftDetailsPageContent')).toContainText('שינוי יציאה');

    // שמירת סיבוב מתוכנן
    await page.evaluate(() => openTripModal('live_sh'));
    await set(page, { tripType: 'commercial', tripPlannedStartTime: '13:00', tripPlannedEndTime: '14:08', tripStartTime: '', tripEndTime: '' });
    await page.click('#saveTripBtn');

    await expect(page.locator('#tripModal')).toBeHidden();
    expect(await visible(page, 'shiftDetailsPage')).toBe(true);
    expect(await page.evaluate(() => document.querySelector('#shiftDetailsPageContent .shift-timeline-accordion')?.open)).toBe(true);

    const [sh] = await storedShifts(page);
    expect(sh.reports).toHaveLength(1);
    expect(sh.approvals).toHaveLength(1);
    expect(sh.trips).toHaveLength(3);
    expect(page.errors).toEqual([]);
  });

  test('שמירה מתוך מסכים נוספים (משמרות, ראשי ופרטי יום) משמרת את מסך המקור', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT()] });

    // ממסך משמרות דרך תפריט הברק
    await page.evaluate(() => showAppTab('shifts'));
    await page.click('#liveQuickFab');
    await page.evaluate(() => liveQuickAction('report', 'live_sh'));
    const type = await pickFirstReportType(page);
    await set(page, { reportEventTime: '10:20', reportType: type, reportDescription: 'דוח ממסך משמרות' });
    await page.click('#saveReportBtn');

    await expect(page.locator('#reportModal')).toBeHidden();
    expect(await visible(page, 'shifts')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    await expect(page.locator('#liveQuickFabWrap')).toBeVisible();

    // ממסך ראשי דרך תפריט הברק
    await page.evaluate(() => showAppTab('mainDashboard'));
    await page.click('#liveQuickFab');
    await page.evaluate(() => liveQuickAction('approval', 'live_sh'));
    await set(page, { approvalWhat: 'אישור ממסך ראשי', approvalBy: 'סדרן' });
    await page.click('#saveApprovalBtn');

    await expect(page.locator('#approvalModal')).toBeHidden();
    expect(await visible(page, 'mainDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    await expect(page.locator('#liveQuickFabWrap')).toBeVisible();

    // ממסך פרטי יום
    await page.evaluate(() => openDayDetails('2026-12-16'));
    expect(await visible(page, 'dayDetailsPage')).toBe(true);
    await page.evaluate(() => openReportModal('live_sh'));
    await set(page, { reportEventTime: '10:25', reportType: type, reportDescription: 'דוח מפרטי יום' });
    await page.click('#saveReportBtn');

    await expect(page.locator('#reportModal')).toBeHidden();
    expect(await visible(page, 'dayDetailsPage')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);

    const [sh] = await storedShifts(page);
    expect(sh.reports).toHaveLength(2);
    expect(sh.approvals).toHaveLength(1);
    expect(page.errors).toEqual([]);
  });

  test('שגיאת שמירה בדוח, באישור ובסיבוב משאירה את הפופאפ פתוח, משמרת את הקלט ואינה מנווטת', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT()] });
    await page.evaluate(() => showAppTab('todayDashboard'));

    // הזרקת שגיאת אחסון מלא בעת כתיבה למפתח המשמרות
    await page.evaluate(shiftsKey => {
      const orig = Storage.prototype.setItem;
      window.__restoreSetItem = () => { Storage.prototype.setItem = orig; };
      Storage.prototype.setItem = function(k, v) {
        if (k === shiftsKey) {
          const err = new DOMException('QuotaExceededError', 'QuotaExceededError');
          throw err;
        }
        return orig.call(this, k, v);
      };
    }, KEYS.shifts);

    // 1. דוח נהג
    await page.evaluate(() => openReportModal('live_sh'));
    const type = await pickFirstReportType(page);
    await set(page, { reportEventTime: '10:30', reportType: type, reportDescription: 'קלט חשוב שלא ייאבד' });
    await page.click('#saveReportBtn');

    await expect(page.locator('#reportModal')).toBeVisible();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    await expect(page.locator('#appActionToast')).toHaveClass(/is-error/);
    await expect(page.locator('#reportDescription')).toHaveValue('קלט חשוב שלא ייאבד');
    expect((await storedShifts(page))[0].reports || []).toHaveLength(0);
    await page.evaluate(() => closeReportModal());

    // 2. אישור משמרת
    await page.evaluate(() => openApprovalModal('live_sh'));
    await set(page, { approvalWhat: 'שינוי חשוב', approvalBy: 'מוקדן דני', approvalNote: 'הערה שנשמרת' });
    await page.click('#saveApprovalBtn');

    await expect(page.locator('#approvalModal')).toBeVisible();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    await expect(page.locator('#appActionToast')).toHaveClass(/is-error/);
    await expect(page.locator('#approvalWhat')).toHaveValue('שינוי חשוב');
    await expect(page.locator('#approvalBy')).toHaveValue('מוקדן דני');
    await expect(page.locator('#approvalNote')).toHaveValue('הערה שנשמרת');
    expect((await storedShifts(page))[0].approvals || []).toHaveLength(0);
    await page.evaluate(() => closeApprovalModal());

    // 3. סיבוב
    await page.evaluate(() => openTripModal('live_sh'));
    await set(page, { tripRb: 'RB99', tripTrainNumber: '204', tripPlannedStartTime: '14:00', tripStartTime: '' });
    await page.click('#saveTripBtn');

    await expect(page.locator('#tripModal')).toBeVisible();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    await expect(page.locator('#appActionToast')).toHaveClass(/is-error/);
    await expect(page.locator('#tripRb')).toHaveValue('RB99');
    await expect(page.locator('#tripTrainNumber')).toHaveValue('204');
    expect((await storedShifts(page))[0].trips).toHaveLength(2);

    await page.evaluate(() => { window.__restoreSetItem?.(); closeTripModal(); });
    await expect(page.locator('#liveQuickFabWrap')).toBeVisible();
    expect(page.errors).toEqual([]);
  });

  test('הוספת סיבוב, עריכתו ותוספות מהירות מתוך משמרת חיה משאירות במסך היום', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT()] });
    await page.evaluate(() => showAppTab('todayDashboard'));

    // הוספת סיבוב מתוכנן
    await page.evaluate(() => openTripModal('live_sh'));
    await set(page, { tripType: 'commercial', tripRb: 'RB5', tripPlannedStartTime: '12:30', tripPlannedEndTime: '13:38', tripStartTime: '', tripEndTime: '' });
    await page.click('#saveTripBtn');

    await expect(page.locator('#tripModal')).toBeHidden();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    const [sh1] = await storedShifts(page);
    expect(sh1.trips).toHaveLength(3);
    const addedTrip = sh1.trips.find(t => t.rb === 'RB5');
    expect(addedTrip).toBeTruthy();

    // עריכת הסיבוב
    await page.evaluate(id => openTripModal('live_sh', id), addedTrip.id);
    await set(page, { tripRb: 'RB6' });
    await page.click('#saveTripBtn');

    await expect(page.locator('#tripModal')).toBeHidden();
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);

    // תוספת מהירה במשמרת החיה
    await page.evaluate(() => toggleLiveShiftExtra('live_sh', 'extraLoopType', 'half'));
    expect(await visible(page, 'todayDashboard')).toBe(true);
    expect(await visible(page, 'shiftDetailsPage')).toBe(false);
    const [sh2] = await storedShifts(page);
    expect(sh2.extraLoopType).toBe('half');
    expect(sh2.trips.find(t => t.id === 't_active')).toMatchObject({ active: true, startTime: '09:30' });
    expect(sh2.trips.find(t => t.id === addedTrip.id)?.rb).toBe('RB6');
    expect(page.errors).toEqual([]);
  });
});
