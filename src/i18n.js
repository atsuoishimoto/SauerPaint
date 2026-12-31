'use strict';
// 画面に出す文字列。Windows の表示言語が日本語なら日本語、それ以外は英語にする。--lang=ja か --lang=en を付けて起動すると変えられる
const { app } = require('electron');
const MAC = process.platform === 'darwin';
let now = null;
// 文字列の中のキーの名前を Mac のものにする。Ctrl+Shift+S は ⇧⌘S になる
const macKeys = (text) => text.replaceAll('Ctrl+Y', 'Ctrl+Shift+Z').replace(/Ctrl\+(Shift\+)?/g, (_all, shift) => `${shift ? '⇧' : ''}⌘`).replace(/\bAlt(?![a-z])/g, 'Option');
function i18n() { // 言語がわかるのは、アプリの準備ができてから
  if (now) return now;
  // Mac の getLocale は --lang を反映しないことがあるので、指定と OS の設定を直接見る
  const locale = MAC ? app.commandLine.getSwitchValue('lang') || app.getPreferredSystemLanguages()[0] || '' : app.getLocale();
  const lang = /^ja\b/i.test(locale) ? 'ja' : 'en', strings = require(`./locales/${lang}.json`);
  return now = { lang, strings: MAC ? Object.fromEntries(Object.entries(strings).map(([k, v]) => [k, macKeys(v)])) : strings };
}
const tr = (key) => i18n().strings[key] ?? key;
module.exports = { i18n, tr };
