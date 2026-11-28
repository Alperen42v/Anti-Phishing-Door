<div align="center">

# 🛡️ Anti-Phishing Door

**Phishing protection for Firefox that only lets you in through sites you trust.**

Instead of chasing known bad websites, the door stays shut for anything new until *you* decide to open it.

<br>

![Firefox 115+](https://img.shields.io/badge/Firefox-115%2B-FF7139?logo=firefox-browser&logoColor=white)
![Approach](https://img.shields.io/badge/Approach-Zero--trust%20whitelist-2563eb)
![Privacy](https://img.shields.io/badge/Privacy-No%20tracking-16a34a)
![Telemetry](https://img.shields.io/badge/Telemetry-None-16a34a)

</div>

<br>

<table>
  <tr>
    <td align="center" width="33%">
      <h3>🔒<br>Safe by default</h3>
      Unknown websites are stopped before they load, so you can think before typing a password.
    </td>
    <td align="center" width="33%">
      <h3>🎭<br>Spots fake sites</h3>
      Look-alikes such as <code>paypa1.com</code> or tricky foreign-letter domains are flagged as high risk.
    </td>
    <td align="center" width="33%">
      <h3>🎛️<br>You're in control</h3>
      Add your own trusted sites, or choose "Proceed anyway" when you know a site is fine.
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <h3>⚡<br>Fast</h3>
      Checking a site is instant, so you won't notice any slowdown while browsing.
    </td>
    <td align="center" width="33%">
      <h3>🌐<br>Subdomains included</h3>
      Trust <code>example.com</code> once and <code>mail.example.com</code> is covered too.
    </td>
    <td align="center" width="33%">
      <h3>🕵️<br>Private by design</h3>
      No tracking, no analytics, no data sent anywhere. Everything stays in your browser.
    </td>
  </tr>
</table>

---

## 🚪 How it works

1. **You visit a website.** The extension checks whether it's on your trusted list.
2. **Trusted site?** You go straight through. Subdomains of a trusted site are trusted too (if `example.com` is trusted, so is `mail.example.com`).
3. **Unknown site?** You see a warning page instead.
4. **Looks like a trusted site but isn't?** You see a stronger **high-risk** warning explaining which site it may be imitating.
5. **Still want to continue?** Click **Proceed anyway** and the site is allowed for a limited time.

---

## 📦 Installation

**Requirements:** Firefox 115 or newer.

**From Firefox Add-ons:** *(https://addons.mozilla.org/tr/firefox/addon/anti-phishing-door)*

**From source (for testing):**

1. Download or clone this repository.
2. Open `about:debugging` in Firefox.
3. Click **This Firefox** → **Load Temporary Add-on…**
4. Select the `manifest.json` file from the project folder.

---

## 🚀 Getting started

1. Open the extension's **Settings** page.
2. Add the websites you use every day (your bank, email, work tools, social media).
3. Browse as usual. You'll only be interrupted when something new or suspicious comes up.

**Tip:** You can paste a full address like `https://www.example.com/login`. The extension cleans it up to `example.com` automatically.

---

## ⚙️ Settings

| Setting | What it does |
|---------|--------------|
| **Trusted sites** | Add, remove or import the websites you trust. |
| **Bypass time** | Choose how long "Proceed anyway" lasts: a set time, or until you close Firefox. |

Temporary permissions are removed automatically when you close the browser.

---

## ❓ FAQ

**Will it block sites I use all the time?**
Only until you add them to your trusted list. After that, you won't see a warning again.

**Is it safe to trust a site like `github.io` or `blogspot.com`?**
Be careful here. These addresses host thousands of unrelated sites, and trusting them trusts *all* of them. Add the specific address instead (for example `yourname.github.io`). The extension asks you to confirm before adding broad entries like these.

**Can a scam page trick the warning screen?**
No. The warning pages re-check everything themselves and refuse to load inside other web pages, so they can't be faked or hidden.

**Does it collect any data?**
No. There is no telemetry, no analytics and no external requests.

---

## ⚠️ Good to know

- Anti-Phishing Door is an **extra layer of safety, not a guarantee**. Stay alert, and never enter your password on a page you aren't sure about.
- Look-alike detection compares unknown sites to **your own trusted list**. The more of your everyday sites you add, the better it works.

---

## 🛠️ For developers

<details>
<summary>Project structure</summary>

| File | Purpose |
|------|---------|
| `background.js` | Request blocking, trusted list, bypass handling, risk checks |
| `idn.js` | International domain name (Punycode) and look-alike character detection |
| `domain-utils.js` | Domain cleanup and broad-domain list, shared with the settings page |
| `block.html` / `block.js` | Standard warning page |
| `block-highrisk.html` / `block-highrisk.js` | High-risk warning page |
| `block-common.js` | Code shared by both warning pages |
| `options.html` / `options.js` | Settings page |

</details>

---

## 🤝 Contributing

Bug reports, ideas and pull requests are welcome. Feel free to open an issue.

## 📄 License

*GPL-v3.0*