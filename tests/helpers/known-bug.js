// בדיקות לבאגים ידועים.
//
// כל בדיקה מודדת ערך אחד (observed) ומשווה אותו לשני ערכים:
//   today – מה שקורה היום, עם הבאג
//   fixed – מה שצריך לקרות אחרי התיקון (אם ההחלטה ברורה)
//
// כל עוד הבאג קיים הבדיקה עוברת ומוכיחה שהוא עדיין שם.
// אחרי תיקון היא תיכשל, וזה הסימן להוסיף את המזהה ל-known-bugs/fixed.json.
// מאותו רגע היא דורשת את ההתנהגות המתוקנת, והופכת לבדיקת רגרסיה רגילה.
const fs = require('fs');
const path = require('path');
const { expect, test } = require('./app');

const file = path.join(__dirname, '..', 'known-bugs', 'fixed.json');
const FIXED = new Set([...JSON.parse(fs.readFileSync(file, 'utf8')), ...(process.env.FIXED_BUGS || '').split(',').filter(Boolean)]);

function knownBug(id, { observed, today, fixed }) {
  test.info().annotations.push({ type: 'known-bug', description: id });
  if (FIXED.has(id)) {
    if (fixed === undefined) throw new Error(`${id} סומן כמתוקן, אבל לא הוגדרה ההתנהגות הרצויה. יש להוסיף fixed לבדיקה.`);
    test.info().annotations.push({ type: 'fixed', description: id });
    expect(observed, `${id}: סומן כמתוקן, אבל ההתנהגות אינה הרצויה`).toEqual(fixed);
    return;
  }
  expect(observed, `${id}: ההתנהגות השתנתה. אם הבאג תוקן בכוונה, יש להוסיף "${id}" ל-known-bugs/fixed.json`).toEqual(today);
  if (fixed !== undefined) expect(today, `${id}: today ו-fixed זהים, הבדיקה אינה מבחינה ביניהם`).not.toEqual(fixed);
}

module.exports = { knownBug, FIXED };
