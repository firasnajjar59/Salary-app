// מיקום האפליקציה הנבדקת. ברירת המחדל: המאגר הזה עצמו.
// APP_DIR   – הרצת אותן בדיקות על עותק אחר (למשל worktree של main)
// NATIVE_DIR – מיקום Salary-app-native. אם הוא חסר, בדיקות ההתאמה אליו מדולגות.
const fs = require('fs');
const path = require('path');

const APP_DIR = path.resolve(process.env.APP_DIR || path.join(__dirname, '..', '..'));
const NATIVE_DIR = path.resolve(process.env.NATIVE_DIR || path.join(__dirname, '..', '..', '..', 'Salary-app-native'));
const JAVA_DIR = path.join(NATIVE_DIR, 'android/app/src/main/java/com/firasnajjar/salaryapp');

const readApp = rel => fs.readFileSync(path.join(APP_DIR, rel), 'utf8');
const readJava = name => fs.readFileSync(path.join(JAVA_DIR, name), 'utf8');
const hasNative = () => fs.existsSync(JAVA_DIR);

module.exports = { APP_DIR, NATIVE_DIR, JAVA_DIR, readApp, readJava, hasNative };
