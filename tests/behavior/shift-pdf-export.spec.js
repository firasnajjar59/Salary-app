// ייצוא דוח משמרת להדפסה/PDF: הפרדה מעיצוב האפליקציה, ניצול מלא של רוחב A4 ומניעת דחיסת ציר הזמן לעמודה צרה.
const { test, expect } = require('../helpers/app');
const { shift, trip } = require('../helpers/data');

const sampleShift = () => shift({
  id: 'sh_pdf',
  date: '2026-12-16',
  start: '05:02',
  end: '12:49',
  line: 'red',
  ddType: 'DD',
  ddNumber: '7',
  trips: [
    trip({
      id: 't1',
      tripType: 'commercial',
      rb: 'RB 107',
      trainNumber: '408',
      startPoint: 'תחנה א',
      endPoint: 'תחנה ב',
      plannedStart: '05:30',
      plannedEnd: '06:38',
      startTime: '05:30',
      endTime: '06:44',
    }),
    trip({
      id: 't2',
      tripType: 'commercial',
      rb: 'RB 105',
      trainNumber: '408',
      startPoint: 'תחנה ב',
      endPoint: 'תחנה א',
      plannedStart: '07:44',
      plannedEnd: '08:50',
      startTime: '07:44',
      endTime: '09:45',
    }),
    trip({
      id: 't3',
      tripType: 'empty',
      rb: 'RB 105',
      trainNumber: '408',
      startPoint: 'תחנה א',
      endPoint: 'דיפו',
      plannedStart: '10:15',
      plannedEnd: '10:35',
      startTime: '10:15',
      endTime: '10:35',
    }),
  ],
  plannedEvents: [
    { id: 'pe1', type: 'סריקה ביטחונית', plannedStart: '06:38', plannedEnd: '06:48' },
  ],
  reports: [
    { id: 'r1', eventTime: '08:25', type: 'עיכוב תנועה', tripId: 't2', description: 'עיכוב בצומת לדוגמה' },
  ],
  approvals: [
    { id: 'a1', createdAt: '2026-12-16T08:40:00', what: 'שינוי תחנת סיום', approvedBy: 'בקרה' },
  ],
});

test.describe('ייצוא סיכום משמרת להדפסה / PDF', () => {
  test('משתמש בתבנית הדפסה מופרדת וממלא את רוחב דף A4 בלי דחיסה לעמודה צרה', async ({ boot, context }) => {
    const page = await boot({ shifts: [sampleShift()] });
    await page.evaluate(() => exportShiftPdf('sh_pdf'));

    const pdfHtml = await page.evaluate(() => document.getElementById('pdfPreviewFrame')?.srcdoc || '');
    expect(pdfHtml).toContain('class="print-timeline"');
    expect(pdfHtml).toContain('class="print-tl-card"');
    expect(pdfHtml).not.toContain('timeline-rail');
    expect(pdfHtml).not.toContain('onclick=');
    expect(pdfHtml).not.toContain('role="button"');
    expect(pdfHtml).not.toContain('tabindex="0"');

    const printPage = await context.newPage();
    await printPage.setViewportSize({ width: 794, height: 1123 });
    await printPage.setContent(pdfHtml, { waitUntil: 'load' });
    await printPage.emulateMedia({ media: 'print' });

    const layout = await printPage.evaluate(() => {
      const timeline = document.querySelector('.print-timeline');
      const items = [...document.querySelectorAll('.print-tl-item')];
      const timelineWidth = timeline ? timeline.getBoundingClientRect().width : 0;
      const cards = items.map((item) => {
        const timeRect = item.querySelector('.print-tl-time').getBoundingClientRect();
        const cardRect = item.querySelector('.print-tl-card').getBoundingClientRect();
        return {
          cardWidth: cardRect.width,
          topDelta: Math.abs(timeRect.top - cardRect.top),
        };
      });
      return {
        dir: document.documentElement.dir,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        bodyHeight: document.body.getBoundingClientRect().height,
        timelineWidth,
        itemCount: items.length,
        cards,
      };
    });

    expect(layout.dir).toBe('rtl');
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);
    expect(layout.itemCount).toBeGreaterThanOrEqual(7);
    expect(layout.timelineWidth).toBeGreaterThan(700);
    for (const c of layout.cards) {
      // הכרטיס חייב למלא את עמודת 1fr ולא להידחס לעמודת השעה הצרה (48px)
      expect(c.cardWidth).toBeGreaterThan(layout.timelineWidth * 0.75);
      // השעה והכרטיס חייבים להיות באותה שורה (לא לגלוש לשורה שנייה בגריד)
      expect(c.topDelta).toBeLessThan(30);
    }
    // דוח משמרת רגיל צריך להתכנס ל-1–2 עמודי A4 ולא להימתח ל-4 עמודים
    expect(layout.bodyHeight).toBeLessThan(2200);

    await printPage.close();
  });

  test('ציר הזמן באפליקציה שומר על המבנה הייעודי ללא גלישה אופקית במובייל', async ({ boot }) => {
    const page = await boot({ shifts: [sampleShift()] });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => openShiftDetails('sh_pdf'));
    await page.evaluate(() => document.querySelector('.shift-timeline-accordion')?.setAttribute('open', 'open'));

    const state = await page.evaluate(() => ({
      hasRail: document.querySelectorAll('.shift-timeline .timeline-rail').length,
      hasClickable: document.querySelectorAll('.shift-timeline .timeline-card.clickable').length,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));

    expect(state.hasRail).toBeGreaterThanOrEqual(7);
    expect(state.hasClickable).toBeGreaterThanOrEqual(5);
    expect(state.overflow).toBe(false);
  });

  test('מצב ריק בייצוא הדפסה מחזיר הודעה תקינה ללא שגיאות', async ({ boot }) => {
    const page = await boot();
    const html = await page.evaluate(() =>
      shiftTimelineHtml({ id: 'empty_sh', date: '2026-12-16', start: '', end: '', dayType: 'regular' }, { forPrint: true })
    );
    expect(html).toContain('print-tl-empty');
    expect(html).toContain('אין עדיין אירועים להצגה בציר הזמן.');
  });
});
