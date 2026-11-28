// Shared by block.js and block-highrisk.js

function getMsg(key, fallbackText) {
  const message = browser.i18n.getMessage(key);
  if (!message || message === "") return fallbackText;
  return message;
}

function applyTheme(theme) {
  if (theme === "light" || theme === "dark") {
    document.documentElement.setAttribute("data-theme", theme);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
}

async function loadTheme() {
  try {
    const result = await browser.storage.local.get({ settings: { theme: "auto" } });
    applyTheme(result.settings.theme);
  } catch (error) {
    console.error(error);
  }
}

// Plain-language text for the reasons produced by risk.js
const REASON_TEXT = {
  "tld-swap": ["patternTldSwap", "Same name as {domain}, but a different ending"],
  "brand-word": ["patternBrandWord", "Uses the name of {domain} with extra words added"],
  "brand-subdomain": ["patternBrandSubdomain", "Puts {domain} in front of a different website"],
  "random-name": ["patternRandomName", "The name looks randomly generated"],
  "keyword-stuffing": ["patternKeywords", "Several security words stacked in the name"],
  "ip-address": ["patternIpAddress", "Uses a raw IP number instead of a website name"],
  "userinfo-fake": ["patternUserinfoFake", "Shows {domain} before an @ sign to disguise the real address"],
  "userinfo": ["patternUserinfo", "Has a username before an @ sign in the address"]
};

function describeReasons(reasons) {
  return (reasons || []).map((reason) => {
    const entry = REASON_TEXT[reason.code];
    if (!entry) return null;
    return getMsg(entry[0], entry[1]).replace("{domain}", reason.domain || "");
  }).filter(Boolean);
}

const SVG_NS = "http://www.w3.org/2000/svg";

function buildCheckSvg(passed) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");

  if (passed) {
    const polyline = document.createElementNS(SVG_NS, "polyline");
    polyline.setAttribute("points", "20 6 9 17 4 12");
    svg.appendChild(polyline);
  } else {
    const line1 = document.createElementNS(SVG_NS, "line");
    line1.setAttribute("x1", "18");
    line1.setAttribute("y1", "6");
    line1.setAttribute("x2", "6");
    line1.setAttribute("y2", "18");
    const line2 = document.createElementNS(SVG_NS, "line");
    line2.setAttribute("x1", "6");
    line2.setAttribute("y1", "6");
    line2.setAttribute("x2", "18");
    line2.setAttribute("y2", "18");
    svg.appendChild(line1);
    svg.appendChild(line2);
  }

  return svg;
}

// Shows the address in parts so the real host stands out:
// scheme and path are muted, the host is bold, and "user@" tricks are marked.
function renderAddress(el, targetUrl, fallbackText) {
  el.replaceChildren();

  let url;
  try {
    url = new URL(targetUrl);
  } catch (e) {
    el.textContent = fallbackText;
    return;
  }

  const part = (className, text) => {
    const span = document.createElement("span");
    if (className) span.className = className;
    span.textContent = text;
    el.appendChild(span);
  };

  part(url.protocol === "http:" ? "insecure" : "", url.protocol + "//");
  if (url.username || url.password) {
    const userinfo = url.username + (url.password ? ":" + url.password : "");
    part("userinfo", userinfo + "@");
  }
  part("host", url.hostname);
  part("", (url.port ? ":" + url.port : "") + url.pathname + url.search + url.hash);
}

// Shows what a punycode host looks like once decoded ("xn--pple-43d.com" -> "аpple.com").
// Every non-ASCII letter is marked, so a Cyrillic "а" hiding among Latin letters stands out.
function renderDecodedHost(displayHost) {
  const box = document.getElementById("decoded");
  const el = document.getElementById("decoded-host");
  if (!box || !el || !displayHost) return;

  document.getElementById("decoded-label").textContent = getMsg("decodedLabel", "Looks like:");
  document.getElementById("decoded-note").textContent =
    getMsg("decodedNote", "Highlighted letters are not plain a–z characters.");

  el.replaceChildren();
  let run = "";
  let runIsAlien = false;
  const flush = () => {
    if (!run) return;
    const span = document.createElement("span");
    if (runIsAlien) span.className = "alien";
    span.textContent = run;
    el.appendChild(span);
    run = "";
  };
  for (const ch of displayHost) {
    const alien = ch.codePointAt(0) > 0x7f;
    if (alien !== runIsAlien) {
      flush();
      runIsAlien = alien;
    }
    run += ch;
  }
  flush();
  box.hidden = false;
}

function isFramed() {
  try {
    return window.top !== window.self;
  } catch (e) {
    return true;
  }
}

function setupNavButtons(targetUrl) {
  document.getElementById("go-back").addEventListener("click", () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      browser.tabs.getCurrent().then((tab) => {
        if (tab && tab.id !== undefined) {
          browser.tabs.remove(tab.id);
        } else {
          window.close();
        }
      }).catch(() => {
        window.close();
      });
    }
  });

  document.getElementById("proceed").addEventListener("click", () => {
    if (!targetUrl) return;
    try {
      const url = new URL(targetUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") return;
      const domain = url.hostname.toLowerCase().replace(/^www\./, "");
      browser.runtime.sendMessage({ action: "bypass", domain: domain })
        .then(() => {
          window.location.href = url.href;
        })
        .catch(console.error);
    } catch (e) {
      console.error(e);
    }
  });

  // Only exists on the normal warning page. Adds the site to the custom whitelist.
  const trustBtn = document.getElementById("trust");
  if (trustBtn) {
    trustBtn.addEventListener("click", () => {
      if (!targetUrl) return;
      try {
        const url = new URL(targetUrl);
        if (url.protocol !== "http:" && url.protocol !== "https:") return;
        const domain = url.hostname.toLowerCase().replace(/^www\./, "");
        trustBtn.disabled = true;
        browser.runtime.sendMessage({ action: "trust", domain: domain })
          .then((result) => {
            if (result && result.ok) {
              window.location.href = url.href;
            } else {
              trustBtn.disabled = false;
            }
          })
          .catch((error) => {
            console.error(error);
            trustBtn.disabled = false;
          });
      } catch (e) {
        console.error(e);
      }
    });
  }
}

// Entry point for both block pages.
// expectHighRisk: which page this is. render receives the freshly computed analysis.
async function initBlockPage(expectHighRisk, render) {
  // Clickjacking guard: this page is web-accessible, so a hostile site could frame it.
  if (isFramed()) {
    document.body.replaceChildren();
    return;
  }

  const targetUrl = new URLSearchParams(window.location.search).get("target");

  loadTheme();
  setupNavButtons(targetUrl);

  // Never trust risk flags from the URL: ask the background script to re-analyze the target.
  let analysis = null;
  if (targetUrl) {
    try {
      analysis = await browser.runtime.sendMessage({ action: "analyze", url: targetUrl });
    } catch (error) {
      console.error(error);
    }
  }

  // A hand-crafted link to the wrong page gets moved to the right one.
  if (analysis && analysis.highRisk !== expectHighRisk) {
    const page = analysis.highRisk ? "block-highrisk.html" : "block.html";
    window.location.replace(page + "?target=" + encodeURIComponent(targetUrl));
    return;
  }

  // If the target could not be analyzed, show every check as failed (cannot be verified).
  const flags = analysis ? analysis.riskFlags : {
    punycode: true,
    mixedScript: true,
    similarToWhitelist: true,
    similarDomain: null,
    shortener: false,
    reasons: []
  };

  let isHttps = false;
  try {
    isHttps = new URL(targetUrl).protocol === "https:";
  } catch (e) {
    isHttps = false;
  }

  // Offered only when the background says this host is safe to whitelist.
  const canTrust = !!(analysis && analysis.canTrust);

  renderDecodedHost(analysis && analysis.displayHost);
  render({ targetUrl, flags, isHttps, canTrust });
}