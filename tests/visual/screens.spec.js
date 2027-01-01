// צילומי מסך להשוואה לפני ואחרי ריפקטור, כדי לוודא שהעיצוב לא השתנה.
// הצילומים תלויים במחשב ובגופנים, ולכן הבסיס נוצר מקומית ואינו נשמר ב-Git:
//   npm run visual:base   לפני השינוי
//   npm run visual        אחריו
const { test, expect } = require('../helpers/app');
const { shift, leave, trip, days } = require('../helpers/data');

const SHIFTS = [
  ...days('2026-12-01', 8, { ddType: 'DD', ddNumber: '10' }), leave('sick', '2026-12-10', 50, { id: 'sk' }), leave('vacation', '2026-12-11', 100, { id: 'vc' }),
  shift({ id: 'split', date: '2026-12-14', end: '20:00', dayType: 'split', splitEnd1: '10:00', splitStart2: '12:00', splitEnd2: '20:00' }),
  shift({ id: 'today', date: '2026-12-16', ddType: 'DD', ddNumber: '10', bonus: '50', extraLoopType: 'half', trips: [trip({ id: 't1', plannedStart: '06:30', plannedEnd: '07:38', startTime: '06:31', endTime: '07:40' }), trip({ id: 't2', plannedStart: '10:30', plannedEnd: '11:38' })], reports: [{ id: 'r', type: 'אחר', text: 'דוח לדוגמה' }] }),
];
const SCREENS = { mainDashboard: 'ראשי', todayDashboard: 'היום', shifts: 'משמרות', summary: 'סיכום', payslip: 'תלוש', companyComparePage: 'השוואה', settings: 'הגדרות' };

for (const scheme of ['light', 'dark']) {
  test.describe(scheme === 'dark' ? 'כהה' : 'בהיר', () => {
    const open = async boot => {
      const page = await boot({ shifts: SHIFTS, colorScheme: scheme, ls: { 'salaryApp.theme.v1': { mode: scheme } } });
      await page.clock.pauseAt(new Date('2026-12-16T10:00:05+02:00')); // שעון עצור, כדי ששעות על המסך לא ישתנו
      await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;will-change:auto!important;backdrop-filter:none!important}' }); // החלקת הגופנים משתנה בזמן אנימציה
      return page;
    };
    for (const [id, name] of Object.entries(SCREENS)) test(name, async ({ boot }) => {
      const page = await open(boot);
      await page.evaluate(t => showAppTab(t), id); await page.clock.runFor(1000);
      await expect(page).toHaveScreenshot(`${scheme}-${id}.png`, { fullPage: true });
    });
    test('חלונות', async ({ boot }) => {
      const page = await open(boot);
      for (const [n, js] of [['shift', 'openShiftModal(false)'], ['details', "closeShiftModal(); openShiftDetails('today')"], ['day', "openDayDetails('2026-12-16')"], ['ddsync', 'openDdSyncModal()']]) {
        await page.evaluate(js); await page.clock.runFor(1000); await page.waitForTimeout(150); // פעולות שהאפליקציה דוחה
        await expect(page).toHaveScreenshot(`${scheme}-${n}.png`);
      }
    });
  });
}
