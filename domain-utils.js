// Shared helpers for domain handling (loaded by background.js and options.html).

const DOMAIN_FAST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

// Turns whatever the user typed/imported into a bare hostname that matches
// what the background script sees (lowercase, punycode, no "www.", no path).
// Returns null if the input is not a usable domain.
function normalizeDomain(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;

  if (!DOMAIN_FAST_RE.test(s)) {
    s = s.replace(/^\*\./, '').replace(/^\.+/, '');
    try {
      const u = new URL(s.includes('://') ? s : 'http://' + s);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      s = u.hostname;
    } catch (e) {
      return null;
    }
    s = s.replace(/\.+$/, '');
    if (!DOMAIN_FAST_RE.test(s)) return null;
  }

  s = s.replace(/^www\./, '');
  return s || null;
}

// Whitelisting one of these trusts a huge number of unrelated sites,
// because every subdomain of a whitelisted domain is trusted too.
const BROAD_TRUST_DOMAINS = new Set([
  'github.io', 'gitlab.io', 'blogspot.com', 'wordpress.com', 'weebly.com',
  'wixsite.com', 'netlify.app', 'vercel.app', 'pages.dev', 'workers.dev',
  'herokuapp.com', 'web.app', 'firebaseapp.com', 'appspot.com',
  'azurewebsites.net', 'cloudfront.net', 'amazonaws.com', 'glitch.me',
  'repl.co', 'ngrok.io', 'ngrok-free.app', 'duckdns.org', '000webhostapp.com',
  'co.uk', 'com.au', 'com.tr', 'org.tr', 'net.tr', 'gen.tr', 'edu.tr', 'gov.tr'
]);

function isBroadTrustDomain(domain) {
  return !domain.includes('.') || BROAD_TRUST_DOMAINS.has(domain);
}