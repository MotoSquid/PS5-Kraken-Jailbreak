//#region telemetry
var __krakenBeaconCount = 0;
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
//#endregion
