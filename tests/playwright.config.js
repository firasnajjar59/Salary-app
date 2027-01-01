// הגדרות ההרצה. ראו README.md.
const path = require('path');
const { defineConfig } = require('playwright/test');

module.exports = defineConfig({
  testDir: __dirname,
  outputDir: path.join(__dirname, 'test-results', 'artifacts'),
  fullyParallel: true,
  forbidOnly: true,
  retries: 0, // בדיקה לא יציבה צריכה להיתפס, לא להיעלם בניסיון חוזר
  timeout: 45_000,
  expect: { timeout: 7_000, toHaveScreenshot: { maxDiffPixels: 0, animations: 'disabled' } },
  reporter: [['list'], [path.join(__dirname, 'helpers', 'summary-reporter.js')]],
  snapshotPathTemplate: '{testDir}/baseline/{arg}{ext}',
  use: { trace: 'off', screenshot: 'off', video: 'off' },
  projects: [
    { name: 'behavior', testDir: path.join(__dirname, 'behavior') },
    { name: 'known-bugs', testDir: path.join(__dirname, 'known-bugs') },
    { name: 'visual', testDir: path.join(__dirname, 'visual') },
  ],
});
