const DEFAULT_SETTINGS = {
  theme: 'auto',
  bypassDuration: 5
};

const PRESET_DURATIONS = ['5', '10', '20', '-1'];

const domainInput = document.getElementById('domain-input');
const addBtn = document.getElementById('add-btn');
const customList = document.getElementById('custom-list');
const customDurationRow = document.getElementById('custom-duration-row');
const customDurationInput = document.getElementById('custom-duration-input');
const exportJsonBtn = document.getElementById('export-json-btn');
const exportTxtBtn = document.getElementById('export-txt-btn');
const importBtn = document.getElementById('import-btn');
const importFileInput = document.getElementById('import-file-input');
const ioStatus = document.getElementById('io-status');
const addStatus = document.getElementById('add-status');
const bypassList = document.getElementById('bypass-list');

const t = (key, fallback) => browser.i18n.getMessage(key) || fallback;

let settings = { ...DEFAULT_SETTINGS };

function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
}

function setActiveSegment(containerId, value) {
  document.querySelectorAll(`#${containerId} button`).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === String(value));
  });
}

function saveSettings() {
  browser.storage.local.set({ settings });
}

function localizePage() {
  document.querySelectorAll('[data-i18n]').forEach((elem) => {
    const key = elem.dataset.i18n;
    const message = browser.i18n.getMessage(key);
    if (message) {
      elem.textContent = message;
    }
  });
  
  if (customDurationInput) {
    customDurationInput.placeholder = browser.i18n.getMessage('optCustomPlaceholder');
  }
}

async function loadSettings() {
  const result = await browser.storage.local.get({ settings: DEFAULT_SETTINGS });
  settings = { ...DEFAULT_SETTINGS, ...result.settings };

  applyTheme(settings.theme);
  setActiveSegment('theme-segmented', settings.theme);

  if (PRESET_DURATIONS.includes(String(settings.bypassDuration))) {
    setActiveSegment('bypass-segmented', settings.bypassDuration);
    customDurationRow.classList.remove('visible');
  } else {
    setActiveSegment('bypass-segmented', 'custom');
    customDurationInput.value = settings.bypassDuration;
    customDurationRow.classList.add('visible');
  }
}

document.querySelectorAll('#theme-segmented button').forEach((btn) => {
  btn.addEventListener('click', () => {
    settings.theme = btn.dataset.value;
    applyTheme(settings.theme);
    setActiveSegment('theme-segmented', settings.theme);
    saveSettings();
  });
});

document.querySelectorAll('#bypass-segmented button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const value = btn.dataset.value;
    setActiveSegment('bypass-segmented', value);

    if (value === 'custom') {
      customDurationRow.classList.add('visible');
      customDurationInput.focus();

      const current = parseInt(customDurationInput.value, 10);
      if (current > 0) {
        settings.bypassDuration = current;
        saveSettings();
      }
    } else {
      customDurationRow.classList.remove('visible');
      settings.bypassDuration = parseInt(value, 10);
      saveSettings();
    }
  });
});

customDurationInput.addEventListener('input', () => {
  const value = parseInt(customDurationInput.value, 10);
  if (value > 0) {
    settings.bypassDuration = value;
    saveSettings();
  }
});

async function loadCustomDomains() {
  const result = await browser.storage.local.get({ customWhitelist: [] });
  const stored = result.customWhitelist || [];

  // Clean up entries saved by older versions (URLs, "www.", duplicates).
  const cleaned = Array.from(new Set(stored.map(normalizeDomain).filter(Boolean)));
  if (cleaned.length !== stored.length || cleaned.some((d, i) => d !== stored[i])) {
    await browser.storage.local.set({ customWhitelist: cleaned });
  }

  customList.replaceChildren();

  if (cleaned.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-hint';
    empty.style.background = 'transparent';
    empty.style.border = 'none';
    empty.style.justifyContent = 'center';
    empty.textContent = browser.i18n.getMessage('optNoDomains');
    customList.appendChild(empty);
    return;
  }

  cleaned.forEach((domain) => {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = domain;
    label.dir = 'ltr';
    li.appendChild(label);

    const delBtn = document.createElement('button');
    delBtn.textContent = browser.i18n.getMessage('optDelete');
    delBtn.className = 'delete-btn';
    delBtn.addEventListener('click', () => {
      removeDomain(domain);
    });
    li.appendChild(delBtn);

    customList.appendChild(li);
  });
}

function removeDomain(domain) {
  browser.storage.local.get({ customWhitelist: [] }).then((result) => {
    let list = result.customWhitelist.filter((d) => d !== domain);
    browser.storage.local.set({ customWhitelist: list }).then(loadCustomDomains);
  });
}

addBtn.addEventListener('click', async () => {
  const raw = domainInput.value.trim();
  if (!raw) return;

  const domain = normalizeDomain(raw);
  if (!domain) {
    showStatus(addStatus, t('optInvalidDomain', 'Not a valid domain'), true);
    return;
  }

  if (isBroadTrustDomain(domain)) {
    const question = t(
      'optBroadDomainConfirm',
      'Whitelisting "{domain}" also trusts EVERY subdomain under it (possibly thousands of unrelated sites). Add anyway?'
    ).replace('{domain}', domain);
    if (!window.confirm(question)) return;
  }

  const result = await browser.storage.local.get({ customWhitelist: [] });
  const list = result.customWhitelist || [];
  if (!list.includes(domain)) {
    list.push(domain);
    await browser.storage.local.set({ customWhitelist: list });
  }
  domainInput.value = '';
  loadCustomDomains();
});

domainInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    addBtn.click();
  }
});

// ---------- Temporarily allowed sites ----------

function formatUnit(value, unit) {
  try {
    return new Intl.NumberFormat(browser.i18n.getUILanguage(), {
      style: 'unit', unit, unitDisplay: 'short'
    }).format(value);
  } catch (e) {
    return value + ' ' + (unit === 'hour' ? 'h' : 'min');
  }
}

// expiresAt: timestamp in ms, or null for "until the browser closes"
function formatTimeLeft(expiresAt) {
  if (expiresAt === null) return t('optInfinite', 'Until browser closes');
  const minutes = Math.max(1, Math.ceil((expiresAt - Date.now()) / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [];
  if (hours) parts.push(formatUnit(hours, 'hour'));
  if (rest || !hours) parts.push(formatUnit(rest, 'minute'));
  return t('optTimeLeft', '{time} left').replace('{time}', parts.join(' '));
}

async function loadActiveBypasses() {
  let items = [];
  try {
    items = (await browser.runtime.sendMessage({ action: 'listBypasses' })) || [];
  } catch (error) {
    console.error(error);
  }

  bypassList.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-hint';
    empty.style.border = 'none';
    empty.textContent = t('optNoBypasses', 'No sites are temporarily allowed right now.');
    bypassList.appendChild(empty);
    return;
  }

  items.forEach((item) => {
    const li = document.createElement('li');

    const main = document.createElement('div');
    main.className = 'item-main';
    const name = document.createElement('span');
    name.textContent = item.domain;
    name.dir = 'ltr';
    const meta = document.createElement('span');
    meta.className = 'item-meta';
    meta.textContent = formatTimeLeft(item.expiresAt);
    main.appendChild(name);
    main.appendChild(meta);
    li.appendChild(main);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'delete-btn revoke-btn';
    btn.textContent = t('optRevoke', 'Revoke');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await browser.runtime.sendMessage({ action: 'revokeBypass', domain: item.domain });
      } catch (error) {
        console.error(error);
      }
      loadActiveBypasses();
    });
    li.appendChild(btn);

    bypassList.appendChild(li);
  });
}

const statusTimers = new Map();

function showStatus(el, message, isError) {
  el.textContent = message;
  el.className = 'io-status ' + (isError ? 'error' : 'success');
  clearTimeout(statusTimers.get(el));
  statusTimers.set(el, setTimeout(() => {
    el.textContent = '';
    el.className = 'io-status';
  }, 4000));
}

function showIoStatus(message, isError) {
  showStatus(ioStatus, message, isError);
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

exportJsonBtn.addEventListener('click', () => {
  browser.storage.local.get({ customWhitelist: [] }).then((result) => {
    const json = JSON.stringify({ customWhitelist: result.customWhitelist }, null, 2);
    downloadFile('anti-phishing-door-whitelist.json', json, 'application/json');
  });
});

exportTxtBtn.addEventListener('click', () => {
  browser.storage.local.get({ customWhitelist: [] }).then((result) => {
    const txt = result.customWhitelist.join('\n');
    downloadFile('anti-phishing-door-whitelist.txt', txt, 'text/plain');
  });
});

function parseImportedContent(filename, text) {
  const isJson = filename.toLowerCase().endsWith('.json');
  if (isJson) {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.customWhitelist)) return parsed.customWhitelist;
    throw new Error('invalid json structure');
  }
  return text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
}

importBtn.addEventListener('click', () => {
  importFileInput.click();
});

importFileInput.addEventListener('change', () => {
  const file = importFileInput.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const rawEntries = parseImportedContent(file.name, reader.result)
        .map((d) => String(d).trim())
        .filter((d) => d.length > 0 && !d.startsWith('#'));
      const imported = rawEntries.map(normalizeDomain).filter(Boolean);
      const skipped = rawEntries.length - imported.length;

      browser.storage.local.get({ customWhitelist: [] }).then((result) => {
        const merged = Array.from(new Set([...result.customWhitelist, ...imported]));
        browser.storage.local.set({ customWhitelist: merged }).then(() => {
          loadCustomDomains();
          let msg = (browser.i18n.getMessage('optImportSuccess') || 'Domains imported successfully') + ' (' + imported.length + ')';
          if (skipped > 0) msg += ' – ' + skipped + ' ' + t('optImportSkipped', 'skipped (invalid)');
          showIoStatus(msg, false);
        });
      });
    } catch (error) {
      console.error(error);
      showIoStatus(browser.i18n.getMessage('optImportError') || 'Could not read file', true);
    } finally {
      importFileInput.value = '';
    }
  };
  reader.onerror = () => {
    showIoStatus(browser.i18n.getMessage('optImportError') || 'Could not read file', true);
    importFileInput.value = '';
  };
  reader.readAsText(file);
});

document.addEventListener('DOMContentLoaded', () => {
  localizePage();
  loadSettings();
  loadCustomDomains();
  loadActiveBypasses();
  // Keep the remaining times fresh and drop expired entries while the page is open.
  setInterval(() => { if (!document.hidden) loadActiveBypasses(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadActiveBypasses(); });
  const manifest = browser.runtime.getManifest();
  const versionEl = document.getElementById('ext-version');
  if (versionEl) versionEl.textContent = 'v' + manifest.version;
});