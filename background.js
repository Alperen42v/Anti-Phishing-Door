// Depends on domain-utils.js (normalizeDomain, isBroadTrustDomain), idn.js (analyzeIdn, skeletonOf, toUnicodeHostname)
// and risk.js (scoreHost, scoreUserinfo, classifyIpHost, isShortener, buildBrandIndex), all loaded before this file via manifest.json.

let fileWhitelist = [];
let customWhitelist = [];
let whitelistSet = new Set();
// Whitelist skeletons grouped by string length, for the similarity check.
let whitelistByLength = new Map();
// Brand names derived from the whitelist, used by risk.js
let brandIndex = null;
// domain -> expiry timestamp (Infinity = until the browser is closed)
let bypassedDomains = new Map();

const DEFAULT_SETTINGS = { theme: 'auto', bypassDuration: 5 };
let settings = { ...DEFAULT_SETTINGS };

const BYPASS_STORAGE_KEY = 'bypassedDomains';
const INFINITE_MARKER = -1; // Infinity cannot be stored as JSON

// ---------- Whitelist ----------

// Letter-count signature used as a cheap pre-filter for the similarity check:
// one edit changes the signature's L1 distance by at most 2, so
// L1(sigA, sigB) > 2 * maxEdits  =>  editDistance(A, B) > maxEdits.
const SIG_SIZE = 39;
let whitelistSigs = new Uint8Array(0);

function sigBin(code) {
  if (code >= 97 && code <= 122) return code - 97;      // a-z
  if (code >= 48 && code <= 57) return 26 + code - 48;  // 0-9
  if (code === 45) return 36;                            // -
  if (code === 46) return 37;                            // .
  return 38;                                             // anything else
}

function fillSignature(str, buf, offset) {
  for (let i = 0; i < str.length; i++) {
    const bin = offset + sigBin(str.charCodeAt(i));
    if (buf[bin] < 255) buf[bin]++;
  }
}

function updateWhitelistSet() {
  const domains = new Set();
  for (const raw of fileWhitelist) domains.add(raw);
  for (const raw of customWhitelist) {
    const d = normalizeDomain(raw);
    if (d) domains.add(d);
  }
  whitelistSet = domains;

  whitelistSigs = new Uint8Array(domains.size * SIG_SIZE);
  whitelistByLength = new Map();
  const skeletons = [];
  let index = 0;
  for (const domain of domains) {
    const skel = skeletonOf(toUnicodeHostname(domain));
    skeletons.push(skel);
    const sigOffset = index * SIG_SIZE;
    fillSignature(skel, whitelistSigs, sigOffset);
    index++;

    let bucket = whitelistByLength.get(skel.length);
    if (!bucket) {
      bucket = [];
      whitelistByLength.set(skel.length, bucket);
    }
    bucket.push({ skel, domain, sigOffset });
  }

  brandIndex = buildBrandIndex(skeletons);
}

async function loadFileWhitelist() {
  try {
    const response = await fetch(browser.runtime.getURL('whitelist.txt'));
    const text = await response.text();
    fileWhitelist = text.split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.startsWith('#'))
      .map(normalizeDomain)
      .filter(Boolean);
  } catch (error) {
    console.error(error);
  }
}

async function loadCustomWhitelist() {
  const result = await browser.storage.local.get({ customWhitelist: [] });
  customWhitelist = result.customWhitelist || [];
}

async function loadSettings() {
  const result = await browser.storage.local.get({ settings: DEFAULT_SETTINGS });
  settings = { ...DEFAULT_SETTINGS, ...result.settings };
}

// ---------- Bypass (survives event-page suspension via storage.session) ----------

function getBypassDurationMs() {
  const minutes = Number(settings.bypassDuration);
  if (minutes === -1) return Infinity;
  if (!minutes || minutes <= 0) return DEFAULT_SETTINGS.bypassDuration * 60 * 1000;
  return minutes * 60 * 1000;
}

async function loadBypasses() {
  if (!browser.storage.session) return;
  try {
    const result = await browser.storage.session.get({ [BYPASS_STORAGE_KEY]: {} });
    const stored = result[BYPASS_STORAGE_KEY] || {};
    const now = Date.now();
    for (const [domain, expiry] of Object.entries(stored)) {
      if (expiry === INFINITE_MARKER) {
        bypassedDomains.set(domain, Infinity);
      } else if (typeof expiry === 'number' && expiry > now) {
        bypassedDomains.set(domain, expiry);
      }
    }
  } catch (error) {
    console.error(error);
  }
}

function persistBypasses() {
  if (!browser.storage.session) return Promise.resolve();
  const obj = {};
  for (const [domain, expiry] of bypassedDomains) {
    obj[domain] = expiry === Infinity ? INFINITE_MARKER : expiry;
  }
  return browser.storage.session.set({ [BYPASS_STORAGE_KEY]: obj }).catch(console.error);
}

let lastBypassCleanup = 0;
const BYPASS_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

function cleanupExpiredBypasses() {
  const now = Date.now();
  if (now - lastBypassCleanup < BYPASS_CLEANUP_INTERVAL_MS) return;
  lastBypassCleanup = now;
  let changed = false;
  for (const [domain, expiry] of bypassedDomains) {
    if (expiry !== Infinity && now >= expiry) {
      bypassedDomains.delete(domain);
      changed = true;
    }
  }
  if (changed) persistBypasses();
}

// ---------- Startup ----------

const listsLoadedPromise = Promise.all([
  loadFileWhitelist(),
  loadCustomWhitelist(),
  loadSettings(),
  loadBypasses()
]).then(updateWhitelistSet);

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.customWhitelist) {
    customWhitelist = changes.customWhitelist.newValue || [];
    updateWhitelistSet();
  }
  if (changes.settings) {
    settings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
  }
});

// ---------- Risk analysis ----------

// Edit distance where swapping two adjacent letters ("googel") counts as ONE edit.
// Returns maxDistance + 1 as soon as the result is known to exceed maxDistance.
function editDistance(a, b, maxDistance) {
  if (Math.abs(a.length - b.length) > maxDistance) return maxDistance + 1;

  let prev2 = null;
  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  let prevMin = 0;

  for (let i = 1; i <= a.length; i++) {
    const curr = new Array(b.length + 1);
    curr[0] = i;
    let rowMin = i;

    for (let j = 1; j <= b.length; j++) {
      let v;
      if (a.charAt(i - 1) === b.charAt(j - 1)) {
        v = prev[j - 1];
      } else {
        v = Math.min(prev[j - 1] + 1, curr[j - 1] + 1, prev[j] + 1);
      }
      if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      curr[j] = v;
      if (v < rowMin) rowMin = v;
    }

    // Transposition looks back two rows, so both of the last rows must be over the limit.
    if (rowMin > maxDistance && prevMin > maxDistance) return maxDistance + 1;
    prev2 = prev;
    prev = curr;
    prevMin = rowMin;
  }

  return prev[b.length];
}

// Length of the actual name ("paypal" in paypal.com or paypal.com.tr). The shared TLD part
// carries no information, so it must not inflate how many edits are tolerated.
function nameLength(candidate) {
  const labels = candidate.split('.');
  let tldLabels = 1;
  if (labels.length >= 3 && isPublicSuffixLike(labels.slice(-2))) tldLabels = 2;
  const index = labels.length - 1 - tldLabels;
  return index >= 0 ? labels[index].length : candidate.length;
}

// Short names tolerate fewer edits, otherwise unrelated short domains look "similar".
function similarityThreshold(candidate) {
  const length = nameLength(candidate);
  if (length <= 4) return 0;
  if (length <= 8) return 1;
  return 2;
}

// The last 2 and 3 labels are compared, so "login.paypa1.com" is caught via "paypa1.com".
function similarityCandidates(skeletonHost) {
  const labels = skeletonHost.split('.');
  const candidates = new Set();
  if (labels.length === 1) candidates.add(skeletonHost);
  for (let n = 2; n <= Math.min(3, labels.length); n++) {
    const tail = labels.slice(-n);
    if (n === 2 && isPublicSuffixLike(tail)) continue; // "com.tr" alone is not a name
    candidates.add(tail.join('.'));
  }
  return [...candidates];
}

function findClosestWhitelistMatch(skeletonHost) {
  let best = { domain: null, distance: Infinity };
  const candidateSig = new Uint8Array(SIG_SIZE);

  for (const candidate of similarityCandidates(skeletonHost)) {
    const threshold = similarityThreshold(candidate);
    const maxL1 = 2 * threshold;
    candidateSig.fill(0);
    fillSignature(candidate, candidateSig, 0);

    for (let len = candidate.length - threshold; len <= candidate.length + threshold; len++) {
      const bucket = whitelistByLength.get(len);
      if (!bucket) continue;
      for (const entry of bucket) {
        let l1 = 0;
        const off = entry.sigOffset;
        for (let k = 0; k < SIG_SIZE; k++) {
          const diff = candidateSig[k] - whitelistSigs[off + k];
          l1 += diff < 0 ? -diff : diff;
          if (l1 > maxL1) break;
        }
        if (l1 > maxL1) continue;

        const d = editDistance(candidate, entry.skel, threshold);
        if (d <= threshold && d < best.distance) {
          best = { domain: entry.domain, distance: d };
        }
      }
    }
  }

  return best;
}

function analyzeDomain(hostname) {
  const ipKind = classifyIpHost(hostname);
  if (ipKind !== null) {
    // Private/local addresses (routers, dev servers) are left alone. A public IP used
    // instead of a name gets a note on the warning page.
    const score = ipKind === 'public' ? RISK_IP_PUBLIC : 0;
    return {
      highRisk: score >= RISK_HIGH,
      riskFlags: {
        punycode: false, mixedScript: false, similarToWhitelist: false, similarDomain: null,
        shortener: false,
        reasons: score > 0 ? [{ code: 'ip-address', domain: null }] : [],
        score
      }
    };
  }

  const idn = analyzeIdn(hostname);
  // The host is already known NOT to be whitelisted, so any hit here
  // (even distance 0 after folding lookalike characters) is a lookalike.
  const closest = findClosestWhitelistMatch(idn.skeleton);
  const similarToWhitelist = closest.domain !== null;

  // Pattern rules: same name with another ending, brand + extra words, brand in a
  // subdomain, random-looking names. Each hit comes with a reason for the warning page.
  const risk = scoreHost(idn.skeleton, brandIndex);

  const riskFlags = {
    punycode: idn.punycode,
    mixedScript: idn.mixedScript || idn.confusable,
    similarToWhitelist,
    similarDomain: similarToWhitelist ? closest.domain : null,
    reasons: risk.score >= RISK_NOTICE ? risk.reasons : [],
    score: risk.score,
    shortener: isShortener(hostname)
  };

  // Plain punycode (e.g. a legitimate Turkish "çiçek.com") is only a hint, not high risk by itself.
  const highRisk = idn.invalid || idn.mixedScript || idn.confusable || similarToWhitelist ||
    risk.score >= RISK_HIGH;

  return { highRisk, riskFlags };
}

function isWhitelisted(domain) {
  const parts = domain.split('.');
  let check = '';
  for (let i = parts.length - 1; i >= 0; i--) {
    check = check === '' ? parts[i] : parts[i] + '.' + check;
    if (whitelistSet.has(check)) return true;
  }
  return false;
}

// Whether a host may be added to the custom whitelist from the warning page.
// Never for likely phishing, and never for shared-hosting suffixes like github.io.
function canTrustDomain(domain, highRisk) {
  if (highRisk) return false;
  // IP addresses get reassigned; trusting one for good would trust its next owner too.
  if (classifyIpHost(domain) === 'public') return false;
  const normalized = normalizeDomain(domain);
  return !!normalized && !isBroadTrustDomain(normalized);
}

// Decoded (Unicode) form of a punycode host, so the warning page can show what the
// name looks like to a human. null when there is nothing to decode.
function toDisplayHost(hostname) {
  const host = hostname.toLowerCase();
  const decoded = toUnicodeHostname(host);
  return decoded !== host ? decoded : null;
}

function analyzeUrl(urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch (e) {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const domain = url.hostname.toLowerCase().replace(/^www\./, '');
  const analysis = analyzeDomain(domain);
  const riskFlags = { ...analysis.riskFlags };
  let highRisk = analysis.highRisk;

  // "user@host" part of the address: only the full URL has it, the hostname does not.
  const userinfo = scoreUserinfo(url.username, url.password, brandIndex);
  if (userinfo.score > 0) {
    riskFlags.score = Math.min(100, riskFlags.score + userinfo.score);
    riskFlags.reasons = [...userinfo.reasons, ...riskFlags.reasons];
    highRisk = highRisk || riskFlags.score >= RISK_HIGH;
  }

  return {
    highRisk,
    riskFlags,
    isHttps: url.protocol === 'https:',
    // The warning page only offers "add to whitelist" when this is true.
    canTrust: canTrustDomain(domain, highRisk),
    displayHost: toDisplayHost(url.hostname)
  };
}

// ---------- Messages from the block pages ----------

browser.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== browser.runtime.id) return;
  if (!sender.url || !sender.url.startsWith(browser.runtime.getURL(''))) return;
  if (!message || typeof message !== 'object') return;

  if (message.action === 'bypass' && message.domain) {
    return listsLoadedPromise.then(() => {
      const domain = normalizeDomain(String(message.domain));
      if (!domain) return;
      bypassedDomains.set(domain, Date.now() + getBypassDurationMs());
      return persistBypasses();
    });
  }

  // "Proceed and add to whitelist": re-checked here, the page's button state is not trusted.
  if (message.action === 'trust' && message.domain) {
    return listsLoadedPromise.then(async () => {
      const domain = normalizeDomain(String(message.domain));
      if (!domain || !canTrustDomain(domain, analyzeDomain(domain).highRisk)) {
        return { ok: false };
      }
      // Read storage fresh so a change made on the options page is not overwritten.
      const stored = await browser.storage.local.get({ customWhitelist: [] });
      const list = stored.customWhitelist || [];
      if (!list.includes(domain)) {
        list.push(domain);
        await browser.storage.local.set({ customWhitelist: list });
      }
      // Apply now: the page navigates right after this reply, before onChanged fires.
      customWhitelist = list;
      updateWhitelistSet();
      return { ok: true };
    });
  }

  // Options page: sites that are currently allowed without a warning.
  if (message.action === 'listBypasses') {
    return listsLoadedPromise.then(() => {
      const now = Date.now();
      const items = [];
      for (const [domain, expiry] of bypassedDomains) {
        if (expiry === Infinity || expiry > now) {
          // null = until the browser closes (Infinity does not survive messaging safely)
          items.push({ domain, expiresAt: expiry === Infinity ? null : expiry });
        }
      }
      items.sort((a, b) => a.domain.localeCompare(b.domain));
      return items;
    });
  }

  if (message.action === 'revokeBypass' && message.domain) {
    return listsLoadedPromise.then(() => {
      const domain = normalizeDomain(String(message.domain));
      if (!domain || !bypassedDomains.delete(domain)) return { ok: false };
      return persistBypasses().then(() => ({ ok: true }));
    });
  }

  // The block pages never trust flags from the URL; they ask for a fresh analysis.
  if (message.action === 'analyze' && typeof message.url === 'string') {
    return listsLoadedPromise.then(() => analyzeUrl(message.url));
  }
});

// ---------- Request blocking ----------

browser.webRequest.onBeforeRequest.addListener(
  async function (details) {
    if (details.type !== 'main_frame') return;

    let url;
    try {
      url = new URL(details.url);
    } catch (e) {
      return;
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    await listsLoadedPromise;

    cleanupExpiredBypasses();

    const domain = url.hostname.toLowerCase().replace(/^www\./, '');

    const bypassExpiry = bypassedDomains.get(domain);
    if (bypassExpiry !== undefined) {
      if (Date.now() < bypassExpiry) return;
      bypassedDomains.delete(domain);
      persistBypasses();
    }

    if (isWhitelisted(domain)) return;

    // Full-URL analysis (includes the user@ trick), so the right page opens at once.
    const analysis = analyzeUrl(details.url);
    const page = analysis && analysis.highRisk ? 'block-highrisk.html' : 'block.html';
    const params = new URLSearchParams({ target: details.url });
    return { redirectUrl: browser.runtime.getURL(`${page}?${params.toString()}`) };
  },
  { urls: ['<all_urls>'] },
  ['blocking']
);