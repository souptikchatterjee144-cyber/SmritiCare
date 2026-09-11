/**
 * SmritiCare — Lightweight i18n Loader
 * Loads locale JSON from /FRONTED/locales/<code>-IN.json,
 * exposes t(key) for dot-notation lookups, and
 * applyToDOM() to bulk-set all [data-i18n] elements.
 */
(function (root) {
  'use strict';

  var _locale = null;   // current loaded locale object
  var _code = 'en';     // current language code
  var _cache = {};       // { 'as': {...}, 'en': {...} }
  var _basePath = '';    // auto-detected base path to locales/

  /** Detect the base path to the locales/ directory relative to the current page */
  function detectBasePath() {
    // If the page is under /FRONTED/, locales are at ./locales/
    // If loaded from /BACKEND/ snippets, try ../FRONTED/locales/
    var scripts = document.querySelectorAll('script[src*="i18n.js"]');
    if (scripts.length > 0) {
      var src = scripts[0].getAttribute('src');
      return src.replace(/i18n\.js.*$/, '');
    }
    return './locales/';
  }

  /** Get saved language preference */
  function getLang() {
    try {
      var urlParams = new URLSearchParams(window.location.search);
      var urlLang = urlParams.get('lang');
      if (urlLang) return urlLang;
      return localStorage.getItem('smriticare_preferred_language') || 'en';
    } catch (e) {
      return 'en';
    }
  }

  /** Map short code to BCP-47 filename: 'as' -> 'as-IN' */
  function toBcp47(code) {
    if (code.indexOf('-') !== -1) return code; // already 'as-IN'
    return code + '-IN';
  }

  /** Load a locale JSON file. Returns a Promise that resolves to the locale object. */
  function loadLocale(code) {
    code = code || getLang();
    _code = code;

    if (_cache[code]) {
      _locale = _cache[code];
      return Promise.resolve(_locale);
    }

    var bcp = toBcp47(code);
    var url = (_basePath || detectBasePath()) + bcp + '.json';

    return fetch(url)
      .then(function (res) {
        if (!res.ok) throw new Error('Locale not found: ' + url);
        return res.json();
      })
      .then(function (data) {
        _cache[code] = data;
        _locale = data;
        return data;
      })
      .catch(function (err) {
        console.warn('SmritiCare i18n: ' + err.message + '. Falling back to English.');
        if (code !== 'en') return loadLocale('en');
        // Ultimate fallback — return empty object
        _locale = {};
        return _locale;
      });
  }

  /**
   * Dot-notation key lookup: t('game.btnSave') -> locale.game.btnSave
   * Returns the key itself as fallback if not found.
   */
  function t(key) {
    if (!_locale) return key;
    var parts = key.split('.');
    var val = _locale;
    for (var i = 0; i < parts.length; i++) {
      if (val && typeof val === 'object' && parts[i] in val) {
        val = val[parts[i]];
      } else {
        return key; // not found — return key as-is
      }
    }
    return val;
  }

  /**
   * Bulk-apply translations to all elements with data-i18n="<key>".
   * Supports:
   *   data-i18n="game.btnSave"          -> textContent
   *   data-i18n-placeholder="game.foo"  -> placeholder attribute
   *   data-i18n-title="game.bar"        -> title attribute
   *   data-i18n-aria="game.baz"         -> aria-label attribute
   */
  function applyToDOM() {
    var els = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < els.length; i++) {
      var key = els[i].getAttribute('data-i18n');
      var val = t(key);
      if (val !== key) els[i].textContent = val;
    }

    // placeholder
    var phEls = document.querySelectorAll('[data-i18n-placeholder]');
    for (var j = 0; j < phEls.length; j++) {
      var phKey = phEls[j].getAttribute('data-i18n-placeholder');
      var phVal = t(phKey);
      if (phVal !== phKey) phEls[j].setAttribute('placeholder', phVal);
    }

    // title
    var tiEls = document.querySelectorAll('[data-i18n-title]');
    for (var k = 0; k < tiEls.length; k++) {
      var tiKey = tiEls[k].getAttribute('data-i18n-title');
      var tiVal = t(tiKey);
      if (tiVal !== tiKey) tiEls[k].setAttribute('title', tiVal);
    }

    // aria-label
    var arEls = document.querySelectorAll('[data-i18n-aria]');
    for (var l = 0; l < arEls.length; l++) {
      var arKey = arEls[l].getAttribute('data-i18n-aria');
      var arVal = t(arKey);
      if (arVal !== arKey) arEls[l].setAttribute('aria-label', arVal);
    }

    // Set document lang
    if (_locale && _locale.meta) {
      document.documentElement.lang = _locale.meta.bcp47 || _code;
    }
  }

  /** Get the current locale code */
  function getCode() { return _code; }

  /** Get the full locale object */
  function getLocale() { return _locale; }

  /** Set basePath if auto-detection does not work */
  function setBasePath(path) { _basePath = path; }

  // Public API
  var i18n = {
    loadLocale: loadLocale,
    getLang: getLang,
    t: t,
    applyToDOM: applyToDOM,
    getCode: getCode,
    getLocale: getLocale,
    setBasePath: setBasePath
  };

  // Expose globally
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = i18n;
  } else {
    root.SmritiI18n = i18n;
  }

})(typeof window !== 'undefined' ? window : this);
