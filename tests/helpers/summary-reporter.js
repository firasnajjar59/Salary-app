// מדפיס בסוף ההרצה סיכום לפי אזור ולפי מזהה באג, ושומר אותו ב-test-results/summary.json.
const fs = require('fs');
const path = require('path');

class SummaryReporter {
  constructor() { this.results = new Map(); }
  onTestEnd(test, result) { this.results.set(test.id, { test, result }); }
  onEnd() {
    const files = {}, bugs = {}, skipped = [];
    for (const { test, result } of this.results.values()) {
      const file = path.relative(path.join(__dirname, '..'), test.location.file);
      const ok = result.status === test.expectedStatus && result.status !== 'skipped';
      const f = (files[file] ||= { passed: 0, failed: 0, skipped: 0 });
      if (result.status === 'skipped') { f.skipped++; skipped.push(test.title); } else f[ok ? 'passed' : 'failed']++;
      const ann = result.annotations?.length ? result.annotations : test.annotations;
      for (const a of ann) if (a.type === 'known-bug') {
        const fixed = ann.some(x => x.type === 'fixed' && x.description === a.description);
        const state = ok ? (fixed ? 'fixed' : 'present') : 'changed';
        if (bugs[a.description] !== 'changed') bugs[a.description] = state;
      }
    }
    const out = path.join(__dirname, '..', 'test-results');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ files, bugs, skipped }, null, 2));
    const list = s => Object.keys(bugs).filter(b => bugs[b] === s).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    console.log('\n--- סיכום ---');
    for (const [f, c] of Object.entries(files).sort()) console.log(`${f}: ${c.passed} עברו, ${c.failed} נכשלו, ${c.skipped} דולגו`);
    if (list('present').length) console.log(`באגים ידועים שעדיין קיימים (${list('present').length}): ${list('present').join(' ')}`);
    if (list('fixed').length) console.log(`באגים שסומנו כמתוקנים ואומתו (${list('fixed').length}): ${list('fixed').join(' ')}`);
    if (list('changed').length) console.log(`באגים שההתנהגות שלהם השתנתה (${list('changed').length}): ${list('changed').join(' ')}`);
    if (skipped.length) console.log(`דולגו: ${skipped.join(' | ')}`);
  }
}
module.exports = SummaryReporter;
