//#region telemetry
var __krakenBuild = 'tester-pkg-2026-12-25-r4';
var __krakenBeaconCount = 0;
var __krakenStartMs = Date.now();
var __krakenLastStage = 'boot';
var __krakenLastDetail = '';
var __krakenPageHideSent = false;
var __krakenSessionId = (function () {
  try {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      var a = new Uint8Array(6);
      crypto.getRandomValues(a);
      var out = '';
      for (var i = 0; i < a.length; i += 1) out += ('0' + a[i].toString(16)).slice(-2);
      return out;
    }
  } catch (ignore_crypto) {}
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
})();
window.__krakenSessionId = __krakenSessionId;
window.__krakenBuild = __krakenBuild;
function __krakenClean(v) {
  return String(v === undefined ? '' : v).replace(/[|\r\n]+/g, ' ').slice(0, 220);
}
function __krakenSetStage(stage, detail) {
  __krakenLastStage = String(stage === undefined ? '' : stage).slice(0, 80) || 'unknown';
  __krakenLastDetail = __krakenClean(detail);
}
window.__krakenSetStage = __krakenSetStage;
function __krakenBeaconSync(tag, data) {
  try {
    if (typeof XMLHttpRequest === 'undefined') return;
    var xhr = new XMLHttpRequest();
    var url = '/beacon/' + encodeURIComponent(String(tag));
    if (__krakenSessionId) url += '?sid=' + encodeURIComponent(__krakenSessionId);
    xhr.open('POST', url, false);
    xhr.setRequestHeader('Content-Type', 'text/plain');
    xhr.send(String(data === undefined ? '' : data).slice(0, 12000));
    __krakenBeaconCount += 1;
  } catch (ignore_beacon) {}
}
window.__krakenBeaconSync = __krakenBeaconSync;
var __krakenBeaconQueue = [];
function beacon(tag, data) { __krakenBeaconQueue.push([String(tag), String(data === undefined ? '' : data)]); }
function send_beacon_sync(tag, data) { __krakenBeaconSync(tag, data); }
function flush_beacons() {
  const q = __krakenBeaconQueue;
  __krakenBeaconQueue = [];
  for (let i = 0; i < q.length; i += 1) __krakenBeaconSync(q[i][0], q[i][1]);
}
function __krakenProbeDiagFields() {
  try {
    const q = (typeof window.__krakenProbeState === 'function') ? window.__krakenProbeState() : null;
    if (!q) return '';
    const tails = Array.isArray(q.tails) ? q.tails.length : -1;
    const targets = Array.isArray(q.targets) ? q.targets.length : -1;
    const cands = Array.isArray(q.candFds) ? q.candFds.length : -1;
    return `|ready=${q.exploitReady === undefined ? '?' : (q.exploitReady ? 1 : 0)}|tails=${tails}|targets=${targets}|cands=${cands}|hit=${q.hitFd === undefined ? '?' : q.hitFd}|phase=${__krakenClean(q.phase || '?')}`;
  } catch (ignore_probe_diag) {}
  return '';
}
function __krakenLifecycleSend(tag, extra) {
  try {
    let fw = '';
    try { fw = (typeof FW_VERSION !== 'undefined' && FW_VERSION) ? String(FW_VERSION) : (typeof version !== 'undefined' && version.toString ? String(version.toString()) : ''); } catch (ignore_fw) {}
    const engine = String(window.KRAKEN_ENGINE || window.__krakenEngine || '').slice(0, 40);
    const script = String(window.POC_SCRIPT || '').slice(0, 80);
    const elapsed = Date.now() - __krakenStartMs;
    const data = `build=${__krakenBuild}|fw=${__krakenClean(fw)}|engine=${__krakenClean(engine)}|script=${__krakenClean(script)}|stage=${__krakenClean(__krakenLastStage)}|detail=${__krakenLastDetail}|elapsedMs=${elapsed}|beacons=${__krakenBeaconCount}${extra || ''}${__krakenProbeDiagFields()}`;
    __krakenBeaconSync(tag, data);
  } catch (ignore_lifecycle) {}
}
if (typeof window !== 'undefined' && !window.__krakenLifecycleInstalled) {
  window.__krakenLifecycleInstalled = true;
  try {
    window.addEventListener('pagehide', function () {
      if (__krakenPageHideSent) return;
      __krakenPageHideSent = true;
      __krakenLifecycleSend('EXP_PAGEHIDE', '|reason=pagehide');
    });
    window.addEventListener('error', function (ev) {
      try {
        const msg = __krakenClean(ev && (ev.message || ev.error) || 'error');
        const src = __krakenClean(ev && ev.filename || '');
        const line = ev && ev.lineno ? ev.lineno : 0;
        const col = ev && ev.colno ? ev.colno : 0;
        __krakenBeaconSync('EXP_JSERR', `build=${__krakenBuild}|stage=${__krakenClean(__krakenLastStage)}|detail=${__krakenLastDetail}|msg=${msg}|src=${src}|line=${line}|col=${col}`);
      } catch (ignore_error) {}
    });
    window.addEventListener('unhandledrejection', function (ev) {
      try {
        const reason = ev && ev.reason;
        const msg = __krakenClean(reason && (reason.stack || reason.message) || reason || 'rejection');
        __krakenBeaconSync('EXP_JSERR', `build=${__krakenBuild}|stage=${__krakenClean(__krakenLastStage)}|detail=${__krakenLastDetail}|kind=rejection|msg=${msg}`);
      } catch (ignore_rejection) {}
    });
  } catch (ignore_listener) {}
}
//#endregion
