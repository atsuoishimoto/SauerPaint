'use strict';
// 画面に出す文字列。Windows の表示言語が日本語なら日本語、それ以外は英語にする。--lang=ja か --lang=en を付けて起動すると変えられる
const { app } = require('electron');
let now = null;
function i18n() { // 言語がわかるのは、アプリの準備ができてから
  if (now) return now;
  const lang = /^ja\b/i.test(app.getLocale()) ? 'ja' : 'en';
  return now = { lang, strings: require(`./locales/${lang}.json`) };
}
const tr = (key) => i18n().strings[key] ?? key;
module.exports = { i18n, tr };
