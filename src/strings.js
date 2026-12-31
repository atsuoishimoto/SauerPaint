'use strict';
// 画面側の文字列。中身は locales の JSON にあり、{name} のような部分は vars の値に置き換える
const { lang: LANG, strings: STRINGS } = api.i18n;
function tr(key, vars = {}) {
  if (!(key in STRINGS)) { console.error(`文字列がありません: ${key}`); return key; }
  return STRINGS[key].replace(/\{(\w+)\}/g, (all, name) => vars[name] ?? all);
}
document.documentElement.lang = LANG;
const MAC = api.mac;
document.documentElement.classList.toggle('mac', MAC);
for (const e of document.querySelectorAll('[data-t]')) e.textContent = tr(e.dataset.t);
for (const e of document.querySelectorAll('[data-t-title]')) e.title = tr(e.dataset.tTitle);
for (const e of document.querySelectorAll('[data-t-label]')) e.setAttribute('aria-label', tr(e.dataset.tLabel));
