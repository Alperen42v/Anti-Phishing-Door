// Pattern-based risk scoring for domains that are NOT whitelisted.
// No machine learning: a handful of explainable rules with weights, so the warning
// page can say WHY a domain looks like phishing. Depends on idn.js (skeletonOf).
//
// Score >= RISK_HIGH   -> red "likely phishing" page
// Score >= RISK_NOTICE -> normal warning page, with the reason shown

const RISK_HIGH = 60;
const RISK_NOTICE = 35;

// Fixed scores for signals that come from the URL itself rather than the hostname pattern.
const RISK_IP_PUBLIC = 45;      // raw public IP instead of a name: a note, not the red page
const RISK_USERINFO_FAKE = 70;  // "google.com@evil.net": red page
const RISK_USERINFO = 35;       // any other "user@host": a note

// ---------- Host parsing ----------

// Second-level labels used under country TLDs (com.tr, co.uk, gen.tr, ...).
const SECOND_LEVEL_LABELS = new Set([
  'com', 'co', 'org', 'net', 'gov', 'edu', 'gen', 'ac', 'or', 'ne', 'go', 'gv',
  'biz', 'info', 'web', 'k12', 'av', 'kep', 'tsk', 'bel', 'pol', 'dr', 'name'
]);

function isPublicSuffixLike(labels) {
  return labels.length === 2 && labels[1].length === 2 && SECOND_LEVEL_LABELS.has(labels[0]);
}

// "login.paypa1.com.tr" -> { name: "paypa1", tld: "com.tr", registrable: "paypa1.com.tr", sub: ["login"] }
function splitHost(host) {
  const labels = host.split('.');
  let tldLabels = 1;
  if (labels.length >= 3 && isPublicSuffixLike(labels.slice(-2))) tldLabels = 2;
  const nameIndex = labels.length - 1 - tldLabels;
  if (nameIndex < 0) return { name: null, sub: [], tld: host, registrable: host };
  const tld = labels.slice(nameIndex + 1).join('.');
  return {
    name: labels[nameIndex],
    sub: labels.slice(0, nameIndex),
    tld,
    registrable: labels[nameIndex] + '.' + tld
  };
}

// ---------- Brand index (built from the whitelist) ----------

const MIN_BRAND_LENGTH = 5;      // shorter names are too common to mean anything
const MIN_SUBSTRING_BRAND = 6;   // brand hidden inside a longer word ("bitwardenlogin")

// Whitelisted names that are also everyday words. Treating "medium.net" or "python.com"
// as an impersonation of medium.com / python.org would only create false alarms.
const GENERIC_BRAND_NAMES = new Set([
  'abuse', 'anchor', 'apache', 'archive', 'battle', 'belgium', 'booking', 'brave',
  'brilliant', 'canada', 'character', 'chase', 'cheat', 'chess', 'circle', 'crates',
  'crypto', 'dictionary', 'drugs', 'economist', 'element', 'elastic', 'europa',
  'fidelity', 'gemini', 'genius', 'ghost', 'glitch', 'gnome', 'government', 'indeed',
  'intel', 'kayak', 'kernel', 'kraken', 'ledger', 'linear', 'matrix', 'medium',
  'monday', 'nature', 'notion', 'office', 'opera', 'oracle', 'outlook', 'param',
  'parsec', 'peacock', 'puppet', 'python', 'render', 'science', 'sentry', 'service',
  'signal', 'stability', 'stripe', 'swift', 'tether', 'threads', 'tidal', 'tracker',
  'turkiye', 'vanguard', 'weather', 'wired'
]);

// skeletonDomains: whitelist entries after skeletonOf(toUnicodeHostname(...))
function buildBrandIndex(skeletonDomains) {
  const names = new Map(); // name -> { registrables: Set, example }
  for (const domain of skeletonDomains) {
    const p = splitHost(domain);
    if (!p.name || p.name.length < MIN_BRAND_LENGTH || GENERIC_BRAND_NAMES.has(p.name)) continue;
    let entry = names.get(p.name);
    if (!entry) {
      entry = { registrables: new Set(), example: p.registrable };
      names.set(p.name, entry);
    }
    entry.registrables.add(p.registrable);
  }
  // Longest first, so "bitwardenvault" prefers the most specific brand.
  const long = [...names.keys()].filter(n => n.length >= MIN_SUBSTRING_BRAND)
    .sort((a, b) => b.length - a.length);
  return { names, long, domains: new Set(skeletonDomains) };
}

// ---------- Signals ----------

// Endings that are cheap and heavily used for phishing campaigns.
// (.me, .co, .io and similar are left out on purpose: too many legitimate sites use them.)
const ABUSED_TLDS = new Set([
  'xyz', 'top', 'click', 'help', 'support', 'online', 'site', 'live', 'icu', 'buzz',
  'cfd', 'sbs', 'tk', 'ml', 'ga', 'cf', 'gq', 'work', 'shop', 'vip', 'cc', 'info',
  'link', 'zip', 'mov', 'rest', 'monster', 'bar', 'fit', 'cam', 'cyou', 'lol',
  'loan', 'date', 'racing', 'review', 'stream', 'download', 'win', 'bid', 'country',
  'party', 'trade', 'webcam', 'accountant', 'ws', 'pw', 'su'
]);

// How suspicious "same name as a trusted brand, different ending" is, by kind of ending.
// 62 = red page, 40 = only a note on the normal warning page. Lower GENERIC below 60
// if you get too many red pages for legitimate sister domains (yahoo.com, mozilla.com ...).
const TLD_SWAP_SCORE = { abused: 85, generic: 62, country: 40 };

// Words used to make a fake page sound official. Folded like the hostname itself.
const PHISHING_KEYWORDS = [
  'login', 'logon', 'signin', 'secure', 'security', 'verify', 'verification',
  'account', 'update', 'upgrade', 'support', 'helpdesk', 'billing', 'payment',
  'wallet', 'vault', 'recover', 'recovery', 'unlock', 'confirm', 'authenticate',
  'password', 'passcode', 'suspended', 'locked', 'alert', 'claim', 'reward', 'bonus',
  'giris', 'destek', 'dogrulama', 'guvenlik', 'guvenli', 'hesap', 'odeme', 'sifre',
  'kampanya', 'odul', 'hediye'
].map(skeletonOf);

function tldKind(tld) {
  const last = tld.split('.').pop();
  if (ABUSED_TLDS.has(last)) return 'abused';
  if (tld.includes('.') || last.length === 2) return 'country';
  return 'generic';
}

function distinctKeywords(text) {
  const matched = PHISHING_KEYWORDS.filter(k => text.includes(k));
  // "recovery" also contains "recover": count it once
  return matched.filter(k => !matched.some(o => o !== k && o.includes(k)));
}

function looksRandom(token) {
  if (token.length < 6) return false;
  // letter<->digit switches: xk3j9qpz, a8f3kd92jf
  let switches = 0;
  for (let i = 1; i < token.length; i++) {
    const a = /[0-9]/.test(token[i - 1]);
    const b = /[0-9]/.test(token[i]);
    if (a !== b && /[a-z0-9]/.test(token[i - 1]) && /[a-z0-9]/.test(token[i])) switches++;
  }
  if (switches >= 3) return true;
  // long runs without a vowel: "qxzkrtvb"
  return /[bcdfghjklmnpqrstvwxz]{6,}/.test(token);
}

// ---------- Scoring ----------

// skeletonHost: folded, decoded hostname (idn.skeleton). Returns { score, reasons }.
// reasons: [{ code, domain }] ordered strongest first.
function scoreHost(skeletonHost, index) {
  const none = { score: 0, reasons: [] };
  if (!index) return none;

  const parts = splitHost(skeletonHost);
  if (!parts.name) return none;

  const kind = tldKind(parts.tld);
  const candidates = []; // { score, code, domain }
  let keywordSource = parts.name;

  // 1) Same name as a trusted brand, different ending: bitwarden.net, bitwarden.xyz
  const exact = index.names.get(parts.name);
  if (exact && !exact.registrables.has(parts.registrable)) {
    const s = TLD_SWAP_SCORE[kind];
    candidates.push({ score: s, code: 'tld-swap', domain: exact.example });
    keywordSource = '';
  } else if (!exact) {
    // 2) Brand plus extra words: bitwarden-login.com, loginbitwarden.com
    const tokens = parts.name.split('-');
    let best = null;
    for (const token of tokens) {
      const hit = index.names.get(token);
      if (hit && (!best || token.length > best.name.length)) best = { name: token, hit, whole: true };
    }
    if (!best) {
      for (const brand of index.long) {
        if (parts.name.includes(brand)) {
          best = { name: brand, hit: index.names.get(brand), whole: false };
          break;
        }
      }
    }
    if (best && !best.hit.registrables.has(parts.registrable)) {
      candidates.push({ score: best.whole ? 45 : 35, code: 'brand-word', domain: best.hit.example });
      keywordSource = parts.name.replace(best.name, '');
    }
  }

  // 3) Brand placed in front of someone else's domain: bitwarden.com.evil.net
  if (parts.sub.length > 0) {
    for (let size = 3; size >= 2; size--) {
      for (let i = 0; i + size <= parts.sub.length; i++) {
        const windowDomain = parts.sub.slice(i, i + size).join('.');
        if (index.domains.has(windowDomain)) {
          candidates.push({ score: 80, code: 'brand-subdomain', domain: windowDomain });
        }
      }
    }
    for (const label of parts.sub) {
      const hit = index.names.get(label);
      if (hit) {
        candidates.push({ score: 60, code: 'brand-subdomain', domain: hit.example });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const reasons = [];
  let score = candidates.length ? candidates[0].score : 0;
  if (candidates.length) reasons.push({ code: candidates[0].code, domain: candidates[0].domain });

  // 4) Random-looking name: xk3j9qpz-login.com, a8f3kd92jf.top
  const random = parts.name.split('-').some(looksRandom);
  if (random) {
    score += 40;
    reasons.push({ code: 'random-name', domain: null });
  }

  const hyphens = (parts.name.match(/-/g) || []).length;
  if (hyphens >= 3) score += 20;

  // 5) Security words: only count when something else already looks off,
  //    or when several are stacked ("secure-login-update").
  const keywords = distinctKeywords(keywordSource);
  if (keywords.length > 0) {
    if (score > 0) {
      score += 30;
    } else if (keywords.length >= 2) {
      score += 35;
      reasons.push({ code: 'keyword-stuffing', domain: null });
    }
  }

  // 6) Cheap ending on top of any other signal
  if (score > 0 && kind === 'abused' && !reasons.some(r => r.code === 'tld-swap')) score += 25;

  return { score: Math.min(score, 100), reasons };
}

// ---------- IP addresses ----------

function isPrivateIpv4(a, b) {
  return a === 0 || a === 10 || a === 127 ||
    (a === 169 && b === 254) ||             // link-local
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127);     // carrier-grade NAT (Tailscale and similar)
}

function classifyIpv6(addr) {
  if (addr === '::1' || addr === '::') return 'private';
  if (/^f[cd][0-9a-f]{2}:/.test(addr)) return 'private';     // fc00::/7 unique local
  if (/^fe[89ab][0-9a-f]:/.test(addr)) return 'private';     // fe80::/10 link-local
  const mapped = addr.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    return isPrivateIpv4(hi >> 8, hi & 255) ? 'private' : 'public';
  }
  return 'public';
}

// null = not an IP address, 'private' = loopback / LAN / link-local, 'public' = anything else.
// new URL() already rewrites "http://3232235777/" and "http://0x7f.1/" to dotted form,
// so only the canonical spellings need handling here.
function classifyIpHost(hostname) {
  const v4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) return isPrivateIpv4(Number(v4[1]), Number(v4[2])) ? 'private' : 'public';
  if (hostname.includes(':')) return classifyIpv6(hostname.replace(/^\[|\]$/g, '').toLowerCase());
  return null;
}

// ---------- user@host trick ----------

// "https://google.com@evil.net/": the browser goes to evil.net, google.com is only a login name.
// username/password come from new URL(...). index is the brand index (may be null).
function scoreUserinfo(username, password, index) {
  const none = { score: 0, reasons: [] };
  if (!username && !password) return none;

  let name = username || '';
  try {
    name = decodeURIComponent(name);
  } catch (e) {
    // keep the raw text
  }
  name = name.trim();

  const folded = skeletonOf(name.toLowerCase());
  const looksLikeSite = /[a-z0-9-]\.[a-z]{2,}/.test(folded) || folded.includes('://');
  const isBrand = !!index && index.names.has(folded);
  if (looksLikeSite || isBrand) {
    return { score: RISK_USERINFO_FAKE, reasons: [{ code: 'userinfo-fake', domain: name.slice(0, 60) }] };
  }
  return { score: RISK_USERINFO, reasons: [{ code: 'userinfo', domain: null }] };
}

// ---------- Link shorteners ----------

// The real destination is unknown until the link is opened. This is a hint on the warning
// page only: it does not change the score.
const SHORTENER_DOMAINS = new Set([
  'bit.ly', 'bitly.com', 't.co', 'tinyurl.com', 'goo.gl', 'ow.ly', 'is.gd', 'v.gd',
  'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'tiny.cc', 't.ly', 'rb.gy',
  'lnkd.in', 'amzn.to', 'fb.me', 'bit.do', 's.id', 'clck.ru', 'vk.cc', 'wp.me',
  'dlvr.it', 'trib.al', 'adf.ly', 'shorte.st', 'bc.vc', 'ouo.io', 'qr.ae', 'soo.gd'
]);

function isShortener(hostname) {
  const parts = hostname.split('.');
  let check = '';
  for (let i = parts.length - 1; i >= 0; i--) {
    check = check === '' ? parts[i] : parts[i] + '.' + check;
    if (SHORTENER_DOMAINS.has(check)) return true;
  }
  return false;
}
