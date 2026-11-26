# Anti-Phishing-Door

🛡️ **A fast, whitelist-based anti-phishing shield for Firefox.**

Instead of relying on blacklists of known malicious sites, this extension works on a strict **whitelist (zero-trust)** model. If a domain isn't explicitly trusted by you or by the bundled list, the door stays shut until you verify it.

---

## ⚡ Features

- **Fast whitelist lookup:** Exact and parent-domain matching uses hash sets (`Set`), so the cost of a normal page load does not depend on the size of the list.
- **Parent-domain matching:** `sub.example.com` is allowed when `example.com` is whitelisted (checked from the right, label by label).
- **Lookalike detection for blocked domains** (only runs for domains that are *not* whitelisted):
  - Punycode / IDN domains are **decoded** and analysed per label.
  - Mixed scripts inside one label (e.g. Latin + Cyrillic) and whole-script lookalikes (e.g. an all-Cyrillic "аррӏе") are flagged as high risk.
  - Typosquatting: the last 2–3 labels of the host are compared against the whitelist (edit distance with swapped letters counted as one edit, `0→o` / `1→l` and accent folding). The allowed distance grows with the name length, so short domains don't trigger false alarms.
  - A legitimate IDN such as `çiçek.com` is only shown as a hint (normal warning page), not as "high risk".
- **Temporary bypass:** "Proceed anyway" allows a domain for a configurable time. Bypasses are kept in `storage.session`, so they survive the background page being suspended and are cleared when the browser closes ("infinite" = until the browser is closed).
- **Whitelist hygiene:** Entries are normalized when added, imported or loaded (`https://www.Example.com/path` → `example.com`). Adding a very broad entry (a TLD, `github.io`, `blogspot.com`, `com.tr`, …) asks for confirmation, because it trusts every subdomain beneath it.
- **Warning pages recompute everything:** The block pages never trust risk flags from the URL; the background script analyses the target again. Pages refuse to render inside frames (clickjacking guard).
- **Privacy:** No telemetry, no external requests, no analytics. Everything stays in local browser storage.

## ⚠️ Limitations

- It is a safety net, not a guarantee. Similarity detection only knows what is on your whitelist.
- Matching of trusted domains is by suffix, so whitelisting a shared-hosting root (e.g. `github.io`) trusts *all* sites under it. Whitelist the specific subdomain instead.
- Similarity search is a linear scan (with a cheap pre-filter) over the whitelist, but only for non-whitelisted navigations.
- Requires Firefox 115+ (`storage.session`).

## 🗂️ Files

| File | Purpose |
|------|---------|
| `background.js` | Request blocking, whitelist, bypass, risk analysis |
| `idn.js` | Punycode decoding, script detection, homograph skeletons |
| `domain-utils.js` | Domain normalization, broad-domain list (shared with the options page) |
| `block.html/js`, `block-highrisk.html/js` | Warning pages |
| `block-common.js` | Code shared by both warning pages |
| `options.html/js` | Settings page |