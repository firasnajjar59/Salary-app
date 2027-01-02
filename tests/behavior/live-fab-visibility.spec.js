// ניהול נראות מרכזי של כפתור הברק הצף (#liveQuickFabWrap)
const { test, expect } = require('../helpers/app');
const { shift } = require('../helpers/data');

const LIVE_SHIFT = () => shift({ id: 'live_fab_1', date: '2026-12-16', start: '08:00', end: '16:00' });
const OTHER_SHIFT = () => shift({ id: 'other_fab_2', date: '2026-12-15', start: '07:00', end: '15:00' });

test.describe('נראות מרכזית של כפתור הברק הצף (#liveQuickFabWrap)', () => {
  test('מוסתר במסך ההגדרות, סוגר תפריט פתוח וחוזר אוטומטית ביציאה', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT()] });
    const fab = page.locator('#liveQuickFabWrap');
    const menu = page.locator('#liveQuickMenu');

    await expect(fab).toBeVisible();
    await page.click('#liveQuickFab');
    await expect(menu).toBeVisible();

    await page.click('#openSettingsGear');
    await expect(page.locator('#settings')).not.toHaveClass(/hidden/);
    await expect(fab).toBeHidden();
    await expect(menu).toBeHidden();

    await page.evaluate(() => showAppTab('mainDashboard'));
    await expect(fab).toBeVisible();
    await expect(menu).toBeHidden();
    expect(page.errors).toEqual([]);
  });

  test('מוסתר בעת בחירת משמרת אחת או יותר וחוזר בביטול הסימון', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT(), OTHER_SHIFT()] });
    const fab = page.locator('#liveQuickFabWrap');
    const menu = page.locator('#liveQuickMenu');

    await page.evaluate(() => showAppTab('shifts'));
    await expect(fab).toBeVisible();
    await page.click('#liveQuickFab');
    await expect(menu).toBeVisible();

    // בוחרים משמרת אחת
    await page.evaluate(() => toggleShiftSelection('other_fab_2', true));
    await expect(page.locator('#bulkDeleteBar')).not.toHaveClass(/hidden/);
    await expect(fab).toBeHidden();
    await expect(menu).toBeHidden();

    // מוסיפים בחירה שנייה -> עדיין מוסתר
    await page.evaluate(() => toggleShiftSelection('live_fab_1', true));
    await expect(fab).toBeHidden();

    // מבטלים סימון של אחת -> עדיין נשארה אחת מסומנת -> עדיין מוסתר
    await page.evaluate(() => toggleShiftSelection('other_fab_2', false));
    await expect(fab).toBeHidden();

    // מבטלים את האחרונה -> הכפתור חוזר אוטומטית
    await page.evaluate(() => clearShiftSelection());
    await expect(page.locator('#bulkDeleteBar')).toHaveClass(/hidden/);
    await expect(fab).toBeVisible();
    expect(page.errors).toEqual([]);
  });

  test('מוסתר כשפתוח מודאל אחר, נשאר גלוי כשנפתח תפריט הברק עצמו, וחוזר בסגירה', async ({ boot }) => {
    const page = await boot({ shifts: [LIVE_SHIFT()] });
    const fab = page.locator('#liveQuickFabWrap');
    const menu = page.locator('#liveQuickMenu');

    await expect(fab).toBeVisible();
    await page.click('#liveQuickFab');
    await expect(menu).toBeVisible();
    await expect(fab).toBeVisible();

    // פתיחת מודאל הוספת משמרת סוגרת את תפריט הברק ומסתירה את הכפתור
    await page.click('#openShiftModal');
    await expect(page.locator('#shiftModal')).not.toHaveClass(/hidden/);
    await expect(fab).toBeHidden();
    await expect(menu).toBeHidden();

    await page.click('#closeShiftModal');
    await expect(page.locator('#shiftModal')).toHaveClass(/hidden/);
    await expect(fab).toBeVisible();

    // מודאל נוסף (הצגת DD) גם מסתיר ומחזיר בסגירה
    await page.click('#previewDdHeaderBtn');
    await expect(page.locator('#ddPreviewModal')).not.toHaveClass(/hidden/);
    await expect(fab).toBeHidden();
    await page.click('#closeDdPreview');
    await expect(fab).toBeVisible();
    expect(page.errors).toEqual([]);
  });

  test('ללא משמרת חיה הכפתור נשאר מוסתר גם אחרי יציאה מהגדרות, בחירה ומודאלים', async ({ boot }) => {
    const page = await boot({ shifts: [OTHER_SHIFT()] });
    const fab = page.locator('#liveQuickFabWrap');

    await expect(fab).toBeHidden();
    await page.click('#openSettingsGear');
    await expect(fab).toBeHidden();
    await page.evaluate(() => showAppTab('shifts'));
    await expect(fab).toBeHidden();

    await page.evaluate(() => toggleShiftSelection('other_fab_2', true));
    await expect(fab).toBeHidden();
    await page.evaluate(() => clearShiftSelection());
    await expect(fab).toBeHidden();

    await page.click('#openShiftModal');
    await expect(fab).toBeHidden();
    await page.click('#closeShiftModal');
    await expect(fab).toBeHidden();
    expect(page.errors).toEqual([]);
  });
});
