// Kraken adapter for the PS5 14.20 FontRanges chain.
// Upstream: Unkown607/PS5-14.20-WebKit-Chain (MIT), commit d5e299fc661d87f5f57de6e2a1d6ce988fcf030b.
// The upstream chain is kept in src/chain1420/; this adapter only loads it in
// order, emits Kraken/experimental telemetry, and returns its {ok, verdict}.
//#region FontRanges 14.20 adapter
const KRAKEN_1420_SCRIPTS = [
  'src/chain1420/firmware/offsets/14.20.js',
  'src/chain1420/firmware/calibration/14.20.js',
  'src/chain1420/firmware/impl.js',
  'src/chain1420/webkit/arw.js',
  'src/chain1420/native/boot.fast.js',
  'src/chain1420/native/rop.js',
  'src/chain1420/native/call.js',
  'src/chain1420/native/arena.js',
  'src/chain1420/userland.js',
  'src/chain1420/webkit/fontranges-entry.js',
];

function kraken1420LoadScript(src) {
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

function kraken1420Beacon(tag, data) {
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

async function krakenFontRanges1420Main() {
  globalThis.KRAKEN_FONTRANGES_1420 = true;
  globalThis.PS5_PROBE_SUCCESS = false;
  globalThis.PS5_PROBE_MESSAGE = '';
  globalThis.PS5_PROBE_GC_STUCK = false;
  const rawExp = (tag, data) => kraken1420Beacon(tag, data);
  const setStage = (stage, detail) => { try { if (typeof globalThis.__krakenSetStage === 'function') globalThis.__krakenSetStage(stage, detail || ''); } catch (ignore_stage) {} };
  const buildId = (typeof globalThis.__krakenBuild === 'string') ? globalThis.__krakenBuild : 'unknown';
  let fw = '';
  try { fw = (typeof FW_VERSION !== 'undefined' && FW_VERSION) ? FW_VERSION : ''; } catch (ignore_fw) {}
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
  try {
    if (!fw) throw new Error('Firmware version is not initialized');
    if (fw !== '14.20') throw new Error(`FontRanges 14.20 chain requires firmware 14.20 (got ${fw})`);
    logger.info(`engine=fontranges1420 firmware=${fw}`);
    setStage('chain1420', 'start');
    rawExp('BOOT', `rev=experimental-fontranges1420|engine=fontranges1420|fw=${fw}|build=${buildId}|ua=${ua}`);
    rawExp('EXP_START', `engine=fontranges1420-experimental|fw=${fw}|profile=14.20|script=fontranges-entry.js|build=${buildId}|ua=${ua}`);
    for (const src of KRAKEN_1420_SCRIPTS) {
      await kraken1420LoadScript(src);
    }
    if (typeof fontranges_main !== 'function') throw new Error('fontranges_main is not loaded');
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ ok: false, verdict: 'KRAKEN_1420_TIMEOUT', timeout: true }), 150000));
    let result = await Promise.race([fontranges_main(), timeout]);
    if (result && result.timeout && typeof verdict === 'function') {
      try { verdict('KRAKEN_1420_TIMEOUT', 'fail'); } catch (ignore_verdict) {}
    }
    const ok = !!(result && result.ok);
    const verdictText = String((result && result.verdict) || (ok ? 'OK' : 'failed'));
    globalThis.PS5_PROBE_SUCCESS = ok;
    globalThis.PS5_PROBE_MESSAGE = ok ? '' : verdictText;
    rawExp('EXP_END', `success=${ok ? 1 : 0}|engine=fontranges1420|fw=${fw}|build=${buildId}|verdict=${verdictText.slice(0, 400)}`);
    if (ok) {
      logger.info(`verdict: ${verdictText}`);
      setStage('chain1420', 'success ' + verdictText.slice(0, 120));
    } else {
      logger.error(`verdict: ${verdictText}`);
      rawExp('PROBE_FAIL', verdictText.slice(0, 300));
      setStage('chain1420', 'fail ' + verdictText.slice(0, 120));
    }
    return { ok, verdict: verdictText, pid: 0, message: ok ? '' : verdictText, experimental: true, engine: 'fontranges1420' };
  } catch (error) {
    const msg = String((error && (error.stack || error.message)) || error).slice(0, 700);
    logger.error('[KR1420] ' + msg);
    globalThis.PS5_PROBE_SUCCESS = false;
    globalThis.PS5_PROBE_MESSAGE = 'fontranges1420: ' + ((error && error.message) || String(error));
    rawExp('EXP_FAIL', `stage=fontranges1420|msg=${msg.slice(0, 500)}|build=${buildId}`);
    rawExp('PROBE_FAIL', globalThis.PS5_PROBE_MESSAGE.slice(0, 300));
    setStage('chain1420', 'error ' + msg.slice(0, 120));
    return { ok: false, verdict: globalThis.PS5_PROBE_MESSAGE, experimental: true, engine: 'fontranges1420' };
  }
}
//#endregion
