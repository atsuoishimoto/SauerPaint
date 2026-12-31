'use strict';
// Mac だけにある動作を確かめる。メニューバー、Dock、Finder からのファイル、画面収録の許可の案内
const { _electron } = require('playwright-core');
const assert = require('assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const ok = (name) => console.log(`ok ${++n} ${name}`);

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sauerpaint-')), src = path.join(__dirname, '..', 'src');
  const picture = path.join(home, '画 像.png'); fs.copyFileSync(path.join(src, 'icon.png'), picture); // 256 x 256
  const app = await _electron.launch({ args: [path.join(__dirname, '..'), '--lang=ja'], env: { ...process.env, SAUERPAINT_HOME: home } });
  const ready = (w) => w.waitForFunction(() => typeof openPending === 'function'), count = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  const added = async (fn) => { const [w] = await Promise.all([app.waitForEvent('window'), fn()]); await ready(w); return w; };
  const ed = await app.firstWindow(); await ready(ed);
  const menu = (...labels) => app.evaluate(({ Menu }, labels) => { let items = Menu.getApplicationMenu().items, item; for (const l of labels) { item = items.find((x) => x.label === l); if (!item) throw new Error(`${l}: ${items.map((x) => x.label)}`); items = item.submenu?.items; } item.click(); }, labels);
  const front = async (w) => { await app.evaluate(({ app }) => app.focus({ steal: true })); await (await app.browserWindow(w)).evaluate((b) => b.focus()); await wait(300); };

  assert.equal(await ed.getAttribute('#save', 'title'), '⌘S'); assert.equal(await ed.getAttribute('#copy', 'title'), '⇧⌘C');
  assert.match(await ed.getAttribute('#redo', 'title'), /⇧⌘Z/);
  assert.ok(!/Ctrl|\bAlt\b/.test(await ed.evaluate(() => JSON.stringify(api.i18n.strings))));
  ok('キーの名前を Mac のもので表示する');

  await app.evaluate(({ app }, f) => app.emit('open-file', { preventDefault() {} }, f), picture);
  await ed.waitForFunction(() => base?.width === 256); assert.equal(await count(), 1);
  const w2 = await added(() => app.evaluate(({ app }, f) => app.emit('open-file', { preventDefault() {} }, f), picture)); await w2.waitForFunction(() => base?.width === 256);
  await w2.close(); await wait(200);
  ok('Finder から渡されたファイルを開く');

  await front(ed);
  const cleared = await ed.evaluate(() => { change(() => { doc.bg = '#112233'; }); return doc.bg; }); assert.equal(cleared, '#112233');
  await menu('編集', '元に戻す'); await ed.waitForFunction(() => doc.bg === null);
  await menu('編集', 'やり直す'); await ed.waitForFunction(() => doc.bg === '#112233');
  assert.equal(await (await app.browserWindow(ed)).evaluate((b) => b.isDocumentEdited()), true);
  await menu('編集', '画像をコピー'); await ed.waitForFunction(() => $('msg').textContent === tr('image.copied'));
  await menu('編集', '貼り付け'); await ed.waitForFunction(() => doc.shapes.length === 1 && doc.shapes[0].type === 'image');
  await ed.evaluate(() => { setTool('text'); startText(20, 20, -1); }); await ed.keyboard.insertText('あいう');
  await menu('編集', 'すべてを選択'); await wait(200); assert.deepEqual(await ed.evaluate(() => [ta.selectionStart, ta.selectionEnd]), [0, 3]);
  await menu('編集', 'コピー'); await wait(200); assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'あいう');
  await ed.keyboard.press('Escape');
  ok('メニューバーから編集でき、文字の入力欄では入力欄に効く');

  { // Mac の標準の文字でも、レイヤー欄の「キャンバス」の大きさが折り返さず、設定画面の行の高さがそろう
    for (const lang of ['ja', 'en']) { // 縦横とも4桁の、いちばん幅を取る数字で確かめる
      const t = JSON.parse(fs.readFileSync(path.join(src, 'locales', `${lang}.json`), 'utf8')), size = t['canvas.size'].replace('{w}', '8888').replace('{h}', '8888');
      const got = await ed.evaluate(([size, change]) => {
        const e = document.querySelector('.basis .size'), b = e.nextElementSibling, keep = [e.textContent, b.textContent]; e.textContent = size; b.textContent = change;
        const r = document.createRange(); r.selectNodeContents(e); const lines = new Set([...r.getClientRects()].map((x) => x.top)).size;
        e.style.whiteSpace = 'nowrap'; const need = r.getBoundingClientRect().width, room = e.parentNode.clientWidth - b.offsetWidth - 4; e.style.whiteSpace = ''; [e.textContent, b.textContent] = keep; return { lines, need, room };
      }, [size, t.change]);
      console.log(lang, JSON.stringify(got)); assert.equal(got.lines, 1, `${size} が折り返す`);
    }
    await menu(...['Sauer Paint', '設定…']); await ed.waitForSelector('#settings-box[open]');
    const mids = await ed.evaluate(() => [$('screen-state').closest('.line').firstElementChild, $('screen-state'), $('screen-open')].map((e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; }));
    assert.ok(Math.max(...mids) - Math.min(...mids) <= 1, mids.join(' ')); await ed.keyboard.press('Escape');
    ok('レイヤー欄と設定画面の行がそろう');
  }

  // 本物のキー操作。画面と、メニューバーの両方で二重に動かないこと。操作の許可がない環境では確かめられない
  const typed = (key, how = '') => execFileSync('osascript', ['-e', `tell application "System Events" to keystroke "${key}" using {command down${how}}`], { stdio: 'pipe', timeout: 10000 });
  await front(ed);
  let allowed = true;
  try { typed('0'); } catch (err) { allowed = false; console.log('skip 本物のキー操作:', String(err.stderr || err).trim()); }
  if (allowed) {
    await ed.evaluate(() => { setTool('select'); change(() => { doc.shapes = [1, 2, 3].map((i) => ({ ...cleanShape({ type: 'rect', x: i, y: i, w: 9, h: 9 }), layer: doc.layers[0].id })); }); change(() => { doc.shapes = doc.shapes.slice(0, 2); }); change(() => { doc.shapes = doc.shapes.slice(0, 1); }); view.focus(); });
    typed('z'); await wait(400); assert.equal(await ed.evaluate(() => doc.shapes.length), 2);
    typed('z', ', shift down'); await wait(400); assert.equal(await ed.evaluate(() => doc.shapes.length), 1);
    const before = await count(); typed('n'); await wait(1500); assert.equal(await count(), before + 1);
    ok('本物のキー操作が1回だけ働く');
  }

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy())); await wait(300);
  assert.equal(await count(), 0);
  const w3 = await added(() => app.evaluate(({ app }) => app.emit('activate', {}, false)));
  await app.evaluate(({ app }) => app.emit('activate', {}, true)); await wait(300); assert.equal(await count(), 1);
  await (await app.browserWindow(w3)).evaluate((b) => b.minimize()); await wait(800);
  await app.evaluate(({ app }) => app.emit('activate', {}, false)); await wait(800); assert.equal(await (await app.browserWindow(w3)).evaluate((b) => b.isMinimized()), false);
  const dock = await app.evaluate(({ app }) => app.dock.getMenu().items.map((i) => i.label)); assert.deepEqual(dock, ['新しいウィンドウ', 'クリップボードから作成', 'スクリーンショット(ウィンドウ)', 'スクリーンショット(四角形)']);
  ok('ウィンドウをすべて閉じても残り、Dock から開ける');

  // 許可がないときは案内を出し、撮影は始めない
  await app.evaluate(({ dialog, shell, systemPreferences, desktopCapturer }) => {
    globalThis.log = []; systemPreferences.getMediaAccessStatus = () => 'denied'; desktopCapturer.getSources = () => new Promise(() => {});
    dialog.showMessageBox = async (o) => { log.push(o.message); return { response: 0 }; }; shell.openExternal = async (u) => { log.push(u); };
  });
  await menu('ファイル', 'スクリーンショット(ウィンドウ)'); await wait(300);
  assert.deepEqual(await app.evaluate(() => log), ['スクリーンショットを撮るには、「画面収録」の許可が必要です。', 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture']);
  assert.equal(await count(), 1); assert.equal(await (await app.browserWindow(w3)).evaluate((b) => b.isVisible()), true);
  ok('画面収録の許可がなければ、案内を出す');
  await app.evaluate(({ app }) => { setTimeout(() => app.quit(), 50); }); await wait(1000);
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
