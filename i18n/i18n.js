'use strict';
/* HafenCity i18n core (2027-01-01).
   One translation file per language in this folder (de.js, ar.js, en.js).
   Adding a language later = add ONE file (copy de.js, translate the
   values) + ONE line in the LOCALES registry below. No logic changes.
   - Instant switch without reload; dir (RTL/LTR) follows the language.
   - Choice is saved per user (localStorage hc_lang:<user>) and, where a
     page passes onSave, on the account record via the lang-pref action,
     so it follows the user across devices.
   - Missing key in the active language falls back to German, then to
     the key itself (visible in testing, never a blank UI).
   - Numbers/dates/percents go through Intl with the active locale.
   - Free text (messages, notes, drill texts) is NEVER machine
     translated; only fixed UI strings with keys are. */
(function () {
  var LOCALES = [
    { code: 'de', label: 'Deutsch', dir: 'ltr', intl: 'de-DE', file: 'de.js' },
    { code: 'ar', label: 'العربية', dir: 'rtl', intl: 'ar-u-nu-latn', file: 'ar.js' },
    { code: 'en', label: 'English', dir: 'ltr', intl: 'en-GB', file: 'en.js' }
    /* Add a language: one line here + its file next to this one. */
  ];
  var FALLBACK = 'de';
  var scriptEl = document.currentScript;
  var base = scriptEl && scriptEl.src ? scriptEl.src.replace(/[^/]*$/, '') : 'i18n/';
  var dicts = {};
  var loading = {};
  var current = FALLBACK;
  var userKey = null;
  var onSave = null;

  window.HC_I18N_REGISTER = function (code, dict) { dicts[code] = dict || {}; };

  function meta(code) {
    for (var i = 0; i < LOCALES.length; i++) if (LOCALES[i].code === code) return LOCALES[i];
    return null;
  }
  function load(code) {
    if (dicts[code]) return Promise.resolve(dicts[code]);
    if (loading[code]) return loading[code];
    var m = meta(code);
    if (!m) return Promise.resolve(null);
    loading[code] = new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = base + m.file;
      s.onload = function () { resolve(dicts[code] || null); };
      s.onerror = function () { resolve(null); };
      document.head.appendChild(s);
    });
    return loading[code];
  }
  function t(key, vars) {
    var v = (dicts[current] && dicts[current][key]) ||
      (dicts[FALLBACK] && dicts[FALLBACK][key]) || key;
    if (vars) Object.keys(vars).forEach(function (k) {
      v = v.split('{' + k + '}').join(String(vars[k]));
    });
    return v;
  }
  function apply(root) {
    root = root || document;
    root.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    root.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria')));
    });
  }
  function intlLocale() { var m = meta(current); return m ? m.intl : 'de-DE'; }
  function fmtNum(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    return new Intl.NumberFormat(intlLocale()).format(Number(n));
  }
  function fmtPercent(n) {
    if (n == null || !isFinite(Number(n))) return '—';
    return new Intl.NumberFormat(intlLocale(),
      { style: 'percent', maximumFractionDigits: 0 }).format(Number(n) / 100);
  }
  function fmtDate(iso, opts) {
    if (!iso) return '';
    var d = /^\d{4}-\d{2}-\d{2}$/.test(String(iso))
      ? new Date(iso + 'T12:00:00') : new Date(iso);
    if (isNaN(d)) return String(iso);
    return new Intl.DateTimeFormat(intlLocale(),
      opts || { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
  }
  function fmtMonth(ym) {
    var p = String(ym || '').split('-').map(Number);
    if (!p[0] || !p[1]) return String(ym || '');
    return new Intl.DateTimeFormat(intlLocale(),
      { month: 'long', year: 'numeric' }).format(new Date(p[0], p[1] - 1, 15));
  }
  function stored() {
    try {
      if (userKey) {
        var per = localStorage.getItem('hc_lang:' + userKey);
        if (per && meta(per)) return per;
      }
      var g = localStorage.getItem('hc_lang');
      if (g && meta(g)) return g;
    } catch (e) {}
    return null;
  }
  function persist(code) {
    try {
      localStorage.setItem('hc_lang', code);
      if (userKey) localStorage.setItem('hc_lang:' + userKey, code);
    } catch (e) {}
  }
  function setLang(code, opts) {
    opts = opts || {};
    if (!meta(code)) code = FALLBACK;
    return Promise.all([load(code), load(FALLBACK)]).then(function () {
      current = code;
      var m = meta(code);
      document.documentElement.setAttribute('lang', code);
      document.documentElement.setAttribute('dir', m ? m.dir : 'ltr');
      if (!opts.skipPersist) persist(code);
      if (!opts.skipSave && onSave) {
        try { var r = onSave(code); if (r && r.catch) r.catch(function () {}); } catch (e) {}
      }
      apply(document);
      document.dispatchEvent(new CustomEvent('hc-lang', { detail: { lang: code } }));
      return code;
    });
  }
  function init(opts) {
    opts = opts || {};
    if (opts.user) userKey = String(opts.user);
    if (opts.onSave) onSave = opts.onSave;
    /* A page that declares a default language (coach/admin: German)
       must not silently start in the browser language while its static
       text is German — lang/dir would lie to screen readers. Saved and
       server choices still win over the page default. */
    var pick = (opts.serverLang && meta(opts.serverLang) && opts.serverLang) ||
      stored() ||
      opts.defaultLang ||
      (meta(String(navigator.language || '').slice(0, 2)) &&
        String(navigator.language).slice(0, 2)) ||
      FALLBACK;
    return setLang(pick, { skipSave: true });
  }
  function setUser(user, serverLang) {
    if (user) userKey = String(user);
    var pick = (serverLang && meta(serverLang) && serverLang) || stored();
    if (pick && pick !== current) return setLang(pick, { skipSave: true });
    persist(current);
    return Promise.resolve(current);
  }
  function switcher(el) {
    if (!el) return;
    el.innerHTML = '';
    var sel = document.createElement('select');
    sel.setAttribute('aria-label', t('common.language'));
    sel.style.cssText = 'width:auto;min-height:44px;margin:0;padding:8px 12px;' +
      'border-radius:12px;border:1px solid rgba(125,211,252,0.35);' +
      'background:rgba(255,255,255,0.055);color:#E2E8F0;font-size:15px;font-family:inherit';
    LOCALES.forEach(function (m) {
      var o = document.createElement('option');
      o.value = m.code; o.textContent = m.label;
      if (m.code === current) o.selected = true;
      sel.appendChild(o);
    });
    sel.onchange = function () { setLang(sel.value); };
    el.appendChild(sel);
    document.addEventListener('hc-lang', function () { sel.value = current; });
  }
  window.HC_I18N = {
    LOCALES: LOCALES, FALLBACK: FALLBACK, t: t, apply: apply,
    init: init, setLang: setLang, setUser: setUser, switcher: switcher,
    lang: function () { return current; },
    dir: function () { var m = meta(current); return m ? m.dir : 'ltr'; },
    fmtNum: fmtNum, fmtPercent: fmtPercent, fmtDate: fmtDate, fmtMonth: fmtMonth,
    has: function (code) { return !!meta(code); }
  };
})();
