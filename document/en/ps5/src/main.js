//#region Errors
window.onerror = function (message, source, line, column, error) {
  let msg = message;

  if (error && error.stack) {
    msg += `\n${error.stack}`;
  } else {
    msg += `\n@${source}:${line}:${column}`;
  }

  logger.error(msg);
  return true;
};

window.onunhandledrejection = function (event) {
  const err = event.reason;

  let msg = err && err.message ? err.message : String(err);

  if (err && err.stack) {
    msg += `\n${err.stack}`;
  }

  logger.error(msg);
};
//#endregion

//#region Loader
const LOAD_TIMEOUT_MS = 15000;
const CACHE_TAG = String(Date.now());

function load_script(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout loading script: ${src}`));
    }, LOAD_TIMEOUT_MS);

    function cleanup() {
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      script.remove();
    }

    script.src = src.includes('?') ? src : `${src}?v=${CACHE_TAG}`;
    script.onload = () => {
      cleanup();
      resolve();
    };
    script.onerror = () => {
      cleanup();
      reject(new Error(`Failed to load script: ${src}`));
    };

    document.head.appendChild(script);
  });
}

async function fetch_poc_source() {
  const name =
    typeof globalThis.POC_SCRIPT === 'string' && globalThis.POC_SCRIPT ? globalThis.POC_SCRIPT : 'payload.js';
  const response = await fetch(`src/poc/${name}?v=${CACHE_TAG}`);
  if (!response.ok) throw new Error('POC_FETCH_' + response.status);
  globalThis.POC_SOURCE = await response.text();
  globalThis.POC_SOURCE_NAME = name;
}
//#endregion

//#region Bootstrap
async function main() {
  // Cache-bust every asset: the Guide caches repeated asset URLs across
  // page loads AND reboots, so a static URL silently serves a stale file
  // after edits (proven 2026-12-09: patched boot.js never took effect).
  await load_script('src/core.js?v=' + Date.now());
  logger.init();

  const params = new URLSearchParams(window.location.search);
  const engine = String(globalThis.KRAKEN_ENGINE || params.get('engine') || 'galberik').toLowerCase();
  globalThis.KRAKEN_ENGINE = engine;
  if (engine !== 'legacy') {
    await load_script('src/telemetry.js?v=' + Date.now());
  }

  version.init();

  if (version.console !== 5) throw new Error(`Unsupported console ${version.console}`);

  // PS5 14.20: dedicated FontRanges chain (Unkown607, MIT) under src/chain1420/.
  // PS5 14.22/14.23/14.40/14.42: vendored ElNino FontRanges chain (GPL-3.0)
  // under src/chain_elnino/.
  if (FW_VERSION === '14.20' || FW_VERSION === '14.22' || FW_VERSION === '14.23' || FW_VERSION === '14.40' || FW_VERSION === '14.42') {
    if (typeof send_beacon_sync !== 'function') {
      await load_script('src/telemetry.js?v=' + Date.now());
    }
    if (FW_VERSION === '14.20') {
      await load_script('src/chain1420/engine.js?v=' + Date.now());
      if (typeof krakenFontRanges1420Main !== 'function') {
        throw new Error('FontRanges 14.20 adapter failed to load');
      }
      return krakenFontRanges1420Main();
    }
    globalThis.POC_SCRIPT = 'fontranges-entry.js';
    await load_script('src/chain_elnino/engine.js?v=' + Date.now());
    if (typeof krakenElNinoMain !== 'function') {
      throw new Error('ElNino chain adapter failed to load');
    }
    return krakenElNinoMain();
  }

  if (engine === 'legacy') {
    await load_script(`src/firmware/offsets/${FW_VERSION}.js?v=${Date.now()}`);
    if (typeof OFFSETS === 'undefined' || OFFSETS.firmware !== FW_VERSION) {
      throw new Error(`Offsets do not match firmware ${FW_VERSION}`);
    }
    if (OFFSETS.calibrated === false) {
      logger.info(`offsets: placeholder values for ${FW_VERSION}`);
    }
    await load_script(`src/firmware/calibration/${FW_VERSION}.js?v=${Date.now()}`);
    if (typeof GEOMETRY === 'undefined' || GEOMETRY.firmware !== FW_VERSION) {
      throw new Error(`Calibration does not match firmware ${FW_VERSION}`);
    }
    if (!GEOMETRY.calibrated) {
      logger.info(`geometry: placeholder values for ${FW_VERSION}`);
    }
    const fwProbe = (typeof probeScriptForFirmware === 'function')
      ? probeScriptForFirmware(FW_VERSION)
      : (FW_VERSION === '14.10' ? 'payload.probe1410.js' : 'payload.probe757.js');
    if (typeof globalThis.POC_SCRIPT !== 'string' || !globalThis.POC_SCRIPT) {
      globalThis.POC_SCRIPT = fwProbe;
    } else if (fwProbe !== 'payload.probe757.js' && (globalThis.POC_SCRIPT === 'payload.probe757.js' || globalThis.POC_SCRIPT === 'payload.probe757.exp.js')) {
      globalThis.POC_SCRIPT = fwProbe;
      logger.info(`firmware ${FW_VERSION}: selecting ${fwProbe}`);
    }
    await load_script('src/firmware/impl.js?v=' + Date.now());
    await load_script('src/webkit/arw.js?v=' + Date.now());
    await load_script('src/native/boot.js?v=' + Date.now());
    await load_script('src/native/rop.js?v=' + Date.now());
    await load_script('src/native/call.js?v=' + Date.now());
    await load_script('src/native/arena.js?v=' + Date.now());
    await load_script('src/userland.js?v=' + Date.now());

    const result = await arw_main();
    if (!result.ok) {
      logger.error(`verdict: ${result.verdict}`);
      return result;
    }
    logger.info(`pid = ${result.verdict}`);
    if (typeof uaf_exhaust === 'function') {
      try {
        uaf_exhaust();
      } catch (error) {
        const msg = String((error && error.message) || error);
        logger.error('UAF_ERR ' + msg);
        beacon('UAF', 'CTX_ERR|' + msg.slice(0, 80));
        flush_beacons();
      }
    }
    return result;
  }

  // Experimental Galberik Userland 2.0 engine. Same pre-exploit page and same
  // Kraken probe/payload handoff; 14.00 is validated, 14.10+ needs tester data.
  logger.info(`engine=galberik (experimental) firmware=${FW_VERSION}`);
  try {
    const buildId = (typeof globalThis.__krakenBuild === 'string') ? globalThis.__krakenBuild : 'unknown';
    send_beacon_sync('BOOT', `rev=experimental-galberik20-${FW_VERSION}|engine=galberik|fw=${FW_VERSION}|build=${buildId}|ua=${navigator.userAgent}`);
  } catch (ignore_boot_beacon) {}
  const chain_scripts = [
    'src/chain/notify.js',
    'src/chain/rop.js',
    'src/chain/profiles.js',
    'src/chain/heap.js',
    'src/chain/arw.js',
    'src/chain/fake.js',
    'src/chain/calibrate.js',
    'src/chain/engine.js',
  ];
  for (const src of chain_scripts) {
    await load_script(src + '?v=' + Date.now());
  }
  const fwProbe = (typeof probeScriptForFirmware === 'function')
    ? probeScriptForFirmware(FW_VERSION)
    : (FW_VERSION === '14.10' ? 'payload.probe1410.js' : 'payload.probe757.js');
  if (typeof globalThis.POC_SCRIPT !== 'string' || !globalThis.POC_SCRIPT) {
    globalThis.POC_SCRIPT = fwProbe;
  } else if (fwProbe !== 'payload.probe757.js' && (globalThis.POC_SCRIPT === 'payload.probe757.js' || globalThis.POC_SCRIPT === 'payload.probe757.exp.js')) {
    globalThis.POC_SCRIPT = fwProbe;
    logger.info(`firmware ${FW_VERSION}: selecting ${fwProbe}`);
  }
  logger.info(`experimental probe script: ${globalThis.POC_SCRIPT}`);
  await fetch_poc_source();
  const result = await krakenGalberikMain(globalThis.POC_SOURCE);
  if (result && result.ok) {
    logger.info(`pid = ${result.verdict}`);
  } else {
    logger.error(`verdict: ${result && result.verdict ? result.verdict : 'unknown'}`);
  }
  return result;
}
//#endregion

//#region Inkjet launcher UI
const inkjet = {
  status: null,
  jailbreakBtn: null,
  henBtn: null,
  shelluiBtn: null,
  payloads: null,
  running: false,
  jailbroken: false,
  attempted: false,
  henBusy: false,
  shelluiBusy: false,
  henPollTimer: null,
  shelluiPollTimer: null,
  stateTimer: null,
  hostLogSeq: -1,
  hostLogTimer: null,
  hostLogBusy: false,
  hostLogEnabled: false,
  hostState: null,
  progress: null,
  payloadBtn: null,
  payloadPanel: null,
  payloadList: null,
  payloadStatus: null,
  payloadOutput: null,
  payloadCloseBtn: null,
  payloadTabs: null,
  payloadTabPayloads: null,
  payloadTabPackages: null,
  payloadTabSaved: null,
  payloadIconBtn: null,
  payloadTab: 'payloads',
  payloadData: null,
  savedFiles: null,
  savedLoaded: false,
  savedBusy: false,
  savedError: null,
  payloadBusy: false,
  payloadPs5Ip: '',
  deckActive: false,
  deckShell: null,
  deckView: 'deck',
  deckTab: 'payloads',
  deckData: null,
  deckSaved: null,
  deckSavedLoaded: false,
  deckSavedBusy: false,
  deckSavedError: '',
  deckCatalogBusy: false,
  deckCatalogError: '',
  deckPackageStatus: {},
  deckPackageLoaded: false,
  deckPackageBusy: false,
  deckUpdates: null,
  deckUpdatesLoaded: false,
  deckUpdatesBusy: false,
  deckUpdatesError: '',
  deckUpdatesSource: '',
  deckUpdatesCheckedAt: 0,
  deckVersionModalId: null,
  deckIconState: null,
  deckIconBusy: false,
  deckProgressTimer: null,
  deckInstallActiveId: null,
  deckBusy: false,
  deckQuery: '',
  deckGrid: false,
  deckBookmarks: [],
  deckStorageOk: true,
  deckTabButtons: null,
};

function inkjetSetStatus(text, kind) {
  if (!inkjet.status) return;
  inkjet.status.textContent = String(text);
  inkjet.status.className = kind || '';
}

function inkjetHostLogAppend(lines) {
  if (!lines || !lines.length) return;
  var consoleEl = document.getElementById('console');
  if (!consoleEl) return;
  try {
    consoleEl.append(lines.join('\n') + '\n');
    consoleEl.scrollTop = consoleEl.scrollHeight;
  } catch (e) {
    consoleEl.textContent += lines.join('\n') + '\n';
    consoleEl.scrollTop = consoleEl.scrollHeight;
  }
}

function inkjetHostLogParse(xhr) {
  if (!xhr || xhr.status < 200 || xhr.status >= 300) return null;
  try { return JSON.parse(xhr.responseText || '{}'); } catch (e) { return null; }
}

function inkjetHostLogInit() {
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/inkjet/log?since=-1&t=' + Date.now(), false);
    xhr.send();
    var res = inkjetHostLogParse(xhr);
    if (res && res.ok && typeof res.seq === 'number') {
      inkjet.hostLogSeq = res.seq;
      inkjet.hostLogEnabled = true;
    }
  } catch (e) {
    inkjet.hostLogEnabled = false;
  }
}

function inkjetHostLogDrainSync() {
  if (!inkjet.hostLogEnabled) return;
  var guard = 0;
  while (guard++ < 12) {
    var res = null;
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', '/inkjet/log?since=' + encodeURIComponent(inkjet.hostLogSeq) + '&limit=1500&t=' + Date.now(), false);
      xhr.send();
      res = inkjetHostLogParse(xhr);
    } catch (e) {
      return;
    }
    if (!res) return;
    if (typeof res.seq === 'number' && res.seq < inkjet.hostLogSeq) {
      inkjet.hostLogSeq = 0;
      continue;
    }
    var lines = Array.isArray(res.lines) ? res.lines : [];
    if (lines.length) inkjetHostLogAppend(lines);
    if (typeof res.seq === 'number') inkjet.hostLogSeq = res.seq;
    if (!res.more || !lines.length) return;
  }
}

function inkjetHostLogPoll() {
  if (!inkjet.hostLogEnabled || inkjet.hostLogBusy) return;
  inkjet.hostLogBusy = true;
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/inkjet/log?since=' + encodeURIComponent(inkjet.hostLogSeq) + '&limit=1500&t=' + Date.now(), true);
    xhr.timeout = 3000;
    xhr.onload = function () {
      inkjet.hostLogBusy = false;
      var res = inkjetHostLogParse(xhr);
      if (!res) return;
      if (typeof res.seq === 'number' && res.seq < inkjet.hostLogSeq) {
        inkjet.hostLogSeq = 0;
        inkjetHostLogPoll();
        return;
      }
      if (typeof res.seq === 'number' && res.seq === inkjet.hostLogSeq) return;
      var lines = Array.isArray(res.lines) ? res.lines : [];
      if (lines.length) inkjetHostLogAppend(lines);
      if (typeof res.seq === 'number') inkjet.hostLogSeq = res.seq;
      if (res.more) inkjetHostLogPoll();
    };
    xhr.onerror = xhr.ontimeout = function () { inkjet.hostLogBusy = false; };
    xhr.send();
  } catch (e) {
    inkjet.hostLogBusy = false;
  }
}

function inkjetHostLogStart() {
  if (!inkjet.hostLogEnabled || inkjet.hostLogTimer) return;
  inkjetHostLogPoll();
  inkjet.hostLogTimer = setInterval(inkjetHostLogPoll, 200);
}

function inkjetHostLogStop() {
  if (!inkjet.hostLogTimer) return;
  clearInterval(inkjet.hostLogTimer);
  inkjet.hostLogTimer = null;
}

function inkjetHostLogYield() {
  if (!inkjet.hostLogEnabled) return null;
  inkjetHostLogDrainSync();
  return new Promise(function (resolve) { setTimeout(resolve, 30); });
}

const DK_PATHS = {
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  box: 'M2 7l10-5 10 5v10l-10 5-10-5zM2 7l10 5 10-5M7 4.5l10 5M12 12v10',
  mark: 'M5 3h14v19l-7-5-7 5z',
  star: 'M12 2l3 7h7l-5.5 4 2 7L12 16l-6.5 4 2-7L2 9h7z',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list: 'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  terminal: 'M2 4h20v16H2zM6 9l3 3-3 3m6 0h5',
  drive: 'M2 14l3-10h14l3 10v6H2zM2 14h20M6 17h1m3 0h1',
  down: 'M5 9l7 7 7-7',
  refresh: 'M4 4v6h6M20 20v-6h-6M20 9A8 8 0 016 5L4 7m16 10l-2 2A8 8 0 016 15',
  home: 'M2 11L12 2l10 9M5 9v12h5v-7h4v7h5V9',
  search: 'M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M15 15l6 6',
  download: 'M12 3v12m0 0l-4-4m4 4l4-4M4 20h16'
};

const DK_BRAND_SVG =
  '<svg viewBox="0 0 40 44" aria-hidden="true">' +
  '<path fill="currentColor" stroke="none" d="M20 1Q4 7 10 21L5 25Q10 26 13 24Q19 31 27 24L35 25L30 21Q36 7 20 1"/>' +
  '<path stroke="#03121a" stroke-width="3" d="M13 17l4 3m10-3-4 3"/>' +
  '<path stroke-width="3" d="M13 23C14 36 0 32 4 23M27 23C26 36 40 32 36 23M16 25Q17 31 10 35Q6 37 9 40M24 25Q23 31 30 35Q34 37 31 40M20 25V41"/>' +
  '</svg>';

function dkIcon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + (DK_PATHS[name] || DK_PATHS.layers) + '"/></svg>';
}

function dkEsc(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function dkSize(bytes) {
  var n = Number(bytes) || 0;
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

function dkSymbolFor(item, kind) {
  if (kind === 'saved') return 'drive';
  var id = String(item.id || '');
  if (id === 'kstuff' || id === 'kstuff-14.10' || id === 'shadowmountplus') return id === 'shadowmountplus' ? 'drive' : 'chip';
  if (id === 'payload-manager' || id === 'orbit-store' || id === 'recompstore-installer' || id === 'shellui-reset') return 'terminal';
  if (id === 'mount-retro') return 'drive';
  if (item.type === 'package') return 'box';
  if (item.category === 'networking' || item.category === 'files') return 'layers';
  return 'box';
}

function dkFirmwareText(item) {
  var fw = Array.isArray(item.firmware) ? item.firmware : [];
  if (!fw.length) return 'untested';
  return fw.map(function (f) {
    return f.version + (f.status === 'works' ? ' ✓' : f.status === 'partial' ? ' ~' : ' ✗');
  }).join(', ');
}

function dkFirmwareDetail(item) {
  var fw = Array.isArray(item.firmware) ? item.firmware : [];
  if (!fw.length) return 'untested';
  return fw.map(function (f) {
    return dkEsc(f.version) + ' ' + dkEsc(f.status) + (f.note ? ' — ' + dkEsc(f.note) : '');
  }).join('<br>');
}

function inkjetDeckEscape(value) { return dkEsc(value); }

function inkjetDeckLoadPrefs() {
  inkjet.deckBookmarks = [];
  inkjet.deckGrid = false;
  inkjet.deckStorageOk = true;
  try {
    var raw = localStorage.getItem('inkjet.deck.v2');
    if (raw) {
      var saved = JSON.parse(raw);
      if (saved && Array.isArray(saved.bookmarks)) {
        inkjet.deckBookmarks = saved.bookmarks.filter(function (id) { return typeof id === 'string'; });
      }
      if (saved && typeof saved.grid === 'boolean') inkjet.deckGrid = saved.grid;
    }
  } catch (e) {
    inkjet.deckStorageOk = false;
  }
}

function inkjetDeckSavePrefs() {
  try {
    localStorage.setItem('inkjet.deck.v2', JSON.stringify({ bookmarks: inkjet.deckBookmarks, grid: inkjet.deckGrid }));
    inkjet.deckStorageOk = true;
  } catch (e) {
    inkjet.deckStorageOk = false;
  }
}

function inkjetDeckInjectStyle() {
  if (document.getElementById('dk-style')) return;
  var style = document.createElement('style');
  style.id = 'dk-style';
  style.textContent = `
@font-face{font-family:Deck;src:url("assets/fonts/BarlowCondensed-Bold.ttf")}
:root{--dk-ice:#73e2fa;--dk-gold:#ffb443;--dk-cream:#fff5da;--dk-line:#20475a;--dk-dim:#97b5c5;--dk-mint:#8aedc2}
body.dk-active{margin:0;padding:0;height:auto;min-height:100%;display:block;overflow:auto;background:#020e16;color:#eaf4f7;font:16px Arial,sans-serif}
body.dk-active:before{content:"";position:fixed;top:0;left:0;right:0;bottom:0;z-index:-1;background:linear-gradient(#00121a55,transparent),url("assets/kraken-payload-bg.jpg") center/100% 100% no-repeat}
#dk-app{min-height:100vh;font:16px Arial,sans-serif;color:#eaf4f7}
#dk-app *{box-sizing:border-box}
#dk-app button,#dk-app input{font:inherit;color:inherit;background:none;border:none}
#dk-app button{cursor:pointer;justify-content:center;padding:0;min-height:44px;color:var(--dk-dim)}
#dk-app button:hover{color:var(--dk-ice);background:#123342}
#dk-app button:focus,#dk-app input:focus{outline:2px solid var(--dk-gold);outline-offset:2px}
#dk-app svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round;flex:none}
#dk-app .dk-header{background:#020c13f5;border-bottom:1px solid var(--dk-line)}
#dk-app .dk-wrap{width:88%;max-width:1080px;margin:auto;height:72px;display:flex;align-items:center}
#dk-app .dk-brand{font:32px Deck;letter-spacing:3px;color:var(--dk-cream);transform:skew(-8deg);display:flex;align-items:center}
#dk-app .dk-brand svg{width:39px;height:42px;margin-right:12px;color:var(--dk-ice)}
#dk-app .dk-small{font:12px 'Courier New',monospace;letter-spacing:1px;margin-left:auto;color:var(--dk-dim);display:flex;align-items:center}
#dk-app .dk-small:before{content:"";width:7px;height:7px;background:var(--dk-gold);box-shadow:0 0 10px #ffa83780;border-radius:50%;margin-right:9px}
#dk-app .dk-small[data-state="live"]:before{background:var(--dk-mint);box-shadow:0 0 10px #7ef0c080}
#dk-app .dk-small[data-state="ready"]:before{background:#7896a8;box-shadow:none}
#dk-app .dk-launch{padding:0 17px;border:1px solid #326074;border-radius:6px;font:bold 14px Arial;color:var(--dk-ice);margin-left:25px;display:flex;align-items:center}
#dk-app .dk-launch svg{margin-right:9px}
#dk-app .dk-hero{height:clamp(112px,12vw,215px);background:#020c13 url("assets/kraken-payload-header.jpg") center/cover;border-bottom:1px solid #366173;box-shadow:0 10px 35px #0006}
#dk-app .dk-main{width:88%;max-width:1080px;margin:auto}
#dk-app .dk-title{display:flex;align-items:center;justify-content:space-between;margin:32px 0 18px;flex-wrap:wrap;gap:14px}
#dk-app h1{font:normal 48px/1 Deck;letter-spacing:1px;color:var(--dk-cream);margin:0;text-transform:uppercase}
#dk-app h1 span{color:var(--dk-ice)}
#dk-app .dk-tools{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-left:auto}
#dk-app .dk-search{display:flex;align-items:center;background:#03131cf2;border:1px solid #295365;border-radius:7px;color:var(--dk-dim);padding-left:14px}
#dk-app .dk-search input{width:210px;min-width:0;height:44px;padding:0 12px;color:white;font-size:15px}
#dk-app .dk-search input::placeholder{color:#9ab5c3}
#dk-app .dk-views{display:flex;align-items:center;background:#03131cf2;border:1px solid #295365;border-radius:7px;color:var(--dk-dim);overflow:hidden}
#dk-app .dk-views button{width:45px}
#dk-app .dk-views [aria-pressed="true"]{background:#143d4c;color:var(--dk-ice)}
#dk-app .dk-views button:focus{outline-offset:-3px}
#dk-app .dk-icon-btn{padding:0 14px;border:1px solid rgba(255,180,67,.55);border-radius:7px;color:var(--dk-gold);font:bold 12px Arial;letter-spacing:.04em;white-space:nowrap}
#dk-app .dk-icon-btn:hover:not(:disabled){border-color:var(--dk-gold);color:var(--dk-cream)}
#dk-app .dk-tabs{display:flex;align-items:center;border-bottom:1px solid #2a5365;margin-bottom:18px;flex-wrap:wrap}
#dk-app .dk-tabs button{height:52px;margin-right:26px;padding:0 6px;border-bottom:3px solid transparent;font-weight:bold;display:flex;align-items:center}
#dk-app .dk-tabs svg{margin-right:9px}
#dk-app .dk-tabs [aria-pressed="true"]{color:var(--dk-gold);border-color:currentColor}
#dk-app .dk-tabs b{font:13px monospace;background:#183341;color:#b2ccd8;padding:2px 7px;border-radius:5px;margin-left:9px}
#dk-app .dk-tabs [aria-pressed="true"] b{background:#402d17;color:var(--dk-gold)}
#dk-app .dk-notice{padding:11px 14px;margin-bottom:14px;border-radius:8px;border:1px solid #295365;background:rgba(3,19,28,.92);font-size:13px;line-height:1.45;color:#cfe3eb}
#dk-app .dk-notice.ok{border-color:rgba(126,240,176,.45);color:#b8f5cd}
#dk-app .dk-notice.err{border-color:rgba(255,139,139,.5);color:#ffb8ad}
#dk-app .dk-notice.busy{border-color:rgba(255,180,67,.5);color:#ffd38a}
#dk-app .dk-progress{margin:0 0 14px;padding:10px 12px;border:1px solid #295365;border-radius:8px;background:rgba(3,19,28,.92)}
#dk-app .dk-progress-head{display:flex;justify-content:space-between;gap:14px;align-items:baseline;font-size:12px;line-height:1.4;color:#d8eef5;margin-bottom:7px}
#dk-app .dk-progress-pct{color:var(--dk-gold);font:bold 12px 'Courier New',monospace;white-space:nowrap}
#dk-app .dk-progress-track{height:8px;border-radius:4px;background:#0c2634;border:1px solid #1c4a5e;overflow:hidden}
#dk-app .dk-progress-bar{height:100%;width:0%;background:linear-gradient(90deg,#137a99,#73e2fa 62%,#ffb443);border-radius:4px;transition:width .25s ease}
#dk-app #dk-list{display:grid;grid-gap:13px}
#dk-app #dk-list.dk-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
#dk-app article{background:linear-gradient(110deg,#0a2533fa,#051721fa 74%);border:1px solid var(--dk-line);border-radius:10px;min-width:0;transition:border-color .15s}
#dk-app article:hover,#dk-app article:focus-within{border-color:#43849a}
#dk-app .dk-row{display:flex;align-items:center;padding:21px 24px}
#dk-app .dk-symbol{display:grid;place-items:center;flex:none;width:66px;height:66px;border:1px solid #286073;background:#0a3545;border-radius:12px;color:var(--dk-ice);margin-right:22px}
#dk-app .dk-symbol svg{width:35px;height:35px;stroke-width:1.45}
#dk-app article[data-tone="green"] .dk-symbol{color:var(--dk-mint);background:#0b3435;border-color:#216159}
#dk-app article[data-tone="gold"] .dk-symbol{color:#ffc477;background:#30291e;border-color:#654c2c}
#dk-app .dk-info{flex:1;min-width:0}
#dk-app h2{font:25px/1.15 Deck;color:var(--dk-cream);letter-spacing:.4px;margin:0;text-transform:none;overflow-wrap:anywhere}
#dk-app .dk-version{display:inline-block;margin-left:10px;vertical-align:middle;color:#a9c4d4;font:12px 'Courier New',monospace;letter-spacing:1px}
#dk-app .dk-badge{display:inline-block;margin-left:9px;vertical-align:middle;font:10px 'Courier New',monospace;letter-spacing:.12em;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,180,67,.55);color:var(--dk-gold)}
#dk-app .dk-badge-installed{border-color:rgba(126,240,176,.55);color:#8aedc2;background:rgba(11,48,45,.55)}
#dk-app article[data-installed="true"]{border-color:#216159}
#dk-app .dk-btn.dk-install{background:linear-gradient(180deg,#b67a22 0%,#7a4d11 100%);border-color:rgba(255,180,67,.75);color:#fff4df}
#dk-app .dk-btn.dk-install:hover:not(:disabled){background:linear-gradient(180deg,#d18d2a 0%,#8d5a14 100%)}
#dk-app .dk-btn.dk-remove{background:rgba(74,29,16,.55);border-color:#a76550;color:#ffd6c8}
#dk-app .dk-btn.dk-remove:hover:not(:disabled){background:rgba(94,38,21,.8)}
#dk-app .dk-btn.dk-update{background:linear-gradient(180deg,#117d96 0%,#0b5266 100%);border-color:rgba(115,226,250,.7);color:#effbff}
#dk-app .dk-btn.dk-update:hover:not(:disabled){background:linear-gradient(180deg,#1697b4 0%,#0d647c 100%)}
#dk-app .dk-btn.dk-versions{background:rgba(12,38,52,.85);border-color:#2b5d73;color:#cfeaf3}
#dk-app .dk-btn.dk-versions:hover:not(:disabled){background:rgba(18,55,74,.95)}
#dk-app .dk-badge-update{background:#0f667d;border-color:rgba(115,226,250,.55);color:#c8f6ff}
#dk-app .dk-update-summary{display:flex;align-items:center;justify-content:space-between;gap:14px;margin:0 0 14px;padding:12px 14px;border:1px solid #295365;border-radius:8px;background:rgba(3,19,28,.92);font-size:13px;line-height:1.4;color:#d8eef5}
#dk-app .dk-section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:18px 0 10px;color:var(--dk-gold);font:bold 12px 'Courier New',monospace;letter-spacing:1.2px;text-transform:uppercase}
#dk-app .dk-version-list{display:grid;gap:8px;margin:10px 0 0}
#dk-app .dk-version-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid #295365;border-radius:8px;background:rgba(3,19,28,.82)}
#dk-app .dk-version-row strong{display:block;color:#f4efe6;font-size:15px}
#dk-app .dk-version-meta{display:block;margin-top:3px;color:#b2ccd8;font-size:12px;line-height:1.4}
#dk-app .dk-modal-backdrop{position:fixed;inset:0;z-index:10000;background:rgba(0,7,12,.72);display:flex;align-items:center;justify-content:center;padding:20px}
#dk-app .dk-modal-backdrop[hidden]{display:none}
#dk-app .dk-modal-panel{width:min(720px,100%);max-height:86vh;overflow:auto;border:1px solid #2c5b70;border-radius:12px;background:#041822;box-shadow:0 24px 80px rgba(0,0,0,.55);padding:18px 18px 20px}
#dk-app .dk-modal-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
#dk-app .dk-modal-head h2{margin:0;color:var(--dk-gold);font-size:20px}
#dk-app .dk-modal-close{width:34px;height:34px;border:1px solid #2b5d73;border-radius:8px;background:rgba(12,38,52,.85);color:#d8eef5;font-size:22px;line-height:1}
#dk-app .dk-modal-note{margin:8px 0 0;color:#b2ccd8;font-size:13px;line-height:1.5}
#dk-app .dk-info p{margin:7px 0 10px;color:#b6ccd6;line-height:1.45;font-size:15px}
#dk-app .dk-tag{font:11px 'Courier New',monospace;letter-spacing:1px;text-transform:uppercase;color:var(--dk-ice);font-weight:bold}
#dk-app .dk-size{font:12px 'Courier New',monospace;letter-spacing:0;color:#acc6d3}
#dk-app .dk-size:before{content:" / ";color:#547e92;margin:0 5px}
#dk-app .dk-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-left:14px}
#dk-app .dk-btn{padding:0 13px;border:1px solid #306076;border-radius:6px;font:bold 13px Arial;color:var(--dk-ice);min-height:42px;white-space:nowrap}
#dk-app .dk-btn.dk-run{background:linear-gradient(180deg,#137a99 0%,#0a3e52 100%);border-color:#63d8f5;color:var(--dk-cream)}
#dk-app .dk-btn.dk-save{background:rgba(4,20,30,.82);color:#cfeef8;border-color:#2c8aa6}
#dk-app .dk-btn.dk-delete{background:linear-gradient(180deg,#7a3520 0%,#4a1d10 100%);border-color:#d6855f;color:#ffe7d6}
#dk-app .dk-btn:disabled{opacity:.4;cursor:default}
#dk-app .dk-bookmark{width:44px;height:44px;border:1px solid transparent;border-radius:6px}
#dk-app .dk-bookmark[aria-pressed="true"]{color:var(--dk-gold)}
#dk-app .dk-bookmark[aria-pressed="true"] svg{fill:currentColor}
#dk-app .dk-more{border:1px solid #306076;border-radius:6px;min-width:105px;padding:0 10px;color:var(--dk-ice);font:bold 13px Arial;display:flex;align-items:center;justify-content:center}
#dk-app .dk-more svg{margin-left:9px;width:16px;height:16px}
#dk-app .dk-more[aria-expanded="true"] svg{transform:rotate(180deg)}
#dk-app .dk-extra{border-top:1px solid var(--dk-line);padding:17px 24px;background:#010d1555;line-height:1.6;color:#bbd2de;overflow-wrap:anywhere;font-size:13px}
#dk-app .dk-extra b{color:var(--dk-ice);font:bold 12px 'Courier New',monospace;letter-spacing:.04em}
#dk-app .dk-extra code{font-family:'Courier New',monospace;color:#d8e8ee}
#dk-app .dk-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 22px}
#dk-app .dk-detail-wide{grid-column:1/-1}
#dk-app .dk-output{margin:16px 0 0;padding:12px 14px;border:1px solid var(--dk-line);border-radius:8px;background:rgba(1,13,21,.92);color:#b8dce8;font:12px 'Courier New',monospace;line-height:1.45;white-space:pre-wrap;word-break:break-word;max-height:24vh;overflow:auto}
#dk-app .dk-footer{display:flex;align-items:center;color:#9fc3d1;font:11px 'Courier New',monospace;letter-spacing:1px;margin:26px 0 38px;justify-content:space-between}
#dk-app .dk-footer:before,#dk-app .dk-footer:after{content:"";height:1px;background:var(--dk-line);flex:1;margin-right:18px}
#dk-app .dk-footer:after{margin:0 0 0 18px}
#dk-app .dk-grid article{align-self:start}
#dk-app .dk-grid .dk-row{flex-wrap:wrap;padding:20px}
#dk-app .dk-grid .dk-symbol{margin:0}
#dk-app .dk-grid .dk-info{order:2;flex-basis:100%;margin:18px 0}
#dk-app .dk-grid .dk-actions{order:3;width:100%;margin:0;justify-content:flex-start}
#dk-app .dk-grid .dk-bookmark{margin-left:auto}
#dk-app .dk-grid .dk-info p{display:none}
#dk-app .dk-grid h2{font-size:19px}
#dk-app .dk-grid .dk-version{display:block;margin:5px 0}
#dk-app #dk-empty{text-align:center;margin:5vh auto;background:#041620f5;border:1px solid var(--dk-line);border-radius:12px;overflow:hidden;padding:30px;max-width:700px}
#dk-app #dk-empty h2{font:30px Deck;color:var(--dk-cream);margin-bottom:8px}
#dk-app #dk-empty p{color:#b6ccd6;margin:0 0 16px;line-height:1.45}
#dk-app .dk-primary{background:var(--dk-gold);color:#10161a;margin:0 auto;border:none;min-width:170px;padding:0 18px;font:bold 14px Arial;border-radius:6px}
#dk-app .dk-primary:hover{background:var(--dk-cream);color:#10161a}
#dk-app [hidden]{display:none!important}
#dk-app .dk-launcher-main{max-width:920px;padding:30px 0 45px}
#dk-app .dk-launcher-card{background:linear-gradient(110deg,#0a2533fa,#051721fa 74%);border:1px solid var(--dk-line);border-radius:12px;padding:24px}
#dk-app #inkjet{padding:0;background:none;border:0;font-family:Arial,sans-serif}
#dk-app #inkjet .brand,#dk-app #inkjet .sub{display:none}
#dk-app #status{margin:0 0 12px;font-size:15px;line-height:1.5;color:#dbeaf0;min-height:1.5em}
#dk-app #status.ok{color:#9cf3b0}
#dk-app #status.err{color:#ffb1a3}
#dk-app #status.busy{color:#ffd28a}
#dk-app #status.busy::before{content:"";display:inline-block;width:12px;height:12px;margin-right:8px;vertical-align:-1px;border:2px solid #3c7c93;border-top-color:var(--dk-ice);border-radius:50%;animation:inkjet-spin .8s linear infinite}
@keyframes inkjet-spin{to{transform:rotate(360deg)}}
#dk-app #inkjet-progress{display:none;position:relative;height:6px;margin:10px 0 2px;overflow:hidden;border-radius:3px;background:#22303a}
#dk-app #inkjet-progress.on{display:block}
#dk-app #inkjet-progress::after{content:"";position:absolute;top:0;bottom:0;left:0;width:35%;background:linear-gradient(90deg,#2b6678,var(--dk-ice));border-radius:3px;animation:inkjet-bar 1.1s ease-in-out infinite}
@keyframes inkjet-bar{0%{left:-35%}100%{left:100%}}
#dk-app #actions{display:flex;gap:12px;margin-top:16px;flex-wrap:wrap}
#dk-app #actions button{min-width:160px;padding:0 22px;min-height:46px;border:1px solid #3c7c93;border-radius:8px;background:linear-gradient(180deg,#137a99,#0a3e52);color:var(--dk-cream);font:bold 15px Arial;letter-spacing:.03em}
#dk-app #actions button:hover:not(:disabled){filter:brightness(1.12);background:linear-gradient(180deg,#1a94b8,#0c5068)}
#dk-app #actions button:focus{outline:2px solid var(--dk-gold);outline-offset:2px}
#dk-app #actions button:disabled{opacity:.45;cursor:default}
#dk-app #btn-hen{border-color:rgba(255,180,67,.7);background:linear-gradient(180deg,#b67a22,#7a4d11);color:#fff4df}
#dk-app #btn-hen:hover:not(:disabled){background:linear-gradient(180deg,#d18d2a,#8d5a14)}
#dk-app #btn-shellui{border-color:#2c8aa6;background:rgba(4,20,30,.82);color:#cfeef8}
#dk-app #console{margin:20px 0 0;padding:16px;border:1px solid var(--dk-line);border-radius:8px;background:#010d15;color:#b8dce8;font:12px 'Courier New',monospace;line-height:1.45;max-height:32vh;overflow:auto;min-height:100px}
@media(max-width:920px){
  #dk-app .dk-wrap,#dk-app .dk-main{width:94%}
  #dk-app #dk-list.dk-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  #dk-app .dk-row{padding:16px}
  #dk-app .dk-symbol{margin-right:14px}
  #dk-app .dk-actions{margin-left:8px}
}
@media(max-width:720px){
  #dk-app .dk-wrap{height:60px}
  #dk-app .dk-brand{font-size:24px}
  #dk-app .dk-brand svg{width:28px;margin-right:6px}
  #dk-app .dk-small{font-size:10px;letter-spacing:0}
  #dk-app .dk-launch{margin-left:10px;padding:0 9px;font-size:12px}
  #dk-app .dk-launch svg{display:none}
  #dk-app .dk-hero{height:100px}
  #dk-app .dk-title{display:block;margin:22px 0 10px}
  #dk-app h1{font-size:36px}
  #dk-app .dk-tools{margin-top:16px}
  #dk-app .dk-search,#dk-app .dk-search input{flex:1;min-width:0;width:100%;font-size:16px}
  #dk-app .dk-tabs{justify-content:space-between;margin-bottom:12px}
  #dk-app .dk-tabs button{font-size:13px;margin:0;padding:0 2px}
  #dk-app .dk-tabs svg{display:none}
  #dk-app .dk-tabs b{margin-left:5px;padding:2px 5px}
  #dk-app .dk-row{flex-wrap:wrap;padding:14px}
  #dk-app .dk-symbol{width:46px;height:46px}
  #dk-app .dk-symbol svg{width:26px;height:26px}
  #dk-app .dk-info{flex-basis:calc(100% - 62px)}
  #dk-app h2{font-size:22px}
  #dk-app .dk-version{display:block;margin:4px 0}
  #dk-app .dk-actions{width:100%;margin:12px 0 0;justify-content:flex-start}
  #dk-app .dk-more{margin-left:auto}
  #dk-app #dk-list.dk-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  #dk-app .dk-grid .dk-row{padding:11px}
  #dk-app .dk-grid .dk-actions{width:100%}
  #dk-app .dk-grid .dk-info p{display:none}
  #dk-app .dk-grid h2{font-size:19px}
  #dk-app .dk-detail-grid{grid-template-columns:1fr}
  #dk-app .dk-footer{letter-spacing:0}
  body.dk-active:before{background-size:cover}
}
@media(max-width:370px){
  #dk-app .dk-small{font-size:0}
  #dk-app .dk-tabs button{font-size:12px}
  #dk-app .dk-grid .dk-row{padding:7px}
  #dk-app .dk-grid .dk-symbol{width:38px}
  #dk-app .dk-grid .dk-version{overflow-wrap:anywhere}
}`;
  document.head.appendChild(style);
}

function inkjetDeckFindCatalog(id) {
  var all = inkjet.deckData && Array.isArray(inkjet.deckData.payloads) ? inkjet.deckData.payloads : [];
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}

function inkjetDeckHeader() {
  var small = document.querySelector('#dk-app .dk-small');
  var text = document.getElementById('dk-small-text');
  if (!small || !text) return;
  var label = 'JAILBROKEN';
  var state = 'jailbroken';
  if (inkjet.hostState) {
    if (inkjet.hostState.shellui) { label = 'HEN LIVE'; state = 'live'; }
    else if (inkjet.hostState.hen_running) { label = 'HEN STARTING'; state = 'busy'; }
    else if (inkjet.hostState.jailbroken) { label = 'JAILBROKEN · LOAD HEN'; state = 'jailbroken'; }
  }
  if (!inkjet.jailbroken) { label = 'READY'; state = 'ready'; }
  var fw = '';
  try { if (typeof FW_VERSION !== 'undefined' && FW_VERSION) fw = ' · PS5 ' + FW_VERSION; } catch (e) {}
  text.textContent = label + fw;
  small.setAttribute('data-state', state);
}

function inkjetDeckUpdateChrome() {
  var deckView = document.getElementById('dk-deck-view');
  var launcherView = document.getElementById('dk-launcher-view');
  var toggle = document.getElementById('dk-view-toggle');
  if (!deckView || !launcherView || !toggle) return;
  var isDeck = inkjet.deckView !== 'launcher';
  deckView.hidden = !isDeck;
  launcherView.hidden = isDeck;
  toggle.innerHTML = isDeck ? dkIcon('home') + '<span>Launcher</span>' : dkIcon('layers') + '<span>Payload Deck</span>';
  toggle.setAttribute('aria-label', isDeck ? 'Back to launcher' : 'Open Payload Deck');
  inkjetDeckHeader();
}

function inkjetDeckSetView(view, focus) {
  if (!inkjet.deckActive) return;
  inkjet.deckView = view === 'launcher' ? 'launcher' : 'deck';
  inkjetDeckUpdateChrome();
  if (inkjet.deckView === 'deck') {
    if (!inkjet.deckData && !inkjet.deckCatalogBusy) inkjetDeckLoadCatalog();
    else inkjetDeckRender();
    if (focus) {
      var target = document.querySelector('#dk-list .dk-btn') || document.querySelector('#dk-app .dk-tabs button[aria-pressed="true"]');
      if (target) try { target.focus(); } catch (e) {}
    }
  } else if (focus) {
    var btn = null;
    if (inkjet.henBtn && !inkjet.henBtn.hidden && !inkjet.henBtn.disabled) btn = inkjet.henBtn;
    else if (inkjet.jailbreakBtn && !inkjet.jailbreakBtn.disabled) btn = inkjet.jailbreakBtn;
    if (btn) try { btn.focus(); } catch (e) {}
  }
  if (focus) try { window.scrollTo(0, 0); } catch (e) {}
}

function inkjetDeckNotice(text, kind) {
  var el = document.getElementById('dk-notice');
  if (!el) return;
  if (!text) { el.hidden = true; el.textContent = ''; el.className = 'dk-notice'; return; }
  el.hidden = false;
  el.textContent = String(text);
  el.className = 'dk-notice ' + (kind || '');
}

function inkjetDeckOutput(text) {
  var el = document.getElementById('dk-output');
  if (!el) return;
  if (!text) { el.hidden = true; el.textContent = ''; return; }
  el.textContent = String(text).slice(-8000);
  el.hidden = false;
}

function inkjetDeckSetBusy(busy) {
  inkjet.deckBusy = !!busy;
  var buttons = document.querySelectorAll('#dk-list .dk-btn, #dk-modal .dk-btn, #dk-install-icon');
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].disabled = !!busy || !inkjet.jailbroken;
  }
}

function inkjetDeckCounts() {
  var all = inkjet.deckData && Array.isArray(inkjet.deckData.payloads) ? inkjet.deckData.payloads : [];
  var payloadCount = 0, packageCount = 0;
  for (var i = 0; i < all.length; i++) {
    if (all[i].type === 'package') packageCount++; else payloadCount++;
  }
  var bookmarkCount = 0;
  for (var b = 0; b < inkjet.deckBookmarks.length; b++) {
    for (var j = 0; j < all.length; j++) if (all[j].id === inkjet.deckBookmarks[b]) { bookmarkCount++; break; }
  }
  return {
    payloads: payloadCount,
    packages: packageCount,
    updates: inkjet.deckUpdatesLoaded && inkjet.deckUpdates ? (Array.isArray(inkjet.deckUpdates.updates) ? inkjet.deckUpdates.updates.length : 0) : null,
    saved: inkjet.deckSaved ? inkjet.deckSaved.length : null,
    bookmarks: bookmarkCount
  };
}

function inkjetDeckUpdateTabs() {
  if (!inkjet.deckTabButtons) return;
  var counts = inkjetDeckCounts();
  var tabs = ['payloads', 'packages', 'updates', 'saved', 'bookmarks'];
  for (var i = 0; i < tabs.length; i++) {
    var id = tabs[i], btn = inkjet.deckTabButtons[id];
    if (!btn) continue;
    btn.setAttribute('aria-pressed', inkjet.deckTab === id ? 'true' : 'false');
    var badge = btn.querySelector('b');
    if (badge) badge.textContent = counts[id] === null ? '·' : String(counts[id]);
  }
}

function inkjetDeckSelectTab(tab) {
  inkjet.deckTab = tab;
  inkjet.deckQuery = '';
  var input = document.getElementById('dk-query');
  if (input) input.value = '';
  if (tab === 'saved' && !inkjet.deckSavedLoaded && !inkjet.deckSavedBusy) {
    inkjetDeckLoadSaved(false);
  } else if (tab === 'updates' && (!inkjet.deckUpdatesLoaded || inkjet.deckUpdatesError) && !inkjet.deckUpdatesBusy) {
    inkjetDeckLoadUpdates(true);
  } else {
    inkjetDeckRender();
  }
}

function inkjetDeckLoadCatalog() {
  if (inkjet.deckCatalogBusy) return;
  inkjet.deckCatalogBusy = true;
  var xhr = new XMLHttpRequest();
  xhr.open('GET', '/payloads/catalog?t=' + Date.now(), true);
  xhr.timeout = 15000;
  xhr.onload = function () {
    inkjet.deckCatalogBusy = false;
    var res = null;
    try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
    if (xhr.status >= 200 && xhr.status < 300 && res && Array.isArray(res.payloads)) {
      inkjet.deckData = { payloads: res.payloads };
      inkjet.payloadPs5Ip = res.ps5_ip || '';
      inkjet.deckCatalogError = '';
      if (inkjet.deckView === 'deck') inkjetDeckRender();
      if (!inkjet.deckSavedLoaded && !inkjet.deckSavedBusy && inkjet.jailbroken) inkjetDeckLoadSaved(true);
    } else {
      inkjet.deckCatalogError = (res && res.error) || ('Could not load payloads (HTTP ' + xhr.status + ').');
      inkjet.deckData = { payloads: [] };
      if (inkjet.deckView === 'deck') inkjetDeckRender();
    }
  };
  xhr.onerror = function () {
    inkjet.deckCatalogBusy = false;
    inkjet.deckCatalogError = 'Could not reach the host payload catalog.';
    inkjet.deckData = { payloads: [] };
    if (inkjet.deckView === 'deck') inkjetDeckRender();
  };
  xhr.ontimeout = function () {
    inkjet.deckCatalogBusy = false;
    inkjet.deckCatalogError = 'Loading the payload catalog timed out.';
    inkjet.deckData = { payloads: [] };
    if (inkjet.deckView === 'deck') inkjetDeckRender();
  };
  try { xhr.send(); } catch (e) {
    inkjet.deckCatalogBusy = false;
    inkjet.deckCatalogError = 'Could not load payloads: ' + String((e && e.message) || e);
    inkjet.deckData = { payloads: [] };
    if (inkjet.deckView === 'deck') inkjetDeckRender();
  }
}

function inkjetDeckLoadSaved(background) {
  if (inkjet.deckSavedBusy) return;
  inkjet.deckSavedBusy = true;
  if (!background) {
    inkjet.deckSavedError = '';
    if (inkjet.deckTab === 'saved' && inkjet.deckView === 'deck') inkjetDeckRender();
  }
  var xhr = new XMLHttpRequest();
  xhr.open('GET', '/payloads/saved?t=' + Date.now(), true);
  xhr.timeout = 20000;
  xhr.onload = function () {
    inkjet.deckSavedBusy = false;
    var res = null;
    try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
    if (xhr.status >= 200 && xhr.status < 300 && res && res.ok && Array.isArray(res.files)) {
      inkjet.deckSaved = res.files;
      inkjet.deckSavedLoaded = true;
      inkjet.deckSavedError = '';
      inkjetDeckUpdateTabs();
      if (inkjet.deckTab === 'saved' && inkjet.deckView === 'deck') inkjetDeckRender();
    } else if (!background) {
      inkjet.deckSavedError = (res && res.error) || ('Could not load saved payloads (HTTP ' + xhr.status + ').');
      inkjet.deckSaved = [];
      inkjet.deckSavedLoaded = true;
      inkjetDeckUpdateTabs();
      if (inkjet.deckTab === 'saved' && inkjet.deckView === 'deck') inkjetDeckRender();
    }
  };
  xhr.onerror = function () {
    inkjet.deckSavedBusy = false;
    if (!background) {
      inkjet.deckSavedError = 'Could not reach the host to list saved payloads.';
      inkjet.deckSaved = [];
      inkjet.deckSavedLoaded = true;
      inkjetDeckUpdateTabs();
      if (inkjet.deckTab === 'saved' && inkjet.deckView === 'deck') inkjetDeckRender();
    }
  };
  xhr.ontimeout = function () {
    inkjet.deckSavedBusy = false;
    if (!background) {
      inkjet.deckSavedError = 'Listing saved payloads timed out.';
      inkjet.deckSaved = [];
      inkjet.deckSavedLoaded = true;
      inkjetDeckUpdateTabs();
      if (inkjet.deckTab === 'saved' && inkjet.deckView === 'deck') inkjetDeckRender();
    }
  };
  try { xhr.send(); } catch (e) {
    inkjet.deckSavedBusy = false;
    if (!background) {
      inkjet.deckSavedError = 'Could not list saved payloads: ' + String((e && e.message) || e);
      inkjet.deckSaved = [];
      inkjet.deckSavedLoaded = true;
      inkjetDeckUpdateTabs();
      if (inkjet.deckTab === 'saved' && inkjet.deckView === 'deck') inkjetDeckRender();
    }
  }
}

function inkjetDeckUpdateIconButton() {
  var btn = document.getElementById('dk-install-icon');
  if (!btn) return;
  var st = inkjet.deckIconState;
  if (st === 'installed') {
    btn.textContent = 'Kraken Icon Installed ✓';
    btn.title = 'Kraken Auto Loader is already installed in the Games section — click to reinstall/update';
  } else if (st === 'outdated') {
    btn.textContent = 'Update Kraken Icon';
    btn.title = 'An older Kraken Auto Loader tile is installed in Games — click to update';
  } else if (st === 'used by another app') {
    btn.textContent = 'Icon ID In Use';
    btn.title = 'Title ID KRKN00001 belongs to another app';
  } else {
    btn.textContent = 'Install Kraken Icon';
    btn.title = 'Install Kraken Auto Loader tile (Games section; opens Inkjet with auto Jailbreak + HEN)';
  }
}

function inkjetDeckLoadIconStatus() {
  if (inkjet.deckIconBusy || !inkjet.deckActive) return;
  inkjet.deckIconBusy = true;
  function done(res) {
    inkjet.deckIconBusy = false;
    if (res && res.ok && res.state) {
      inkjet.deckIconState = res.state;
      inkjetDeckUpdateIconButton();
    }
  }
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/icon/status?t=' + Date.now(), true);
    xhr.timeout = 20000;
    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      if (xhr.status === 409) {
        inkjet.deckIconBusy = false;
        setTimeout(inkjetDeckLoadIconStatus, 800);
        return;
      }
      done(xhr.status >= 200 && xhr.status < 300 ? res : null);
    };
    xhr.onerror = function () { inkjet.deckIconBusy = false; };
    xhr.ontimeout = function () { inkjet.deckIconBusy = false; };
    xhr.send();
  } catch (e) { inkjet.deckIconBusy = false; }
}

function inkjetDeckLoadPackageStatus() {
  if (inkjet.deckPackageBusy || !inkjet.deckActive) return;
  inkjet.deckPackageBusy = true;
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/packages/status?t=' + Date.now(), true);
    xhr.timeout = 60000;
    xhr.onload = function () {
      inkjet.deckPackageBusy = false;
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      if (xhr.status === 409) { setTimeout(inkjetDeckLoadPackageStatus, 1000); return; }
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok && res.packages && typeof res.packages === 'object') {
        inkjet.deckPackageStatus = res.packages;
        inkjet.deckPackageLoaded = true;
        if (inkjet.deckView === 'deck' && (inkjet.deckTab === 'packages' || inkjet.deckTab === 'bookmarks')) inkjetDeckRender();
      }
    };
    xhr.onerror = function () { inkjet.deckPackageBusy = false; };
    xhr.ontimeout = function () { inkjet.deckPackageBusy = false; };
    xhr.send();
  } catch (e) { inkjet.deckPackageBusy = false; }
}

function inkjetDeckApplyUpdateStatus(res) {
  if (!res || !res.packages || typeof res.packages !== 'object') return;
  if (!inkjet.deckPackageStatus) inkjet.deckPackageStatus = {};
  for (var id in res.packages) {
    if (!Object.prototype.hasOwnProperty.call(res.packages, id)) continue;
    var p = res.packages[id] || {};
    inkjet.deckPackageStatus[id] = {
      installed: !!p.installed,
      target: p.target || (inkjet.deckPackageStatus[id] && inkjet.deckPackageStatus[id].target) || '',
      installed_version: p.installed_version || null,
      latest_version: p.latest_version || null,
      update_available: !!p.update_available
    };
  }
  if (Object.keys(inkjet.deckPackageStatus).length) inkjet.deckPackageLoaded = true;
}

function inkjetDeckLoadUpdates(refresh) {
  if (inkjet.deckUpdatesBusy || !inkjet.deckActive) return;
  inkjet.deckUpdatesBusy = true;
  if (!inkjet.deckUpdatesLoaded) {
    inkjet.deckUpdatesError = '';
    if (inkjet.deckTab === 'updates' && inkjet.deckView === 'deck') inkjetDeckRender();
  }
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/packages/updates?t=' + Date.now() + (refresh ? '&refresh=1' : ''), true);
    xhr.timeout = 120000;
    xhr.onload = function () {
      inkjet.deckUpdatesBusy = false;
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      if (xhr.status === 409) {
        setTimeout(function () { inkjetDeckLoadUpdates(refresh); }, 1000);
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        inkjet.deckUpdates = res;
        inkjet.deckUpdatesLoaded = true;
        inkjet.deckUpdatesError = '';
        inkjet.deckUpdatesSource = res.source || '';
        inkjet.deckUpdatesCheckedAt = Number(res.checked_at) || 0;
        inkjetDeckApplyUpdateStatus(res);
        inkjetDeckUpdateTabs();
        if (inkjet.deckView === 'deck') {
          if (inkjet.deckTab === 'updates') inkjetDeckRender();
          else if (inkjet.deckTab === 'packages' || inkjet.deckTab === 'bookmarks') inkjetDeckRender();
        }
        var count = Array.isArray(res.updates) ? res.updates.length : 0;
        if (count > 0 && inkjet.deckTab !== 'updates') {
          inkjetDeckNotice(count + ' package update' + (count === 1 ? '' : 's') + ' available — open the UPDATES tab.', 'busy');
        }
      } else {
        inkjet.deckUpdatesError = (res && res.error) || ('Update check failed (HTTP ' + xhr.status + ').');
        inkjet.deckUpdatesLoaded = true;
        inkjetDeckUpdateTabs();
        if (inkjet.deckView === 'deck' && inkjet.deckTab === 'updates') inkjetDeckRender();
      }
    };
    xhr.onerror = function () {
      inkjet.deckUpdatesBusy = false;
      inkjet.deckUpdatesError = 'Could not reach the host to check package updates.';
      inkjet.deckUpdatesLoaded = true;
      inkjetDeckUpdateTabs();
      if (inkjet.deckView === 'deck' && inkjet.deckTab === 'updates') inkjetDeckRender();
    };
    xhr.ontimeout = function () {
      inkjet.deckUpdatesBusy = false;
      inkjet.deckUpdatesError = 'Checking package updates timed out waiting for the host.';
      inkjet.deckUpdatesLoaded = true;
      inkjetDeckUpdateTabs();
      if (inkjet.deckView === 'deck' && inkjet.deckTab === 'updates') inkjetDeckRender();
    };
    xhr.send();
  } catch (e) {
    inkjet.deckUpdatesBusy = false;
    inkjet.deckUpdatesError = 'Could not check package updates: ' + String((e && e.message) || e);
    inkjet.deckUpdatesLoaded = true;
    inkjetDeckUpdateTabs();
    if (inkjet.deckView === 'deck' && inkjet.deckTab === 'updates') inkjetDeckRender();
  }
}

function inkjetDeckFindUpdatePackage(id) {
  if (inkjet.deckUpdates && inkjet.deckUpdates.packages && typeof inkjet.deckUpdates.packages === 'object') {
    return inkjet.deckUpdates.packages[id] || null;
  }
  return null;
}

function inkjetDeckCloseVersions() {
  var modal = document.getElementById('dk-modal');
  if (modal) modal.hidden = true;
  inkjet.deckVersionModalId = null;
}

function inkjetDeckOpenVersions(id) {
  var pkg = inkjetDeckFindUpdatePackage(id);
  if (!pkg) {
    if (!inkjet.deckUpdatesBusy) inkjetDeckLoadUpdates(false);
    inkjetDeckNotice('Checking known package versions for ' + id + '…', 'busy');
    return;
  }
  var versions = Array.isArray(pkg.available_versions) ? pkg.available_versions : [];
  var modal = document.getElementById('dk-modal');
  if (!modal || !versions.length) return;
  inkjet.deckVersionModalId = id;
  var title = document.getElementById('dk-modal-title');
  var note = document.getElementById('dk-modal-note');
  var body = document.getElementById('dk-modal-body');
  if (title) title.textContent = 'Choose a version for ' + (pkg.name || id);
  if (note) {
    var installed = pkg.installed ? ('Installed: ' + (pkg.installed_version || 'unknown')) : 'Not installed';
    note.textContent = installed + ' · Latest tested: ' + (pkg.latest_version || 'unknown') +
      (versions.length > 1
        ? '. Selecting a version uninstalls the current package and installs the chosen tested repo version.'
        : '. No prior versions are kept yet; the current tested version is the only repo version.');
  }
  if (body) {
    var html = '';
    for (var i = 0; i < versions.length; i++) {
      var v = versions[i];
      var tags = [];
      if (v.current) tags.push('LATEST');
      if (v.previous) tags.push('PRIOR');
      if (v.installed) tags.push('INSTALLED');
      var detail = [];
      if (v.content_version) detail.push('content ' + v.content_version);
      if (v.version && pkg.latest_version && v.version === pkg.latest_version && pkg.installed_version === v.version) detail.push('current');
      var meta = detail.join(' · ');
      html += '<div class="dk-version-row"><div><strong>' + dkEsc(v.version) +
        (tags.length ? ' <span class="dk-badge">' + dkEsc(tags.join(' · ')) + '</span>' : '') +
        '</strong><span class="dk-version-meta">' + dkEsc(meta || (v.filename || '')) + '</span></div>' +
        '<button type="button" class="dk-btn dk-update" data-action="install-version" data-id="' + dkEsc(id) +
        '" data-version="' + dkEsc(v.version) + '">' + (v.installed && v.current ? 'Reinstall' : 'Install this version') + '</button></div>';
    }
    body.innerHTML = html;
  }
  modal.hidden = false;
  var first = body && body.querySelector('button');
  if (first) try { first.focus(); } catch (e) {}
}

function inkjetDeckShowProgress(label, pct) {
  var box = document.getElementById('dk-progress');
  if (!box) return;
  box.hidden = false;
  var labelEl = document.getElementById('dk-progress-label');
  var pctEl = document.getElementById('dk-progress-pct');
  var bar = document.getElementById('dk-progress-bar');
  var value = Math.max(0, Math.min(100, Number(pct) || 0));
  if (labelEl) labelEl.textContent = String(label || '');
  if (pctEl) pctEl.textContent = Math.round(value) + '%';
  if (bar) bar.style.width = value.toFixed(1) + '%';
}

function inkjetDeckHideProgress() {
  var box = document.getElementById('dk-progress');
  if (box) box.hidden = true;
  var bar = document.getElementById('dk-progress-bar');
  if (bar) bar.style.width = '0%';
}

function inkjetDeckStopProgressPoll() {
  if (inkjet.deckProgressTimer) { clearTimeout(inkjet.deckProgressTimer); inkjet.deckProgressTimer = null; }
  inkjet.deckInstallActiveId = null;
}

function inkjetDeckPollProgress(id) {
  if (inkjet.deckInstallActiveId !== id) return;
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/packages/progress?t=' + Date.now(), true);
    xhr.timeout = 8000;
    xhr.onload = function () {
      if (inkjet.deckInstallActiveId !== id) return;
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      var p = res && res.progress;
      if (p && p.id === id) {
        var phase = p.phase, pname = p.name || id, target = p.target || '';
        var label = 'Preparing ' + pname + '…';
        if (phase === 'download') {
          var dDone = (Number(p.download) || 0) / 1048576;
          var dTotal = (Number(p.total_download) || 0) / 1048576;
          label = 'Downloading ' + pname + ' to host — ' + dDone.toFixed(1) + ' / ' + dTotal.toFixed(1) + ' MB';
        } else if (phase === 'prepare') {
          label = p.did_download ? ('Verifying ' + pname + '…') : ('Package cached — preparing ' + pname + '…');
        } else if (phase === 'transfer') {
          var fDone = Number(p.files) || 0, fTotal = Number(p.total_files) || 0;
          var bDone = (Number(p.bytes) || 0) / 1048576;
          var bTotal = (Number(p.total_bytes) || 0) / 1048576;
          label = 'Installing ' + pname + ' to ' + target + ' — ' + bDone.toFixed(1) + ' / ' + bTotal.toFixed(1) + ' MB' + (fDone > 0 && fTotal > 1 ? ' · ' + fDone + '/' + fTotal + ' files' : '');
        } else if (phase === 'done') {
          label = 'Installed ' + pname;
        } else if (phase === 'error') {
          label = 'Install failed — ' + pname;
        }
        inkjetDeckShowProgress(label, Number(p.percent) || 0);
      }
      if (inkjet.deckInstallActiveId === id) {
        inkjet.deckProgressTimer = setTimeout(function () { inkjetDeckPollProgress(id); }, 350);
      }
    };
    xhr.onerror = xhr.ontimeout = function () {
      if (inkjet.deckInstallActiveId === id) {
        inkjet.deckProgressTimer = setTimeout(function () { inkjetDeckPollProgress(id); }, 700);
      }
    };
    xhr.send();
  } catch (e) {
    if (inkjet.deckInstallActiveId === id) {
      inkjet.deckProgressTimer = setTimeout(function () { inkjetDeckPollProgress(id); }, 700);
    }
  }
}

function inkjetDeckRemovePackage(id) {
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  var item = inkjetDeckFindCatalog(id);
  var name = item ? item.name : id;
  var target = item && item.target ? item.target : '/data/homebrew';
  inkjetDeckSetBusy(true);
  inkjetDeckOutput('');
  inkjetDeckNotice('');
  inkjetDeckShowProgress('Removing ' + name + ' from ' + target + '…', 50);
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/packages/remove', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 120000;
    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      inkjetDeckSetBusy(false);
      inkjetDeckHideProgress();
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        if (!inkjet.deckPackageStatus) inkjet.deckPackageStatus = {};
        inkjet.deckPackageStatus[id] = { installed: false, target: res.target || target };
        inkjetDeckNotice('Removed ' + name + ' from ' + (res.target || target) + '. ShadowMountPlus will stop re-adding it; if a stale tile remains on Home, delete it once or restart HEN.', 'ok');
        inkjetDeckLoadUpdates(false);
        inkjetDeckRender();
      } else {
        inkjetDeckNotice((res && res.error) || ('Remove failed (HTTP ' + xhr.status + ').'), 'err');
      }
    };
    xhr.onerror = function () { inkjetDeckSetBusy(false); inkjetDeckHideProgress(); inkjetDeckNotice('Could not reach the host to remove ' + name + '.', 'err'); };
    xhr.ontimeout = function () { inkjetDeckSetBusy(false); inkjetDeckHideProgress(); inkjetDeckNotice('Removing ' + name + ' timed out waiting for the host.', 'err'); };
    xhr.send(JSON.stringify({ id: id }));
  } catch (e) {
    inkjetDeckSetBusy(false);
    inkjetDeckHideProgress();
    inkjetDeckNotice('Could not remove ' + name + ': ' + String((e && e.message) || e), 'err');
  }
}

function inkjetDeckInstallPackage(id, options) {
  options = options || {};
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  var item = inkjetDeckFindCatalog(id);
  var pkgInfo = inkjetDeckFindUpdatePackage(id);
  var name = item ? item.name : (pkgInfo ? pkgInfo.name : id);
  var target = item && item.target ? item.target : (pkgInfo && pkgInfo.target ? pkgInfo.target : '/data/homebrew');
  var version = options.version || '';
  var isUpdate = !!options.isUpdate;
  var isRevert = !!options.isRevert;
  inkjetDeckStopProgressPoll();
  inkjetDeckSetBusy(true);
  inkjetDeckOutput('');
  inkjetDeckNotice('');
  inkjet.deckInstallActiveId = id;
  var actionWord = isRevert ? 'Reverting' : (isUpdate ? 'Updating' : 'Installing');
  inkjetDeckShowProgress(actionWord + ' ' + name + (version ? ' (' + version + ')' : '') + ' to ' + target + '…', 0);
  inkjetDeckPollProgress(id);
  function finishProgress(hide) {
    inkjetDeckStopProgressPoll();
    if (hide) inkjetDeckHideProgress();
  }
  function failed(msg) {
    finishProgress(true);
    inkjetDeckSetBusy(false);
    if (options.onError) options.onError(msg);
    else inkjetDeckNotice(msg, 'err');
  }
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/packages/install', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 1200000;
    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      inkjetDeckSetBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        if (!inkjet.deckPackageStatus) inkjet.deckPackageStatus = {};
        inkjet.deckPackageStatus[id] = {
          installed: true,
          target: res.target || target,
          installed_version: res.version || version || null,
          latest_version: res.version || version || null
        };
        var shownVersion = res.version || version;
        var msg = '';
        if (isRevert) msg = 'Reverted ' + name + (shownVersion ? ' to ' + shownVersion : '') + '.';
        else if (isUpdate) msg = 'Updated ' + name + (shownVersion ? ' to ' + shownVersion : '') + '.';
        else msg = 'Installed ' + name + ' to ' + (res.target || target);
        if (!isRevert && !isUpdate && res.files) msg += ' (' + res.files + ' files, ' + Math.round((Number(res.bytes) || 0) / 1048576) + ' MB)';
        msg += '.';
        if (id === 'orbit-store-app' && !isRevert && !isUpdate) {
          msg += ' Start the Orbit Store 1.9.7 service payload from PAYLOADS (Run) or enable it as a HEN autostart if Orbit says it didn’t start.';
        }
        finishProgress(true);
        if (!options.silentSuccess) inkjetDeckNotice(msg, 'ok');
        if (options.onDone) options.onDone(res, msg);
        if (!options.deferRefresh) inkjetDeckLoadUpdates(false);
        inkjetDeckRender();
      } else {
        failed((res && res.error) || ('Package install failed (HTTP ' + xhr.status + ').'));
      }
    };
    xhr.onerror = function () { failed('Could not reach the host to install ' + name + '.'); };
    xhr.ontimeout = function () { failed('Installing ' + name + ' timed out waiting for the host.'); };
    var body = { id: id };
    if (version) body.version = version;
    if (options.uninstall) body.uninstall = true;
    xhr.send(JSON.stringify(body));
  } catch (e) {
    failed('Could not install ' + name + ': ' + String((e && e.message) || e));
  }
}

function inkjetDeckUpdateOne(id) {
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  var pkg = inkjetDeckFindUpdatePackage(id);
  var version = pkg && pkg.latest_version ? pkg.latest_version : '';
  inkjetDeckInstallPackage(id, { version: version, isUpdate: true });
}

function inkjetDeckUpdateAll() {
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  var ups = inkjet.deckUpdates && Array.isArray(inkjet.deckUpdates.updates) ? inkjet.deckUpdates.updates.slice() : [];
  if (!ups.length) return;
  var ids = [];
  for (var i = 0; i < ups.length; i++) ids.push(ups[i].id);
  var total = ids.length, done = 0;
  function next() {
    if (!ids.length) {
      inkjetDeckNotice('Updated ' + done + ' package' + (done === 1 ? '' : 's') + '.', 'ok');
      inkjetDeckLoadUpdates(false);
      return;
    }
    var id = ids.shift();
    var pkg = inkjetDeckFindUpdatePackage(id);
    inkjetDeckInstallPackage(id, {
      version: pkg && pkg.latest_version ? pkg.latest_version : '',
      isUpdate: true,
      deferRefresh: true,
      silentSuccess: true,
      onDone: function () { done++; setTimeout(next, 60); },
      onError: function (msg) {
        inkjetDeckNotice('Update all stopped after ' + done + ' of ' + total + ': ' + msg, 'err');
        inkjetDeckLoadUpdates(false);
      }
    });
  }
  inkjetDeckNotice('Updating ' + total + ' package' + (total === 1 ? '' : 's') + '…', 'busy');
  next();
}

function inkjetDeckEmpty(title, text, buttonText, action) {
  var box = document.getElementById('dk-empty');
  if (!box) return;
  box.hidden = false;
  var h = box.querySelector('h2'), p = box.querySelector('p'), b = box.querySelector('button');
  if (h) h.textContent = title;
  if (p) { p.textContent = text || ''; p.hidden = !text; }
  if (b) {
    b.hidden = !buttonText;
    b.textContent = buttonText || '';
    b.onclick = action || null;
  }
}

function inkjetDeckBuildExtra(item, kind) {
  var parts = [];
  function row(label, value) {
    if (value === undefined || value === null || value === '') return;
    parts.push('<div><b>' + dkEsc(label) + '</b><br>' + value + '</div>');
  }
  if (kind === 'package') {
    var pkg = inkjet.deckPackageStatus && inkjet.deckPackageStatus[item.id];
    var pkgInfo = inkjetDeckFindUpdatePackage(item.id);
    row('Installed on console', pkg ? (pkg.installed ? 'Yes' : 'No') : 'checking/unknown');
    if (pkgInfo) {
      row('Installed version', dkEsc(pkgInfo.installed_version || 'unknown'));
      row('Latest catalog version', dkEsc(pkgInfo.latest_version || item.version || ''));
      var kept = Array.isArray(pkgInfo.available_versions) ? pkgInfo.available_versions.map(function (v) { return v.version; }).join(', ') : '';
      row('Tested versions kept', dkEsc(kept || 'none'));
    }
  }
  if (kind === 'saved') {
    row('Saved name', dkEsc(item.name));
    row('Payload id', dkEsc(item.id || 'saved'));
    row('Version', dkEsc(item.version || 'local'));
    row('Size', dkEsc(dkSize(item.size)));
    row('SHA-256', '<code>' + dkEsc(item.sha256 || '') + '</code>');
    row('Console path', '<code>file:/data/inkjet/payloads/' + dkEsc(item.name) + '</code>');
  } else {
    row('Type', kind === 'package' ? 'Folder-app package (install-only)' : 'Runnable ELF payload');
    row('Version', dkEsc(item.version || 'not listed'));
    row('Size', dkEsc(dkSize(item.size)));
    row('Firmware', dkFirmwareDetail(item));
    row('Category', dkEsc(item.category || ''));
    row('License', dkEsc(item.license || 'see source'));
    row('SHA-256', '<code>' + dkEsc(item.sha256 || '') + '</code>');
    if (item.filename) row('Release filename', '<code>' + dkEsc(item.filename) + '</code>');
    if (item.target) row('Target', '<code>' + dkEsc(item.target) + '</code>');
    if (item.web_port) row('Port', dkEsc(item.web_port));
    row('Source', dkEsc(item.source || ''));
  }
  var notes = item.notes ? '<div class="dk-detail-wide"><b>Notes</b><br>' + dkEsc(item.notes) + '</div>' : '';
  var desc = item.description ? '<div class="dk-detail-wide"><b>Description</b><br>' + dkEsc(item.description) + '</div>' : '';
  return '<div class="dk-detail-grid">' + desc + parts.join('') + notes + '</div>';
}

function inkjetDeckCardHtml(entry, index) {
  var kind = entry.kind;
  var isSaved = kind === 'saved';
  var isPackage = kind === 'package';
  var isPayload = kind === 'payload';
  var item = entry.item;
  var key = isSaved ? ('saved:' + item.name) : item.id;
  var version = isSaved ? (item.version && item.version !== 'local' ? item.version : '') : (item.version || '');
  var name = isSaved ? item.name : item.name;
  var desc = isSaved ? ('file:/data/inkjet/payloads/' + item.name) : item.description;
  var tag = isSaved ? 'console saved' : (isPackage ? 'folder app' : (item.category || 'payload'));
  var size = dkSize(isSaved ? item.size : item.size);
  var sym = dkSymbolFor(item, kind);
  var tone = isPackage ? 'gold' : (isSaved ? 'green' : 'cyan');
  var pkgState = isPackage && inkjet.deckPackageStatus ? inkjet.deckPackageStatus[item.id] : null;
  var pkgInstalled = !!(pkgState && pkgState.installed);
  var pkgInfo = isPackage ? inkjetDeckFindUpdatePackage(item.id) : null;
  var pkgHasUpdate = !!(pkgInfo && pkgInfo.update_available);
  var pkgHasVersions = !!(pkgInfo && Array.isArray(pkgInfo.available_versions) && pkgInfo.available_versions.length > 0);
  var bookmarked = !isSaved && inkjet.deckBookmarks.indexOf(item.id) !== -1;
  var extraId = 'dk-extra-' + inkjet.deckTab + '-' + index;
  var disabled = (inkjet.deckBusy || !inkjet.jailbroken) ? ' disabled' : '';
  var actions = '';
  if (isPayload) {
    actions += '<button type="button" class="dk-btn dk-run" data-action="run" data-id="' + dkEsc(item.id) + '"' + disabled + '>Run</button>';
    actions += '<button type="button" class="dk-btn dk-save" data-action="save" data-id="' + dkEsc(item.id) + '"' + disabled + '>Save</button>';
  } else if (isPackage) {
    if (pkgHasUpdate) actions += '<button type="button" class="dk-btn dk-update" data-action="update-package" data-id="' + dkEsc(item.id) + '"' + disabled + '>Update</button>';
    actions += '<button type="button" class="dk-btn dk-install" data-action="install" data-id="' + dkEsc(item.id) + '"' + disabled + '>' + (pkgInstalled ? 'Reinstall' : 'Install') + '</button>';
    if (pkgInstalled && pkgHasVersions) actions += '<button type="button" class="dk-btn dk-versions" data-action="versions" data-id="' + dkEsc(item.id) + '"' + disabled + '>Versions</button>';
    if (pkgInstalled) actions += '<button type="button" class="dk-btn dk-remove" data-action="remove" data-id="' + dkEsc(item.id) + '"' + disabled + '>Remove</button>';
  } else if (isSaved) {
    actions += '<button type="button" class="dk-btn dk-run" data-action="run-saved" data-name="' + dkEsc(item.name) + '"' + disabled + '>Run</button>';
    actions += '<button type="button" class="dk-btn dk-delete" data-action="delete-saved" data-name="' + dkEsc(item.name) + '"' + disabled + '>Delete</button>';
  }
  if (!isSaved) {
    actions += '<button type="button" class="dk-bookmark" data-action="bookmark" data-id="' + dkEsc(item.id) + '" aria-pressed="' + (bookmarked ? 'true' : 'false') + '" aria-label="Bookmark ' + dkEsc(name) + '" title="' + (bookmarked ? 'Remove bookmark' : 'Bookmark in this browser') + '">' + dkIcon('mark') + '</button>';
  }
  actions += '<button type="button" class="dk-more" data-action="details" aria-expanded="false" aria-controls="' + extraId + '">Details ' + dkIcon('down') + '</button>';
  var badge = isPackage ? '<span class="dk-badge">FOLDER APP</span>' : '';
  if (isPackage && pkgInstalled) badge += '<span class="dk-badge dk-badge-installed">INSTALLED</span>';
  if (isPackage && pkgHasUpdate) badge += '<span class="dk-badge dk-badge-update">UPDATE</span>';
  var versionHtml = (version && String(name).toLowerCase().indexOf(String(version).toLowerCase()) === -1)
    ? '<span class="dk-version">' + dkEsc(version) + '</span>' : '';
  return '<article data-key="' + dkEsc(key) + '" data-tone="' + tone + '"' + (isPackage ? ' data-installed="' + (pkgInstalled ? 'true' : 'false') + '"' : '') + '><div class="dk-row">' +
    '<div class="dk-symbol">' + dkIcon(sym) + '</div>' +
    '<div class="dk-info"><h2>' + dkEsc(name) + versionHtml + badge + '</h2>' +
    '<p>' + dkEsc(desc || '') + '</p>' +
    '<span class="dk-tag">' + dkEsc(tag) + '</span><span class="dk-size">' + dkEsc(size) + '</span></div>' +
    '<div class="dk-actions">' + actions + '</div></div>' +
    '<div class="dk-extra" id="' + extraId + '" hidden>' + inkjetDeckBuildExtra(item, kind) + '</div></article>';
}

function inkjetDeckRenderUpdates(list, empty, footer, input) {
  if (input) input.placeholder = 'Search updates…';
  var q = String(inkjet.deckQuery || '').trim().toLowerCase();
  var res = inkjet.deckUpdates;
  var ups = res && Array.isArray(res.updates) ? res.updates : [];
  var packages = res && res.packages && typeof res.packages === 'object' ? res.packages : {};
  function matches(p) {
    if (!q) return true;
    var hay = [p.id, p.name, p.installed_version, p.latest_version, p.installed_content_version,
               p.latest_content_version, p.target].join(' ').toLowerCase();
    return hay.indexOf(q) !== -1;
  }
  var updateItems = [];
  for (var u = 0; u < ups.length; u++) if (matches(ups[u])) updateItems.push(ups[u]);
  var rollbackItems = [];
  for (var id in packages) {
    if (!Object.prototype.hasOwnProperty.call(packages, id)) continue;
    var p = packages[id] || {};
    if (p.installed && !p.update_available && Array.isArray(p.available_versions) &&
        p.available_versions.length > 1 && matches(p)) {
      rollbackItems.push(p);
    }
  }
  var disabled = (inkjet.deckBusy || !inkjet.jailbroken) ? ' disabled' : '';
  var html = '';
  if (res) {
    var checked = '';
    if (inkjet.deckUpdatesCheckedAt) {
      try { checked = ' · checked ' + new Date(inkjet.deckUpdatesCheckedAt * 1000).toLocaleTimeString(); } catch (e) {}
    }
    var source = inkjet.deckUpdatesSource === 'remote' ? 'live repo catalog' :
      (inkjet.deckUpdatesSource === 'local' ? 'local catalog' + (res.remote_error ? ' (remote unavailable)' : '') : '');
    html += '<div class="dk-update-summary"><span><strong>' + ups.length + '</strong> package update' +
      (ups.length === 1 ? '' : 's') + ' available' + (source ? ' · ' + dkEsc(source) : '') + dkEsc(checked) + '</span>' +
      (ups.length
        ? '<button type="button" class="dk-btn dk-install" data-action="update-all"' + disabled + '>' + dkIcon('refresh') + ' Update All (' + ups.length + ')</button>'
        : '<button type="button" class="dk-btn dk-versions" data-action="refresh-updates"' + (inkjet.deckUpdatesBusy ? ' disabled' : '') + '>' + dkIcon('refresh') + ' Check again</button>') +
      '</div>';
    if (inkjet.deckUpdatesError) html += '<div class="dk-notice err">' + dkEsc(inkjet.deckUpdatesError) + '</div>';
    if (updateItems.length) {
      html += '<div class="dk-section-head"><span>Available updates</span></div>';
      for (var i = 0; i < updateItems.length; i++) {
        var item = updateItems[i];
        var installed = item.installed_version || 'unknown';
        var latest = item.latest_version || 'unknown';
        var hasVersions = item.installed && Array.isArray(item.available_versions) && item.available_versions.length > 0;
        html += '<article data-key="update:' + dkEsc(item.id) + '" data-tone="gold"><div class="dk-row">' +
          '<div class="dk-symbol">' + dkIcon('refresh') + '</div>' +
          '<div class="dk-info"><h2>' + dkEsc(item.name || item.id) +
          '<span class="dk-version">' + dkEsc(installed + ' → ' + latest) + '</span>' +
          '<span class="dk-badge dk-badge-update">UPDATE</span></h2>' +
          '<p>Tested repo update ready for <code>' + dkEsc(item.target || '') + '</code></p>' +
          '<span class="dk-tag">package update</span><span class="dk-size">' + dkEsc(dkSize(item.size)) + '</span></div>' +
          '<div class="dk-actions">' +
          '<button type="button" class="dk-btn dk-update" data-action="update-package" data-id="' + dkEsc(item.id) + '"' + disabled + '>Update</button>' +
          (hasVersions ? '<button type="button" class="dk-btn dk-versions" data-action="versions" data-id="' + dkEsc(item.id) + '"' + disabled + '>Versions / Revert…</button>' : '') +
          '</div></div></article>';
      }
    }
    if (rollbackItems.length) {
      html += '<div class="dk-section-head"><span>Kept versions / revert</span></div>';
      for (var r = 0; r < rollbackItems.length; r++) {
        var rp = rollbackItems[r];
        var versions = Array.isArray(rp.available_versions) ? rp.available_versions : [];
        html += '<article data-key="versions:' + dkEsc(rp.id) + '" data-tone="cyan"><div class="dk-row">' +
          '<div class="dk-symbol">' + dkIcon('mark') + '</div>' +
          '<div class="dk-info"><h2>' + dkEsc(rp.name || rp.id) + '</h2>' +
          '<p>Installed ' + dkEsc(rp.installed_version || 'unknown') + ' · ' + versions.length + ' tested version' + (versions.length === 1 ? '' : 's') + ' kept on the repo.</p>' +
          '<span class="dk-tag">choose version</span></div>' +
          '<div class="dk-actions"><button type="button" class="dk-btn dk-versions" data-action="versions" data-id="' + dkEsc(rp.id) + '"' + disabled + '>Choose version…</button></div>' +
          '</div></article>';
      }
    }
  }
  var heading = document.querySelector('#dk-title-heading');
  if (heading) heading.innerHTML = 'Payload <span>Deck</span>';
  if (!res && inkjet.deckUpdatesBusy) {
    list.innerHTML = '';
    inkjetDeckEmpty('Checking package updates…', 'Comparing installed console versions with the tested repo catalog.', '', null);
    footer.textContent = 'CHECKING  /  PS5';
    return;
  }
  if (!res && inkjet.deckUpdatesError) {
    list.innerHTML = '';
    inkjetDeckEmpty('Update check failed', inkjet.deckUpdatesError, 'Retry', function () { inkjetDeckLoadUpdates(true); });
    footer.textContent = '0 ITEMS  /  UPDATE CHECK FAILED';
    return;
  }
  list.innerHTML = html;
  list.className = inkjet.deckGrid ? 'dk-grid' : '';
  if (!res) {
    inkjetDeckEmpty('Checking package updates…', 'Comparing installed console versions with the tested repo catalog.', '', null);
    footer.textContent = 'CHECKING  /  PS5';
    return;
  }
  if (!updateItems.length && !rollbackItems.length) {
    if (q) {
      inkjetDeckEmpty('No matches', 'No updates or kept versions match "' + q + '".', 'Clear search', function () {
        inkjet.deckQuery = '';
        var inp = document.getElementById('dk-query'); if (inp) inp.value = '';
        inkjetDeckRender(); if (inp) try { inp.focus(); } catch (e) {}
      });
    } else {
      inkjetDeckEmpty('All packages are up to date', 'No tested package updates are waiting. Tested prior versions kept on the repo appear here when an update is available.',
        'Check again', function () { inkjetDeckLoadUpdates(true); });
    }
  } else {
    empty.hidden = true;
  }
  var fw = '';
  try { if (typeof FW_VERSION !== 'undefined' && FW_VERSION) fw = 'PS5 ' + FW_VERSION; } catch (e) {}
  if (!fw) fw = 'PS5 14.00';
  footer.textContent = ups.length + ' ' + (ups.length === 1 ? 'UPDATE' : 'UPDATES') + '  /  ' + fw + '  /  ' +
    (inkjet.deckUpdatesSource === 'remote' ? 'LIVE REPO CATALOG' : 'LOCAL CATALOG');
  var views = document.querySelectorAll('#dk-app .dk-views button');
  if (views && views.length >= 2) {
    views[0].setAttribute('aria-pressed', inkjet.deckGrid ? 'false' : 'true');
    views[1].setAttribute('aria-pressed', inkjet.deckGrid ? 'true' : 'false');
  }
}

function inkjetDeckRender() {
  if (!inkjet.deckActive) return;
  inkjetDeckUpdateTabs();
  var list = document.getElementById('dk-list');
  var empty = document.getElementById('dk-empty');
  var footer = document.getElementById('dk-footer');
  var input = document.getElementById('dk-query');
  if (!list || !empty || !footer) return;
  empty.hidden = true;
  var all = inkjet.deckData && Array.isArray(inkjet.deckData.payloads) ? inkjet.deckData.payloads : [];
  var tab = inkjet.deckTab;
  if (tab === 'updates') {
    inkjetDeckRenderUpdates(list, empty, footer, input);
    return;
  }
  var entries = [];
  if (tab === 'payloads') {
    for (var i = 0; i < all.length; i++) if (all[i].type !== 'package') entries.push({ kind: 'payload', item: all[i] });
  } else if (tab === 'packages') {
    for (var j = 0; j < all.length; j++) if (all[j].type === 'package') entries.push({ kind: 'package', item: all[j] });
  } else if (tab === 'bookmarks') {
    for (var k = 0; k < all.length; k++) {
      if (inkjet.deckBookmarks.indexOf(all[k].id) !== -1) {
        entries.push({ kind: all[k].type === 'package' ? 'package' : 'payload', item: all[k] });
      }
    }
  } else if (tab === 'saved') {
    var saved = Array.isArray(inkjet.deckSaved) ? inkjet.deckSaved : [];
    for (var s = 0; s < saved.length; s++) entries.push({ kind: 'saved', item: saved[s] });
  }
  var q = String(inkjet.deckQuery || '').trim().toLowerCase();
  if (q) {
    entries = entries.filter(function (entry) {
      var it = entry.item;
      var hay = [it.name, it.description, it.category, it.version, it.notes, it.filename, it.target, it.id, it.source, it.license, it.sha256].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }
  var html = '';
  for (var n = 0; n < entries.length; n++) html += inkjetDeckCardHtml(entries[n], n);
  list.innerHTML = html;
  list.className = inkjet.deckGrid ? 'dk-grid' : '';
  var names = { payloads: 'payloads', packages: 'packages', updates: 'updates', saved: 'saved', bookmarks: 'bookmarks' };
  if (input) input.placeholder = 'Search ' + names[tab] + '…';
  if (!entries.length) {
    if (inkjet.deckCatalogError && tab !== 'saved') {
      inkjetDeckEmpty("The payload list didn't load", inkjet.deckCatalogError, 'Retry', function () { inkjetDeckLoadCatalog(); });
    } else if (tab === 'saved' && inkjet.deckSavedError) {
      inkjetDeckEmpty("Saved payloads didn't load", inkjet.deckSavedError, 'Retry', function () { inkjetDeckLoadSaved(false); });
    } else if (tab === 'saved' && inkjet.deckSavedBusy && !inkjet.deckSavedLoaded) {
      inkjetDeckEmpty('Loading saved payloads…', 'Checking /data/inkjet/payloads on the console.', '', null);
    } else if (q) {
      inkjetDeckEmpty('No matches', 'No ' + names[tab] + ' match "' + q + '".', 'Clear search', function () {
        inkjet.deckQuery = '';
        var inp = document.getElementById('dk-query'); if (inp) inp.value = '';
        inkjetDeckRender(); if (inp) try { inp.focus(); } catch (e) {}
      });
    } else if (tab === 'bookmarks') {
      inkjetDeckEmpty('No bookmarks yet', 'Press the bookmark icon on a payload or package card to keep it here in this browser.', 'Browse payloads', function () { inkjetDeckSelectTab('payloads'); });
    } else if (tab === 'saved') {
      inkjetDeckEmpty('No saved payloads yet', 'Open PAYLOADS and press Save to store a verified copy in /data/inkjet/payloads on the console.', 'Open payloads', function () { inkjetDeckSelectTab('payloads'); });
    } else {
      inkjetDeckEmpty('No ' + names[tab] + ' in the catalog', '', 'Refresh', function () { inkjetDeckLoadCatalog(); });
    }
  }
  var fw = '';
  try { if (typeof FW_VERSION !== 'undefined' && FW_VERSION) fw = 'PS5 ' + FW_VERSION; } catch (e) {}
  if (!fw) fw = 'PS5 14.00';
  footer.textContent = entries.length + ' ' + (entries.length === 1 ? 'ITEM' : 'ITEMS') + '  /  ' + fw + '  /  ' + (inkjet.deckStorageOk ? 'LOCAL BOOKMARKS' : 'SESSION ONLY');
  var views = document.querySelectorAll('#dk-app .dk-views button');
  if (views && views.length >= 2) {
    views[0].setAttribute('aria-pressed', inkjet.deckGrid ? 'false' : 'true');
    views[1].setAttribute('aria-pressed', inkjet.deckGrid ? 'true' : 'false');
  }
  if (!inkjet.deckBusy && entries.length && inkjet.deckView === 'deck' &&
      (document.activeElement === document.body || document.activeElement === null)) {
    var target = list.querySelector('.dk-btn') || list.querySelector('.dk-more') || list.querySelector('.dk-bookmark');
    if (target) try { target.focus(); } catch (e) {}
  }
}

function inkjetDeckRunPayload(id) {
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  var item = inkjetDeckFindCatalog(id);
  var name = item ? item.name : id;
  inkjetDeckSetBusy(true);
  inkjetDeckOutput('');
  inkjetDeckNotice('Running ' + name + ' on the console…', 'busy');
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/payloads/run', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 180000;
    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      inkjetDeckSetBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        var stateText = res.state === 'finished' ? 'ran and exited' : res.state === 'silent' ? 'was sent (no output yet)' : 'is running on the console';
        var msg = item.name + ' ' + stateText + ' (' + res.elapsed + 's).';
        if (res.web_port) {
          var host = inkjet.payloadPs5Ip || '<PS5-IP>';
          msg += ' Dashboard: http://127.0.0.1:' + res.web_port + ' on the PS5, or http://' + host + ':' + res.web_port + ' from another device.';
        }
        inkjetDeckNotice(msg, res.state === 'finished' ? 'ok' : 'busy');
        if (res.output) inkjetDeckOutput(res.output);
        if (res.id === 'aniketoshen') setTimeout(inkjetRefreshState, 1500);
      } else {
        inkjetDeckNotice((res && res.error) || ('Payload request failed (HTTP ' + xhr.status + ').'), 'err');
        if (res && res.output) inkjetDeckOutput(res.output);
      }
    };
    xhr.onerror = function () { inkjetDeckSetBusy(false); inkjetDeckNotice('Could not reach the host to run ' + name + '.', 'err'); };
    xhr.ontimeout = function () { inkjetDeckSetBusy(false); inkjetDeckNotice(item.name + ' timed out waiting for the host. It may still have started on the PS5.', 'err'); };
    xhr.send(JSON.stringify({ id: id }));
  } catch (e) {
    inkjetDeckSetBusy(false);
    inkjetDeckNotice('Could not run ' + name + ': ' + String((e && e.message) || e), 'err');
  }
}

function inkjetDeckSavePayload(id) {
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  var item = inkjetDeckFindCatalog(id);
  var name = item ? item.name : id;
  inkjetDeckSetBusy(true);
  inkjetDeckOutput('');
  inkjetDeckNotice('Saving ' + name + ' to the console (/data/inkjet/payloads)…', 'busy');
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/payloads/save', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 180000;
    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      inkjetDeckSetBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        inkjetDeckNotice('Saved ' + name + ' to ' + (res.path || res.name) + '. Open the SAVED tab to run or delete it.', 'ok');
        inkjetDeckLoadSaved(true);
      } else {
        inkjetDeckNotice((res && res.error) || ('Save failed (HTTP ' + xhr.status + ').'), 'err');
      }
    };
    xhr.onerror = function () { inkjetDeckSetBusy(false); inkjetDeckNotice('Could not reach the host to save ' + name + '.', 'err'); };
    xhr.ontimeout = function () { inkjetDeckSetBusy(false); inkjetDeckNotice('Saving ' + name + ' timed out waiting for the host.', 'err'); };
    xhr.send(JSON.stringify({ id: id }));
  } catch (e) {
    inkjetDeckSetBusy(false);
    inkjetDeckNotice('Could not save ' + name + ': ' + String((e && e.message) || e), 'err');
  }
}

function inkjetDeckRunSaved(name) {
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  inkjetDeckSetBusy(true);
  inkjetDeckOutput('');
  inkjetDeckNotice('Running saved ' + name + ' on the console…', 'busy');
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/payloads/saved/run', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 90000;
    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      inkjetDeckSetBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        var stateText = res.state === 'finished' ? 'ran and exited' : res.state === 'silent' ? 'was sent (no output yet)' : 'is running on the console';
        var msg = 'Saved ' + name + ' ' + stateText + ' (' + res.elapsed + 's).';
        if (res.web_port) {
          var host = inkjet.payloadPs5Ip || '<PS5-IP>';
          msg += ' Dashboard: http://127.0.0.1:' + res.web_port + ' on the PS5, or http://' + host + ':' + res.web_port + ' from another device.';
        }
        inkjetDeckNotice(msg, res.state === 'finished' ? 'ok' : 'busy');
        if (res.output) inkjetDeckOutput(res.output);
        if (res.id === 'aniketoshen') setTimeout(inkjetRefreshState, 1500);
      } else {
        inkjetDeckNotice((res && res.error) || ('Saved payload run failed (HTTP ' + xhr.status + ').'), 'err');
        if (res && res.output) inkjetDeckOutput(res.output);
      }
    };
    xhr.onerror = function () { inkjetDeckSetBusy(false); inkjetDeckNotice('Could not reach the host to run saved ' + name + '.', 'err'); };
    xhr.ontimeout = function () { inkjetDeckSetBusy(false); inkjetDeckNotice('Running saved ' + name + ' timed out waiting for the host.', 'err'); };
    xhr.send(JSON.stringify({ name: name }));
  } catch (e) {
    inkjetDeckSetBusy(false);
    inkjetDeckNotice('Could not run saved ' + name + ': ' + String((e && e.message) || e), 'err');
  }
}

function inkjetDeckDeleteSaved(name) {
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  inkjetDeckSetBusy(true);
  inkjetDeckNotice('Deleting ' + name + ' from console storage…', 'busy');
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/payloads/saved/delete', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 30000;
    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      inkjetDeckSetBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        inkjetDeckNotice(res.deleted ? 'Deleted ' + name + ' from console storage.' : name + ' was already absent from console storage.', 'ok');
        inkjetDeckLoadSaved(false);
      } else {
        inkjetDeckNotice((res && res.error) || ('Delete failed (HTTP ' + xhr.status + ').'), 'err');
      }
    };
    xhr.onerror = function () { inkjetDeckSetBusy(false); inkjetDeckNotice('Could not reach the host to delete ' + name + '.', 'err'); };
    xhr.ontimeout = function () { inkjetDeckSetBusy(false); inkjetDeckNotice('Deleting ' + name + ' timed out waiting for the host.', 'err'); };
    xhr.send(JSON.stringify({ name: name }));
  } catch (e) {
    inkjetDeckSetBusy(false);
    inkjetDeckNotice('Could not delete ' + name + ': ' + String((e && e.message) || e), 'err');
  }
}

function inkjetDeckInstallIcon() {
  if (!inkjet.jailbroken || inkjet.deckBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  var btn = document.getElementById('dk-install-icon');
  inkjetDeckSetBusy(true);
  if (btn) { btn.disabled = true; btn.textContent = 'INSTALLING ICON…'; }
  var already = inkjet.deckIconState === 'installed';
  inkjetDeckNotice(already ? 'Checking/updating the installed Kraken Auto Loader icon…' : 'Installing Kraken Auto Loader icon on the console…', 'busy');
  function restore() {
    if (btn) btn.disabled = false;
    inkjetDeckUpdateIconButton();
  }
  try {
    var xhr = new XMLHttpRequest();
    xhr.open('POST', '/icon/install', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 60000;
    xhr.onload = function () {
      var res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
      inkjetDeckSetBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        inkjet.deckIconState = 'installed';
        restore();
        inkjetDeckNotice('Kraken Auto Loader icon installed/updated (Games section). It opens Inkjet with ?auto=1 — keep the Kraken host/DNS running when launching it.', 'ok');
      } else {
        restore();
        inkjetDeckNotice((res && res.error) || ('Icon install failed (HTTP ' + xhr.status + ').'), 'err');
      }
    };
    xhr.onerror = function () { inkjetDeckSetBusy(false); restore(); inkjetDeckNotice('Could not reach the host to install the Kraken icon.', 'err'); };
    xhr.ontimeout = function () { inkjetDeckSetBusy(false); restore(); inkjetDeckNotice('Installing the Kraken icon timed out waiting for the host.', 'err'); };
    xhr.send('{}');
  } catch (e) {
    inkjetDeckSetBusy(false);
    restore();
    inkjetDeckNotice('Could not install the Kraken icon: ' + String((e && e.message) || e), 'err');
  }
}

function inkjetShowBanner(startView) {
  if (inkjet.deckActive) {
    inkjetDeckUpdateChrome();
    return;
  }
  inkjetDeckActivate(startView || 'deck');
}

function inkjetDeckActivate(startView) {
  if (inkjet.deckActive) return;
  inkjet.deckActive = true;
  inkjet.deckTab = 'payloads';
  inkjet.deckQuery = '';
  inkjet.deckData = null;
  inkjet.deckSaved = null;
  inkjet.deckSavedLoaded = false;
  inkjet.deckSavedBusy = false;
  inkjet.deckSavedError = '';
  inkjet.deckCatalogBusy = false;
  inkjet.deckCatalogError = '';
  inkjet.deckPackageStatus = {};
  inkjet.deckPackageLoaded = false;
  inkjet.deckPackageBusy = false;
  inkjet.deckUpdates = null;
  inkjet.deckUpdatesLoaded = false;
  inkjet.deckUpdatesBusy = false;
  inkjet.deckUpdatesError = '';
  inkjet.deckUpdatesSource = '';
  inkjet.deckUpdatesCheckedAt = 0;
  inkjet.deckVersionModalId = null;
  inkjet.deckIconState = null;
  inkjet.deckIconBusy = false;
  inkjet.deckProgressTimer = null;
  inkjet.deckInstallActiveId = null;
  inkjet.deckBusy = false;
  inkjetDeckLoadPrefs();
  inkjetDeckInjectStyle();
  document.body.classList.add('dk-active');
  var app = document.createElement('div');
  app.id = 'dk-app';
  app.innerHTML =
    '<header class="dk-header"><div class="dk-wrap">' +
      '<div class="dk-brand">' + DK_BRAND_SVG + 'INKJET</div>' +
      '<small class="dk-small"><span id="dk-small-text">JAILBROKEN</span></small>' +
      '<button type="button" class="dk-launch" id="dk-view-toggle"></button>' +
    '</div></header>' +
    '<section id="dk-deck-view">' +
      '<div class="dk-hero"></div>' +
      '<main class="dk-main">' +
        '<div class="dk-title"><h1>Payload <span>Deck</span></h1>' +
          '<div class="dk-tools">' +
            '<label class="dk-search">' + dkIcon('search') + '<input type="search" id="dk-query" aria-label="Search current tab" placeholder="Search payloads…"></label>' +
            '<div class="dk-views"><button type="button" aria-label="List view" title="List view">' + dkIcon('list') + '</button><button type="button" aria-label="Grid view" title="Grid view">' + dkIcon('grid') + '</button></div>' +
            '<button type="button" class="dk-icon-btn" id="dk-install-icon" title="Install Kraken Auto Loader tile (Games section; opens Inkjet with auto Jailbreak + HEN)">Install Kraken Icon</button>' +
          '</div>' +
        '</div>' +
        '<nav class="dk-tabs" aria-label="Catalog"></nav>' +
        '<div class="dk-notice" id="dk-notice" hidden></div>' +
        '<div class="dk-progress" id="dk-progress" hidden><div class="dk-progress-head"><span id="dk-progress-label"></span><span class="dk-progress-pct" id="dk-progress-pct">0%</span></div><div class="dk-progress-track"><div class="dk-progress-bar" id="dk-progress-bar"></div></div></div>' +
        '<div id="dk-list"></div>' +
        '<div id="dk-empty" hidden><h2></h2><p></p><button type="button" class="dk-primary"></button></div>' +
        '<pre id="dk-output" class="dk-output" hidden></pre>' +
        '<footer class="dk-footer" id="dk-footer" role="status"></footer>' +
      '</main>' +
      '<div class="dk-modal-backdrop" id="dk-modal" hidden>' +
        '<div class="dk-modal-panel" role="dialog" aria-modal="true" aria-labelledby="dk-modal-title">' +
          '<div class="dk-modal-head"><h2 id="dk-modal-title"></h2><button type="button" class="dk-modal-close" data-action="close-modal" aria-label="Close version picker">×</button></div>' +
          '<p class="dk-modal-note" id="dk-modal-note"></p>' +
          '<div class="dk-version-list" id="dk-modal-body"></div>' +
        '</div>' +
      '</div>' +
    '</section>' +
    '<section id="dk-launcher-view" hidden>' +
      '<div class="dk-hero"></div>' +
      '<main class="dk-main dk-launcher-main"><div class="dk-launcher-card" id="dk-launcher-host"></div></main>' +
    '</section>';
  document.body.appendChild(app);
  inkjet.deckShell = app;
  var host = document.getElementById('dk-launcher-host');
  var oldPanel = document.getElementById('inkjet');
  var oldConsole = document.getElementById('console');
  if (oldPanel) host.appendChild(oldPanel);
  if (oldConsole) host.appendChild(oldConsole);
  var oldBanner = document.getElementById('kraken-banner');
  if (oldBanner && oldBanner.parentNode) oldBanner.parentNode.removeChild(oldBanner);
  if (oldPanel && !document.getElementById('inkjet-progress')) {
    var progress = document.createElement('div');
    progress.id = 'inkjet-progress';
    if (inkjet.status && inkjet.status.parentNode === oldPanel) oldPanel.insertBefore(progress, inkjet.status.nextSibling);
    else oldPanel.appendChild(progress);
    inkjet.progress = progress;
  }
  if (typeof inkjetEnsureShelluiButton === 'function') inkjetEnsureShelluiButton();
  if (typeof inkjetEnsurePayloadButton === 'function') inkjetEnsurePayloadButton();

  var nav = app.querySelector('.dk-tabs');
  inkjet.deckTabButtons = {};
  var tabDefs = [
    ['payloads', 'Payloads', 'layers'],
    ['packages', 'Packages', 'box'],
    ['updates', 'Updates', 'refresh'],
    ['saved', 'Saved', 'mark'],
    ['bookmarks', 'Bookmarks', 'star']
  ];
  tabDefs.forEach(function (def) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-tab', def[0]);
    btn.innerHTML = dkIcon(def[2]) + '<span>' + def[1] + '</span><b>0</b>';
    btn.addEventListener('click', function () { inkjetDeckSelectTab(def[0]); });
    nav.appendChild(btn);
    inkjet.deckTabButtons[def[0]] = btn;
  });

  var search = document.getElementById('dk-query');
  if (search) {
    search.value = '';
    search.addEventListener('input', function () {
      inkjet.deckQuery = search.value || '';
      inkjetDeckRender();
    });
    search.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        if (search.value) { search.value = ''; inkjet.deckQuery = ''; inkjetDeckRender(); }
        else search.blur();
      }
    });
  }
  var viewBtns = app.querySelectorAll('.dk-views button');
  if (viewBtns[0]) viewBtns[0].addEventListener('click', function () { inkjet.deckGrid = false; inkjetDeckSavePrefs(); inkjetDeckRender(); });
  if (viewBtns[1]) viewBtns[1].addEventListener('click', function () { inkjet.deckGrid = true; inkjetDeckSavePrefs(); inkjetDeckRender(); });

  var list = document.getElementById('dk-list');
  if (list) {
    list.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (!btn) return;
      var action = btn.getAttribute('data-action');
      if (action === 'update-all') { inkjetDeckUpdateAll(); return; }
      if (action === 'refresh-updates') { inkjetDeckLoadUpdates(true); return; }
      if (action === 'update-package') { inkjetDeckUpdateOne(btn.getAttribute('data-id')); return; }
      if (action === 'versions') { inkjetDeckOpenVersions(btn.getAttribute('data-id')); return; }
      var card = btn.closest('article');
      if (!card) return;
      if (action === 'details') {
        var extra = card.querySelector('.dk-extra');
        if (!extra) return;
        var opening = extra.hidden;
        extra.hidden = !opening;
        btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      } else if (action === 'bookmark') {
        var id = btn.getAttribute('data-id');
        var idx = inkjet.deckBookmarks.indexOf(id);
        if (idx === -1) inkjet.deckBookmarks.push(id); else inkjet.deckBookmarks.splice(idx, 1);
        inkjetDeckSavePrefs();
        var wasBookmarksTab = inkjet.deckTab === 'bookmarks';
        inkjetDeckRender();
        if (wasBookmarksTab) {
          var focusTarget = document.querySelector('#dk-list .dk-bookmark[data-id="' + id + '"]') || document.querySelector('#dk-empty button') || document.querySelector('#dk-list .dk-more');
          if (focusTarget) try { focusTarget.focus(); } catch (e) {}
        } else {
          try { btn.focus(); } catch (e) {}
        }
      } else if (action === 'run') {
        inkjetDeckRunPayload(btn.getAttribute('data-id'));
      } else if (action === 'save') {
        inkjetDeckSavePayload(btn.getAttribute('data-id'));
      } else if (action === 'install') {
        inkjetDeckInstallPackage(btn.getAttribute('data-id'));
      } else if (action === 'remove') {
        inkjetDeckRemovePackage(btn.getAttribute('data-id'));
      } else if (action === 'run-saved') {
        inkjetDeckRunSaved(btn.getAttribute('data-name'));
      } else if (action === 'delete-saved') {
        inkjetDeckDeleteSaved(btn.getAttribute('data-name'));
      }
    });
  }
  var modal = document.getElementById('dk-modal');
  if (modal) {
    modal.addEventListener('click', function (ev) {
      if (ev.target === modal) { inkjetDeckCloseVersions(); return; }
      var mbtn = ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (!mbtn) return;
      var maction = mbtn.getAttribute('data-action');
      if (maction === 'close-modal') { inkjetDeckCloseVersions(); return; }
      if (maction === 'install-version') {
        var vid = mbtn.getAttribute('data-id');
        var vver = mbtn.getAttribute('data-version');
        var vpkg = inkjetDeckFindUpdatePackage(vid);
        var vrec = null;
        if (vpkg && Array.isArray(vpkg.available_versions)) {
          for (var vi = 0; vi < vpkg.available_versions.length; vi++) {
            if (vpkg.available_versions[vi].version === vver) { vrec = vpkg.available_versions[vi]; break; }
          }
        }
        inkjetDeckCloseVersions();
        inkjetDeckInstallPackage(vid, {
          version: vver,
          uninstall: true,
          isRevert: !!(vrec && vrec.previous),
          isUpdate: !!(vrec && vrec.current && vpkg && vpkg.update_available)
        });
      }
    });
  }
  var installBtn = document.getElementById('dk-install-icon');
  if (installBtn) installBtn.addEventListener('click', inkjetDeckInstallIcon);
  var toggle = document.getElementById('dk-view-toggle');
  if (toggle) toggle.addEventListener('click', function () {
    inkjetDeckSetView(inkjet.deckView === 'deck' ? 'launcher' : 'deck', true);
  });
  document.addEventListener('keydown', function (ev) {
    if (!inkjet.deckActive || ev.key !== 'Escape') return;
    var modalEl = document.getElementById('dk-modal');
    if (modalEl && !modalEl.hidden) { inkjetDeckCloseVersions(); return; }
    var active = document.activeElement;
    if (active && active.id === 'dk-query') return;
    var searchEl = document.getElementById('dk-query');
    if (inkjet.deckView === 'deck' && searchEl && searchEl.value) {
      searchEl.value = ''; inkjet.deckQuery = ''; inkjetDeckRender(); return;
    }
  });

  inkjetDeckUpdateTabs();
  inkjetDeckHeader();
  inkjetDeckSetView(startView === 'launcher' ? 'launcher' : 'deck', false);
  inkjetDeckLoadCatalog();
  inkjetDeckLoadIconStatus();
  inkjetDeckLoadPackageStatus();
  inkjetDeckLoadUpdates(true);
}

//#region legacy payload panel helpers
function inkjetEnsurePayloadButton() {
  if (inkjet.payloadBtn) return;
  var actions = document.getElementById('actions');
  if (!actions) return;
  var btn = document.createElement('button');
  btn.id = 'btn-payloads';
  btn.type = 'button';
  btn.textContent = 'Payloads';
  btn.addEventListener('click', function () { inkjetShowBanner('deck'); });
  actions.appendChild(btn);
  inkjet.payloadBtn = btn;
}
function inkjetOpenPayloads() { inkjetShowBanner('deck'); if (inkjet.deckActive) inkjetDeckSetView('deck', true); }
function inkjetClosePayloads() { if (inkjet.deckActive) inkjetDeckSetView('launcher', true); }
function inkjetSetPayloadStatus() {}
function inkjetSetPayloadBusy(busy) { inkjetDeckSetBusy(busy); }
function inkjetUpdatePayloadTabs() { inkjetDeckUpdateTabs(); }
function inkjetLoadPayloadCatalog() { inkjetDeckLoadCatalog(); }
function inkjetInstallKrakenIcon() { inkjetDeckInstallIcon(); }
function inkjetSavePayload(id) { inkjetDeckSavePayload(id); }
function inkjetRunPayload(item) { if (item && item.id) inkjetDeckRunPayload(item.id); }
function inkjetLoadSavedPayloads(background) { inkjetDeckLoadSaved(background); }
function inkjetRunSavedPayload(file) { if (file && file.name) inkjetDeckRunSaved(file.name); }
function inkjetDeleteSavedPayload(file) { if (file && file.name) inkjetDeckDeleteSaved(file.name); }
//#endregion

function inkjetEnsureShelluiButton() {
  if (inkjet.shelluiBtn && document.body.contains(inkjet.shelluiBtn)) return;
  if (!document.getElementById('actions')) return;
  let btn = document.getElementById('btn-shellui');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'btn-shellui';
    btn.type = 'button';
    btn.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Reset ShellUI';
    btn.title = 'Restart ShellUI and re-inject the Toolbox';
    const actions = document.getElementById('actions');
    if (inkjet.henBtn && inkjet.henBtn.parentNode === actions) {
      actions.insertBefore(btn, inkjet.henBtn.nextSibling);
    } else {
      actions.appendChild(btn);
    }
  }
  inkjet.shelluiBtn = btn;
  btn.addEventListener('click', inkjetResetShellui);
}

function inkjetReport(tag, data) {
  try {
    if (typeof send_beacon_sync === 'function') {
      send_beacon_sync(tag, String(data));
      return;
    }
  } catch (ignore_sync) {}
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/beacon/${tag}`, false);
    xhr.send(String(data));
  } catch (ignore_async) {}
}

function inkjetSetProgress(on) {
  if (!inkjet.progress) inkjet.progress = document.getElementById('inkjet-progress');
  if (inkjet.progress) inkjet.progress.classList.toggle('on', !!on);
}

function inkjetApplyHostState(state) {
  if (!state || typeof state.jailbroken !== 'boolean') return;
  // Also treat a host-reported live HEN as active so reopening User's Guide
  // while HEN is already running offers Reload HEN without re-jailbreaking.
  const henState = state.hen_status || {};
  // A fresh boot resets this process's HEN state, but the host's last
  // hen_status can still say "live" from before a power cycle. Trust it only
  // when the host also sees an actual jailbreak/HEN listener right now.
  const henLive =
    (henState.state === 'live' || henState.state === 'done') &&
    !!(state.hen_running || state.shellui);
  inkjet.hostState = state;
  inkjetDeckHeader();
  if (inkjet.running) return;
  if (state.jailbroken || henLive) {
    inkjet.jailbroken = true;
    if (!inkjet.deckActive) inkjetShowBanner('deck');
    if (inkjet.jailbreakBtn) {
      inkjet.jailbreakBtn.disabled = true;
      inkjet.jailbreakBtn.textContent = 'Jailbreak active';
    }
    if (inkjet.henBtn) {
      inkjet.henBtn.hidden = false;
      if (!inkjet.henBusy) {
        inkjet.henBtn.disabled = false;
        inkjet.henBtn.textContent = (state.hen_running || state.shellui || henLive) ? 'Reload HEN' : 'Load HEN';
      }
    }
    inkjetEnsureShelluiButton();
    inkjetEnsurePayloadButton();
    if (inkjet.payloadBtn) {
      inkjet.payloadBtn.hidden = false;
      inkjet.payloadBtn.disabled = inkjet.henBusy || inkjet.shelluiBusy;
    }
    if (inkjet.shelluiBtn && !inkjet.shelluiBusy) {
      const canReset = !!(inkjet.jailbroken && state.hen_running);
      inkjet.shelluiBtn.hidden = !canReset;
      inkjet.shelluiBtn.disabled = !canReset || inkjet.henBusy;
      inkjet.shelluiBtn.textContent = 'Reset ShellUI';
    }
    if (inkjet.henBusy) return;
    if (inkjet.shelluiBusy) return;
    if (state.shellui) {
      inkjetSetStatus('Jailbreak already active — HEN is running. Back out to Home to show the Toolbox.', 'ok');
    } else if (state.hen_running) {
      inkjetSetStatus('Jailbreak already active — HEN daemon is up but ShellUI/Toolbox is not connected yet. Back out to Home and wait, or press Reload HEN.', 'busy');
    } else if (henLive) {
      inkjetSetStatus((henState.message ? henState.message + ' ' : 'HEN is already live. ') + 'Press Reload HEN, or go to Home for the Toolbox.', 'ok');
    } else {
      const hs = henState;
      const fresh = hs.updated && (Date.now() / 1000 - hs.updated) < 120;
      if (fresh && hs.state && hs.state !== 'idle' && hs.state !== 'live' && hs.message) {
        inkjetSetStatus(hs.message, (hs.state === 'failed' || hs.state === 'stalled') ? 'err' : 'busy');
      } else {
        inkjetSetStatus('Jailbreak already active — press Load HEN.', 'ok');
      }
    }
    return;
  }
  if (!inkjet.attempted && !inkjet.henBusy) {
    if (inkjet.jailbreakBtn) {
      inkjet.jailbreakBtn.disabled = false;
      inkjet.jailbreakBtn.textContent = 'Jailbreak';
    }
    if (inkjet.henBtn) {
      inkjet.henBtn.hidden = true;
      inkjet.henBtn.disabled = true;
      inkjet.henBtn.textContent = 'Load HEN';
    }
    if (inkjet.shelluiBtn) {
      inkjet.shelluiBtn.hidden = true;
      inkjet.shelluiBtn.disabled = true;
    }
    if (inkjet.payloadBtn) {
      inkjet.payloadBtn.hidden = true;
      inkjet.payloadBtn.disabled = true;
    }
    inkjetSetStatus("Ready — press Jailbreak to start the probe.", '');
  }
}

function inkjetRefreshState() {
  return new Promise((resolve) => {
    if (inkjet.running) { resolve(); return; }
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', '/inkjet/status?t=' + Date.now(), true);
      xhr.timeout = 4000;
      xhr.onload = function () {
        try {
          if (xhr.status >= 200 && xhr.status < 300) {
            const state = JSON.parse(xhr.responseText || '{}');
            inkjetApplyHostState(state);
          }
        } catch (ignore_state) {}
        resolve();
      };
      xhr.onerror = function () { resolve(); };
      xhr.ontimeout = function () { resolve(); };
      xhr.send();
    } catch (ignore_xhr) { resolve(); }
  });
}

function inkjetSetHenBusy(busy) {
  inkjet.henBusy = busy;
  if (inkjet.henBtn) {
    inkjet.henBtn.disabled = busy || !inkjet.jailbroken;
    inkjet.henBtn.textContent = busy ? 'Loading HEN…' : 'Load HEN';
  }
  if (inkjet.payloadBtn) inkjet.payloadBtn.disabled = busy || inkjet.shelluiBusy || !inkjet.jailbroken;
  inkjetSetProgress(busy);
  inkjetDeckHeader();
}

function inkjetSetHenReady(message) {
  inkjet.henBusy = false;
  if (inkjet.henBtn) {
    inkjet.henBtn.disabled = false;
    inkjet.henBtn.textContent = 'Reload HEN';
  }
  if (inkjet.payloadBtn) inkjet.payloadBtn.disabled = inkjet.shelluiBusy || !inkjet.jailbroken;
  inkjetSetProgress(false);
  inkjetDeckHeader();
  inkjetSetStatus(message || 'HEN is up. Press Reload HEN if it did not appear.', 'ok');
}

function inkjetHenFailed(message) {
  inkjetSetHenBusy(false);
  if (inkjet.henBtn) inkjet.henBtn.textContent = 'Retry HEN';
  inkjetSetStatus(message, 'err');
}

function inkjetLoadHenUrl(url) {
  let tries = 0;
  inkjetSetHenBusy(true);
  inkjetSetStatus('Loading HEN — downloading bootstrapper on console… please wait.', 'busy');

  function report(data) {
    inkjetReport('HEN_PULL', data);
  }

  function attempt() {
    tries++;
    let settled = false;
    try {
      const xhr = new XMLHttpRequest();
      const target = 'http://127.0.0.1:9021/?uri=' + encodeURIComponent(url) + '&t=' + Date.now();
      xhr.open('GET', target, true);
      xhr.timeout = 120000;
      xhr.onload = function () {
        if (settled) return;
        settled = true;
        const txt = String(xhr.responseText || '');
        const done = txt.indexOf('boot step: done') >= 0;
        const welcome = txt.indexOf('welcome to AniketosHEN') >= 0;
        report(`tries=${tries}|status=${xhr.status}|len=${txt.length}|done=${done ? 1 : 0}|welcome=${welcome ? 1 : 0}`);
        if (welcome || done) {
          inkjetSetHenReady('HEN is up — welcome to AniketosHEN. Press Reload HEN to reload without re-jailbreaking.');
        } else if (xhr.status >= 200 && xhr.status < 300) {
          inkjetSetHenBusy(false);
          inkjetSetStatus('Bootstrapper sent — if HEN does not appear, press Load HEN / Reload HEN to retry.', 'busy');
        } else {
          inkjetHenFailed(`Load HEN returned HTTP ${xhr.status}. Press Load HEN to retry.`);
        }
      };
      xhr.onerror = function () {
        if (settled) return;
        settled = true;
        if (tries < 20) {
          setTimeout(attempt, 600);
          return;
        }
        report(`tries=${tries}|status=error`);
        inkjetHenFailed('Load HEN failed to reach socksrv :9021. Press Load HEN to retry.');
      };
      xhr.ontimeout = function () {
        if (settled) return;
        settled = true;
        const txt = String(xhr.responseText || '');
        const done = txt.indexOf('boot step: done') >= 0;
        report(`tries=${tries}|status=timeout|len=${txt.length}|done=${done ? 1 : 0}`);
        inkjetHenFailed('Load HEN timed out. Press Load HEN to retry.');
      };
      xhr.send();
    } catch (error) {
      inkjetHenFailed('Load HEN error: ' + String((error && error.message) || error));
    }
  }

  attempt();
}

function inkjetPollHenHost() {
  const started = Date.now();
  if (inkjet.henPollTimer) clearTimeout(inkjet.henPollTimer);

  function poll() {
    if (!inkjet.henBusy) return;
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', '/hen/status?t=' + Date.now(), true);
      xhr.timeout = 5000;
      xhr.onload = function () {
        if (!inkjet.henBusy) return;
        let st = null;
        try { st = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
        if (st && (st.state === 'live' || st.state === 'done')) {
          inkjetSetHenReady((st.message || 'HEN is up.') + ' If User’s Guide is still open, back out to Home to show the overlay and Toolbox. Press Reload HEN to reload without re-jailbreaking.');
          return;
        }
        if (st && st.state === 'stalled') {
          inkjetHenFailed((st.message || 'Bootstrapper sent, but HEN did not report ready.') + ' Press Retry HEN to try again without re-jailbreaking.');
          return;
        }
        if (st && st.state === 'failed') {
          inkjetHenFailed((st.message || 'HEN load failed.') + ' Press Retry HEN to try again without re-jailbreaking.');
          return;
        }
        if (st && st.state === 'sent') {
          inkjetSetStatus('Bootstrapper sent — stay on Home while HEN injects the Toolbox.', 'busy');
        } else if (st && st.state === 'booting') {
          inkjetSetStatus('HEN is starting on Home' + (st.message ? ' — ' + st.message : '') + '. Stay on Home while HEN injects the Toolbox.', 'busy');
        } else if (st && st.state !== 'idle' && st.message) {
          inkjetSetStatus(st.message, 'busy');
        } else if (st && st.state === 'idle') {
          inkjetSetStatus('Starting HEN bootstrapper… please wait.', 'busy');
        }
        if (Date.now() - started > 180000 && !(st && st.state === 'waiting_home')) {
          inkjetHenFailed('HEN boot status timed out. Press Load HEN to retry.');
          return;
        }
        inkjet.henPollTimer = setTimeout(poll, 1000);
      };
      xhr.onerror = function () {
        if (inkjet.henBusy) inkjet.henPollTimer = setTimeout(poll, 1500);
      };
      xhr.ontimeout = function () {
        if (inkjet.henBusy) inkjet.henPollTimer = setTimeout(poll, 1500);
      };
      xhr.send();
    } catch (ignore_poll) {
      if (inkjet.henBusy) inkjet.henPollTimer = setTimeout(poll, 1500);
    }
  }

  poll();
}

function inkjetAutoCloseGuide() {
  inkjetReport('GUIDE_AUTO_CLOSE', 'attempt');
  setTimeout(function () {
    try { window.close(); } catch (ignore_close) {}
  }, 80);
  setTimeout(function () {
    inkjetSetStatus('If User’s Guide is still open, back out to Home now — HEN will be sent after it closes.', 'busy');
  }, 700);
}

function inkjetLoadHenHost() {
  inkjetSetHenBusy(true);
  inkjetSetStatus('Requesting HEN — User’s Guide will try to close itself; if it stays open, back out to Home.', 'busy');
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/beacon/HEN_LOAD', true);
    xhr.setRequestHeader('Content-Type', 'text/plain');
    xhr.onload = function () {
      inkjetPollHenHost();
      inkjetAutoCloseGuide();
    };
    xhr.onerror = function () {
      inkjetHenFailed('Could not request HEN from host. Press Load HEN to retry.');
    };
    xhr.send('ui=inkjet&force=1&t=' + Date.now());
  } catch (error) {
    inkjetHenFailed('Could not request HEN from host: ' + String((error && error.message) || error));
  }
}

function inkjetLoadHen() {
  if (!inkjet.jailbroken || inkjet.henBusy || inkjet.shelluiBusy) return;
  if (globalThis.HEN_AUTOLOAD_URL) {
    inkjetLoadHenUrl(globalThis.HEN_AUTOLOAD_URL);
  } else {
    inkjetLoadHenHost();
  }
}

function inkjetSetShelluiBusy(busy) {
  inkjet.shelluiBusy = busy;
  if (inkjet.shelluiBtn) {
    const canReset = !!(inkjet.jailbroken && inkjet.hostState && inkjet.hostState.hen_running);
    inkjet.shelluiBtn.disabled = busy || !canReset;
    inkjet.shelluiBtn.textContent = busy ? 'Resetting ShellUI…' : 'Reset ShellUI';
  }
  if (inkjet.henBtn) {
    inkjet.henBtn.disabled = busy || inkjet.henBusy || !inkjet.jailbroken;
  }
  if (inkjet.payloadBtn) inkjet.payloadBtn.disabled = busy || inkjet.henBusy || !inkjet.jailbroken;
  inkjetSetProgress(busy);
}

function inkjetShelluiResetFailed(message) {
  inkjetSetShelluiBusy(false);
  inkjetSetStatus(message || 'ShellUI reset failed. Try Reload HEN.', 'err');
  inkjetRefreshState();
}

function inkjetPollShelluiReset() {
  const started = Date.now();
  if (inkjet.shelluiPollTimer) clearTimeout(inkjet.shelluiPollTimer);

  function poll() {
    if (!inkjet.shelluiBusy) return;
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', '/inkjet/status?t=' + Date.now(), true);
      xhr.timeout = 5000;
      xhr.onload = function () {
        if (!inkjet.shelluiBusy) return;
        let st = null;
        try { st = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
        const rs = st && st.shellui_reset ? st.shellui_reset : null;
        if (rs && rs.state === 'done') {
          inkjet.hostState = st;
          inkjetSetShelluiBusy(false);
          inkjetSetStatus(rs.message || 'ShellUI reset — Toolbox reconnected.', 'ok');
          inkjetRefreshState();
          return;
        }
        if (rs && rs.state === 'failed') {
          inkjetShelluiResetFailed(rs.message || 'ShellUI reset failed. Try Reload HEN.');
          return;
        }
        if (rs && rs.message) inkjetSetStatus(rs.message, 'busy');
        if (Date.now() - started > 90000) {
          inkjetShelluiResetFailed('ShellUI reset timed out. Try Reload HEN.');
          return;
        }
        inkjet.shelluiPollTimer = setTimeout(poll, 1000);
      };
      xhr.onerror = function () {
        if (inkjet.shelluiBusy) inkjet.shelluiPollTimer = setTimeout(poll, 1500);
      };
      xhr.ontimeout = function () {
        if (inkjet.shelluiBusy) inkjet.shelluiPollTimer = setTimeout(poll, 1500);
      };
      xhr.send();
    } catch (ignore_poll) {
      if (inkjet.shelluiBusy) inkjet.shelluiPollTimer = setTimeout(poll, 1500);
    }
  }

  poll();
}

function inkjetResetShellui() {
  if (!inkjet.jailbroken || inkjet.henBusy || inkjet.shelluiBusy) return;
  inkjetSetShelluiBusy(true);
  inkjetSetStatus('Resetting ShellUI — Home will restart briefly and the Toolbox will reconnect…', 'busy');
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/beacon/SHELLUI_RESET', true);
    xhr.setRequestHeader('Content-Type', 'text/plain');
    xhr.onload = function () {
      inkjetPollShelluiReset();
    };
    xhr.onerror = function () {
      inkjetShelluiResetFailed('Could not ask the host to reset ShellUI.');
    };
    xhr.send('ui=inkjet&t=' + Date.now());
  } catch (error) {
    inkjetShelluiResetFailed('Could not ask the host to reset ShellUI: ' + String((error && error.message) || error));
  }
}

async function inkjetStartJailbreak() {
  if (inkjet.running || inkjet.jailbroken) return;
  inkjet.running = true;
  inkjet.attempted = true;
  if (inkjet.jailbreakBtn) inkjet.jailbreakBtn.disabled = true;
  if (inkjet.henBtn) { inkjet.henBtn.hidden = true; inkjet.henBtn.disabled = true; }
  if (inkjet.shelluiBtn) { inkjet.shelluiBtn.hidden = true; inkjet.shelluiBtn.disabled = true; }
  inkjetSetStatus('Running jailbreak exploit — keep this page open…', 'busy');
  inkjetHostLogStart();
  if (globalThis.KRAKEN_ENGINE !== 'legacy' && typeof inkjetHostLogStop === 'function') inkjetHostLogStop();
  try {
    const result = await main();
    inkjet.running = false;
    if (globalThis.KRAKEN_ENGINE === 'legacy') {
      inkjetHostLogDrainSync();
      inkjetHostLogStart();
    }
    if (result && result.ok && globalThis.PS5_PROBE_SUCCESS === true) {
      inkjet.jailbroken = true;
      inkjetShowBanner('launcher');
      if (inkjet.payloadBtn) {
        inkjet.payloadBtn.hidden = false;
        inkjet.payloadBtn.disabled = false;
      }
      const chainLabel = globalThis.KRAKEN_ENGINE === 'legacy' ? 'Legacy Galberik 1.0' : 'Experimental Galberik 2.0';
      inkjetSetStatus(`Jailbreak complete (${chainLabel}) — ready to load HEN (pid ${result.verdict}).`, 'ok');
      if (inkjet.henBtn) {
        inkjet.henBtn.hidden = false;
        inkjet.henBtn.disabled = false;
        try { inkjet.henBtn.focus(); } catch (ignore_focus) {}
      }
      if (globalThis.HEN_AUTO_LOAD === true) setTimeout(inkjetLoadHen, 250);
    } else if (globalThis.PS5_PROBE_GC_STUCK === true) {
      inkjetSetStatus("GC/GPU submit is stuck (EAGAIN). Stop retrying — fully power off the PS5 (normal PS menu power-off), then power on and reopen User's Guide.", 'err');
      if (inkjet.jailbreakBtn) {
        inkjet.jailbreakBtn.disabled = true;
        inkjet.jailbreakBtn.textContent = 'Power off PS5';
      }
      inkjetReport('PROBE_FAIL', 'GC_EAGAIN');
    } else {
      const verdict = result && result.verdict ? result.verdict : 'unknown';
      const reason = globalThis.PS5_PROBE_MESSAGE || verdict;
      inkjetReport('PROBE_FAIL', reason);
      inkjetSetStatus(`Jailbreak failed (${reason}) — close and reopen User's Guide to retry.`, 'err');
    }
  } catch (error) {
    inkjet.running = false;
    inkjetHostLogDrainSync();
    inkjetHostLogStart();
    inkjetSetStatus(`Jailbreak error: ${String((error && error.message) || error).slice(0, 160)}`, 'err');
  }
}

function inkjetInitNotice() {
  if (window.__krakenNoticeInit) return;
  window.__krakenNoticeInit = true;
  var el = document.createElement('div');
  el.id = 'kraken-console-notice';
  el.style.cssText = 'display:none;position:fixed;left:0;right:0;top:0;z-index:2147483647;box-sizing:border-box;padding:14px 18px;border-bottom:3px solid #ffbe5c;background:#3a2a08;color:#ffe5a8;font:900 clamp(18px,3vw,30px)/1.25 Arial,sans-serif;text-align:center;white-space:pre-wrap;';
  if (document.body) document.body.appendChild(el);
  var fw = '';
  try { fw = (typeof version !== 'undefined' && version.toString) ? version.toString() : ''; } catch (ignoreFw) {}
  var buildId = (typeof globalThis.__krakenBuild === 'string' && globalThis.__krakenBuild) ? globalThis.__krakenBuild : 'tester-pkg-2026-12-27-r6';
  async function poll() {
    try {
      var r = await fetch('/notice?fw=' + encodeURIComponent(fw) + '&build=' + encodeURIComponent(buildId) + '&t=' + Date.now());
      if (!r.ok) return;
      var n = await r.json();
      if (n && n.message) { el.textContent = String(n.message).slice(0, 500); el.style.display = 'block'; }
      else { el.style.display = 'none'; el.textContent = ''; }
    } catch (ignorePoll) {}
  }
  poll();
  setInterval(poll, 3000);
}

function inkjetInit() {
  inkjetInitNotice();
  window.addEventListener('pagehide', function () { inkjetHostLogStop(); inkjetReport('GUIDE_CLOSED', 'pagehide'); });
  window.addEventListener('beforeunload', function () { inkjetHostLogStop(); inkjetReport('GUIDE_CLOSED', 'beforeunload'); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') inkjetReport('GUIDE_AWAY', 'hidden');
  });
  inkjet.status = document.getElementById('status');
  inkjet.jailbreakBtn = document.getElementById('btn-jailbreak');
  inkjet.henBtn = document.getElementById('btn-hen');
  inkjet.payloads = document.getElementById('payloads');
  inkjetHostLogInit();
  if (inkjet.jailbreakBtn) inkjet.jailbreakBtn.addEventListener('click', inkjetStartJailbreak);
  if (inkjet.henBtn) inkjet.henBtn.addEventListener('click', inkjetLoadHen);
  inkjetRefreshState().then(() => {
    if (globalThis.AUTO_JAILBREAK === true && !inkjet.jailbroken) {
      setTimeout(inkjetStartJailbreak, 50);
    } else if (globalThis.HEN_AUTO_LOAD === true && inkjet.jailbroken && !inkjet.henBusy && !(inkjet.hostState && inkjet.hostState.shellui)) {
      setTimeout(inkjetLoadHen, 50);
    }
  });
  inkjet.stateTimer = setInterval(inkjetRefreshState, 4000);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', inkjetInit);
} else {
  inkjetInit();
}
//#endregion
