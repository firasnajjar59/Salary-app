# משימות פתוחות

## T-1: סנכרון היומן (PR ‏#21) — לבדוק לפני פרסום ה-APK הבא

**מצב (נבדק 2027-01-01):**
- ה-Release ‏`latest-android` (v2.7.1, build 1037) נבנה בהרצה ידנית עם קוד web מ-`feature/android-calendar-sync`, ענף PR ‏#21 שלא מוזג.
- `main` בגרסה 2.7.3 ואינו כולל את `js/calendar-sync.js`. פרסום מ-`main` ייארז בלי ממשק סנכרון היומן.
- הענף של PR ‏#21 מפגר אחרי `main` ב-6 קומיטים, והגרסה בו (2.7.1) נמוכה מזו של `main`.
- ב-`Salary-app-native` קוד היומן (`CalendarSyncHelper`) כבר ב-`main`.

**לבדוק:** מי משתמש בסנכרון; מה OTA עושה במכשיר עם APK 2.7.1; האם למזג את הפיצ'ר (אחרי עדכון מול `main` ובדיקות) או לוותר עליו; ומה קורה לאירועים שכבר נוצרו ביומן.

**עד להחלטה:** לא ממזגים את PR ‏#21 ולא מפרסמים APK חדש (כולל מיזוג קוד ל-`main` ב-`Salary-app-native`).

## T-2: להחריג את `tests/` מההפצה ב-GitHub Pages (עדיפות נמוכה)

`tests/` מוגשת באתר הציבורי כי Pages נבנה מ-`main` בלי החרגות. בעל הפרויקט מקבל זאת בשלב זה (2027-01-01). אין בה נתונים אישיים.
החרגה עתידית (למשל `_config.yml` עם `exclude`) דורשת אישור, ובדיקה שקבצי האפליקציה עדיין מוגשים.

## T-3: לשדרג את גרסאות GitHub Actions (עדיפות נמוכה)

GitHub מזהיר (2027-01-01) ש-`actions/checkout@v4`, ‏`actions/setup-node@v4` ו-`actions/upload-artifact@v4` מיועדות ל-Node 20 שיוצא משימוש, ומריץ אותן על Node 24. רלוונטי ל-`regression-tests.yml` כאן, ול-`verify-android.yml` ול-`build-android.yml` ב-`Salary-app-native` (שם גם `actions/setup-java@v4` לבדיקה).
שדרוג דורש אישור. שמות בדיקות החובה (`regression`, `verify-build`) חייבים להישאר. שינוי ב-`build-android.yml` נוגע למסלול הפרסום ומחייב אימות בלי פרסום.
