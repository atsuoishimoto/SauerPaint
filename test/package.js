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
  await w.keyboard.press('Escape').catch(() => {});
  await ended;
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  console.log(`ok Sauer Paint ${version} が起動する`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
