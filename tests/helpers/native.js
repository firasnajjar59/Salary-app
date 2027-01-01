// התוסף הנייטיבי מדומה: כל קריאה נרשמת ב-window.__native.calls, וכל תשובה ניתנת להגדרה.
const fakeNative = replies => [r => {
  const calls = [], listeners = {};
  const reply = {
    biometricCheck: { available: true }, biometricAuthenticate: { ok: true }, getAppVersion: { versionName: '2.7.3', versionCode: 1 },
    checkForUpdate: { hasUpdate: false }, checkWebOtaUpdate: { hasUpdate: false }, applyWebOtaUpdate: { ok: true }, consumeWidgetMutations: { mutations: [] },
    consumePendingAction: {}, consumePendingShare: { hasShare: false }, consumePendingDispatcherMessage: { hasMessage: false },
    readClipboardText: { text: '' }, getNotificationListenerStatus: { granted: false, enabled: true }, saveAndShareFile: { ok: true }, ...r,
  };
  const names = ['haptic', 'printHtml', 'exportPdfFromHtml', 'biometricCheck', 'biometricAuthenticate', 'getAppVersion', 'checkForUpdate', 'downloadAndInstallApk', 'saveAndShareFile', 'googleDriveAuth', 'googleDriveClearToken', 'checkWebOtaUpdate', 'applyWebOtaUpdate', 'resetWebOta', 'confirmWebOtaBoot', 'syncLiveState', 'syncAlarms', 'consumeWidgetMutations', 'consumePendingAction', 'consumePendingShare', 'consumePendingDispatcherMessage', 'readClipboardText', 'getNotificationListenerStatus', 'openNotificationListenerSettings', 'setDispatcherListenerConfig', 'requestPermissions'];
  const SalaryNative = { addListener: (n, f) => { listeners[n] = f; } };
  const once = new Set(['consumeWidgetMutations', 'consumePendingAction', 'consumePendingShare', 'consumePendingDispatcherMessage']);
  for (const n of names) SalaryNative[n] = async arg => {
    calls.push([n, arg === undefined ? null : JSON.parse(JSON.stringify(arg))]);
    const value = reply[n] ?? {};
    if (once.has(n)) reply[n] = {}; // כמו בצד הנייטיבי: כל פריט נמסר פעם אחת
    return value;
  };
  const App = { addListener: (n, f) => { listeners['App.' + n] = f; }, minimizeApp: () => calls.push(['minimizeApp', null]) };
  window.Capacitor = { isNativePlatform: () => true, Plugins: { SalaryNative, App } };
  window.__native = { calls, listeners, reply, last: n => calls.filter(c => c[0] === n).at(-1)?.[1], count: n => calls.filter(c => c[0] === n).length };
}, replies || {}];
module.exports = { fakeNative };
