'use strict';
// npm run package で作ったものが、必要なファイルを欠かさずに起動することを確かめる
const { _electron } = require('playwright-core');
const assert = require('assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { version } = require('../package.json');
const MAC = process.platform === 'darwin';
const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist', `Sauer Paint-${MAC ? `darwin-${process.arch}` : 'win32-x64'}`));
const exe = path.join(dir, ...(MAC ? ['Sauer Paint.app', 'Contents', 'MacOS', 'Sauer Paint'] : ['Sauer Paint.exe']));
const packed = path.join(dir, ...(MAC ? ['Sauer Paint.app', 'Contents', 'Resources'] : ['resources']), 'app');

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sauerpaint-')); // 本物の設定には触らない
  const src = path.join(__dirname, '..', 'src'), files = (d) => fs.readdirSync(d, { recursive: true }).sort();
  assert.deepEqual(files(path.join(packed, 'src')), files(src));
  assert.match(fs.readFileSync(path.join(packed, 'LICENSE'), 'utf8'), /GNU GENERAL PUBLIC LICENSE\s+Version 2/); // 配布物にもライセンスを入れる
  for (const f of ['LICENSE', 'LICENSES.chromium.html']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  if (MAC) {
    const { execFileSync } = require('child_process'), bundle = path.join(dir, 'Sauer Paint.app');
    execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' }); // 署名が壊れていると「壊れているため開けません」になる
    assert.match(execFileSync('sh', ['-c', 'codesign -dv "$1" 2>&1', 'sh', bundle], { encoding: 'utf8' }), /flags=\S*runtime/); // 公証に必要な hardened runtime
    const plist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path.join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }));
    assert.equal(plist.CFBundleIdentifier, 'io.github.atsuoishimoto.sauerpaint');
    assert.deepEqual(plist.CFBundleDocumentTypes.map((t) => t.LSHandlerRank), ['Alternate', 'Owner']);
  }
  for (const [lang, title] of [['ja', 'ファイルを開く'], ['en', 'Open a file']]) {
    const app = await _electron.launch({ executablePath: exe, args: [`--lang=${lang}`], env: { ...process.env, SAUERPAINT_HOME: home } });
    const w = await app.firstWindow(), ended = new Promise((r) => app.process().once('exit', r));
    await w.waitForFunction(() => typeof openPending === 'function');
    assert.equal(await w.innerText('#home-open'), title);
    assert.deepEqual(await app.evaluate(({ app }) => [app.isPackaged, app.getVersion()]), [true, version]);
    await app.evaluate(({ app }) => { setTimeout(() => app.quit(), 50); });
    await ended;
  }
  // ウィンドウの一覧は PowerShell や osascript がスクリプトを直接読むので、ファイルとして置かれていないと動かない
  const app = await _electron.launch({ executablePath: exe, args: ['--shot-window'], env: { ...process.env, SAUERPAINT_HOME: home } });
  const w = await app.firstWindow(), ended = new Promise((r) => app.process().once('exit', r));
  await w.waitForFunction(() => typeof whole === 'function' && Array.isArray(windows));
  if (MAC) { // 署名の制限のもとでも、画面を撮って編集を始められる。Enter で画面全体を選ぶ
    const size = await w.evaluate(() => [img.width, img.height, windows.length]), made = app.waitForEvent('window');
    await w.keyboard.press('Enter').catch(() => {});
    const ed = await made; await ed.waitForFunction(() => typeof openPending === 'function' && base);
    assert.deepEqual(await ed.evaluate(() => [base.width, base.height]), size.slice(0, 2));
    assert.ok(await ed.evaluate(() => { const d = base.getContext('2d').getImageData(0, 0, base.width, base.height).data; return d.some((v, i) => i % 4 < 3 && v !== d[i % 4]); }), '撮った画面が1色になっている');
    console.log('撮影した大きさとウィンドウの数:', size.join(' '));
    await app.evaluate(({ app, BrowserWindow }) => { setTimeout(() => { BrowserWindow.getAllWindows().forEach((b) => b.destroy()); app.quit(); }, 50); });
  } else await w.keyboard.press('Escape').catch(() => {});
  await ended;
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  console.log(`ok Sauer Paint ${version} が起動する`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
