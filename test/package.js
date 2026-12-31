'use strict';
// npm run package で作ったものが、必要なファイルを欠かさずに起動することを確かめる
const { _electron } = require('playwright-core');
const assert = require('assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { version } = require('../package.json');
const dir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist', 'Sauer Paint-win32-x64'));

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sauerpaint-')); // 本物の設定には触らない
  const src = path.join(__dirname, '..', 'src'), files = (d) => fs.readdirSync(d, { recursive: true }).sort();
  assert.deepEqual(files(path.join(dir, 'resources', 'app', 'src')), files(src));
  assert.match(fs.readFileSync(path.join(dir, 'resources', 'app', 'LICENSE'), 'utf8'), /GNU GENERAL PUBLIC LICENSE\s+Version 2/); // 配布物にもライセンスを入れる
  for (const f of ['LICENSE', 'LICENSES.chromium.html']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  for (const [lang, title] of [['ja', 'ファイルを開く'], ['en', 'Open a file']]) {
    const app = await _electron.launch({ executablePath: path.join(dir, 'Sauer Paint.exe'), args: [`--lang=${lang}`], env: { ...process.env, SAUERPAINT_HOME: home } });
    const w = await app.firstWindow(), ended = new Promise((r) => app.process().once('exit', r));
    await w.waitForFunction(() => typeof openPending === 'function');
    assert.equal(await w.innerText('#home-open'), title);
    assert.deepEqual(await app.evaluate(({ app }) => [app.isPackaged, app.getVersion()]), [true, version]);
    await app.evaluate(({ app }) => { setTimeout(() => app.quit(), 50); });
    await ended;
  }
  // ウィンドウの一覧は PowerShell が windows.ps1 を直接読むので、ファイルとして置かれていないと動かない
  const app = await _electron.launch({ executablePath: path.join(dir, 'Sauer Paint.exe'), args: ['--shot-window'], env: { ...process.env, SAUERPAINT_HOME: home } });
  const w = await app.firstWindow(), ended = new Promise((r) => app.process().once('exit', r));
  await w.waitForFunction(() => typeof whole === 'function' && Array.isArray(windows));
  await w.keyboard.press('Escape').catch(() => {});
  await ended;
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  console.log(`ok Sauer Paint ${version} が起動する`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
