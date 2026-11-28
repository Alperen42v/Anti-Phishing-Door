// Depends on block-common.js

function renderRuleCheck(elementId, passed) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.classList.add(passed ? "pass" : "fail");
  el.appendChild(buildCheckSvg(passed));
}

document.getElementById("alertMsg").textContent = getMsg("alertMsg", "Not in whitelist! Proceed?");
document.getElementById("urlBox").textContent = getMsg("urlBox", "You are trying to visit:");
document.getElementById("rulesTitle").textContent = getMsg("rulesTitle", "Security Check (3 Golden Rules):");
document.getElementById("rule1").textContent = getMsg("rule1", "Does the address imitate another site? (typos, look-alike characters, e.g., g00gle.com)");
document.getElementById("rule2").textContent = getMsg("rule2", "Is this the page you expected?");
document.getElementById("rule3").textContent = getMsg("rule3", "Is there a valid SSL (HTTPS) certificate?");

document.querySelector("#go-back span").textContent = getMsg("btnBack", "Return to Safety");
document.querySelector("#proceed span").textContent = getMsg("btnProceed", "Proceed Anyway (I Accept the Risk)");
document.querySelector("#trust span").textContent = getMsg("btnTrust", "Proceed and add to whitelist");

initBlockPage(false, ({ targetUrl, flags, isHttps, canTrust }) => {
  document.getElementById("trust").hidden = !canTrust;
  renderAddress(document.getElementById("target-url"), targetUrl, getMsg("unknownUrl", "Unknown Address"));
  const patterns = describeReasons(flags.reasons);
  renderRuleCheck("rule1-check",
    !flags.punycode && !flags.mixedScript && !flags.similarToWhitelist && patterns.length === 0);
  if (patterns.length > 0) {
    const note = document.getElementById("rule1-note");
    note.textContent = patterns.join(". ");
    note.hidden = false;
  }
  renderRuleCheck("rule3-check", isHttps);

  // A link shortener hides where it leads, which is exactly what rule 2 asks the reader about.
  if (flags.shortener) {
    const note = document.getElementById("rule2-note");
    note.textContent = getMsg("noteShortener",
      "This is a link-shortening service, so the real destination is hidden until you continue.");
    note.hidden = false;
  }
});