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

  version.init();

  if (version.console !== 5) throw new Error(`Unsupported console ${version.console}`);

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
  if (FW_VERSION === '14.10' && (globalThis.POC_SCRIPT === 'payload.probe757.js' || globalThis.POC_SCRIPT === 'payload.probe757.exp.js')) {
    globalThis.POC_SCRIPT = 'payload.probe1410.js';
    logger.info('firmware 14.10: selecting payload.probe1410.js');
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
};

function inkjetSetStatus(text, kind) {
  if (!inkjet.status) return;
  inkjet.status.textContent = String(text);
  inkjet.status.className = kind || '';
}

function inkjetShowBanner() {
  // Keep the pre-exploit DOM/heap identical to the calibrated layout. Decoding
  // an <img> before the probe shifts WebKit's bmalloc layout and can break the
  // calibrated THENABLE winner. Insert the banner only after a successful run.
  if (!document.getElementById('kraken-banner-style')) {
    const style = document.createElement('style');
    style.id = 'kraken-banner-style';
    style.textContent =
      '#kraken-banner{display:block;width:calc(100% + 40px);max-width:none;height:auto;' +
      'margin:-18px -20px 12px;border:0;border-radius:0;}' +
      '#status.busy::before{content:"";display:inline-block;width:12px;height:12px;' +
      'margin-right:8px;vertical-align:-1px;border:2px solid #3c7c93;' +
      'border-top-color:#7ee0ff;border-radius:50%;animation:inkjet-spin .8s linear infinite;}' +
      '@keyframes inkjet-spin{to{transform:rotate(360deg)}}' +
      '#inkjet-progress{display:none;position:relative;height:6px;margin:10px 0 2px;' +
      'overflow:hidden;border-radius:3px;background:#22303a;}' +
      '#inkjet-progress.on{display:block;}' +
      '#inkjet-progress::after{content:"";position:absolute;top:0;bottom:0;left:0;' +
      'width:35%;background:linear-gradient(90deg,#2b6678,#7ee0ff);border-radius:3px;' +
      'animation:inkjet-bar 1.1s ease-in-out infinite;}' +
      '@keyframes inkjet-bar{0%{left:-35%}100%{left:100%}}';
    document.head.appendChild(style);
  }
  const panel = document.getElementById('inkjet');
  if (!panel) return;
  if (!document.getElementById('inkjet-progress')) {
    const progress = document.createElement('div');
    progress.id = 'inkjet-progress';
    if (inkjet.status && inkjet.status.parentNode === panel) {
      panel.insertBefore(progress, inkjet.status.nextSibling);
    } else {
      panel.appendChild(progress);
    }
    inkjet.progress = progress;
  }
  if (!document.getElementById('kraken-banner')) {
    const img = document.createElement('img');
    img.id = 'kraken-banner';
    img.src = 'assets/kraken-banner.jpg';
    img.alt = 'Kraken';
    panel.insertBefore(img, panel.firstChild);
  }
  inkjetEnsureShelluiButton();
  inkjetEnsurePayloadButton();
}

function inkjetEnsurePayloadButton() {
  if (!document.getElementById('payload-browser-style')) {
    const style = document.createElement('style');
    style.id = 'payload-browser-style';
    style.textContent = [
      '#payload-browser{position:fixed;top:0;right:0;bottom:0;left:0;z-index:1000;display:flex;flex-direction:column;',
      'padding:16px 18px 18px;overflow:hidden;box-sizing:border-box;color:#d8e7ee;',
      'font-family:\'Lucida Console\',\'Courier New\',\'Menlo\',monospace;',
      'background:radial-gradient(1100px 520px at 12% -10%,rgba(40,121,138,.35),transparent 60%),',
      'radial-gradient(900px 520px at 98% 108%,rgba(9,55,78,.55),transparent 58%),',
      'linear-gradient(180deg,#030c14 0%,#051622 52%,#020a10 100%);}',
      '#payload-browser::before{content:"";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;opacity:.55;',
      'background:url("assets/kraken-payload-bg.jpg") center/cover no-repeat,url("assets/kraken-banner.jpg") center 25%/cover no-repeat;}',
      '#payload-browser > *{position:relative;z-index:1;}',
      '#payload-browser[hidden]{display:none !important;}',
      '#payload-browser .pb-head{display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap;width:100%;max-width:1100px;margin:0 auto;',
      'min-height:132px;padding:18px 20px;box-sizing:border-box;border-radius:12px;border:1px solid #1b6c86;',
      'background:linear-gradient(90deg,rgba(3,12,20,.94) 0%,rgba(3,12,20,.55) 48%,rgba(3,12,20,.88) 100%),',
      'url("assets/kraken-payload-header.jpg") center 38%/cover no-repeat,',
      'url("assets/kraken-banner.jpg") center 38%/cover no-repeat;',
      'box-shadow:inset 0 0 38px rgba(53,195,230,.12),0 8px 24px rgba(0,0,0,.35);}',
      '#payload-browser .pb-brand{flex:1 1 240px;min-width:0;}',
      '#payload-browser .pb-kicker{font-size:10px;letter-spacing:.22em;text-transform:uppercase;color:#7ee0ff;margin-bottom:4px;text-shadow:0 1px 4px #000;}',
      '#payload-browser .pb-title{font-size:24px;font-weight:700;letter-spacing:.16em;color:#fdf5d9;margin:0;text-shadow:0 0 16px rgba(53,195,230,.55),0 2px 0 #02090f;}',
      '#payload-browser .pb-status{flex:1 1 260px;font-size:12px;line-height:1.45;color:#d9edf4;padding:8px 10px;',
      'background:rgba(3,12,20,.72);border:1px solid rgba(53,195,230,.22);border-radius:8px;}',
      '#payload-browser .pb-status.ok{color:#9cf3b0;border-color:rgba(143,240,164,.35);}',
      '#payload-browser .pb-status.err{color:#ffab99;border-color:rgba(255,139,139,.4);}',
      '#payload-browser .pb-status.busy{color:#ffbe5c;border-color:rgba(255,190,92,.4);}',
      '#payload-browser .pb-tabs{display:flex;align-items:center;gap:10px;flex-wrap:wrap;width:100%;max-width:1100px;margin:12px auto 0;}',
      '#payload-browser .pb-tab{min-width:150px;padding:10px 16px;border-radius:8px;border:1px solid #1f6d86;',
      'background:rgba(4,20,30,.78);color:#a7d8e8;font-family:inherit;font-size:13px;font-weight:700;letter-spacing:.06em;cursor:pointer;}',
      '#payload-browser .pb-tab:hover:not(:disabled){border-color:#63d8f5;color:#fdf5d9;}',
      '#payload-browser .pb-tab:focus{outline:2px solid #ffbe5c;outline-offset:2px;}',
      '#payload-browser .pb-tab.active{background:linear-gradient(180deg,#137a99 0%,#0a3e52 100%);border-color:#63d8f5;color:#fdf5d9;',
      'box-shadow:0 0 14px rgba(53,195,230,.18);}',
      '#payload-browser .pb-tab.pb-tab-package.active{background:linear-gradient(180deg,#8a5a18 0%,#4a2e0c 100%);border-color:#ffbe5c;color:#fff2d6;',
      'box-shadow:0 0 14px rgba(255,190,92,.18);}',
      '#payload-browser .pb-tab.pb-tab-saved.active{background:linear-gradient(180deg,#1d7a68 0%,#0b4038 100%);border-color:#7ef0c0;color:#effff8;',
      'box-shadow:0 0 14px rgba(126,240,192,.16);}',
      '#payload-browser .pb-tab.pb-tab-icon{margin-left:auto;border-color:rgba(255,190,92,.55);color:#ffbe5c;}',
      '#payload-browser .pb-tab.pb-tab-icon:hover:not(:disabled){border-color:#ffbe5c;color:#fff2d6;}',
      '#payload-browser .pb-tab:disabled{opacity:.4;cursor:default;}',
      '#payload-browser .pb-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}',
      '#payload-browser .pb-save{min-width:88px;background:rgba(4,20,30,.82);color:#cfeef8;border-color:#2c8aa6;box-shadow:none;}',
      '#payload-browser .pb-save:hover:not(:disabled){background:rgba(13,54,70,.92);}',
      '#payload-browser .pb-delete{min-width:88px;background:linear-gradient(180deg,#7a3520 0%,#4a1d10 100%);border-color:#d6855f;color:#ffe7d6;box-shadow:none;}',
      '#payload-browser .pb-delete:hover:not(:disabled){background:linear-gradient(180deg,#94452a 0%,#5e2615 100%);}',
      '#payload-browser .pb-row.pb-saved{border-left-color:#7ef0c0;}',
      '#payload-browser .pb-badge-saved{border-color:rgba(126,240,192,.55);color:#7ef0c0;}',
      '#payload-browser .pb-list{display:grid;gap:10px;width:100%;max-width:1100px;margin:12px auto 0;flex:1 1 auto;min-height:0;',
      'overflow:auto;padding-right:4px;align-content:start;}',
      '#payload-browser .pb-row{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:10px;border:1px solid #15506a;',
      'border-left:3px solid #35c3e6;background:linear-gradient(180deg,rgba(10,33,46,.92) 0%,rgba(5,20,30,.94) 100%);',
      'box-shadow:0 2px 10px rgba(0,0,0,.22);transition:border-color .15s,box-shadow .15s;}',
      '#payload-browser .pb-row:focus-within,#payload-browser .pb-row:hover{border-color:#63d8f5;border-left-color:#ffbe5c;',
      'box-shadow:0 0 0 1px rgba(99,216,245,.16),0 6px 20px rgba(0,0,0,.35);}',
      '#payload-browser .pb-info{flex:1 1 auto;min-width:0;}',
      '#payload-browser .pb-name{font-size:14px;font-weight:700;color:#fdf5d9;letter-spacing:.02em;}',
      '#payload-browser .pb-meta{margin-top:3px;font-size:11px;color:#68b8cf;}',
      '#payload-browser .pb-desc{margin-top:6px;font-size:12px;color:#c7dbe4;line-height:1.45;}',
      '#payload-browser .pb-notes{margin-top:5px;font-size:11px;color:#ffbe5c;line-height:1.4;}',
      '#payload-browser .pb-run{min-width:110px;padding:10px 16px;border:1px solid #63d8f5;border-radius:8px;',
      'background:linear-gradient(180deg,#137a99 0%,#0a3e52 100%);color:#fdf5d9;font-family:inherit;font-size:13px;font-weight:700;',
      'letter-spacing:.03em;cursor:pointer;box-shadow:0 0 14px rgba(53,195,230,.16),inset 0 1px 0 rgba(255,255,255,.12);}',
      '#payload-browser .pb-run:hover:not(:disabled){background:linear-gradient(180deg,#1a94b8 0%,#0c5068 100%);}',
      '#payload-browser .pb-run:focus{outline:2px solid #ffbe5c;outline-offset:2px;}',
      '#payload-browser .pb-run:disabled{opacity:.4;cursor:default;box-shadow:none;}',
      '#payload-browser .pb-close{min-width:0;align-self:flex-start;background:rgba(4,20,30,.82);border-color:#2c8aa6;color:#fdf5d9;}',
      '#payload-browser .pb-error{padding:12px 14px;border:1px solid #7a4a1d;border-radius:10px;background:rgba(54,30,12,.75);color:#ffd6a1;font-size:12px;}',
      '#payload-browser .pb-section{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:6px 2px 0;padding:10px 12px;border-radius:8px;',
      'background:rgba(3,12,20,.72);border:1px solid rgba(255,190,92,.28);}',
      '#payload-browser .pb-section-title{font-size:12px;font-weight:700;letter-spacing:.16em;color:#ffbe5c;text-transform:uppercase;}',
      '#payload-browser .pb-section-note{flex:1 1 300px;font-size:11px;line-height:1.4;color:#9fc9d6;}',
      '#payload-browser .pb-row.pb-package{border-left-color:#ffbe5c;border-color:#2b5564;',
      'background:linear-gradient(180deg,rgba(12,34,42,.88) 0%,rgba(6,21,28,.92) 100%);}',
      '#payload-browser .pb-badge{display:inline-block;margin-left:8px;padding:2px 6px;border-radius:4px;vertical-align:2px;',
      'border:1px solid rgba(255,190,92,.55);color:#ffbe5c;font-size:9px;letter-spacing:.12em;}',
      '#payload-browser .pb-output{flex:0 0 auto;width:100%;max-width:1100px;max-height:22vh;overflow:auto;margin:12px auto 0;padding:10px 12px;',
      'box-sizing:border-box;border:1px solid #15506a;border-radius:8px;background:rgba(2,10,16,.92);color:#b8dce8;font-size:11px;',
      'line-height:1.45;white-space:pre-wrap;word-break:break-word;}',
      '@media (max-width:720px){#payload-browser .pb-head{min-height:112px;padding:14px;}#payload-browser .pb-title{font-size:20px;}',
      '#payload-browser .pb-row{flex-wrap:wrap;}#payload-browser .pb-run{width:100%;}}',
    ].join('');
    document.head.appendChild(style);
  }
  if (inkjet.payloadBtn && document.body.contains(inkjet.payloadBtn)) return;
  let btn = document.getElementById('btn-payloads');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'btn-payloads';
    btn.type = 'button';
    btn.textContent = 'Payloads';
    btn.title = 'Browse and run payloads from the host catalog';
    const actions = document.getElementById('actions');
    const anchor = inkjet.shelluiBtn && inkjet.shelluiBtn.parentNode === actions ? inkjet.shelluiBtn : inkjet.henBtn;
    if (actions && anchor && anchor.parentNode === actions) {
      actions.insertBefore(btn, anchor.nextSibling);
    } else if (actions) {
      actions.appendChild(btn);
    } else {
      return;
    }
  }
  inkjet.payloadBtn = btn;
  btn.addEventListener('click', inkjetOpenPayloads);
}

function inkjetEnsurePayloadPanel() {
  if (inkjet.payloadPanel && document.body.contains(inkjet.payloadPanel)) return inkjet.payloadPanel;
  const panel = document.createElement('section');
  panel.id = 'payload-browser';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Payloads');
  const head = document.createElement('div');
  head.className = 'pb-head';
  const brand = document.createElement('div');
  brand.className = 'pb-brand';
  const kicker = document.createElement('div');
  kicker.className = 'pb-kicker';
  kicker.textContent = 'INKJET // KRAKEN PAYLOAD DECK';
  const title = document.createElement('h2');
  title.className = 'pb-title';
  title.textContent = 'PAYLOADS';
  brand.appendChild(kicker);
  brand.appendChild(title);
  const status = document.createElement('div');
  status.className = 'pb-status';
  status.textContent = 'Browse and run payloads from the host catalog.';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'pb-run pb-close';
  close.textContent = 'Close';
  close.addEventListener('click', inkjetClosePayloads);
  head.appendChild(brand);
  head.appendChild(status);
  head.appendChild(close);
  const tabs = document.createElement('div');
  tabs.className = 'pb-tabs';
  tabs.setAttribute('role', 'tablist');
  const payloadsTab = document.createElement('button');
  payloadsTab.type = 'button';
  payloadsTab.className = 'pb-tab';
  payloadsTab.setAttribute('role', 'tab');
  payloadsTab.textContent = 'PAYLOADS';
  payloadsTab.addEventListener('click', function () { inkjetSwitchPayloadTab('payloads'); });
  const packagesTab = document.createElement('button');
  packagesTab.type = 'button';
  packagesTab.className = 'pb-tab pb-tab-package';
  packagesTab.setAttribute('role', 'tab');
  packagesTab.textContent = 'PACKAGES';
  packagesTab.addEventListener('click', function () { inkjetSwitchPayloadTab('packages'); });
  const savedTab = document.createElement('button');
  savedTab.type = 'button';
  savedTab.className = 'pb-tab pb-tab-saved';
  savedTab.setAttribute('role', 'tab');
  savedTab.textContent = 'SAVED';
  savedTab.addEventListener('click', function () { inkjetSwitchPayloadTab('saved'); });
  const iconBtn = document.createElement('button');
  iconBtn.type = 'button';
  iconBtn.className = 'pb-tab pb-tab-icon';
  iconBtn.textContent = 'INSTALL KRAKEN ICON';
  iconBtn.title = 'Install Kraken Auto Loader tile (opens Inkjet with auto Jailbreak + HEN)';
  iconBtn.addEventListener('click', inkjetInstallKrakenIcon);
  tabs.appendChild(payloadsTab);
  tabs.appendChild(packagesTab);
  tabs.appendChild(savedTab);
  tabs.appendChild(iconBtn);
  const list = document.createElement('div');
  list.className = 'pb-list';
  list.id = 'pb-list';
  const output = document.createElement('pre');
  output.className = 'pb-output';
  output.id = 'pb-output';
  output.hidden = true;
  panel.appendChild(head);
  panel.appendChild(tabs);
  panel.appendChild(list);
  panel.appendChild(output);
  (document.getElementById('inkjet') || document.body).appendChild(panel);
  inkjet.payloadPanel = panel;
  inkjet.payloadTabs = tabs;
  inkjet.payloadTabPayloads = payloadsTab;
  inkjet.payloadTabPackages = packagesTab;
  inkjet.payloadTabSaved = savedTab;
  inkjet.payloadIconBtn = iconBtn;
  inkjet.payloadList = list;
  inkjet.payloadStatus = status;
  inkjet.payloadOutput = output;
  inkjet.payloadCloseBtn = close;
  return panel;
}

function inkjetSwitchPayloadTab(tab) {
  inkjet.payloadTab = tab === 'packages' ? 'packages' : tab === 'saved' ? 'saved' : 'payloads';
  if (inkjet.payloadTab === 'saved') {
    inkjetUpdatePayloadTabs();
    if (inkjet.savedFiles === null && !inkjet.savedBusy) {
      inkjetLoadSavedPayloads();
    } else {
      inkjetRenderSavedPayloads();
    }
  } else if (inkjet.payloadData) {
    inkjetRenderPayloads(inkjet.payloadData);
  } else {
    inkjetUpdatePayloadTabs();
  }
  const active = inkjet.payloadTab === 'packages' ? inkjet.payloadTabPackages :
    inkjet.payloadTab === 'saved' ? inkjet.payloadTabSaved : inkjet.payloadTabPayloads;
  if (active) {
    try { active.focus(); } catch (ignore_focus) {}
  }
}

function inkjetSetPayloadStatus(text, kind) {
  if (!inkjet.payloadStatus) return;
  inkjet.payloadStatus.textContent = String(text);
  inkjet.payloadStatus.className = 'pb-status ' + (kind || '');
}

function inkjetSetPayloadBusy(busy) {
  inkjet.payloadBusy = !!busy;
  if (!inkjet.payloadList) return;
  const buttons = inkjet.payloadList.querySelectorAll('.pb-run');
  for (let i = 0; i < buttons.length; i++) {
    buttons[i].disabled = !!busy || !inkjet.jailbroken;
  }
}

function inkjetOpenPayloads() {
  inkjetEnsurePayloadPanel();
  if (!inkjet.payloadPanel) return;
  inkjet.payloadPanel.hidden = false;
  inkjet.payloadOutput.hidden = true;
  inkjet.payloadOutput.textContent = '';
  inkjet.payloadTab = 'payloads';
  inkjet.savedFiles = null;
  inkjet.savedLoaded = false;
  inkjet.savedError = null;
  if (inkjet.payloadBtn) inkjet.payloadBtn.disabled = true;
  inkjetSetPayloadStatus('Loading payloads…', 'busy');
  inkjetLoadPayloadCatalog();
}

function inkjetClosePayloads() {
  if (inkjet.payloadPanel) inkjet.payloadPanel.hidden = true;
  if (inkjet.payloadBtn) {
    inkjet.payloadBtn.disabled = !inkjet.jailbroken;
    try { inkjet.payloadBtn.focus(); } catch (ignore_focus) {}
  }
}

function inkjetLoadPayloadCatalog() {
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/payloads/catalog?t=' + Date.now(), true);
    xhr.timeout = 15000;
    xhr.onload = function () {
      let data = null;
      try { data = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
      const list = inkjet.payloadList;
      if (!list) return;
      if (xhr.status >= 200 && xhr.status < 300 && data && Array.isArray(data.payloads)) {
        inkjet.payloadPs5Ip = data.ps5_ip || '';
        inkjetRenderPayloads(data);
        return;
      }
      inkjetSetPayloadStatus((data && data.error) || ('Could not load payloads (HTTP ' + xhr.status + ').'), 'err');
      list.replaceChildren();
      const error = document.createElement('div');
      error.className = 'pb-error';
      error.textContent = (data && data.error) || 'Could not load the payload catalog.';
      list.appendChild(error);
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'pb-run';
      retry.textContent = 'Retry';
      retry.addEventListener('click', function () {
        inkjetSetPayloadStatus('Loading payloads…', 'busy');
        inkjetLoadPayloadCatalog();
      });
      list.appendChild(retry);
      try { retry.focus(); } catch (ignore_focus) {}
    };
    xhr.onerror = function () {
      inkjetSetPayloadStatus('Could not reach the host payload catalog.', 'err');
    };
    xhr.ontimeout = function () {
      inkjetSetPayloadStatus('Loading the payload catalog timed out.', 'err');
    };
    xhr.send();
  } catch (error) {
    inkjetSetPayloadStatus('Could not load payloads: ' + String((error && error.message) || error), 'err');
  }
}

function inkjetUpdatePayloadTabs() {
  const data = inkjet.payloadData;
  const all = data && Array.isArray(data.payloads) ? data.payloads : [];
  const payloadCount = all.filter(function (p) { return p.type !== 'package'; }).length;
  const packageCount = all.filter(function (p) { return p.type === 'package'; }).length;
  if (inkjet.payloadTabPayloads) {
    inkjet.payloadTabPayloads.textContent = 'PAYLOADS (' + payloadCount + ')';
    inkjet.payloadTabPayloads.className = 'pb-tab' + (inkjet.payloadTab === 'payloads' ? ' active' : '');
    inkjet.payloadTabPayloads.setAttribute('aria-selected', inkjet.payloadTab === 'payloads' ? 'true' : 'false');
  }
  if (inkjet.payloadTabPackages) {
    inkjet.payloadTabPackages.textContent = 'PACKAGES (' + packageCount + ')';
    inkjet.payloadTabPackages.disabled = !packageCount;
    inkjet.payloadTabPackages.className = 'pb-tab pb-tab-package' + (inkjet.payloadTab === 'packages' ? ' active' : '');
    inkjet.payloadTabPackages.setAttribute('aria-selected', inkjet.payloadTab === 'packages' ? 'true' : 'false');
  }
  if (inkjet.payloadTabSaved) {
    const savedCount = Array.isArray(inkjet.savedFiles) ? inkjet.savedFiles.length : null;
    inkjet.payloadTabSaved.textContent = savedCount === null ? 'SAVED' : 'SAVED (' + savedCount + ')';
    inkjet.payloadTabSaved.className = 'pb-tab pb-tab-saved' + (inkjet.payloadTab === 'saved' ? ' active' : '');
    inkjet.payloadTabSaved.setAttribute('aria-selected', inkjet.payloadTab === 'saved' ? 'true' : 'false');
  }
  if (inkjet.payloadTab === 'packages' && !packageCount && inkjet.payloadTabPayloads) {
    inkjet.payloadTab = 'payloads';
    inkjet.payloadTabPayloads.className = 'pb-tab active';
    inkjet.payloadTabPayloads.setAttribute('aria-selected', 'true');
  }
}

function inkjetRenderPayloads(data) {
  const list = inkjet.payloadList;
  if (!list) return;
  inkjet.payloadData = data;
  inkjetUpdatePayloadTabs();
  if (inkjet.payloadTab === 'saved') {
    inkjetRenderSavedPayloads();
    return;
  }
  list.replaceChildren();
  const order = { system: 0, networking: 1, utilities: 2, files: 3, games: 4 };
  const all = Array.isArray(data.payloads) ? data.payloads : [];
  const payloads = all.filter(function (p) { return p.type !== 'package'; }).sort(function (a, b) {
    const ca = order[a.category] === undefined ? 9 : order[a.category];
    const cb = order[b.category] === undefined ? 9 : order[b.category];
    if (ca !== cb) return ca - cb;
    return String(a.name).localeCompare(String(b.name));
  });
  const packages = all.filter(function (p) { return p.type === 'package'; }).sort(function (a, b) {
    return String(a.name).localeCompare(String(b.name));
  });
  const showPackages = inkjet.payloadTab === 'packages';
  if (data.busy) {
    inkjetSetPayloadStatus('Another payload is being sent to the console…', 'busy');
  } else if (!inkjet.jailbroken) {
    inkjetSetPayloadStatus('Jailbreak first to run payloads.', 'err');
  } else if (showPackages) {
    inkjetSetPayloadStatus('Folder-app packages are install-only — extract under /data/homebrew with 0777 (no Run button).', '');
  } else {
    inkjetSetPayloadStatus('Choose a payload, then Run or Save it to the console. Use Packages for folder-app archives.', '');
  }
  function addRow(item, isPackage) {
    const row = document.createElement('div');
    row.className = 'pb-row' + (isPackage ? ' pb-package' : '');
    const info = document.createElement('div');
    info.className = 'pb-info';
    const name = document.createElement('div');
    name.className = 'pb-name';
    name.textContent = item.name;
    if (isPackage) {
      const badge = document.createElement('span');
      badge.className = 'pb-badge';
      badge.textContent = 'FOLDER APP';
      name.appendChild(badge);
    }
    const meta = document.createElement('div');
    meta.className = 'pb-meta';
    const metaParts = [String(item.category || '')];
    if (isPackage) metaParts.push('folder app');
    const fw = Array.isArray(item.firmware) ? item.firmware : [];
    if (fw.length) {
      metaParts.push(fw.map(function (f) {
        return f.version + (f.status === 'works' ? ' ✓' : f.status === 'partial' ? ' ~' : ' ✗');
      }).join(', '));
    } else {
      metaParts.push('untested');
    }
    const bytes = Number(item.size) || 0;
    metaParts.push(bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB');
    if (item.web_port) metaParts.push('port ' + item.web_port);
    if (isPackage && item.filename) metaParts.push(item.filename);
    if (isPackage && item.target) metaParts.push('→ ' + item.target);
    meta.textContent = metaParts.join(' · ');
    const desc = document.createElement('div');
    desc.className = 'pb-desc';
    desc.textContent = item.description;
    info.appendChild(name);
    info.appendChild(meta);
    info.appendChild(desc);
    if (item.notes) {
      const notes = document.createElement('div');
      notes.className = 'pb-notes';
      notes.textContent = item.notes;
      info.appendChild(notes);
    }
    row.appendChild(info);
    if (!isPackage) {
      const actions = document.createElement('div');
      actions.className = 'pb-actions';
      const run = document.createElement('button');
      run.type = 'button';
      run.className = 'pb-run';
      run.textContent = 'Run';
      run.disabled = !!data.busy || !inkjet.jailbroken;
      run.addEventListener('click', function () {
        inkjetRunPayload(item);
      });
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'pb-run pb-save';
      save.textContent = 'Save';
      save.title = 'Save a verified copy to the console (/data/inkjet/payloads)';
      save.disabled = !!data.busy || !inkjet.jailbroken;
      save.addEventListener('click', function () {
        inkjetSavePayload(item);
      });
      actions.appendChild(run);
      actions.appendChild(save);
      row.appendChild(actions);
    }
    list.appendChild(row);
  }
  if (showPackages) {
    const section = document.createElement('div');
    section.className = 'pb-section';
    const sectionTitle = document.createElement('div');
    sectionTitle.className = 'pb-section-title';
    sectionTitle.textContent = 'Folder-app packages';
    const sectionNote = document.createElement('div');
    sectionNote.className = 'pb-section-note';
    sectionNote.textContent = 'Install-only archives — not ELF payloads, so no Run button. Extract under /data/homebrew with 0777 and use ShadowMountPlus / HEN as noted.';
    section.appendChild(sectionTitle);
    section.appendChild(sectionNote);
    list.appendChild(section);
    packages.forEach(function (item) { addRow(item, true); });
  } else {
    payloads.forEach(function (item) { addRow(item, false); });
  }
  const shown = showPackages ? packages.length : payloads.length;
  if (!shown) {
    const empty = document.createElement('div');
    empty.className = 'pb-error';
    empty.textContent = showPackages ? 'No folder-app packages in the catalog.' : 'No ELF payloads in the catalog.';
    list.appendChild(empty);
  } else if (!showPackages) {
    const first = list.querySelector('.pb-run');
    if (first) {
      try { first.focus(); } catch (ignore_focus) {}
    }
  }
}

function inkjetInstallKrakenIcon() {
  if (!inkjet.jailbroken || inkjet.payloadBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  inkjetSetPayloadBusy(true);
  if (inkjet.payloadIconBtn) {
    inkjet.payloadIconBtn.disabled = true;
    inkjet.payloadIconBtn.textContent = 'INSTALLING ICON…';
  }
  inkjetSetPayloadStatus('Installing Kraken Auto Loader icon on the console…', 'busy');
  function restoreLabel(text) {
    if (inkjet.payloadIconBtn) {
      inkjet.payloadIconBtn.disabled = false;
      inkjet.payloadIconBtn.textContent = text || 'INSTALL KRAKEN ICON';
    }
  }
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/icon/install', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 60000;
    xhr.onload = function () {
      let res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
      inkjetSetPayloadBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        restoreLabel('KRAKEN ICON INSTALLED ✓');
        inkjetSetPayloadStatus('Kraken Auto Loader icon installed (Games section). It opens Inkjet with ?auto=1 — keep the Kraken host/DNS running when launching it.', 'ok');
      } else {
        restoreLabel('INSTALL KRAKEN ICON');
        inkjetSetPayloadStatus((res && res.error) || ('Icon install failed (HTTP ' + xhr.status + ').'), 'err');
      }
    };
    xhr.onerror = function () {
      inkjetSetPayloadBusy(false);
      restoreLabel('INSTALL KRAKEN ICON');
      inkjetSetPayloadStatus('Could not reach the host to install the Kraken icon.', 'err');
    };
    xhr.ontimeout = function () {
      inkjetSetPayloadBusy(false);
      restoreLabel('INSTALL KRAKEN ICON');
      inkjetSetPayloadStatus('Installing the Kraken icon timed out waiting for the host.', 'err');
    };
    xhr.send('{}');
  } catch (error) {
    inkjetSetPayloadBusy(false);
    restoreLabel('INSTALL KRAKEN ICON');
    inkjetSetPayloadStatus('Could not install the Kraken icon: ' + String((error && error.message) || error), 'err');
  }
}

function inkjetSavePayload(item) {
  if (!inkjet.jailbroken || inkjet.payloadBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  inkjetSetPayloadBusy(true);
  inkjet.payloadOutput.hidden = true;
  inkjet.payloadOutput.textContent = '';
  inkjetSetPayloadStatus('Saving ' + item.name + ' to the console (/data/inkjet/payloads)…', 'busy');
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/payloads/save', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 180000;
    xhr.onload = function () {
      let res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
      inkjetSetPayloadBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        inkjetSetPayloadStatus('Saved ' + item.name + ' to ' + (res.path || res.name) + '. Use the SAVED tab to run or delete it.', 'ok');
        inkjetLoadSavedPayloads(true);
      } else {
        inkjetSetPayloadStatus((res && res.error) || ('Save failed (HTTP ' + xhr.status + ').'), 'err');
      }
    };
    xhr.onerror = function () {
      inkjetSetPayloadBusy(false);
      inkjetSetPayloadStatus('Could not reach the host to save ' + item.name + '.', 'err');
    };
    xhr.ontimeout = function () {
      inkjetSetPayloadBusy(false);
      inkjetSetPayloadStatus('Saving ' + item.name + ' timed out waiting for the host.', 'err');
    };
    xhr.send(JSON.stringify({ id: item.id }));
  } catch (error) {
    inkjetSetPayloadBusy(false);
    inkjetSetPayloadStatus('Could not save ' + item.name + ': ' + String((error && error.message) || error), 'err');
  }
}

function inkjetLoadSavedPayloads(background) {
  if (inkjet.savedBusy) return;
  inkjet.savedBusy = true;
  if (!background) {
    inkjet.savedFiles = null;
    inkjet.savedError = null;
    inkjetUpdatePayloadTabs();
    if (inkjet.payloadTab === 'saved') inkjetRenderSavedPayloads();
    if (inkjet.payloadTab === 'saved') inkjetSetPayloadStatus('Loading saved payloads from the console…', 'busy');
  }
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/payloads/saved?t=' + Date.now(), true);
    xhr.timeout = 20000;
    xhr.onload = function () {
      inkjet.savedBusy = false;
      let res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok && Array.isArray(res.files)) {
        inkjet.savedFiles = res.files;
        inkjet.savedLoaded = true;
        inkjet.savedError = null;
        inkjetUpdatePayloadTabs();
        if (inkjet.payloadTab === 'saved') inkjetRenderSavedPayloads();
      } else {
        const msg = (res && res.error) || ('Could not load saved payloads (HTTP ' + xhr.status + ').');
        if (!background) {
          inkjet.savedError = msg;
          inkjet.savedFiles = [];
          inkjetUpdatePayloadTabs();
          if (inkjet.payloadTab === 'saved') {
            inkjetRenderSavedPayloads();
            inkjetSetPayloadStatus(msg, 'err');
          }
        }
      }
    };
    xhr.onerror = function () {
      inkjet.savedBusy = false;
      if (!background) {
        inkjet.savedError = 'Could not reach the host to list saved payloads.';
        inkjet.savedFiles = [];
        inkjetUpdatePayloadTabs();
        if (inkjet.payloadTab === 'saved') {
          inkjetRenderSavedPayloads();
          inkjetSetPayloadStatus(inkjet.savedError, 'err');
        }
      }
    };
    xhr.ontimeout = function () {
      inkjet.savedBusy = false;
      if (!background) {
        inkjet.savedError = 'Listing saved payloads timed out.';
        inkjet.savedFiles = [];
        inkjetUpdatePayloadTabs();
        if (inkjet.payloadTab === 'saved') {
          inkjetRenderSavedPayloads();
          inkjetSetPayloadStatus(inkjet.savedError, 'err');
        }
      }
    };
    xhr.send();
  } catch (error) {
    inkjet.savedBusy = false;
    if (!background) {
      inkjet.savedError = 'Could not list saved payloads: ' + String((error && error.message) || error);
      inkjet.savedFiles = [];
      inkjetUpdatePayloadTabs();
      if (inkjet.payloadTab === 'saved') {
        inkjetRenderSavedPayloads();
        inkjetSetPayloadStatus(inkjet.savedError, 'err');
      }
    }
  }
}

function inkjetRenderSavedPayloads() {
  const list = inkjet.payloadList;
  if (!list) return;
  inkjetUpdatePayloadTabs();
  list.replaceChildren();
  if (inkjet.savedBusy && inkjet.savedFiles === null) {
    inkjetSetPayloadStatus('Loading saved payloads from the console…', 'busy');
    const loading = document.createElement('div');
    loading.className = 'pb-meta';
    loading.textContent = 'Loading saved payloads…';
    list.appendChild(loading);
    return;
  }
  if (inkjet.savedError) {
    inkjetSetPayloadStatus(inkjet.savedError, 'err');
    const error = document.createElement('div');
    error.className = 'pb-error';
    error.textContent = inkjet.savedError;
    list.appendChild(error);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'pb-run';
    retry.textContent = 'Retry';
    retry.addEventListener('click', function () {
      inkjetLoadSavedPayloads();
    });
    list.appendChild(retry);
    try { retry.focus(); } catch (ignore_focus) {}
    return;
  }
  if (!inkjet.jailbroken) {
    inkjetSetPayloadStatus('Jailbreak first to use saved payloads.', 'err');
  } else {
    inkjetSetPayloadStatus('Saved copies live on the console in /data/inkjet/payloads. Run or Delete them below.', '');
  }
  const section = document.createElement('div');
  section.className = 'pb-section';
  const sectionTitle = document.createElement('div');
  sectionTitle.className = 'pb-section-title';
  sectionTitle.textContent = 'Saved payloads';
  const sectionNote = document.createElement('div');
  sectionNote.className = 'pb-section-note';
  sectionNote.textContent = 'Verified copies stored on the console. Run launches the saved file on the console; Delete removes it from /data/inkjet/payloads.';
  section.appendChild(sectionTitle);
  section.appendChild(sectionNote);
  list.appendChild(section);
  const files = Array.isArray(inkjet.savedFiles) ? inkjet.savedFiles : [];
  files.forEach(function (file) {
    const row = document.createElement('div');
    row.className = 'pb-row pb-saved';
    const info = document.createElement('div');
    info.className = 'pb-info';
    const name = document.createElement('div');
    name.className = 'pb-name';
    name.textContent = file.name;
    const badge = document.createElement('span');
    badge.className = 'pb-badge pb-badge-saved';
    badge.textContent = 'SAVED';
    name.appendChild(badge);
    const meta = document.createElement('div');
    meta.className = 'pb-meta';
    const bytes = Number(file.size) || 0;
    const metaParts = [String(file.id || 'saved'), 'v' + String(file.version || 'local')];
    metaParts.push(bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB');
    if (file.sha256) metaParts.push(String(file.sha256).slice(0, 12) + '…');
    meta.textContent = metaParts.join(' · ');
    const desc = document.createElement('div');
    desc.className = 'pb-desc';
    desc.textContent = 'file:/data/inkjet/payloads/' + file.name;
    info.appendChild(name);
    info.appendChild(meta);
    info.appendChild(desc);
    const actions = document.createElement('div');
    actions.className = 'pb-actions';
    const run = document.createElement('button');
    run.type = 'button';
    run.className = 'pb-run';
    run.textContent = 'Run';
    run.disabled = inkjet.payloadBusy || !inkjet.jailbroken;
    run.addEventListener('click', function () { inkjetRunSavedPayload(file); });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'pb-run pb-delete';
    del.textContent = 'Delete';
    del.disabled = inkjet.payloadBusy || !inkjet.jailbroken;
    del.addEventListener('click', function () { inkjetDeleteSavedPayload(file); });
    actions.appendChild(run);
    actions.appendChild(del);
    row.appendChild(info);
    row.appendChild(actions);
    list.appendChild(row);
  });
  if (!files.length) {
    const empty = document.createElement('div');
    empty.className = 'pb-error';
    empty.textContent = 'No saved payloads yet. Open the PAYLOADS tab and press Save next to a payload.';
    list.appendChild(empty);
  } else {
    const first = list.querySelector('.pb-run');
    if (first) {
      try { first.focus(); } catch (ignore_focus) {}
    }
  }
}

function inkjetRunSavedPayload(file) {
  if (!inkjet.jailbroken || inkjet.payloadBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  inkjetSetPayloadBusy(true);
  inkjet.payloadOutput.hidden = true;
  inkjet.payloadOutput.textContent = '';
  inkjetSetPayloadStatus('Running saved ' + file.name + ' on the console…', 'busy');
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/payloads/saved/run', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 90000;
    xhr.onload = function () {
      let res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
      inkjetSetPayloadBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        const stateText = res.state === 'finished' ? 'ran and exited' :
          res.state === 'silent' ? 'was sent (no output yet)' : 'is running on the console';
        let message = 'Saved ' + file.name + ' ' + stateText + ' (' + res.elapsed + 's).';
        if (res.web_port) {
          const host = inkjet.payloadPs5Ip || '<PS5-IP>';
          message += ' Dashboard: http://127.0.0.1:' + res.web_port + ' on the PS5, or http://' + host + ':' + res.web_port + ' from another device.';
        }
        inkjetSetPayloadStatus(message, res.state === 'finished' ? 'ok' : 'busy');
        if (res.output) {
          inkjet.payloadOutput.textContent = String(res.output).slice(-8000);
          inkjet.payloadOutput.hidden = false;
        }
        if (res.id === 'aniketoshen') setTimeout(inkjetRefreshState, 1500);
      } else {
        const message = (res && res.error) || ('Saved payload run failed (HTTP ' + xhr.status + ').');
        inkjetSetPayloadStatus(message, 'err');
        if (res && res.output) {
          inkjet.payloadOutput.textContent = String(res.output).slice(-8000);
          inkjet.payloadOutput.hidden = false;
        }
      }
    };
    xhr.onerror = function () {
      inkjetSetPayloadBusy(false);
      inkjetSetPayloadStatus('Could not reach the host to run saved ' + file.name + '.', 'err');
    };
    xhr.ontimeout = function () {
      inkjetSetPayloadBusy(false);
      inkjetSetPayloadStatus('Running saved ' + file.name + ' timed out waiting for the host.', 'err');
    };
    xhr.send(JSON.stringify({ name: file.name }));
  } catch (error) {
    inkjetSetPayloadBusy(false);
    inkjetSetPayloadStatus('Could not run saved ' + file.name + ': ' + String((error && error.message) || error), 'err');
  }
}

function inkjetDeleteSavedPayload(file) {
  if (!inkjet.jailbroken || inkjet.payloadBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  inkjetSetPayloadBusy(true);
  inkjetSetPayloadStatus('Deleting ' + file.name + ' from console storage…', 'busy');
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/payloads/saved/delete', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 30000;
    xhr.onload = function () {
      let res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
      inkjetSetPayloadBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        inkjetSetPayloadStatus(res.deleted ? 'Deleted ' + file.name + ' from console storage.' : file.name + ' was already absent from console storage.', 'ok');
        inkjetLoadSavedPayloads();
      } else {
        inkjetSetPayloadStatus((res && res.error) || ('Delete failed (HTTP ' + xhr.status + ').'), 'err');
      }
    };
    xhr.onerror = function () {
      inkjetSetPayloadBusy(false);
      inkjetSetPayloadStatus('Could not reach the host to delete ' + file.name + '.', 'err');
    };
    xhr.ontimeout = function () {
      inkjetSetPayloadBusy(false);
      inkjetSetPayloadStatus('Deleting ' + file.name + ' timed out waiting for the host.', 'err');
    };
    xhr.send(JSON.stringify({ name: file.name }));
  } catch (error) {
    inkjetSetPayloadBusy(false);
    inkjetSetPayloadStatus('Could not delete ' + file.name + ': ' + String((error && error.message) || error), 'err');
  }
}

function inkjetRunPayload(item) {
  if (!inkjet.jailbroken || inkjet.payloadBusy || inkjet.henBusy || inkjet.shelluiBusy) return;
  inkjetSetPayloadBusy(true);
  inkjet.payloadOutput.hidden = true;
  inkjet.payloadOutput.textContent = '';
  inkjetSetPayloadStatus('Sending ' + item.name + ' to the console…', 'busy');
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/payloads/run', true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.timeout = 75000;
    xhr.onload = function () {
      let res = null;
      try { res = JSON.parse(xhr.responseText || '{}'); } catch (ignore_json) {}
      inkjetSetPayloadBusy(false);
      if (xhr.status >= 200 && xhr.status < 300 && res && res.ok) {
        const stateText = res.state === 'finished' ? 'ran and exited' :
          res.state === 'silent' ? 'was sent (no output yet)' : 'is running on the console';
        let message = item.name + ' ' + stateText + ' (' + res.elapsed + 's).';
        if (res.web_port) {
          const host = inkjet.payloadPs5Ip || '<PS5-IP>';
          message += ' Dashboard: http://127.0.0.1:' + res.web_port + ' on the PS5, or http://' + host + ':' + res.web_port + ' from another device.';
        }
        inkjetSetPayloadStatus(message, res.state === 'finished' ? 'ok' : 'busy');
        if (res.output) {
          inkjet.payloadOutput.textContent = String(res.output).slice(-8000);
          inkjet.payloadOutput.hidden = false;
        }
        if (res.id === 'aniketoshen') setTimeout(inkjetRefreshState, 1500);
      } else {
        const message = (res && res.error) || ('Payload request failed (HTTP ' + xhr.status + ').');
        inkjetSetPayloadStatus(message, 'err');
        if (res && res.output) {
          inkjet.payloadOutput.textContent = String(res.output).slice(-8000);
          inkjet.payloadOutput.hidden = false;
        }
      }
    };
    xhr.onerror = function () {
      inkjetSetPayloadBusy(false);
      inkjetSetPayloadStatus('Could not reach the host to run ' + item.name + '.', 'err');
    };
    xhr.ontimeout = function () {
      inkjetSetPayloadBusy(false);
      inkjetSetPayloadStatus(item.name + ' timed out waiting for the host. It may still have started on the PS5.', 'err');
    };
    xhr.send(JSON.stringify({ id: item.id }));
  } catch (error) {
    inkjetSetPayloadBusy(false);
    inkjetSetPayloadStatus('Could not run ' + item.name + ': ' + String((error && error.message) || error), 'err');
  }
}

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
  if (inkjet.running) return;
  if (state.jailbroken || henLive) {
    inkjet.jailbroken = true;
    if (!document.getElementById('kraken-banner')) inkjetShowBanner();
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
      inkjet.payloadBtn.disabled = inkjet.henBusy || inkjet.shelluiBusy || !!(inkjet.payloadPanel && !inkjet.payloadPanel.hidden);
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
}

function inkjetSetHenReady(message) {
  inkjet.henBusy = false;
  if (inkjet.henBtn) {
    inkjet.henBtn.disabled = false;
    inkjet.henBtn.textContent = 'Reload HEN';
  }
  if (inkjet.payloadBtn) inkjet.payloadBtn.disabled = inkjet.shelluiBusy || !inkjet.jailbroken;
  inkjetSetProgress(false);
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
        if (Date.now() - started > 180000) {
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
  try {
    const result = await main();
    inkjet.running = false;
    if (result && result.ok && globalThis.PS5_PROBE_SUCCESS === true) {
      inkjet.jailbroken = true;
      inkjetShowBanner();
      if (inkjet.payloadBtn) {
        inkjet.payloadBtn.hidden = false;
        inkjet.payloadBtn.disabled = false;
      }
      inkjetSetStatus(`Jailbreak complete — ready to load HEN (pid ${result.verdict}).`, 'ok');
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
    inkjetSetStatus(`Jailbreak error: ${String((error && error.message) || error).slice(0, 160)}`, 'err');
  }
}

function inkjetInit() {
  window.addEventListener('pagehide', function () { inkjetReport('GUIDE_CLOSED', 'pagehide'); });
  window.addEventListener('beforeunload', function () { inkjetReport('GUIDE_CLOSED', 'beforeunload'); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') inkjetReport('GUIDE_AWAY', 'hidden');
  });
  inkjet.status = document.getElementById('status');
  inkjet.jailbreakBtn = document.getElementById('btn-jailbreak');
  inkjet.henBtn = document.getElementById('btn-hen');
  inkjet.payloads = document.getElementById('payloads');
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
