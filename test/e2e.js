'use strict';
// 実際にアプリを起動して一通り操作する。Linuxでは xvfb 上で:
//   xvfb-run -s "-screen 0 1600x1000x24" npm test
const { _electron } = require('playwright-core');
const assert = require('assert/strict');
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, 'out', process.env.SCALE || '1');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MAC = process.platform === 'darwin';
let n = 0;
const ok = (name) => console.log(`ok ${++n} ${name}`);

const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
{ // 日本語と英語の文字列がそろい、コードの中に直接書いた文字列が残っていないこと
  const src = path.join(__dirname, '..', 'src'), load = (l) => JSON.parse(fs.readFileSync(path.join(src, 'locales', `${l}.json`), 'utf8')), ja = load('ja'), en = load('en');
  const slots = (o) => Object.entries(o).map(([k, v]) => [k, (v.match(/\{\w+\}/g) || []).sort()]);
  assert.deepEqual(slots(en), slots(ja)); assert.deepEqual(Object.keys(en).filter((k) => !en[k] || JP.test(en[k])), []);
  for (const f of fs.readdirSync(src).filter((x) => /\.(js|html)$/.test(x))) {
    const text = fs.readFileSync(path.join(src, f), 'utf8').replace(/\/\*.*?\*\/|(^|[\s;{])\/\/.*$/gm, '').replace(/console\.error\(.*?\)/g, '');
    assert.deepEqual(text.split('\n').filter((l) => JP.test(l)), [], f);
    for (const [, k] of text.matchAll(/(?:\btr\('|data-t(?:-\w+)?=")([\w.]+)['"]/g)) assert.ok(k in ja, `${f}: ${k}`);
  }
  ok('日本語と英語の文字列がそろっている');
}

(async () => {
  // 本物の設定とキャッシュには触らない
  const home = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sauerpaint-'));
  const roaming = path.join(home, 'Roaming', 'Sauer Paint'), cache = path.join(home, 'Temp', 'Sauer Paint');
  let lang = 'ja'; // Windows の表示言語によらず、日本語で確かめる
  const appArgs = (...extra) => [process.env.APP || path.join(__dirname, '..'), ...(process.platform === 'linux' ? ['--no-sandbox', '--force-device-scale-factor=' + (process.env.SCALE || 1)] : []), `--lang=${lang}`, ...extra];
  // レジストリの本物の登録には触らない
  const classes = `HKCU\\Software\\SauerPaintTest-${process.pid}`, env = { ...process.env, SAUERPAINT_CLASSES: classes, SAUERPAINT_HOME: home };
  const launch = async (...extra) => {
    const a = await _electron.launch({ args: appArgs(...extra), env });
    // テスト中に本物のマウスが動いても操作に混ざらないようにする。Playwright の操作は画面に直接届く
    await a.evaluate(({ app, BrowserWindow }) => { const off = (w) => w.setIgnoreMouseEvents(true); BrowserWindow.getAllWindows().forEach(off); app.on('browser-window-created', (_e, w) => off(w)); });
    return a;
  };
  let app = await launch();
  const errors = [];
  const watch = (p) => { p.on('pageerror', (e) => errors.push(String(e))); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); };
  app.on('window', watch);
  let ed = await app.firstWindow();
  const answerClose = (how) => app.evaluate(({ dialog }, how) => {
    // 画面の confirm も Electron の中で showMessageBox を使うので、閉じるときの確認だけに答える
    const real = globalThis.realBox ??= dialog.showMessageBox; globalThis.asked = []; globalThis.told = [];
    dialog.showMessageBox = (w, o) => (w?.message?.includes('クリップボードに画像') ? (told.push(w.message), Promise.resolve({ response: 0 })) : !o?.message?.includes('閉じますか') ? real.call(dialog, w, o) : how === 'wait' ? new Promise((r) => asked.push(r)) : Promise.resolve({ response: 0 }));
  }, how);
  await answerClose('close');
  await ed.waitForSelector('#home-open');
  await ed.screenshot({ path: `${out}/home.png` });
  assert.equal(await ed.locator('#home-recent button').count(), 0);
  assert.match(await ed.innerText('#home-about'), /GNU GPL バージョン2またはそれ以降/);
  await app.evaluate(({ shell }) => { globalThis.links = []; shell.openExternal = async (url) => { links.push(url); }; }); // ブラウザーは開かない
  await ed.click('#home-github'); await wait(100); assert.deepEqual(await app.evaluate(() => links), ['https://github.com/atsuoishimoto/SauerPaint']);
  // 見本の画像を貼り付けて始める
  const S = await ed.evaluate(() => devicePixelRatio);
  await ed.evaluate(async (s) => {
    const c = document.createElement('canvas'); c.width = 440 * s; c.height = 340 * s;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#2060c0'; g.fillRect(20 * s, 20 * s, 400 * s, 300 * s);
    g.fillStyle = '#fff'; g.font = `${22 * s}px sans-serif`; ['請求書プレビュー', '顧客番号 4821-7730', '合計 128,400円'].forEach((t, i) => g.fillText(t, 40 * s, (62 + i * 31) * s));
    await api.copyImage(new Uint8Array(await (await new Promise((r) => c.toBlob(r))).arrayBuffer()));
  }, S);
  await ed.keyboard.press('ControlOrMeta+v');
  await ed.waitForFunction(() => base);
  const px = await ed.evaluate((s) => {
    const g = base.getContext('2d'), q = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
    return { w: base.width, h: base.height, a: q(19 * s, 19 * s), b: q(20 * s, 20 * s), c: q(420 * s - 1, 320 * s - 1), d: q(420 * s, 320 * s) };
  }, S);
  assert.deepEqual(px, { w: 440 * S, h: 340 * S, a: [255, 255, 255], b: [32, 96, 192], c: [32, 96, 192], d: [255, 255, 255] });
  ok('起動直後に画像を貼り付けて始められる');

  // 画像座標で操作する補助
  const pt = (x, y) => ed.evaluate(([x, y]) => { const r = view.getBoundingClientRect(); return [r.left + x * zoom + ox, r.top + y * zoom + oy]; }, [x * S, y * S]);
  const dragTo = async (x1, y1, x2, y2) => { const a = await pt(x1, y1), b = await pt(x2, y2); await ed.mouse.move(...a); await ed.mouse.down(); await ed.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); await ed.mouse.move(...b); await ed.mouse.up(); };
  const key = (k) => ed.keyboard.press(k);
  const shapes = () => ed.evaluate(() => doc.shapes);
  const near = (a, b) => assert.ok(Math.abs(a - b) <= 2 * S, `${a} ≒ ${b}`);

  await key('r'); await dragTo(35, 145, 160, 185);
  await key('a'); await dragTo(300, 250, 170, 170);
  await key('m'); await dragTo(135, 68, 260, 98);
  await key('h'); await dragTo(45, 118, 200, 118);
  await key('p'); await dragTo(40, 220, 120, 240);
  await key('o'); await dragTo(250, 40, 330, 65);
  await key('l'); await dragTo(40, 260, 120, 260);
  await key('t'); { const p = await pt(250, 270); await ed.mouse.click(...p); }
  await wait(50); await ed.keyboard.insertText('ここを押す'); await key('Enter'); await ed.keyboard.insertText('2行目'); await key('ControlOrMeta+Enter');
  let s = await shapes();
  assert.deepEqual(s.map((x) => x.type), ['rect', 'arrow', 'mosaic', 'marker', 'pen', 'ellipse', 'line', 'text']);
  assert.equal(s[7].text, 'ここを押す\n2行目');
  ok('全種類の図形を描ける');

  await key('v'); { const p = await pt(75, 145); await ed.mouse.click(...p); }
  assert.deepEqual(await ed.evaluate(() => [...sel]), [0]);
  await dragTo(75, 145, 95, 155);
  s = await shapes(); near(s[0].x, 55 * S); near(s[0].y, 155 * S);
  await dragTo(180, 195, 220, 205);
  s = await shapes(); near(s[0].w, 165 * S); near(s[0].h, 50 * S);
  await ed.click('.sw[data-c="#ffff00"]');
  assert.equal((await shapes())[0].border, '#ffff00');
  await key('ArrowRight'); near((await shapes())[0].x, 56 * S);
  ok('配置後に選択・移動・サイズ・色を変更できる');

  { const t = (await shapes())[7]; const p = await pt(t.x / S + 20, t.y / S + 15); await ed.mouse.dblclick(...p); }
  await wait(50); await key(MAC ? 'Meta+ArrowDown' : 'Control+End'); await ed.keyboard.insertText('です'); await key('Escape');
  assert.equal((await shapes())[7].text, 'ここを押す\n2行目です');
  ok('文字を打ち直せる');

  const beforeUndo = await ed.evaluate(() => snap());
  for (let i = 0; i < 30; i++) await key('ControlOrMeta+z');
  assert.equal((await shapes()).length, 0);
  for (let i = 0; i < 30; i++) await key('ControlOrMeta+y');
  assert.equal(await ed.evaluate(() => snap()), beforeUndo);
  ok('全部戻して全部やり直すと一致する');

  await key('Escape'); { const p = await pt(56 , 180); await ed.mouse.click(...p); }
  await key('ControlOrMeta+c'); await wait(200); await key('ControlOrMeta+v'); await wait(300);
  assert.equal((await shapes()).length, 9);
  await key('Delete'); assert.equal((await shapes()).length, 8);
  ok('図形のコピー・貼り付け・削除');

  await ed.screenshot({ path: `${out}/editor.png` });
  await key('c'); await dragTo(20, 20, 420, 320);
  await ed.screenshot({ path: `${out}/crop.png` });
  await key('Enter');
  assert.deepEqual(await ed.evaluate(() => doc.crop), { x: 20 * S, y: 20 * S, w: 400 * S, h: 300 * S });
  assert.equal((await shapes()).length, 8);
  ok('切り抜き');

  // 保存先のダイアログだけ差し替える
  await app.evaluate(({ dialog }, dir) => {
    dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: `${dir}/saved.${o.filters[0].extensions[0]}` });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [`${dir}/saved.sauerpaint`] });
  }, out);
  await key('ControlOrMeta+s'); await ed.waitForFunction(() => $('msg').textContent.includes('saved.png'));
  const png = fs.readFileSync(`${out}/saved.png`);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [400 * S, 300 * S]);
  await key('ControlOrMeta+Shift+S'); await ed.waitForFunction(() => $('msg').textContent.includes('saved.sauerpaint'));
  const state = await ed.evaluate(() => snap());
  await ed.evaluate(() => { doc.shapes = []; saved = snap(); });
  await key('ControlOrMeta+o'); await ed.waitForFunction(() => doc.shapes.length === 8);
  assert.deepEqual(JSON.parse(await ed.evaluate(() => snap())), JSON.parse(state));
  assert.equal(JSON.parse(fs.readFileSync(`${out}/saved.sauerpaint`, 'utf8')).app, 'sauerpaint');
  await ed.evaluate(async () => { const t = await api.openFile(), had = snap(), f = new File([t.bytes], 'old.shotedit'); const d = new DataTransfer(); d.items.add(f); view.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); window.had = had; });
  await ed.waitForFunction(() => $('msg').textContent.includes('読み込めませんでした')); assert.equal(await ed.evaluate(() => snap() === window.had), true); // .shotedit は開かない
  assert.equal(await ed.title(), 'Sauer Paint');
  ok('PNG保存、編集データの保存と読み直し');

  const mos = await ed.evaluate(() => { const m = doc.shapes.find((s) => s.type === 'mosaic'), c = mosaicOf(m, base); return [c.canvas.width, c.canvas.height, c.block]; });
  console.log('mosaic blocks:', mos);

  await key('ControlOrMeta+Shift+C'); await ed.waitForFunction(() => $('msg').textContent.includes('コピーしました'));
  const clip = await ed.evaluate(async () => { const c = await api.readClipboard(); const b = await createImageBitmap(new Blob([c.bytes])); return [c.kind, b.width, b.height]; });
  assert.deepEqual(clip, ['image', 400 * S, 300 * S]);
  ok('画像をクリップボードへコピーし、読み戻せる');

  // ---------- 0.2.0 の機能 ----------
  await ed.evaluate(() => change(() => { doc.shapes = []; doc.crop = fullCrop(); })); await key('v');
  const range = (id, v) => ed.evaluate(([id, v]) => { const e = $(id); e.value = v; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); }, [id, String(v)]);
  // 書き出し結果の1点の色（座標は拡大率1のときの画像座標）
  const color = (x, y) => ed.evaluate(async ([x, y]) => {
    const b = await createImageBitmap(new Blob([await renderPng()])), c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
    const g = c.getContext('2d'); g.drawImage(b, 0, 0); return [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
  }, [x * S, y * S]);
  const same = (a, b, tol = 3) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= tol), `${a} ≒ ${b}`);
  const BLUE = [32, 96, 192];

  await key('r'); await dragTo(200, 200, 300, 280);
  await ed.click('[data-target=bg]'); await ed.click('.sw[data-c="#ffffff"]'); await ed.click('[data-target=border]'); await ed.click('.sw.none'); await range('p-opacity', 50); await range('p-radius', 60 * S);
  same(await color(250, 240), [144, 176, 224]); same(await color(202, 202), BLUE);
  ok('不透明度と角丸');

  await key('a'); await dragTo(60, 300, 180, 300);
  await range('p-width', 12); await range('p-opacity', 50);
  same(await color(100, 300), await color(180 - 25 / S, 300));
  same(await color(100, 300), await color(180 - 38 * 0.7 / S, 300));
  for (const h of ['open', 'diamond', 'circle', 'bar', 'none', 'triangle']) { await ed.selectOption('#p-start', h); assert.equal((await shapes()).at(-1).start, h); await color(1, 1); }
  same(await color(60 + 20 / S, 300 + 5 / S), await color(100, 300));
  ok('矢印の両端の形を指定でき、半透明でも重なりが濃くならない');

  await ed.evaluate(() => change(() => { doc.shapes = ['#e5262b', '#1fa34a', '#1769e0'].map((color, i) => cleanShape({ type: 'rect', x: 200 + i, y: 200, w: 100, h: 80, color, fill: true, layer: doc.layers[0].id })); sel = new Set([0]); }));
  await key('v'); await ed.evaluate(() => { sel = new Set([0]); refresh(); });
  const order = async () => (await shapes()).map((x) => x.color[1]).join('');
  assert.equal(await order(), 'e11'); const cs = async () => (await shapes()).map((x) => ({ '#e5262b': 'R', '#1fa34a': 'G', '#1769e0': 'B' })[x.color]).join('');
  const order1 = async (to) => { await ed.locator('.item[aria-pressed=true]').click({ button: 'right' }); await ed.click(`[data-order=${to}]`); };
  assert.equal(await ed.locator('#p-front').count(), 0);
  await order1('up'); assert.equal(await cs(), 'GRB');
  await order1('front'); assert.equal(await cs(), 'GBR');
  await key('ControlOrMeta+['); assert.equal(await cs(), 'GRB');
  await order1('back'); assert.equal(await cs(), 'RGB');
  assert.deepEqual(await ed.evaluate(() => [...sel]), [0]);
  // 画像の上で右クリック：いちばん上の青が選ばれ、前面への2つは押せない
  await ed.mouse.click(...await pt(250 / S, 240 / S), { button: 'right' });
  assert.deepEqual(await ed.evaluate(() => [[...sel], [...menu.querySelectorAll('button')].map((b) => b.disabled)]), [[2], [true, true, false, false]]);
  await ed.screenshot({ path: `${out}/menu.png` });
  await key('ArrowDown'); await key('Enter'); assert.equal(await cs(), 'RBG');
  await ed.mouse.click(...await pt(250 / S, 240 / S), { button: 'right' }); await key('Escape'); assert.equal(await ed.evaluate(() => menu.hidden), true);
  await ed.mouse.click(...await pt(20, 320), { button: 'right' }); assert.equal(await ed.evaluate(() => menu.hidden), true);
  await key('ControlOrMeta+z'); assert.equal(await cs(), 'RGB');
  ok('描画順の4操作');

  await ed.evaluate(() => change(() => { doc.shapes = []; }));
  const click = async (x, y, o) => ed.mouse.click(...await pt(x, y), o);
  await key('b'); await dragTo(60, 200, 60, 140); await dragTo(200, 200, 200, 260); await click(320, 200); await key('Enter');
  let b = (await shapes()).at(-1);
  assert.equal(b.type, 'bezier'); assert.equal(b.nodes.length, 3); near(b.nodes[0].oy, 140 * S); near(b.nodes[1].iy, 140 * S);
  await ed.screenshot({ path: `${out}/bezier.png` });
  await key('v'); await click(320, 200);
  await dragTo(200, 200, 210, 180); b = (await shapes()).at(-1); near(b.nodes[1].x, 210 * S); near(b.nodes[1].oy, 240 * S);
  await dragTo(210, 240, 270, 180); b = (await shapes()).at(-1); near(b.nodes[1].iy, 180 * S); near(b.nodes[1].ix, 150 * S);
  await ed.mouse.dblclick(...await pt(320, 200)); b = (await shapes()).at(-1); assert.ok(b.nodes[2].ix !== b.nodes[2].x);
  const mid = await ed.evaluate((s) => { const g = splitSeg(segsOf(doc.shapes.at(-1).nodes)[0], .5)[0][3]; return [g[0] / s, g[1] / s]; }, S);
  await ed.mouse.dblclick(...await pt(...mid)); assert.equal((await shapes()).at(-1).nodes.length, 4);
  await ed.keyboard.down('Alt'); await click(...mid); await ed.keyboard.up('Alt'); assert.equal((await shapes()).at(-1).nodes.length, 3);
  await key('b'); await click(100, 260); await click(200, 260); await click(150, 310); await click(100, 260);
  b = (await shapes()).at(-1); assert.equal(b.closed, true); assert.equal(b.nodes.length, 3);
  await key('Escape'); await key('b'); await click(300, 100); await click(330, 120); await ed.mouse.dblclick(...await pt(360, 100));
  assert.equal((await shapes()).at(-1).nodes.length, 3); assert.equal(await ed.evaluate(() => path), null);
  ok('ベジエ曲線を描き、点とハンドルを編集できる');

  await ed.evaluate(() => change(() => { doc.shapes = []; })); await key('v');
  await key('r'); await dragTo(50, 40, 150, 120);                                   // レイヤー1
  await ed.evaluate(() => change(() => Object.assign(doc.shapes[0], { bg: '#ffffff', border: null, radius: 0, opacity: 100 })));
  await ed.click('#layer-add'); await dragTo(100, 80, 220, 160);                     // レイヤー2
  await ed.evaluate(() => change(() => Object.assign(doc.shapes[1], { bg: '#111111', border: null, radius: 0, opacity: 100 })));
  same(await color(120, 100), [17, 17, 17]);
  await range('layer-opacity', 50); same(await color(120, 100), [136, 136, 136]);
  await ed.click('#layer-down'); same(await color(120, 100), [255, 255, 255]); await ed.click('#layer-up');
  await ed.click('.layer.on [data-toggle=visible]'); same(await color(200, 140), BLUE);
  const cnt = (await shapes()).length; await dragTo(250, 200, 300, 250); assert.equal((await shapes()).length, cnt);
  await ed.click('.layer.on [data-toggle=visible]'); await ed.click('.layer.on [data-toggle=locked]');
  await key('v'); await click(200, 140); assert.equal(await ed.evaluate(() => sel.size), 0);
  await ed.click('.layer.on [data-toggle=locked]'); await click(200, 140); assert.equal(await ed.evaluate(() => sel.size), 1);
  await ed.dblclick('.layer.on .name'); await ed.keyboard.insertText('<b>注釈</b>'); await key('Enter');
  assert.equal(await ed.locator('.layer.on .name').innerText(), '<b>注釈</b>');
  await ed.selectOption('#p-layer', { index: 1 }); assert.equal(await ed.evaluate(() => new Set(doc.shapes.map((s) => s.layer)).size), 1);
  await key('ControlOrMeta+z');
  ok('レイヤーの追加・不透明度・順序・表示・ロック・名前・図形の移動');

  { // 半透明レイヤーでもモザイクは透けない
    const m = await ed.evaluate(async () => { const l = doc.layers.at(-1); l.opacity = 100; doc.shapes.push(cleanShape({ type: 'mosaic', x: 60, y: 40, w: 200, h: 80, width: 8, layer: l.id }));
      const a = await renderPng(); l.opacity = 30; const b = await renderPng(); doc.shapes.at(-1).x; 
      const px = async (u) => { const i = await createImageBitmap(new Blob([u])), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(62, 42, 60, 30).data; };
      const [x, y] = [await px(a), await px(b)]; const same = x.every((v, i) => v === y[i]); doc.shapes.pop(); l.opacity = 50; return same; });
    assert.equal(m, true);
  }
  ok('半透明のレイヤーでもモザイクの下は見えない');

  await ed.evaluate(() => { change(() => { doc.shapes = []; doc.layers.at(-1).opacity = 100; }); setTool('text'); });
  await ed.click('.sw[data-c="#ff0000"]'); await ed.click('[data-target=bg]'); await ed.click('.sw[data-c="#ffffff"]');
  await click(100, 230); await wait(50); await ed.keyboard.insertText('注意');
  await ed.click('[data-target=border]'); await ed.click('.sw[data-c="#008000"]'); await range('p-borderWidth', Math.round(6 * S)); // スライダーは整数だけ
  await ed.screenshot({ path: `${out}/textedit.png` });
  await key('Escape');
  let tx = (await shapes()).at(-1); assert.deepEqual([tx.text, tx.bg, tx.border, tx.borderWidth], ['注意', '#ffffff', '#008000', Math.round(6 * S)]);
  const box = await ed.evaluate((s) => { const b = bounds(doc.shapes.at(-1)); return { x: b.x / s, y: b.y / s, w: b.w / s, h: b.h / s }; }, S);
  same(await color(box.x + 5, box.y + box.h / 2), [255, 255, 255]); same(await color(box.x, box.y + box.h / 2), [0, 128, 0]);
  await key('v'); await ed.click('[data-target=color]'); await ed.click('.sw[data-c="#000000"]');
  await ed.click('[data-target=bg]'); await ed.click('.sw.none');
  tx = (await shapes()).at(-1); assert.deepEqual([tx.color, tx.bg, tx.border], ['#000000', null, '#008000']);
  same(await color(box.x + 5, box.y + box.h / 2), BLUE);
  await ed.click('.sw[data-c="#ffff00"]'); await range('p-radius', 12 * S); same(await color(box.x, box.y), BLUE, 40);
  await dragTo(box.x + box.w, box.y + box.h, box.x + box.w * 2, box.y + box.h * 2);
  const b2 = await ed.evaluate(() => bounds(doc.shapes.at(-1))); near(b2.x, box.x * S); near(b2.y, box.y * S); near(b2.w, box.w * 2 * S);
  ok('文字の色・背景色・枠線を別々に変えられる');
  { const a = await ed.locator('#props').boundingBox(), l = await ed.locator('#layers').boundingBox(), v = await ed.evaluate(() => innerWidth);
    assert.ok(l.x >= a.x + a.width && Math.abs(l.x + l.width - v) < 1); }
  ok('レイヤーが右端の独立した列に出る');
  await ed.evaluate(() => change(() => { doc.shapes.push(cleanShape({ type: 'rect', x: 5, y: 5, w: 20, h: 20, layer: doc.layers[0].id })); }));

  const st = await ed.evaluate(() => snap());
  await key('ControlOrMeta+Shift+S'); await wait(500); await ed.evaluate(() => { doc.shapes = []; saved = snap(); });
  await key('ControlOrMeta+o'); await ed.waitForFunction(() => doc.shapes.length === 2);
  assert.deepEqual(JSON.parse(await ed.evaluate(() => snap())), JSON.parse(st));
  ok('レイヤーつきの編集データを読み直せる');

  // ---------- 0.5.0 画像の貼り付け ----------
  await ed.evaluate(() => { change(() => { doc.shapes = []; }); setTool('select'); });
  // 左半分が赤、右半分が緑の 80x40 の画像
  const two = (w, h) => ed.evaluate(async ([w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#ff0000'; g.fillRect(0, 0, w / 2, h); g.fillStyle = '#00ff00'; g.fillRect(w / 2, 0, w / 2, h);
    const u = new Uint8Array(await (await new Promise((r) => c.toBlob(r))).arrayBuffer()); window.testPng = u; return [...u]; }, [w, h]);
  const bytes = await two(80 * S, 40 * S); fs.writeFileSync(`${out}/two.png`, Buffer.from(bytes));
  await ed.evaluate(() => api.copyImage(window.testPng)); await wait(200);
  await key('ControlOrMeta+v'); await ed.waitForFunction(() => doc.shapes.length === 1);
  let im = (await shapes())[0]; assert.deepEqual([im.type, im.w, im.h], ['image', 80 * S, 40 * S]); assert.equal(await ed.evaluate(() => base.width), 440 * S);
  const place = (x, y, w, h) => ed.evaluate(([x, y, w, h]) => change(() => Object.assign(doc.shapes[0], { x, y, w, h })), [x, y, w, h].map((v) => v * S));
  await place(100, 200, 80, 40);
  same(await color(110, 220), [255, 0, 0]); same(await color(170, 220), [0, 255, 0]);
  await dragTo(140, 220, 160, 230); im = (await shapes())[0]; near(im.x, 120 * S); near(im.y, 210 * S);
  await dragTo(200, 250, 280, 260); im = (await shapes())[0]; near(im.w / im.h * 10, 20); near(im.w, 160 * S);
  await ed.keyboard.down('Shift'); await dragTo(280, 290, 280, 310); await ed.keyboard.up('Shift'); im = (await shapes())[0]; near(im.w, 160 * S); near(im.h, 100 * S);
  await ed.click('#p-natural'); im = (await shapes())[0]; assert.deepEqual([im.w, im.h], [80 * S, 40 * S]);
  ok('画像を貼り付け、移動と変形（比率固定・自由・元の大きさ）ができる');

  await place(100, 200, 80, 40);
  await range('p-opacity', 50); same(await color(110, 220), [144, 48, 96]);
  await ed.click('.sw[data-c="#ffffff"]'); await range('p-borderWidth', 6 * S); same(await color(100, 220), [144, 176, 224]);
  await range('p-opacity', 100); await range('p-radius', 0);
  await ed.evaluate((s) => change(() => { doc.shapes.push(cleanShape({ type: 'mosaic', x: 104 * s, y: 204 * s, w: 72 * s, h: 32 * s, width: 24 * s, layer: doc.shapes[0].layer })); }), S);
  { const p = await color(140, 220); assert.ok(p[2] < 20 && p[0] > 60 && p[1] > 60, String(p)); }
  await ed.evaluate(() => { doc.layers.at(-1).opacity = 50; }); { const p = await color(140, 220); assert.ok(p[2] > 60 && p[2] < 130, String(p)); }
  await ed.evaluate(() => { doc.layers.at(-1).opacity = 100; });
  ok('貼った画像に不透明度・枠線・モザイクが効く');

  await key('ControlOrMeta+z'); await key('ControlOrMeta+y'); assert.equal((await shapes()).length, 2);
  await key('ControlOrMeta+a'); await key('ControlOrMeta+c'); await wait(200); assert.deepEqual(await app.evaluate(async ({ clipboard }) => (await clipboard.read()).flatMap((i) => i.types)), ['electron application/osclipboard;format="SauerPaint.Shapes.v1"']); /* 独自の形式だけを置く */ await key('ControlOrMeta+v'); await ed.waitForFunction(() => doc.shapes.length === 4);
  { // 形式の版が違うものは貼り付けない
    const putShapes = (v) => app.evaluate(async ({ clipboard, ClipboardItem }, v) => { const f = `electron application/osclipboard;format="SauerPaint.Shapes.${v}"`; await clipboard.write([new ClipboardItem({ [f]: new Blob(['{"shapes":[{"type":"rect","x":1,"y":1,"w":9,"h":9}]}'], { type: f }) })]); }, v);
    await putShapes('v2'); await key('ControlOrMeta+v'); await ed.waitForFunction(() => $('msg').textContent === tr('clip.nothing')); assert.equal((await shapes()).length, 4);
    await putShapes('v1'); await key('ControlOrMeta+v'); await ed.waitForFunction(() => doc.shapes.length === 5); await key('ControlOrMeta+z'); assert.equal((await shapes()).length, 4);
  }
  const im4 = await ed.evaluate(() => snap());
  await key('ControlOrMeta+Shift+S'); await wait(600);
  await ed.evaluate(() => { doc.shapes = []; saved = snap(); });
  await key('ControlOrMeta+o'); await ed.waitForFunction(() => doc.shapes.length === 4);
  assert.deepEqual(JSON.parse(await ed.evaluate(() => snap())), JSON.parse(im4)); assert.equal(await ed.evaluate(() => assets.size), 1);
  { const p = await color(150, 240); assert.ok(p[2] < 20 && p[0] + p[1] > 150, String(p)); }
  ok('貼った画像の取り消し・複写・編集データへの保存');

  await ed.evaluate(() => { change(() => { doc.shapes = []; }); });
  { const p = await pt(300, 100); await ed.evaluate(([x, y]) => { const d = new DataTransfer(); d.items.add(new File([window.testPng], 'a.png', { type: 'image/png' })); view.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d, clientX: x, clientY: y })); }, p); }
  await ed.waitForFunction(() => doc.shapes.length === 1); im = (await shapes())[0]; near(im.x + im.w / 2, 300 * S); near(im.y + im.h / 2, 100 * S);
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, `${out}/two.png`);
  await two(2000, 1000); await ed.evaluate(() => placeImage(new Blob([window.testPng]))); im = (await shapes()).at(-1); assert.ok(im.w <= 440 * S && Math.abs(im.w / im.h - 2) < 0.02);
  await ed.click('[data-tool=image]'); await ed.waitForFunction(() => doc.shapes.length === 3);
  await ed.evaluate(() => placeImage(new Blob(['x']))); assert.equal((await shapes()).length, 3);
  ok('ドロップとファイル選択で置け、大きい画像は縮小し、壊れた画像は無視する');

  await ed.evaluate(() => { const c = document.createElement('canvas'); c.width = 260; c.height = 176; const g = c.getContext('2d'); g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 260, 176); g.fillStyle = '#17324d'; [60, 100, 80, 130].forEach((h, i) => g.fillRect(28 + i * 54, 160 - h, 38, h)); assets.clear(); assets.set('sample', c); doc.shapes = []; });
  // ---------- 0.8.0 文字の貼り付けとフォント ----------
  assert.equal(await ed.locator('[data-tool=image]').innerText(), '画像');
  const clipText = (t) => app.evaluate(({ clipboard }, t) => clipboard.writeText(t), t);
  await ed.evaluate(() => { change(() => { doc.shapes = []; }); setTool('select'); style.size = 20; });
  await clipText('一行目\r\n二行目\n'); await key('ControlOrMeta+v'); await ed.waitForFunction(() => doc.shapes.length === 1);
  let pt1 = (await shapes())[0]; assert.deepEqual([pt1.type, pt1.text], ['text', '一行目\n二行目']);
  await clipText('とても長い文章を貼り付けたときは画像の幅に合わせて折り返します。'.repeat(3)); await key('ControlOrMeta+v'); await ed.waitForFunction(() => doc.shapes.length === 2);
  assert.equal(await ed.evaluate(() => { const b = bounds(doc.shapes[1]), c = doc.crop; return doc.shapes[1].text.includes('\n') && b.x >= c.x && b.x + b.w <= c.x + c.w; }), true);
  await app.evaluate(({ clipboard, ClipboardItem }, png) => clipboard.write([new ClipboardItem({ 'text/plain': 'x', 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })]), bytes);
  await key('ControlOrMeta+v'); await ed.waitForFunction(() => doc.shapes.length === 3); assert.equal((await shapes())[2].type, 'image');
  ok('クリップボードが文字なら文字、画像なら画像として貼る');

  await ed.evaluate(() => { change(() => { doc.shapes = doc.shapes.slice(0, 1); }); sel = new Set([0]); refresh(); });
  const found = await ed.evaluate(() => fonts); console.log('fonts:', found.length, found.slice(0, 5));
  const mono = found.find((f) => /mono|consolas|courier/i.test(f)) || found.at(-1);
  const w0 = await ed.evaluate(() => { change(() => { doc.shapes[0].text = 'iiiiiiiiii'; }); return bounds(doc.shapes[0]).w; });
  await ed.selectOption('#p-font', mono); assert.equal((await shapes())[0].font, mono);
  const w1 = await ed.evaluate(() => bounds(doc.shapes[0]).w); assert.ok(w1 > w0 * 1.3, `${w0} → ${w1}`);
  await ed.uncheck('#p-bold'); await ed.check('#p-italic'); let f1 = (await shapes())[0]; assert.deepEqual([f1.bold, f1.italic], [false, true]);
  await ed.evaluate(() => { const s = doc.shapes[0]; startText(s.x, s.y, 0); }); await wait(60);
  assert.deepEqual(await ed.evaluate(() => [ta.style.fontFamily.includes(doc.shapes[0].font), ta.style.fontStyle, ta.style.fontWeight]), [true, 'italic', '400']);
  await key('Escape');
  assert.deepEqual(await ed.evaluate(() => cleanShape(doc.shapes[0])), (await shapes())[0]);
  assert.equal(await ed.evaluate(() => cleanShape({ type: 'text', text: 'a', font: 'A"; x\\' }).font), 'A; x');
  await ed.evaluate(() => { style.by.text = {}; });
  ok('文字のフォント・太字・斜体を変えられる');

  // ---------- 吹き出し ----------
  await ed.evaluate(() => { change(() => { doc.shapes = []; }); style.color = '#ff0000'; style.width = 4; style.size = 20 * devicePixelRatio; });
  { const undos = await ed.evaluate(() => undoStack.length);
    await key('s'); await dragTo(100, 60, 260, 120); await wait(60);
    await ed.keyboard.insertText('ここを押してください。次にOK'); await ed.screenshot({ path: `${out}/balloon-edit.png` });
    // 入力欄と描いた結果で、折り返す位置がそろう
    const rows = (text) => ed.evaluate((text) => { ta.value = text; layoutText(); const h = ta.style.height; ta.style.height = '0'; const n = Math.round((ta.scrollHeight) / (editing.style.size * zoom * LINE_H)); ta.style.height = h; return [n, balloonBody({ ...editing.style, text }).lines.length]; }, text);
    for (const t of ['ここを押してください。次にOK', 'Press the OK button to continue, then wait', '「設定」を開き、（詳細）の「チェック」を外します。', 'averyveryverylongwordwithoutspaces', 'あ\n\nい']) { const [a, b] = await rows(t); assert.equal(a, b, t); }
    await rows('ここを押してください。次にOK'); await key('Escape');
    let q = (await shapes())[0]; assert.deepEqual([q.type, q.text, q.color, q.bg, q.border], ['balloon', 'ここを押してください。次にOK', '#000000', '#ffffff', '#ff0000']);
    assert.ok(await ed.evaluate(() => { const s = doc.shapes[0], b = bounds(s); return b.h > s.h && s.tip[1] >= b.y + b.h + s.size - 1; })); // 本体が広がっても、しっぽは隠れない
    assert.equal(await ed.evaluate(() => undoStack.length), undos + 1); // 描くことと入力で1回
    assert.deepEqual(await ed.evaluate(() => cleanShape(doc.shapes[0])), q);
    // しっぽの先を動かす。本体は動かない
    await dragTo(q.tip[0] / S, q.tip[1] / S, 180, 250); let r = (await shapes())[0]; near(r.tip[0], 180 * S); near(r.tip[1], 250 * S); assert.deepEqual([r.x, r.y, r.w, r.h], [q.x, q.y, q.w, q.h]);
    same(await color(180, 150), [255, 255, 255]); same(await color(180, 200), [255, 255, 255]); same(await color(130, 200), BLUE);
    await ed.screenshot({ path: `${out}/balloon.png` });
    // 本体の変形では先は動かず、移動では一緒に動く
    await key('v'); await click(180, 200); assert.equal(await ed.evaluate(() => sel.size), 1); // しっぽもつかめる
    const e = await ed.evaluate((s) => { const b = bounds(doc.shapes[0]); return [(b.x + b.w) / s, (b.y + b.h / 2) / s]; }, S);
    await dragTo(...e, e[0] + 40, e[1]); r = (await shapes())[0]; near(r.w, 200 * S); near(r.tip[0], 180 * S);
    await dragTo(180, 200, 190, 190); r = (await shapes())[0]; near(r.x, 110 * S); near(r.tip[0], 190 * S); near(r.tip[1], 240 * S);
    for (const [x, y] of [[20, 90], [420, 90], [200, 20]]) { await ed.evaluate(([x, y]) => change(() => { doc.shapes[0].tip = [x, y]; }), [x * S, y * S]); const b = await ed.evaluate(() => bounds(doc.shapes[0])); same(await color((x * S + Math.min(Math.max(x * S, b.x), b.x + b.w)) / 2 / S, (y * S + Math.min(Math.max(y * S, b.y), b.y + b.h)) / 2 / S), [255, 255, 255]); }
    // 長い文字は下に広がり、縮めても文字は切れない
    const h0 = await ed.evaluate(() => bounds(doc.shapes[0]).h);
    await ed.mouse.dblclick(...await pt(200, 80)); await wait(60); await key('ControlOrMeta+a'); await ed.keyboard.insertText('長い文字を入れる。'.repeat(8)); await key('Escape');
    assert.ok(await ed.evaluate(() => bounds(doc.shapes[0]).h) > h0); assert.equal((await shapes()).length, 1);
    // 背景と枠線を両方なしにはできない
    await ed.click('[data-target=border]'); await ed.click('.sw.none'); await ed.click('[data-target=bg]'); await ed.click('.sw.none');
    r = (await shapes())[0]; assert.deepEqual([r.bg, r.border], ['#ffffff', null]);
    // 文字を消しても吹き出しは残る
    await ed.mouse.dblclick(...await pt(200, 80)); await wait(60); await key('ControlOrMeta+a'); await key('Delete'); await key('Escape'); assert.equal((await shapes())[0].text, '');
    await ed.evaluate(() => { style.by.balloon = {}; style.size = 20; });
  }
  ok('吹き出しを描いて文字を入れ、しっぽの向きと大きさを変えられる');

  // ---------- 色ボタンと、四角の枠線・背景 ----------
  await ed.evaluate(() => { change(() => { doc.shapes = []; }); style.by.rect = {}; window.picks = 0; HTMLInputElement.prototype.showPicker = () => { window.picks++; }; });
  await key('r'); await dragTo(100, 200, 200, 280);
  assert.deepEqual(await ed.locator('.sw[data-i]').evaluateAll((l) => l.map((b) => b.dataset.c)), ['#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080', '#800080', '#ffffff', '#c0c0c0', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff']);
  await ed.click('[data-target=border]'); await ed.click('.sw[data-c="#ff0000"]'); await range('p-width', 8);
  await ed.click('[data-target=bg]'); await ed.click('.sw[data-c="#ffff00"]');
  let rc = (await shapes())[0]; assert.deepEqual([rc.border, rc.bg, rc.width], ['#ff0000', '#ffff00', 8]);
  same(await color(100, 240), [255, 0, 0]); same(await color(150, 240), [255, 255, 0]);
  await range('p-opacity', 50); same(await color(100 + 2 / S, 240), await color(100 - 2 / S, 240)); // 重なりが濃くならない
  await range('p-opacity', 100);
  await ed.click('.sw.none'); await ed.click('[data-target=border]'); await ed.click('.sw.none');
  rc = (await shapes())[0]; assert.deepEqual([rc.border, rc.bg], ['#ff0000', null]); // 両方なしにはならない
  assert.deepEqual(await ed.evaluate(() => [{ fill: true }, { fill: false }].map((o) => { const s = cleanShape({ type: 'rect', x: 0, y: 0, w: 9, h: 9, color: '#123456', ...o }); return [s.bg, s.border]; })), [['#123456', null], [null, '#123456']]);
  ok('四角の枠線と背景の色を別々に変えられ、前の版のデータも読める');

  for (const open of [{ button: 'right' }, { clickCount: 2 }]) await ed.locator('.sw[data-i="3"]').click(open);
  assert.equal(await ed.evaluate(() => window.picks), 2); assert.equal(await ed.locator('#menu').isVisible(), false);
  await range('p-slot', '#12ab34');
  assert.equal(await ed.locator('.sw[data-i="3"]').getAttribute('data-c'), '#12ab34'); assert.equal((await shapes())[0].border, '#12ab34');
  await wait(400); assert.equal(JSON.parse(fs.readFileSync(path.join(roaming, 'settings.json'), 'utf8')).palette[3], '#12ab34');
  await ed.screenshot({ path: `${out}/palette.png` });
  await ed.click('#p-colors'); assert.equal(await ed.locator('.sw[data-i="3"]').getAttribute('data-c'), '#808000'); assert.equal(await ed.locator('#p-colors').isVisible(), false);
  ok('16個の色ボタンの色を、それぞれ色ダイアログで変えられる');

  // ---------- 元画像の差し替えとキャンバス ----------
  const image = (w, h, c) => ed.evaluate(async ([w, h, color]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h); return [...new Uint8Array(await (await new Promise((r) => c.toBlob(r))).arrayBuffer())]; }, [w, h, c]);
  const canvasTo = async (w, h, { x = 0.5, y = 0.5, bg } = {}) => {
    await ed.click('[data-act=canvas]'); await ed.fill('#canvas-w', String(w)); await ed.fill('#canvas-h', String(h));
    await ed.click(`#canvas-anchor [data-x="${x}"][data-y="${y}"]`);
    if (bg !== undefined) { if (bg) await ed.evaluate((v) => { $('canvas-bg').value = v; $('canvas-bg').dispatchEvent(new Event('input')); }, bg); else await ed.check('#canvas-clear'); }
    await ed.click('#canvas-box .main');
  };
  // 書き出した画像の1点（rgba）。座標は書き出した画像のピクセル
  const rgba = (x, y) => ed.evaluate(async ([x, y]) => { const b = await createImageBitmap(new Blob([await renderPng()])), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d'); g.drawImage(b, 0, 0); return [b.width, b.height, ...g.getImageData(x, y, 1, 1).data]; }, [x, y]);
  const beforeSwap = await ed.evaluate(() => { const keep = snap(); change(() => { doc.shapes = [{ type: 'rect', x: 50, y: 60, w: 100, h: 80, border: '#ff0000', bg: null }, { type: 'text', x: 300, y: 30, text: '残る' }].map((s) => ({ ...cleanShape(s), layer: doc.layers[0].id })); }); return keep; });
  const kept = await shapes(), oldSize = await ed.evaluate(() => [base.width, base.height]);
  fs.writeFileSync(`${out}/swap.png`, Buffer.from(await image(300, 200, '#00ff00')));
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, `${out}/swap.png`);
  await ed.click('[data-act=replace]'); await ed.click('#menu [data-base=file]'); await ed.waitForFunction(() => base.width === 300);
  assert.deepEqual(await shapes(), kept); assert.deepEqual(await rgba(5, 5), [300, 200, 0, 255, 0, 255]);
  await key('ControlOrMeta+z'); assert.deepEqual(await ed.evaluate(() => [base.width, base.height, doc.crop.w, doc.crop.h]), [...oldSize, ...oldSize]);
  await key('ControlOrMeta+y'); assert.deepEqual(await ed.evaluate(() => [base.width, doc.crop.w, doc.crop.h]), [300, 300, 200]);
  assert.equal(await ed.evaluate(() => bases.size), 2);
  // クリップボードから。モザイクがあっても確認せずに差し替える
  const asked = []; const onDialog = (d) => { asked.push(d.message()); d.dismiss(); }; ed.on('dialog', onDialog);
  await ed.evaluate(() => change(() => { doc.shapes.push({ ...cleanShape({ type: 'mosaic', x: 10, y: 10, w: 40, h: 40, width: 4 }), layer: doc.layers[0].id }); }));
  const blue = await image(400, 260, '#0000ff'); await ed.evaluate((b) => api.copyImage(new Uint8Array(b)), blue); await wait(200);
  await ed.click('[data-act=replace]'); await ed.click('#menu [data-base=clip]'); await ed.waitForFunction(() => base.width === 400);
  assert.deepEqual(asked, []); ed.off('dialog', onDialog);
  assert.deepEqual((await rgba(20, 20)).slice(2), [0, 0, 255, 255]); // モザイクは新しい画像から作り直す
  // 切り抜いてあれば、収まるかぎり範囲を保つ
  await ed.evaluate(() => change(() => { doc.shapes = doc.shapes.slice(0, 2); doc.crop = { x: 20, y: 30, w: 200, h: 100 }; }));
  await ed.evaluate(async (b) => replaceBase(new Blob([new Uint8Array(b)])), await image(300, 200, '#00ff00')); assert.deepEqual(await ed.evaluate(() => doc.crop), { x: 20, y: 30, w: 200, h: 100 });
  await ed.evaluate(async (b) => replaceBase(new Blob([new Uint8Array(b)])), await image(120, 90, '#00ff00')); assert.deepEqual(await ed.evaluate(() => doc.crop), { x: 0, y: 0, w: 120, h: 90 });
  await ed.evaluate(() => replaceBase(new Blob(['x']))); assert.equal(await ed.evaluate(() => base.width), 120);
  ok('図形を残して元画像を差し替え、元に戻せる');

  await ed.evaluate(() => change(() => { doc.shapes = []; }));
  await canvasTo(200, 150); assert.deepEqual(await ed.evaluate(() => doc.crop), { x: -40, y: -30, w: 200, h: 150 });
  assert.deepEqual(await rgba(5, 5), [200, 150, 0, 0, 0, 0]); assert.deepEqual((await rgba(45, 35)).slice(2), [0, 255, 0, 255]);
  await wait(100); assert.equal(await ed.locator('#checker').isVisible(), true); await ed.screenshot({ path: `${out}/canvas.png` });
  // 透明な余白のモザイク。下の図形を隠し、元画像にかかる部分は黒ずまない
  await ed.evaluate(() => change(() => { const l = doc.layers[0].id; doc.shapes = [{ ...cleanShape({ type: 'rect', x: -36, y: -26, w: 50, h: 50, bg: '#ff0000', border: null }), layer: l }, { ...cleanShape({ type: 'mosaic', x: -40, y: -30, w: 100, h: 100, width: 4 }), layer: l }]; }));
  assert.deepEqual((await rgba(10, 10)).slice(2), [0, 0, 0, 0]); assert.deepEqual((await rgba(41, 31)).slice(2), [0, 255, 0, 255]);
  await canvasTo(200, 150, { bg: '#ffff00' }); assert.deepEqual((await rgba(10, 10)).slice(2), [255, 255, 0, 255]); assert.deepEqual((await rgba(190, 5)).slice(2), [255, 255, 0, 255]);
  await wait(100); assert.equal(await ed.locator('#checker').isVisible(), false);
  // 編集データに残り、背景色も元に戻せる
  await app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [`${dir}/canvas.sauerpaint`] }); globalThis.oldSave = dialog.showSaveDialog; dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: `${dir}/canvas.${o.filters[0].extensions[0] === 'png' ? 'jpg' : 'sauerpaint'}` }); }, out);
  await key('ControlOrMeta+Shift+S'); await ed.waitForFunction(() => $('msg').textContent.includes('canvas.sauerpaint'));
  const file = JSON.parse(fs.readFileSync(`${out}/canvas.sauerpaint`, 'utf8')); assert.deepEqual([file.v, file.bg, file.crop, file.base], [4, '#ffff00', { x: -40, y: -30, w: 200, h: 150 }, undefined]);
  await key('ControlOrMeta+z'); assert.equal(await ed.evaluate(() => doc.bg), null);
  await ed.evaluate(() => { change(() => { doc.shapes = [{ ...cleanShape({ type: 'rect', x: 130, y: -30, w: 30, h: 150, bg: '#ff0000', border: null, opacity: 50 }), layer: doc.layers[0].id }]; }); });
  await key('ControlOrMeta+s'); await ed.waitForFunction(() => $('msg').textContent.includes('canvas.jpg'));
  const jpg = await ed.evaluate(async (b) => { const i = await createImageBitmap(new Blob([new Uint8Array(b)])), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [[5, 5], [100, 75], [188, 75]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)); }, [...fs.readFileSync(`${out}/canvas.jpg`)]);
  same(jpg[0], [255, 255, 255], 6); same(jpg[1], [0, 255, 0], 6); same(jpg[2], [255, 127, 127], 8);
  await ed.evaluate(() => { saved = snap(); }); await key('ControlOrMeta+o'); await ed.waitForFunction(() => doc.bg === '#ffff00');
  assert.deepEqual(await ed.evaluate(() => [doc.crop, base.width, bases.size]), [{ x: -40, y: -30, w: 200, h: 150 }, 120, 1]);
  // 広げた範囲も切り抜きで選べる
  await key('c'); assert.deepEqual(await ed.evaluate(() => fullCrop()), { x: -40, y: -30, w: 200, h: 150 }); await key('Escape');
  await canvasTo(60, 50, { x: 0, y: 0, bg: null }); assert.deepEqual(await ed.evaluate(() => [doc.crop, doc.bg]), [{ x: -40, y: -30, w: 60, h: 50 }, null]);
  await ed.click('[data-act=canvas]'); await ed.fill('#canvas-w', '40000'); await ed.click('#canvas-box .main'); assert.match(await ed.locator('#canvas-error').innerText(), /大きすぎます/);
  await ed.screenshot({ path: `${out}/canvas-box.png` });
  await ed.click('#canvas-fit'); assert.deepEqual(await ed.evaluate(() => doc.crop), { x: 0, y: 0, w: 120, h: 90 });
  ok('キャンバスの大きさと背景色を変えられ、余白が透明でも正しく書き出す');

  // 透過PNG。左半分は透明、右の上は半透明の赤、右の下は不透明の青
  await ed.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 200; c.height = 100; const g = c.getContext('2d');
    g.fillStyle = 'rgba(255,0,0,.5)'; g.fillRect(100, 0, 100, 50); g.fillStyle = '#0000ff'; g.fillRect(100, 50, 100, 50);
    saved = snap(); await openItem({ kind: 'image', bytes: new Uint8Array(await (await new Promise((r) => c.toBlob(r))).arrayBuffer()) });
  });
  await wait(100); assert.equal(await ed.locator('#checker').isVisible(), true); await ed.screenshot({ path: `${out}/clear.png` });
  assert.deepEqual((await rgba(20, 20)).slice(2), [0, 0, 0, 0]); assert.ok(Math.abs((await rgba(150, 20))[5] - 128) <= 1); assert.deepEqual((await rgba(150, 80)).slice(2), [0, 0, 255, 255]);
  await canvasTo(200, 100, { bg: '#00ff00' }); await wait(100);
  assert.equal(await ed.locator('#checker').isVisible(), false); await ed.screenshot({ path: `${out}/clear-bg.png` });
  assert.deepEqual((await rgba(20, 20)).slice(2), [0, 255, 0, 255]); same((await rgba(150, 20)).slice(2, 5), [128, 127, 0]); assert.deepEqual((await rgba(150, 80)).slice(2), [0, 0, 255, 255]);
  await ed.evaluate(() => change(() => { doc.shapes = [{ ...cleanShape({ type: 'mosaic', x: 0, y: 0, w: 200, h: 50, width: 4 }), layer: doc.layers[0].id }]; }));
  assert.deepEqual((await rgba(20, 20)).slice(2), [0, 255, 0, 255]); same((await rgba(150, 20)).slice(2, 5), [128, 127, 0]);
  await canvasTo(200, 100, { bg: null }); assert.deepEqual((await rgba(20, 20)).slice(2), [0, 0, 0, 0]);
  await ed.evaluate(async (b) => { change(() => { doc.shapes = []; }); await replaceBase(new Blob([new Uint8Array(b)])); }, await image(120, 90, '#00ff00'));
  await wait(100); assert.equal(await ed.locator('#checker').isVisible(), false); // 透けていない画像では出さない
  ok('透過PNGの透けている部分は、背景色か透明になる');

  // 元の見本に戻して続ける
  await app.evaluate(({ dialog }, dir) => { dialog.showSaveDialog = globalThis.oldSave; dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [`${dir}/saved.sauerpaint`] }); }, out);
  await ed.evaluate(() => { saved = snap(); }); await key('ControlOrMeta+o'); await ed.waitForFunction((w) => base.width === w, oldSize[0]);
  await ed.evaluate(([json]) => { const d = JSON.parse(json); change(() => { doc.layers = d.layers; doc.shapes = d.shapes; doc.crop = d.crop; }); active = doc.layers.at(-1).id; refresh(); }, [beforeSwap]);
  await ed.evaluate(() => { const c = document.createElement('canvas'); c.width = 260; c.height = 176; const g = c.getContext('2d'); g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 260, 176); g.fillStyle = '#17324d'; [60, 100, 80, 130].forEach((h, i) => g.fillRect(28 + i * 54, 160 - h, 38, h)); assets.clear(); assets.set('sample', c); doc.shapes = []; });

  // 見本の画面
  await ed.evaluate((S) => change(() => {
    const [a, b] = doc.layers; a.name = '目隠し'; b.name = '説明'; b.opacity = 100; active = b.id;
    const mk = (l, o) => { const k = (v) => v * S; for (const p of ['x', 'y', 'w', 'h', 'size']) if (o[p]) o[p] = k(o[p]); o.nodes = o.nodes?.map((n) => Object.fromEntries(Object.entries(n).map(([q, v]) => [q, k(v)]))); return cleanShape({ ...o, layer: l.id }); };
    doc.shapes = [mk(a, { type: 'mosaic', x: 132, y: 68, w: 115, h: 30, width: 4 }), mk(b, { type: 'rect', x: 32, y: 150, w: 108, h: 42, radius: 12, color: '#ffd21f', width: 4 }),
      mk(b, { type: 'text', x: 228, y: 247, text: 'ここを押す', size: 28, color: '#111111', bg: '#ffffff', border: '#ffd21f', borderWidth: 4, radius: 12 }), { ...cleanShape({ type: 'image', src: [...assets.keys()][0], x: 40 * S, y: 210 * S, w: 130 * S, h: 88 * S, border: '#ffffff', borderWidth: 4, radius: 8 }), layer: b.id },
      mk(b, { type: 'bezier', color: '#ffd21f', width: 5, start: 'circle', end: 'triangle', nodes: [{ x: 300, y: 232, ix: 300, iy: 232, ox: 310, oy: 150 }, { x: 150, y: 172, ix: 220, iy: 130, ox: 150, oy: 172 }] })];
    sel = new Set([3]);
  }), S);
  await wait(200); await ed.screenshot({ path: `${out}/sample.png` });
  { // 右の2つの欄の幅をドラッグで変える
    const w = (id) => ed.evaluate((id) => $(id).offsetWidth, id), stageW = () => ed.evaluate(() => stage.clientWidth);
    const pull = async (id, dx) => { const b = await ed.locator(`.grip[data-col=${id}]`).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await ed.mouse.move(x, y); await ed.mouse.down(); await ed.mouse.move(x + dx / 2, y); await ed.mouse.move(x + dx, y); await ed.mouse.up(); };
    const before = await ed.evaluate(() => snap()), s0 = await stageW();
    await pull('side', -20); assert.deepEqual([await w('side'), await w('layers')], [260, 216]); assert.equal(await stageW(), s0 - 20);
    await pull('layers', -14); assert.deepEqual([await w('side'), await w('layers')], [260, 230]);
    await ed.screenshot({ path: `${out}/columns.png` });
    await pull('layers', 150); assert.equal(await w('layers'), 180);
    await pull('side', -5000); assert.ok(await stageW() >= 239, String(await stageW()));
    await ed.locator('.grip[data-col=side]').dblclick(); assert.equal(await w('side'), 240);
    await ed.locator('.grip[data-col=side]').focus(); await key('ArrowLeft'); assert.equal(await w('side'), 250);
    await ed.evaluate(() => document.activeElement.blur());
    assert.equal(await ed.evaluate(() => snap()), before); // 図形は動かない
  }
  ok('プロパティ欄とレイヤー欄の幅を変えられる');

  // ---------- 0.9.0 最近使ったファイルとフォルダー ----------
  const recent = () => ed.evaluate(() => api.recent()), at = (name) => path.join(out, name);
  assert.deepEqual(await recent(), { files: ['saved.sauerpaint', 'canvas.sauerpaint', 'canvas.jpg', 'swap.png', 'two.png', 'saved.png'].map(at), dirs: [out] });
  await ed.evaluate(() => { saved = snap(); });
  await ed.click('#recent'); assert.equal(await ed.locator('#menu [data-file]').count(), 6);
  await ed.screenshot({ path: `${out}/recent.png` });
  await key('Escape'); assert.equal(await ed.locator('#menu').isVisible(), false);
  await key('ControlOrMeta+Shift+O'); await ed.waitForFunction(() => document.activeElement.dataset.file); // 先頭のファイルが選ばれる
  await key('ArrowDown'); assert.equal(await ed.evaluate(() => [...document.querySelectorAll('#menu button')].indexOf(document.activeElement)), 1);
  await key('Escape'); await ed.click('#recent');
  assert.deepEqual(await ed.locator('header button').evaluateAll((l) => l.filter((b) => !b.querySelector('svg')).map((b) => b.id)), []); // 上部のボタンはすべてアイコンつき
  await ed.click(`#menu [data-file$="saved.png"]`); await ed.waitForFunction((w) => base.width === w && !doc.shapes.length, 400 * S);
  assert.equal((await recent()).files[0], at('saved.png'));
  { // 本物のファイルをドロップしても一覧に入る
    fs.copyFileSync(at('two.png'), at('dropped.png'));
    await ed.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'test-file'; document.body.append(i); });
    await ed.setInputFiles('#test-file', at('dropped.png'));
    await ed.evaluate(() => { const i = $('test-file'), d = new DataTransfer(); d.items.add(i.files[0]); view.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d, clientX: 400, clientY: 300 })); i.remove(); });
    await ed.waitForFunction(() => doc.shapes.length === 1); await wait(100);
    assert.equal((await recent()).files[0], at('dropped.png'));
  }
  assert.equal(await ed.evaluate(() => api.openRecent('C:\\Windows\\win.ini')), null); // 一覧にないものは読まない
  ok('開く・保存・ドロップしたファイルが最近使った項目に入り、そこから開ける');

  // ---------- 上部のボタンと設定画面 ----------
  assert.deepEqual(await ed.locator('header button').evaluateAll((l) => l.map((b) => b.id)), ['new-window', 'open', 'recent', 'save-project', 'save', 'copy', 'undo', 'redo', 'settings']);
  if (MAC) { // ショートカットとレジストリの代わりに、画面収録の許可を出す
    await ed.click('#settings'); await ed.waitForSelector('#settings-box[open]'); await ed.screenshot({ path: `${out}/settings.png` });
    assert.equal(await ed.locator('#short-start').isVisible(), false); assert.equal(await ed.locator('#openwith-add').isVisible(), false);
    assert.equal(await ed.innerText('#screen-state'), await ed.evaluate(() => api.screenAllowed()) ? '許可済み' : '未許可');
    await ed.click('#screen-open'); await wait(100); assert.match((await app.evaluate(() => links)).at(-1), /Privacy_ScreenCapture$/);
    await ed.keyboard.press('Escape'); assert.equal(await ed.locator('#settings-box').isVisible(), false);
  } else if (process.platform === 'win32') { // 本物のデスクトップとスタートメニューには触らない
    const places = path.join(out, 'places'); fs.mkdirSync(path.join(places, 'desktop'), { recursive: true });
    await app.evaluate(({ app }, d) => { app.setPath('desktop', `${d}/desktop`); app.setPath('appData', `${d}/appdata`); }, places.replaceAll('\\', '/'));
    const files = { desktop: path.join(places, 'desktop', 'Sauer Paint.lnk'), start: path.join(places, 'appdata', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Sauer Paint.lnk') };
    const link = (f) => app.evaluate(({ shell }, f) => shell.readShortcutLink(f), f);
    // 前の版を指すショートカットがあれば、更新できる
    await app.evaluate(({ shell }, f) => shell.writeShortcutLink(f, 'create', { target: 'C:\\Windows\\notepad.exe' }), files.desktop);
    await ed.click('#settings'); await ed.waitForSelector('#settings-box[open]');
    assert.equal(await ed.locator('#short-start').innerText(), 'ショートカットを追加'); assert.equal(await ed.locator('#short-desktop').innerText(), '今の Sauer Paint に更新');
    await ed.screenshot({ path: `${out}/settings.png` });
    for (const kind of ['start', 'desktop']) {
      await ed.click(`#short-${kind}`); await ed.waitForFunction((k) => $(`short-${k}`).disabled, kind);
      const l = await link(files[kind]); assert.ok(fs.existsSync(l.target) && fs.existsSync(l.icon), JSON.stringify(l));
      if (!process.env.APP) assert.deepEqual([path.basename(l.target).toLowerCase(), l.args, l.cwd], ['electron.exe', `"${path.join(__dirname, '..')}"`, path.join(__dirname, '..')]);
    }
    {
      const { spawnSync } = require('child_process'), query = (k, ...a) => spawnSync('reg.exe', ['query', `${classes}\\${k}`, ...a], { encoding: 'utf8' });
      const exts = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'], listed = () => exts.filter((x) => query(`${x}\\OpenWithProgids`, '/v', 'SauerPaint.Image').status === 0);
      try {
        spawnSync('reg.exe', ['add', `${classes}\\.png\\OpenWithProgids`, '/v', 'Other.App', '/d', '', '/f']); // ほかのアプリの登録
        assert.equal(await ed.locator('#openwith-remove').isDisabled(), true);
        await ed.click('#openwith-add'); await ed.waitForFunction(() => $('settings-msg').textContent.includes('候補に追加しました'));
        assert.deepEqual(listed(), exts); assert.equal(await ed.locator('#openwith-add').innerText(), '追加済み');
        const cmd = query('SauerPaint.Image\\shell\\open\\command', '/ve').stdout; assert.ok(cmd.includes('"%1"') && (process.env.APP || cmd.includes(`"${path.join(__dirname, '..')}" "%1"`)), cmd);
        await ed.screenshot({ path: `${out}/settings-added.png` });
        spawnSync('reg.exe', ['add', `${classes}\\SauerPaint.Image\\shell\\open\\command`, '/ve', '/d', 'old.exe "%1"', '/f']);
        await ed.keyboard.press('Escape'); await ed.click('#settings'); await ed.waitForFunction(() => $('settings-box').open && $('openwith-add').textContent.includes('更新'));
        await ed.click('#openwith-remove'); await ed.waitForFunction(() => $('settings-msg').textContent.includes('削除しました'));
        assert.deepEqual(listed(), []); assert.notEqual(query('SauerPaint.Image').status, 0);
        assert.equal(query('.png\\OpenWithProgids', '/v', 'Other.App').status, 0); // ほかのアプリの登録は残す
        assert.equal(await ed.locator('#openwith-remove').isDisabled(), true);
      } finally { spawnSync('reg.exe', ['delete', classes, '/f']); }
    }
    await ed.keyboard.press('Escape'); assert.equal(await ed.locator('#settings-box').isVisible(), false);
  }
  ok('設定画面から、ショートカットと「プログラムから開く」の登録ができ、登録は消せる');

  assert.deepEqual(errors, []);
  ok('画面側のエラーなし');
  for (const w of [1132, 1032]) { // 上部の表示を切り替える手前の幅
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows().forEach((b) => b.setContentSize(w, 672)), w); await wait(200);
    const [need, has] = await ed.evaluate(() => { const h = document.querySelector('header'); return [h.scrollWidth, h.clientWidth]; }); assert.ok(need <= has, `上部のボタンがはみ出す ${w}: ${need} > ${has}`);
  }
  for (const h of [672, 480]) { // 小さい画面でもレイヤー欄が見える
    await app.evaluate(({ BrowserWindow }, h) => BrowserWindow.getAllWindows().forEach((w) => w.setContentSize(900, h)), h); await wait(200);
    await ed.screenshot({ path: `${out}/h${h}.png` });
    assert.ok(await ed.evaluate(() => { const h = document.querySelector('header'); return h.scrollWidth <= h.clientWidth; }), '上部のボタンがはみ出す');
    for (const id of ['#layer-add', '#layer-list .layer.on', '#layer-del']) { const b = await ed.locator(id).boundingBox(); assert.ok(b && b.y >= 0 && b.y + b.height <= h, `${id} ${JSON.stringify(b)}`); }
  }
  ok('高さの低い画面でもレイヤー欄が収まる');
  const proc = app.process(); let gone = false; const ended = new Promise((r) => proc.once('exit', () => { gone = true; r(); }));
  await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows().forEach((w) => w.close()), 50); });
  await wait(1000); assert.equal(gone, false); assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 0);
  // 未保存の編集が2つあっても、確認のあとで終了する
  for (let i = 0; i < 2; i++) {
    const [w] = await Promise.all([app.waitForEvent('window'), new Promise((r) => require('child_process').spawn(require('electron'), appArgs(), { env, stdio: 'ignore' }).once('exit', r))]);
    await w.waitForFunction(() => typeof openPending === 'function');
    await w.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 50; await setImage(await new Promise((r) => c.toBlob(r))); change(() => { doc.bg = '#111111'; }); });
  }
  await wait(100); await app.evaluate(({ app }) => { setTimeout(() => app.quit(), 50); });
  assert.equal(await Promise.race([ended.then(() => 'exit'), wait(5000).then(() => 'alive')]), 'exit');
  ok('すべてのウィンドウを閉じても常駐し、終了を選ぶと終わる');

  // 設定とキャッシュを別の場所に置く
  assert.deepEqual(fs.readdirSync(roaming).sort(), ['recent.json', 'settings.json']);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(roaming, 'settings.json'), 'utf8'))).sort(), ['columns', 'palette', 'style']);
  assert.ok(fs.existsSync(path.join(cache, 'GPUCache')) || fs.existsSync(path.join(cache, 'Cache')), String(fs.readdirSync(cache)));
  ok('設定とキャッシュを別の場所に保存する');

  // 起動し直しても一覧が残る
  fs.rmSync(at('dropped.png'));
  app = await launch(); ed = await app.firstWindow(); app.on('window', watch); watch(ed);
  await ed.waitForSelector('#home-recent [data-file]'); await ed.screenshot({ path: `${out}/home-recent.png` });
  assert.equal(await ed.locator('#home-recent [data-file]').count(), 7);
  const alerts = []; ed.on('dialog', (d) => { alerts.push(d.message()); d.accept(); });
  await ed.click('#home-recent [data-file$="dropped.png"]'); await ed.waitForFunction(() => document.querySelectorAll('#home-recent [data-file]').length === 6); await wait(100);
  assert.ok(alerts[0].includes('dropped.png'));
  ok('一覧は次の起動でも残り、なくなったファイルは一覧から外れる');

  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async (_w, o) => { globalThis.openedAt = o.defaultPath; return { canceled: false, filePaths: [f] }; }; }, at('saved.sauerpaint'));
  await ed.click('#home-recent [data-dir]'); await ed.waitForFunction(() => base && doc.shapes.length > 0);
  assert.equal(await app.evaluate(() => globalThis.openedAt), out);
  assert.deepEqual(await ed.evaluate(() => [$('side').offsetWidth, $('layers').offsetWidth]), [250, 180]); // 欄の幅も残る
  ok('フォルダーを選ぶと、その場所からファイルを選べる');

  // もう一度起動すると、新しいウィンドウで開く
  fs.copyFileSync(at('two.png'), at('右 クリック.png'));
  const sizeOf = (f) => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  const again = async (...extra) => { const p = require('child_process').spawn(require('electron'), appArgs(...extra), { env, stdio: 'ignore' }); assert.equal(await new Promise((r) => p.once('exit', r)), 0); };
  const shows = (w, f) => w.waitForFunction(([x, y]) => typeof openPending === 'function' && base?.width === x && base.height === y, sizeOf(f));
  const added = async (fn) => { const [w] = await Promise.all([app.waitForEvent('window'), fn()]); await w.waitForFunction(() => typeof openPending === 'function'); return w; };
  const count = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  const before = await ed.evaluate(() => snap());
  const w2 = await added(() => again(at('右 クリック.png'))); await shows(w2, at('two.png'));
  assert.equal(await ed.evaluate(() => snap()), before); // 編集中のウィンドウはそのまま
  await wait(100); assert.equal((await recent()).files[0], at('右 クリック.png'));
  const w3 = await added(() => w2.keyboard.press('ControlOrMeta+n')), w4 = await added(() => w3.click('#new-window')), w5 = await added(() => again());
  assert.equal(await count(), 5);
  const spots = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getPosition().join())); const room = await app.evaluate(({ screen }) => { const { width, height } = screen.getPrimaryDisplay().workArea; return width >= 1320 + 28 || height >= 780 + 28; }); assert.equal(new Set(spots).size > 1, room, spots.join(' ')); // 画面が狭くてずらせないときは同じ位置になる
  for (const w of [w4, w5]) { await Promise.all([w.waitForEvent('close'), app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).close(), await (await app.browserWindow(w)).evaluate((x) => x.id))]); }
  await again(at('右 クリック.png')); await shows(w3, at('two.png')); assert.equal(await count(), 3); // 空のウィンドウを使う
  // タスクバーの「クリップボードから作成」
  const closeWin = async (w) => Promise.all([w.waitForEvent('close'), app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).close(), await (await app.browserWindow(w)).evaluate((x) => x.id))]);
  const put = async (w, h) => { const b = await image(w, h, '#336699'); await ed.evaluate((b) => api.copyImage(new Uint8Array(b)), b); };
  await put(310, 190); const w6 = await added(() => again('--clipboard')); await w6.waitForFunction(() => base?.width === 310 && base.height === 190);
  await app.evaluate(({ clipboard }) => clipboard.writeText('文字だけ'));
  await answerClose('close'); await again('--clipboard'); await wait(300); // 画像がなければ知らせるだけ
  assert.deepEqual(await app.evaluate(() => told), ['クリップボードに画像がありません。']); assert.equal(await count(), 4);
  const w7 = await added(() => again());
  await put(320, 180); await again('--clipboard'); await w7.waitForFunction(() => base?.width === 320); assert.equal(await count(), 5); // 空のウィンドウを使う
  await closeWin(w6); await closeWin(w7);
  ok('クリップボードの画像から新しいウィンドウを作れる');

  // スクリーンショット。モニターごとに単色のウィンドウを置いて撮り、端まで1pxもずれないことを確かめる
  await wait(200); const total = await count(), boxes = await app.evaluate(({ BrowserWindow, screen }) => Promise.all(screen.getAllDisplays().map(async (d, i) => {
    const w = new BrowserWindow({ x: d.bounds.x + 200, y: d.bounds.y + 160, width: 300, height: 200, frame: false, resizable: false, thickFrame: false, roundedCorners: false, hasShadow: false, alwaysOnTop: true, skipTaskbar: true, title: 'target' }); w.setIgnoreMouseEvents(false); // 素通しのウィンドウは一覧に入らない
    w.setBounds({ x: d.bounds.x + 200, y: d.bounds.y + 160, width: 300, height: 200 });
    await w.loadURL(`data:text/html,<body style="background:rgb(18,200,${90 + i})">`);
    const k = d.scaleFactor, scale = (b) => Object.fromEntries(Object.entries(b).map(([n, v]) => [n, v * k])), mac = process.platform === 'darwin';
    const o = mac ? scale(d.bounds) : screen.dipToScreenPoint(d.bounds), r = mac ? scale(w.getBounds()) : screen.dipToScreenRect(w, w.getBounds());
    return { id: w.id, display: d.id, blue: 90 + i, x: r.x - o.x, y: r.y - o.y, w: r.width, h: r.height };
  })));
  await wait(300);
  const shoot = async (option) => { // 指定したモニターの選択画面を返す
    const seen = [], add = (w) => seen.push(w); app.on('window', add);
    await again(option);
    for (let i = 0; i < 100 && seen.length < boxes.length; i++) await wait(50);
    app.off('window', add); assert.equal(seen.length, boxes.length);
    for (const w of seen) await w.waitForFunction(() => typeof whole === 'function' && img && document.visibilityState === 'visible');
    const ids = await Promise.all(seen.map(async (w) => (await app.browserWindow(w)).evaluate((x) => require('electron').screen.getDisplayMatching(x.getBounds()).id).catch(() => null)));
    return { seen, ids };
  };
  const pixels = (w) => w.evaluate(() => { const { width, height } = base, d = base.getContext('2d').getImageData(0, 0, width, height).data; let l = width, t = height, r = -1, b = -1, n = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; if (d[i] === 18 && d[i + 1] === 200 && d[i + 2] >= 90 && d[i + 2] < 98) { n++; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } }
    return { width, height, x: l, y: t, w: r - l + 1, h: b - t + 1, n }; });
  for (const box of boxes) for (const option of ['--shot-window', '--shot-region']) {
    const { seen } = await shoot(option); let ov = null;
    for (const w of seen) if (await w.evaluate(([b]) => { const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(img, -(b.x + 50), -(b.y + 50)); const p = g.getImageData(0, 0, 1, 1).data; return p[0] === 18 && p[1] === 200 && p[2] === b.blue; }, [box])) ov = w;
    assert.ok(ov, '単色のウィンドウが写っていない'); assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible() && w.getTitle() === 'Sauer Paint' && !w.isAlwaysOnTop()).length), 0); // 編集ウィンドウは隠れている
    const at = (x, y) => ov.evaluate(([x, y]) => [x / u, y / u], [x, y]), before = option === '--shot-window' ? 0 : 20;
    const made = app.waitForEvent('window');
    if (!before) { const p = await at(box.x + 40, box.y + 40); await ov.mouse.move(...p); await ov.mouse.down(); await ov.mouse.up().catch(() => {}); }
    else { const a = await at(box.x - before, box.y - before), b = await at(box.x + box.w + before, box.y + box.h + before); await ov.mouse.move(...a); await ov.mouse.down(); await ov.mouse.move(...b); await ov.mouse.up().catch(() => {}); }
    const w = await made; await w.waitForFunction(() => typeof openPending === 'function' && base);
    const p = await pixels(w), name = `${option} ${JSON.stringify(box)} ${JSON.stringify(p)}`;
    // 倍率が端数だと DIP からの逆算は数pxずれる。ウィンドウを撮った大きさが、画面に写った単色の範囲とぴったり合えばよい
    if (!before) { assert.ok(Math.abs(p.w - box.w) <= 4 && Math.abs(p.h - box.h) <= 4, name); Object.assign(box, { w: p.width, h: p.height }); }
    assert.deepEqual([p.w, p.h, p.n], [box.w, box.h, box.w * box.h], name);
    assert.ok(Math.abs(p.width - box.w - 2 * before) <= 2 && Math.abs(p.height - box.h - 2 * before) <= 2 && Math.abs(p.x - before) <= 1 && Math.abs(p.y - before) <= 1, name);
    await closeWin(w);
  }
  { const { seen } = await shoot('--shot-region'); await seen[0].keyboard.press('Escape').catch(() => {}); await wait(300); } // 中止すると元に戻る
  assert.equal(await count(), total + boxes.length); assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isVisible()).length), 0);
  await app.evaluate(({ BrowserWindow }, ids) => ids.forEach((id) => BrowserWindow.fromId(id).destroy()), boxes.map((b) => b.id));
  ok('ウィンドウか四角形のスクリーンショットを撮って、編集を始められる');
  ok('もう一度起動すると新しいウィンドウが開き、空のウィンドウがあればそこでファイルを開く');

  // 色ボタンと欄の幅は共通、線の設定と編集内容はウィンドウごと
  const mine = await ed.evaluate(() => [[...palette], { ...colWidth }]), width = await w2.evaluate(() => style.width);
  await ed.evaluate(() => { palette[0] = '#0a0b0c'; storePalette(); setColumn('side', 260); storeColumns(); });
  for (const w of [w2, w3]) await w.waitForFunction(() => palette[0] === '#0a0b0c' && colWidth.side === 260 && $('side').offsetWidth === 260);
  await w2.keyboard.press('r'); await w2.waitForFunction(() => document.querySelector('.sw[data-i="0"]').dataset.c === '#0a0b0c');
  await ed.evaluate((v) => setStyle('width', v + 1, true), width); await wait(100); assert.equal(await w2.evaluate(() => style.width), width);
  await ed.evaluate(([p, c]) => { palette = p; storePalette(); setColumn('side', c.side); storeColumns(); }, mine);
  await w2.waitForFunction((c) => palette[0] === c, mine[0][0]);
  await w2.evaluate(() => change(() => { doc.bg = '#111111'; })); await wait(100);
  assert.deepEqual([await ed.evaluate(() => doc.bg), await w3.evaluate(() => doc.bg)], [null, null]);
  // 未保存の確認はそのウィンドウだけ。待つ間も、ほかのウィンドウは使える
  await answerClose('wait');
  const id2 = await (await app.browserWindow(w2)).evaluate((x) => x.id), close2 = () => app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).close(), id2);
  await close2(); await close2(); assert.equal(await app.evaluate(() => asked.length), 1);
  assert.equal((await recent()).files[0], at('右 クリック.png'));
  await app.evaluate(() => asked.pop()({ response: 1 })); await wait(100); assert.equal(await count(), 3);
  await close2(); await Promise.all([w2.waitForEvent('close'), app.evaluate(() => asked.pop()({ response: 0 }))]);
  await Promise.all([w3.waitForEvent('close'), app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id).close(), await (await app.browserWindow(w3)).evaluate((x) => x.id))]);
  assert.equal(await count(), 1); assert.equal(await ed.evaluate(() => !!base), true); assert.deepEqual(errors, []);
  ok('ウィンドウごとに編集でき、色ボタンと欄の幅は共通で、片方を閉じても残りは使える');

  await ed.reload(); await ed.waitForSelector('#home-recent [data-file]'); await ed.keyboard.press('ControlOrMeta+Shift+O'); await ed.waitForFunction(() => document.activeElement.dataset.file); await ed.keyboard.press('Escape'); // 起動直後でも使える
  await ed.click('#home-open'); await ed.waitForFunction(() => base);
  assert.equal(await app.evaluate(() => globalThis.openedAt), undefined);
  ok('起動直後の画面の「ファイルを開く」で開ける');

  await ed.click('#recent'); await ed.click('#menu [data-clear]'); await wait(100);
  assert.deepEqual(await recent(), { files: [], dirs: [] });
  await ed.click('#recent'); assert.equal(await ed.locator('#menu button:enabled').count(), 0); await ed.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  ok('一覧を消せる');

  await ed.evaluate(async () => { const c = document.createElement('canvas'); c.width = 30; c.height = 20; await placeImage(await new Promise((r) => c.toBlob(r))); await copySelected(); });
  await answerClose('close'); await app.close();
  app = await launch(at('右 クリック.png')); ed = await app.firstWindow(); watch(ed);
  await ed.waitForFunction(() => typeof openPending === 'function' && base); assert.deepEqual(await ed.evaluate(() => [base.width, base.height]), sizeOf(at('two.png')));
  assert.deepEqual(errors, []);
  ok('右クリックなどで渡されたファイルを、起動時に開ける');
  await ed.evaluate(() => paste()); await ed.waitForFunction(() => doc.shapes.length === 1);
  assert.deepEqual(await ed.evaluate(() => { const s = doc.shapes[0], a = assets.get(s.src); return [s.type, a.width, a.height]; }), ['image', 30, 20]);
  await answerClose('close'); ok('コピーした図形を、終了して起動し直した後も貼り付けられる');

  // 起動していないときに画像なしで「クリップボードから作成」を選ぶと、知らせたあと終了する
  await app.evaluate(({ clipboard }) => clipboard.writeText('文字だけ')); await app.close();
  fs.writeFileSync(at('box.js'), `const { dialog, BrowserWindow } = require('electron'); dialog.showMessageBox = async (o) => { require('fs').writeFileSync(${JSON.stringify(at('box.txt'))}, o.type + o.message + BrowserWindow.getAllWindows().length); return { response: 0 }; };`);
  { const p = require('child_process').spawn(require('electron'), ['-r', at('box.js'), ...appArgs('--clipboard')], { env, stdio: 'ignore' });
    assert.equal(await Promise.race([new Promise((r) => p.once('exit', r)), wait(8000).then(() => (p.kill(), 'alive'))]), 0); }
  assert.equal(fs.readFileSync(at('box.txt'), 'utf8'), 'noneクリップボードに画像がありません。0');
  ok('クリップボードに画像がなければ、知らせるだけでウィンドウを開かない');
  // 撮影だけのために起動して中止したときも、常駐しない
  app = await launch('--shot-region'); { const w = await app.firstWindow(), end = new Promise((r) => app.process().once('exit', () => r('exit'))); await w.waitForFunction(() => typeof whole === 'function' && img); await w.keyboard.press('Escape').catch(() => {}); assert.equal(await Promise.race([end, wait(5000)]), 'exit'); }
  app = await launch(); ed = await app.firstWindow(); watch(ed); await ed.waitForFunction(() => typeof openPending === 'function');

  // 前の版の Local Storage にある設定を引き継ぐ。キャッシュを消しても設定は残る
  const oldStyle = { color: '#123456', width: 9, size: 40, by: { rect: { radius: 7 } } }, oldPalette = Array(16).fill('#abcdef');
  await ed.evaluate(([s, p]) => { localStorage.style = JSON.stringify(s); localStorage.palette = JSON.stringify(p); localStorage.columns = '{"side":300,"layers":222}'; }, [oldStyle, oldPalette]);
  await app.evaluate(({ session }) => session.defaultSession.flushStorageData()); await wait(300); await app.close();
  fs.rmSync(path.join(roaming, 'settings.json')); fs.renameSync(path.join(cache, 'Local Storage'), path.join(roaming, 'Local Storage'));
  const got = () => ed.evaluate(() => ({ style, palette, colWidth, left: localStorage.length })), want = { style: oldStyle, palette: oldPalette, colWidth: { side: 300, layers: 222 }, left: 0 };
  for (let i = 0; i < 2; i++) {
    fs.rmSync(cache, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    app = await launch(); ed = await app.firstWindow(); watch(ed); await ed.waitForFunction(() => typeof openPending === 'function');
    assert.deepEqual(await got(), want); await app.close();
  }
  assert.deepEqual(errors, []);
  ok('前の版の設定を引き継ぎ、キャッシュを消しても設定は残る');

  // 日本語でも英語でもない表示言語では英語になり、どの画面にも日本語が残らず、はみ出しもしない
  lang = 'fr'; fs.rmSync(path.join(roaming, 'settings.json')); fs.rmSync(path.join(roaming, 'recent.json'), { force: true }); app = await launch(); ed = await app.firstWindow(); watch(ed); await ed.waitForFunction(() => typeof openPending === 'function');
  const shown = (p = ed) => p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => !['SCRIPT', 'STYLE'].includes(e.tagName)).flatMap((e) => [e.title, e.getAttribute('aria-label'), ...[...e.childNodes].filter((x) => x.nodeType === 3).map((x) => x.data)]).filter(Boolean).join('\n'));
  const english = async (name) => {
    const text = await shown(); assert.ok(!JP.test(text), `${name}: ${text.split('\n').filter((l) => JP.test(l))}`);
    assert.deepEqual(await ed.evaluate(() => [...document.querySelectorAll('header, nav, nav button, .tabs, .tabs button, #props, #layers, #layer-ops, .basis, dialog[open], dialog[open] button, #menu')].filter((e) => e.offsetWidth && e.scrollWidth > e.clientWidth + 1).map((e) => e.id || e.className || e.textContent)), [], name);
    await ed.screenshot({ path: `${out}/en-${name}.png` });
  };
  assert.equal(await ed.evaluate(() => document.documentElement.lang), 'en'); assert.equal(await ed.innerText('#home-open'), 'Open a file'); await english('home');
  await ed.evaluate(async () => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; await setImage(await new Promise((r) => c.toBlob(r))); });
  for (const w of [1132, 1032, 900]) { await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 672), w); await wait(200); await english(`w${w}`); }
  for (const t of await ed.evaluate(() => TOOLS.map((x) => x[0]).filter((x) => x !== 'image'))) { await ed.click(`[data-tool=${t}]`); await english(t); }
  await ed.evaluate(() => { setTool('select'); const c = document.createElement('canvas'); c.width = c.height = 40; assets.set('a', c);
    change(() => { for (const s of [{ type: 'bezier', nodes: [[10, 10], [90, 90]].map(([x, y]) => ({ x, y, ix: x, iy: y, ox: x, oy: y })) }, { type: 'image', src: 'a', x: 100, y: 10, w: 40, h: 40 }, { type: 'text', x: 200, y: 20, text: 'abc' }]) pushShape({ ...styleFor(s.type), ...s }); }); });
  for (const i of [0, 1, 2]) { await ed.evaluate((i) => { sel = new Set([i]); refresh(); }, i); await english(`shape${i}`); }
  await ed.evaluate(() => openMenu(300, 200)); await english('order'); await ed.keyboard.press('Escape');
  await ed.click('[data-act=replace]'); await english('replace'); await ed.keyboard.press('Escape');
  await ed.click('[data-act=canvas]'); await english('canvas'); await ed.click('#canvas-cancel');
  await ed.click('#settings'); await ed.waitForFunction(() => $('settings-box').open); await english('settings');
  if (!MAC) await ed.evaluate(() => { showOpenWith('other'); showShortcuts({ start: 'other', desktop: 'ok', target: 'C:\\' }); }); await english('settings2'); await ed.click('#settings-close');
  await app.evaluate(({ dialog, BrowserWindow }) => { dialog.showMessageBox = async (_w, o) => { globalThis.box = [o.message, ...o.buttons]; return { response: 1 }; }; setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 20); }); await wait(300);
  assert.deepEqual(await app.evaluate(() => box), ['You have unsaved edits. Close anyway?', 'Close without saving', 'Cancel']);
  assert.deepEqual(errors, []);
  ok('日本語以外の環境では英語で表示する');
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); }); await app.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
