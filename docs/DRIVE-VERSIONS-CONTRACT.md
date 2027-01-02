# גרסאות קודמות של הגיבוי: החוזה בין הלוגיקה לממשק (T-17)

**Claude:** הלוגיקה (`js/app.js`, החלק "גרסאות קודמות: לוגיקה בלבד"). **Antigravity:** ה-HTML, ה-CSS וקוד התצוגה לפי עיצוב Stitch המאושר. קוד התצוגה נכתב מחוץ לחלק הלוגיקה, וקורא רק ל-`window.driveVersions`.

## פונקציות
| קריאה | מתי | תשובה |
|---|---|---|
| `list()` | פתיחת החלון, «נסה שוב» | `{ok:true, items, partialError}` |
| `compare(id)` | לחיצה על «שחזר» בשורה | `{ok:true, token, comparison}` |
| `restore(token)` | «שחזר את הגיבוי הזה» | `{ok:true}`, ואז הלוגיקה מציגה הודעה וטוענת מחדש |
| `downloadCurrent()` | «הורד קודם גיבוי» | ההתנהגות של כפתור הגיבוי לקובץ |

`list` ו-`compare` נקראות **ישירות מלחיצה, בלי `await` לפניהן**: ייתכן שייפתח חלון התחברות של Google.

## כשל
`{ok:false, code, message}`. להציג את `message` כמו שהיא.
| `code` | מצב | פעולה בממשק |
|---|---|---|
| `locked` | האפליקציה נעולה | לסגור את החלון |
| `not_connected` | Drive לא מחובר | לסגור |
| `auth` | צריך להתחבר מחדש | «התחבר מחדש»: לקרוא שוב לאותה פעולה |
| `offline` | אין חיבור | «נסה שוב» |
| `not_found` | הגיבוי נמחק | «רענן רשימה» |
| `unreadable`, `bad_record` | גיבוי פגום | להסיר את «שחזר» מהשורה |
| `changed` | הנתונים במכשיר השתנו | להציג את `comparison` ו-`token` שהוחזרו |
| `stale` | אין השוואה בתוקף | לחזור לרשימה |
| `failed` | כשל אחר, כולל אחסון מלא | להציג את ההודעה. הנתונים לא שונו, או שההודעה אומרת אחרת |

## `items[]` (מהחדש לישן)
`id` · `modifiedAt` (ISO) · `isLatest` · `readable` (`false`: בלי «שחזר») · `shiftCount`, `platform`, `device` (`'this'`/`'other'`), ו-`null` כשלא ידוע · `partial` · `keptUntil` (ISO או `null`).
`partialError` לא ריק: חלק מהרשימה לא נטען, והפריטים שהוחזרו תקפים.

## `comparison`
| שדה | תוכן |
|---|---|
| `item` | פרטי הגיבוי שנבחר |
| `identical` | אין הבדלים: בלי כפתור שחזור |
| `warnings` | `emptyBackup`, `partialBackup`, `localDamaged` |
| `shiftCount`, `dateRange` | `{now, after}`. טווח: `{from,to}` או `null`. כשהנתונים במכשיר פגומים `now` הוא `null` |
| `shifts` | `null` כשהנתונים פגומים. אחרת `{onlyHere[], changed[], added[], same}` |
| `shifts.onlyHere[]`, `added[]` | `{date, hours, leaveLabel, trips, reports, approvals, hasNote}` |
| `shifts.changed[]` | `{date, now, after, fields[]}`. `fields` הן תוויות בעברית |
| `payslips`, `personalEvents` | `{inBackup, now, after, changed}` |
| `settingsChanged` | מספר ההגדרות השונות |
| `ddTables` | `'same'` / `'different'` / `'not_in_backup'` |
| `preferences` | `{changed, notInBackup}` |
| `downloadBlocked` | `''`, או הסיבה להשבית את כפתור ההורדה |

## חובות הממשק
- **אבטחה:** `platform`, `date`, `hours`, `leaveLabel`, `message` מגיעים מקובץ בענן ואינם מהימנים: `escapeHtml` או `textContent`. אין `onclick` עם נתונים.
- כפתור הכניסה: `id="cloudVersionsBtn"` בכרטיס Google Drive. הלוגיקה כבר מסתירה אותו כשאין חיבור. מתחיל עם `class="hidden"`.
- חלונות: `driveVersionsModal`, `driveCompareModal`, ושניהם מתווספים ל-`APP_MODAL_IDS`.
- בזמן `restore` להשבית את הכפתורים והסגירה.
- להציג «טוען» בזמן `list` ו-`compare`.

## ניקוי
גיבויים ישנים נמחקים אחרי גיבוי חדש ומאומת (`driveCleanupEnabled`, הכללים ב-T-17). לכן גיבוי שמופיע ברשימה פתוחה יכול להיעלם, ו-`compare` מחזיר אז `not_found`.
