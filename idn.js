// IDN helpers: punycode decoding, per-label script analysis, homograph "skeletons".
// new URL(...).hostname already returns IDN domains as punycode (xn--...), so all
// script checks must run on the DECODED labels, not on the raw hostname.

// ---- Punycode decoder (RFC 3492) ----

function punycodeBasicToDigit(code) {
  if (code >= 0x30 && code <= 0x39) return code - 22;
  if (code >= 0x41 && code <= 0x5a) return code - 65;
  if (code >= 0x61 && code <= 0x7a) return code - 97;
  return 36;
}

function punycodeAdapt(delta, numPoints, firstTime) {
  delta = firstTime ? Math.floor(delta / 700) : delta >> 1;
  delta += Math.floor(delta / numPoints);
  let k = 0;
  while (delta > 455) {
    delta = Math.floor(delta / 35);
    k += 36;
  }
  return k + Math.floor(36 * delta / (delta + 38));
}

function punycodeDecode(input) {
  const output = [];
  let basic = input.lastIndexOf('-');
  if (basic < 0) basic = 0;

  for (let j = 0; j < basic; j++) {
    const c = input.charCodeAt(j);
    if (c >= 0x80) throw new RangeError('non-basic code point');
    output.push(c);
  }

  let n = 128;
  let i = 0;
  let bias = 72;

  for (let index = basic > 0 ? basic + 1 : 0; index < input.length;) {
    const oldi = i;
    for (let w = 1, k = 36; ; k += 36) {
      if (index >= input.length) throw new RangeError('invalid input');
      const digit = punycodeBasicToDigit(input.charCodeAt(index++));
      if (digit >= 36) throw new RangeError('invalid digit');
      if (digit > Math.floor((0x7fffffff - i) / w)) throw new RangeError('overflow');
      i += digit * w;
      const t = k <= bias ? 1 : (k >= bias + 26 ? 26 : k - bias);
      if (digit < t) break;
      w *= 36 - t;
      if (w > 0x7fffffff) throw new RangeError('overflow');
    }
    const out = output.length + 1;
    bias = punycodeAdapt(i - oldi, out, oldi === 0);
    n += Math.floor(i / out);
    if (n > 0x10ffff) throw new RangeError('overflow');
    i %= out;
    output.splice(i++, 0, n);
  }

  return String.fromCodePoint(...output);
}

function toUnicodeLabel(label) {
  if (!label.startsWith('xn--')) {
    return { text: label, punycode: false, invalid: false };
  }
  try {
    const text = punycodeDecode(label.slice(4));
    // A valid IDN label always contains at least one non-ASCII character.
    if (!text || /^[\x00-\x7f]*$/.test(text)) {
      return { text: label, punycode: true, invalid: true };
    }
    return { text, punycode: true, invalid: false };
  } catch (e) {
    return { text: label, punycode: true, invalid: true };
  }
}

function toUnicodeHostname(hostname) {
  if (!hostname.includes('xn--')) return hostname;
  return hostname.split('.').map(l => toUnicodeLabel(l).text).join('.');
}

// ---- Script detection ----

function scriptOfCodePoint(cp) {
  // Digits, hyphen, combining marks: neutral
  if ((cp >= 0x30 && cp <= 0x39) || cp === 0x2d || (cp >= 0x300 && cp <= 0x36f)) return null;
  if (cp < 0x80) return 'Latin';
  if (cp <= 0x24f || (cp >= 0x250 && cp <= 0x2af) || (cp >= 0x1e00 && cp <= 0x1eff) ||
      (cp >= 0x2c60 && cp <= 0x2c7f) || (cp >= 0xa720 && cp <= 0xa7ff)) return 'Latin';
  if ((cp >= 0x370 && cp <= 0x3ff) || (cp >= 0x1f00 && cp <= 0x1fff)) return 'Greek';
  if ((cp >= 0x400 && cp <= 0x52f) || (cp >= 0x1c80 && cp <= 0x1c8f) ||
      (cp >= 0x2de0 && cp <= 0x2dff) || (cp >= 0xa640 && cp <= 0xa69f)) return 'Cyrillic';
  if (cp >= 0x530 && cp <= 0x58f) return 'Armenian';
  if (cp >= 0x590 && cp <= 0x5ff) return 'Hebrew';
  if ((cp >= 0x600 && cp <= 0x6ff) || (cp >= 0x750 && cp <= 0x77f) ||
      (cp >= 0x8a0 && cp <= 0x8ff) || (cp >= 0xfb50 && cp <= 0xfdff) ||
      (cp >= 0xfe70 && cp <= 0xfeff)) return 'Arabic';
  if (cp >= 0x3040 && cp <= 0x309f) return 'Hiragana';
  if (cp >= 0x30a0 && cp <= 0x30ff) return 'Katakana';
  if ((cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x4e00 && cp <= 0x9fff) ||
      (cp >= 0x20000 && cp <= 0x2a6df)) return 'Han';
  if ((cp >= 0x1100 && cp <= 0x11ff) || (cp >= 0xac00 && cp <= 0xd7af)) return 'Hangul';
  return 'Other';
}

function isAllowedScriptCombination(scripts) {
  if (scripts.size <= 1) return true;
  const japanese = new Set(['Han', 'Hiragana', 'Katakana']);
  const korean = new Set(['Han', 'Hangul']);
  const all = [...scripts];
  return all.every(s => japanese.has(s)) || all.every(s => korean.has(s));
}

// ---- Homograph skeleton ----

// Non-Latin letters that are visually near-identical to a Latin letter.
const CONFUSABLES = {
  // Cyrillic
  '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c',
  '\u0443': 'y', '\u0445': 'x', '\u0456': 'i', '\u0458': 'j', '\u0455': 's',
  '\u04cf': 'l', '\u0501': 'd', '\u051b': 'q', '\u051d': 'w',
  // Greek
  '\u03bf': 'o', '\u03b1': 'a', '\u03bd': 'v', '\u03c1': 'p', '\u03b9': 'i',
  '\u03ba': 'k', '\u03c5': 'u',
  // Armenian
  '\u0578': 'n', '\u057d': 'u', '\u0585': 'o', '\u0570': 'h'
};

const LATIN_FOLD_EXTRA = {
  '\u0131': 'i', '\u00df': 'ss', '\u00f8': 'o', '\u0111': 'd',
  '\u0142': 'l', '\u00e6': 'ae', '\u0153': 'oe'
};

function skeletonOf(text) {
  let out = text;
  if (!/^[\x00-\x7f]*$/.test(text)) {
    out = '';
    for (const ch of text) {
      out += CONFUSABLES[ch] || ch;
    }
    out = out.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    out = out.replace(/[\u0131\u00df\u00f8\u0111\u0142\u00e6\u0153]/g, c => LATIN_FOLD_EXTRA[c]);
  }
  // Lookalikes used in typosquatting: g00gle, paypa1, rn~m, vv~w, cl~d
  return out.replace(/[01]/g, c => (c === '0' ? 'o' : 'l'))
            .replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/cl/g, 'd');
}

// ---- Main entry ----

// hostname: lowercase hostname as returned by new URL(...).hostname
function analyzeIdn(hostname) {
  let punycode = false;
  let invalid = false;
  let mixedScript = false;
  let confusable = false;
  const decodedLabels = [];

  for (const label of hostname.split('.')) {
    const r = toUnicodeLabel(label);
    punycode = punycode || r.punycode;
    invalid = invalid || r.invalid;
    decodedLabels.push(r.text);

    if (r.invalid || /^[\x00-\x7f]*$/.test(r.text)) continue;

    const scripts = new Set();
    let nonAscii = 0;
    let nonAsciiConfusable = 0;
    for (const ch of r.text) {
      const cp = ch.codePointAt(0);
      const s = scriptOfCodePoint(cp);
      if (s) scripts.add(s);
      if (cp >= 0x80) {
        nonAscii++;
        if (CONFUSABLES[ch]) nonAsciiConfusable++;
      }
    }

    if (!isAllowedScriptCombination(scripts)) mixedScript = true;
    // Whole-script homograph, e.g. a label written entirely in Cyrillic lookalikes of "apple".
    if (nonAsciiConfusable > 0 && nonAsciiConfusable === nonAscii) confusable = true;
  }

  const unicodeHost = decodedLabels.join('.');
  return {
    punycode,
    invalid,
    mixedScript,
    confusable,
    unicodeHost,
    skeleton: skeletonOf(unicodeHost)
  };
}