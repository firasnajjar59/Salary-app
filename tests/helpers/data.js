// נתוני דוגמה. כל השמות, המספרים והמסלולים כאן בדויים.

let n = 0;
// משמרת במבנה המלא שהאפליקציה שומרת היום
const shift = (o = {}) => ({
  id: `s${++n}`, date: '2026-12-15', start: '06:00', end: '15:00', splitEnd1: '', splitStart2: '', splitEnd2: '', splitDidNotReturn: false,
  breakMin: '0', notes: '', dayType: 'auto', leavePayPct: null, bonus: '0', extraLoopType: 'none', nightLineType: 'none',
  ddType: '', ddNumber: '', line: 'red', icsSeq: 0, trips: [], reports: [], approvals: [], ...o,
});
const leave = (type, date, pct, o = {}) => shift({ date, dayType: type, start: '', end: '', leavePayPct: pct, ...o });
const trip = (o = {}) => ({
  id: `t${++n}`, source: 'manual', tripType: 'commercial', startPoint: 'תחנה א', endPoint: 'תחנה ב', rb: '', plannedRb: '', trainNumber: '',
  startTime: '', endTime: '', plannedStart: '', plannedEnd: '', active: false, timingStatus: 'planned', varianceMinutes: 0, ...o,
});
const days = (from, count, o = {}) => Array.from({ length: count }, (_, i) => {
  const d = new Date(`${from}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i);
  return shift({ id: `d${i + 1}`, date: d.toISOString().slice(0, 10), ...o });
});

const PERIOD = '01.11.2026 -31.12.2026';
const act = (type, start, end, from, to, rb = 'RB1') => ({ type, rb, route: 'TEST', start, end, from, to, duration: '' });
const COMMERCIAL = 'נסיעה מסחרית', EMPTY = 'נסיעה ריקה';
const duty = (number, start, end, activities) => ({ number, start, end, activities });
const WEEKDAY = [
  duty('10', '06:00', '14:00', [
    act(EMPTY, '06:20', '06:30', 'דיפו', 'תחנה א', 'RB10'), act(COMMERCIAL, '06:30', '07:38', 'תחנה א', 'תחנה ב', 'RB10'),
    act('הפסקה', '07:38', '08:20', 'תחנה ב', 'תחנה ב'), act(COMMERCIAL, '08:20', '09:28', 'תחנה ב', 'תחנה א', 'RB11'),
  ]),
  duty('11', '14:00', '22:30', [act(COMMERCIAL, '14:30', '15:38', 'תחנה א', 'תחנה ב', 'RB20')]),
  duty('12', '22:00', '30:30', [act(COMMERCIAL, '23:30', '24:38', 'תחנה א', 'תחנה ב', 'RB30'), act(COMMERCIAL, '25:00', '26:08', 'תחנה ב', 'תחנה א', 'RB31')]),
  duty('20', '06:00', '20:00', [act(COMMERCIAL, '06:30', '07:38', 'תחנה א', 'תחנה ב', 'RB40')]), // 14 שעות = פיצול
];
const FRIDAY = [duty('50', '06:00', '12:00', [act(COMMERCIAL, '06:30', '07:38', 'תחנה א', 'תחנה ב', 'RB50')])];
function table(byDay, period) {
  const d = {}, s = {};
  for (let i = 0; i <= 6; i++) {
    const list = byDay[i] || [];
    d[i] = list.map(x => ({ type: 'DD', number: x.number, start: x.start, end: x.end, summary: { period } }));
    s[i] = Object.fromEntries(list.map(x => [x.number, { start: x.start, end: x.end, summary: { period }, activities: x.activities }]));
  }
  return { days: d, schedules: s };
}
const ddTables = ({ period = PERIOD, version = 5, weekday = WEEKDAY } = {}) => ({
  sourceVersion: version, updatedAt: null, defaultLine: 'red',
  lines: {
    red: { label: 'אדום', code: 'L1', ddr: [{ type: 'DDR', number: '1', start: '05:00', end: '13:00' }], ...table({ 0: weekday, 5: FRIDAY }, period) },
    yellow: { label: 'צהוב', code: 'L3', ddr: [], ...table({ 0: [duty('3', '07:00', '15:00', [act(COMMERCIAL, '07:30', '08:10', 'מסוף ג', 'מסוף ד', 'RB70')])] }, period) },
  },
});
const DD_TABLES = ddTables();

module.exports = { shift, leave, trip, days, ddTables, DD_TABLES, WEEKDAY, duty, act, COMMERCIAL, EMPTY, PERIOD };
