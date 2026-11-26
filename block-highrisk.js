// Depends on block-common.js

function buildCheckItem(passed, title, description) {
  const item = document.createElement("div");
  item.className = "check-item " + (passed ? "is-pass" : "is-fail");

  const icon = document.createElement("div");
  icon.className = "check-icon " + (passed ? "pass" : "fail");
  icon.appendChild(buildCheckSvg(passed));

  const text = document.createElement("div");
  text.className = "check-text";
  const strong = document.createElement("strong");
  strong.textContent = title;
  const span = document.createElement("span");
  span.textContent = description;
  text.appendChild(strong);
  text.appendChild(span);

  item.appendChild(icon);
  item.appendChild(text);
  return item;
}

document.getElementById("alertMsg").textContent = getMsg("alertMsgHighRisk", "Likely phishing attempt");
document.getElementById("urlBox").textContent = getMsg("urlBox", "You are trying to visit");
document.getElementById("backText").textContent = getMsg("btnBack", "Return to safe zone");
document.getElementById("proceedText").textContent = getMsg("btnProceedSmall", "accept risk & proceed");

initBlockPage(true, ({ targetUrl, flags }) => {
  renderAddress(document.getElementById("target-url"), targetUrl, getMsg("unknownUrl", "Unknown address"));

  const checksBlock = document.getElementById("checks-block");

  checksBlock.appendChild(buildCheckItem(
    !flags.punycode,
    getMsg("checkPunycodeTitle", "Punycode check"),
    flags.punycode
      ? getMsg("checkPunycodeFail", "Disguised character encoding detected")
      : getMsg("checkPunycodePass", "No disguised characters detected")
  ));

  checksBlock.appendChild(buildCheckItem(
    !flags.mixedScript,
    getMsg("checkScriptTitle", "Script consistency"),
    flags.mixedScript
      ? getMsg("checkScriptFail", "Mixed alphabets detected in domain")
      : getMsg("checkScriptPass", "Single character set used")
  ));

  let similarDesc;
  if (flags.similarToWhitelist && flags.similarDomain) {
    similarDesc = getMsg("checkSimilarFailWithDomain", "Nearly identical to") + " " + flags.similarDomain;
  } else if (flags.similarToWhitelist) {
    similarDesc = getMsg("checkSimilarFail", "Nearly identical to a trusted domain");
  } else {
    similarDesc = getMsg("checkSimilarPass", "No close match found");
  }

  checksBlock.appendChild(buildCheckItem(
    !flags.similarToWhitelist,
    getMsg("checkSimilarTitle", "Whitelist similarity"),
    similarDesc
  ));

  const patterns = describeReasons(flags.reasons);
  checksBlock.appendChild(buildCheckItem(
    patterns.length === 0,
    getMsg("checkPatternTitle", "Impersonation pattern"),
    patterns.length > 0
      ? patterns.join(". ")
      : getMsg("checkPatternPass", "No impersonation pattern found")
  ));
});