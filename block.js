// Depends on block-common.js

function renderRuleCheck(elementId, passed) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.classList.add(passed ? "pass" : "fail");
  el.appendChild(buildCheckSvg(passed));
}

document.getElementById("alertMsg").textContent = getMsg("alertMsg", "Not in whitelist — proceed?");
document.getElementById("urlBox").textContent = getMsg("urlBox", "You are trying to visit");
document.getElementById("rulesTitle").textContent = getMsg("rulesTitle", "Security check (3 golden rules)");
document.getElementById("rule1").textContent = getMsg("rule1", "Look for typosquatting or character tricks (e.g., g00gle.com)");
document.getElementById("rule2").textContent = getMsg("rule2", "Is this the exact page you expected?");
document.getElementById("rule3").textContent = getMsg("rule3", "Is there a valid SSL certificate (HTTPS)?");

document.querySelector("#go-back span").textContent = getMsg("btnBack", "Return to safe zone");
document.querySelector("#proceed span").textContent = getMsg("btnProceed", "Proceed anyway");

initBlockPage(false, ({ targetUrl, flags, isHttps }) => {
  renderAddress(document.getElementById("target-url"), targetUrl, getMsg("unknownUrl", "Unknown address"));
  const patterns = describeReasons(flags.reasons);
  renderRuleCheck("rule1-check",
    !flags.punycode && !flags.mixedScript && !flags.similarToWhitelist && patterns.length === 0);
  if (patterns.length > 0) {
    const note = document.getElementById("rule1-note");
    note.textContent = patterns.join(". ");
    note.hidden = false;
  }
  renderRuleCheck("rule3-check", isHttps);
});