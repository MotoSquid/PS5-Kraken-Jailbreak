// Kraken adapter for the ElNino FontRanges native chain (BreadJS/Ascend/GK1899, GPL-3.0).
// Vendored under src/chain_elnino/ for PS5 firmwares newer than 14.10.
//#region ElNino multi-firmware adapter
const KRAKEN_ELNINO_FIRMWARES = ['14.22', '14.23', '14.40', '14.42'];

function krakenElninoScriptList(fw) {
  return [
    `src/chain_elnino/firmware/offsets/${fw}.js`,
    `src/chain_elnino/firmware/calibration/${fw}.js`,
    'src/chain_elnino/firmware/impl.js',
    'src/chain_elnino/webkit/arw.js',
    'src/chain_elnino/native/boot.fast.js',
    'src/chain_elnino/native/rop.js',
    'src/chain_elnino/native/call.js',
    'src/chain_elnino/native/arena.js',
    'src/chain_elnino/userland.js',
    'src/chain_elnino/webkit/fontranges-entry.js',
  ];
}

function krakenElninoLoadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timeout loading ' + src));
    }, 15000);
    function cleanup() {
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      script.remove();
    }
    script.src = src + '?v=' + Date.now();
    script.async = false;
    script.onload = () => { cleanup(); resolve(); };
    script.onerror = () => { cleanup(); reject(new Error('Failed to load ' + src)); };
    document.head.appendChild(script);
  });
}

function krakenElninoBeacon(tag, data) {
  try {
    if (typeof send_beacon_sync === 'function') {
      send_beacon_sync(tag, String(data));
      return;
    }
  } catch (ignore_sync) {}
  try {
    if (typeof beacon === 'function') {
      beacon(tag, String(data));
      if (typeof flush_beacons === 'function') flush_beacons();
    }
  } catch (ignore_async) {}
}

async function krakenElNinoMain() {
  globalThis.KRAKEN_ELNINO = true;
  globalThis.PS5_PROBE_SUCCESS = false;
  globalThis.PS5_PROBE_MESSAGE = '';
  globalThis.PS5_PROBE_GC_STUCK = false;
  const rawExp = (tag, data) => krakenElninoBeacon(tag, data);
  const setStage = (stage, detail) => { try { if (typeof globalThis.__krakenSetStage === 'function') globalThis.__krakenSetStage(stage, detail || ''); } catch (ignore_stage) {} };
  const buildId = (typeof globalThis.__krakenBuild === 'string') ? globalThis.__krakenBuild : 'unknown';
  let fw = '';
  try { fw = (typeof FW_VERSION !== 'undefined' && FW_VERSION) ? FW_VERSION : ''; } catch (ignore_fw) {}
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
  try {
    if (!fw) throw new Error('Firmware version is not initialized');
    if (!KRAKEN_ELNINO_FIRMWARES.includes(fw)) {
      throw new Error(`ElNino chain adapter does not handle firmware ${fw}`);
    }
    if (typeof window !== 'undefined') window.PROBE_SEND = true;
    globalThis.PROBE_SEND = true;
    logger.info(`engine=elnino firmware=${fw} (ElNino GPL-3.0 chain)`);
    setStage('chain_elnino', 'start');
    rawExp('BOOT', `rev=experimental-elnino|engine=elnino|fw=${fw}|build=${buildId}|ua=${ua}`);
    rawExp('EXP_START', `engine=elnino-experimental|fw=${fw}|profile=${fw}|script=fontranges-entry.js|build=${buildId}|ua=${ua}`);
    for (const src of krakenElninoScriptList(fw)) {
      await krakenElninoLoadScript(src);
    }
    if (typeof fontranges_main !== 'function') throw new Error('fontranges_main is not loaded');
    rawExp('EXP_PROFILE', `engine=elnino|fw=${fw}|profile=${fw}|build=${buildId}`);
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ ok: false, verdict: 'KRAKEN_ELNINO_TIMEOUT', timeout: true }), 180000));
    const result = await Promise.race([fontranges_main(), timeout]);
    if (result && result.timeout && typeof verdict === 'function') {
      try { verdict('KRAKEN_ELNINO_TIMEOUT', 'fail'); } catch (ignore_verdict) {}
    }
    const ok = !!(result && result.ok);
    const verdictText = String((result && result.verdict) || (ok ? 'OK' : 'failed'));
    globalThis.PS5_PROBE_SUCCESS = ok;
    globalThis.PS5_PROBE_MESSAGE = ok ? '' : verdictText;
    rawExp('EXP_END', `success=${ok ? 1 : 0}|engine=elnino|fw=${fw}|build=${buildId}|verdict=${verdictText.slice(0, 400)}`);
    if (ok) {
      logger.info(`verdict: ${verdictText}`);
      setStage('chain_elnino', 'success ' + verdictText.slice(0, 120));
    } else {
      logger.error(`verdict: ${verdictText}`);
      rawExp('PROBE_FAIL', verdictText.slice(0, 300));
      setStage('chain_elnino', 'fail ' + verdictText.slice(0, 120));
    }
    return { ok, verdict: verdictText, pid: 0, message: ok ? '' : verdictText, experimental: true, engine: 'elnino' };
  } catch (error) {
    const msg = String((error && (error.stack || error.message)) || error).slice(0, 700);
    logger.error('[ELNINO] ' + msg);
    globalThis.PS5_PROBE_SUCCESS = false;
    globalThis.PS5_PROBE_MESSAGE = 'elnino: ' + ((error && error.message) || String(error));
    rawExp('EXP_FAIL', `stage=chain_elnino|msg=${msg.slice(0, 500)}|build=${buildId}`);
    rawExp('PROBE_FAIL', globalThis.PS5_PROBE_MESSAGE.slice(0, 300));
    setStage('chain_elnino', 'error ' + msg.slice(0, 120));
    return { ok: false, verdict: globalThis.PS5_PROBE_MESSAGE, experimental: true, engine: 'elnino' };
  }
}
//#endregion
