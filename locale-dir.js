// Sets lang and dir on <html> from the browser UI language, so right-to-left
// languages (Arabic, Hebrew, Persian, Urdu) get a mirrored layout.
// Loaded in <head> of every extension page, before the stylesheet is applied.
(function () {
  const lang = (browser.i18n.getUILanguage() || "en").replace("_", "-");
  const base = lang.toLowerCase().split("-")[0];
  const rtl = ["ar", "he", "fa", "ur"].includes(base);
  const root = document.documentElement;
  root.lang = lang;
  root.dir = rtl ? "rtl" : "ltr";
})();
