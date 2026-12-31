'use strict';
const $ = (id) => document.getElementById(id);
const view = $('view'), ctx = view.getContext('2d'), stage = $('stage'), ta = $('text');

const TOOLS = [
  ['select', tr('tool.select'), 'V', 'M5 3l13 8-6 1.5L9 19z'],
  ['crop', tr('tool.crop'), 'C', 'M7 2v15h15M2 7h15v15'],
  ['rect', tr('tool.rect'), 'R', 'M4 6h16v12H4z'],
  ['ellipse', tr('tool.ellipse'), 'O', 'M3 12a9 6.5 0 1 0 18 0a9 6.5 0 1 0-18 0'],
  ['arrow', tr('tool.arrow'), 'A', 'M4 20L20 4M11 4h9v9'],
  ['line', tr('tool.line'), 'L', 'M4 20L20 4'],
  ['bezier', tr('tool.bezier'), 'B', 'M4 19C6 4 17 21 20 5M4 19h.01M20 5h.01'],
  ['pen', tr('tool.pen'), 'P', 'M3 17c4-12 7-12 8-5s4 6 10-5'],
  ['marker', tr('tool.marker'), 'H', 'M4 20h16M7 15l8-11 4 3-8 10H7z'],
  ['text', tr('tool.text'), 'T', 'M5 7V4h14v3M12 4v16M9 20h6'],
  ['balloon', tr('tool.balloon'), 'S', 'M4 4h16v11h-8l-6 5v-5H4z'],
  ['mosaic', tr('tool.mosaic'), 'M', 'M4 4h16v16H4zM4 12h16M12 4v16M4 8h8M12 16h8M8 4v8M16 12v8'],
  ['image', tr('tool.image'), 'I', 'M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 4M15.5 9h.01'],
];
// 前の版が localStorage に入れた設定を、設定ファイルに移す
{
  const old = {};
  for (const k of ['palette', 'style', 'columns']) try { if (localStorage[k]) old[k] = JSON.parse(localStorage[k]); } catch { /* 壊れたものは移さない */ }
  if (Object.keys(old).length && api.importSettings(old)) localStorage.clear();
}
const settings = api.settings();

// 色ボタン。初期値は基本の16色で、それぞれ好きな色に変えられる
const COLORS = ['#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080', '#800080',
  '#ffffff', '#c0c0c0', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff'];
const paletteFrom = (saved) => COLORS.map((c, i) => (/^#[0-9a-f]{6}$/i.test(saved?.[i]) ? saved[i] : c));
let palette = paletteFrom(settings.palette);

let base = null;                    // 今の元画像。bases のうち doc.base が指すもの。切り抜いても元のまま残す
const bases = new Map();            // 差し替えを元に戻せるよう、履歴にある元画像も持つ。id -> canvas
let baseCount = 0;
// shapes は常にレイヤー順に並ぶ。crop はキャンバス（書き出す範囲）で、元画像の左上が原点。元画像より広くもできる
let doc = { layers: [], shapes: [], crop: null, base: '', bg: null };
let active = null;                  // 描き込み先レイヤーの id
let path = null;                    // 描きかけのベジエ曲線 { shape, hover }
let undoStack = [], redoStack = [], saved = '';
let tool = 'select', sel = new Set(), drag = null, cropDraft = null, editing = null, spaceDown = false;
let zoom = 1, ox = 0, oy = 0;       // 画面(CSS px) = 画像 * zoom + o
let fitted = true, pasteShift = 0;
// 色・太さ・文字サイズは全ツール共通、それ以外は図形の種類ごとに直前の設定を覚える
const SHARED = ['color', 'width', 'size'];
const WORDED = ['text', 'balloon'], FRAMED = ['rect', 'balloon']; // 文字の入る図形と、枠線と背景を両方なしにはできない図形
const style = { color: '#ff0000', width: 4, size: 28, by: {}, ...settings.style };
style.by ??= {};
function styleFor(type) {
  const s = { color: type === 'marker' ? '#ffff00' : style.color, width: style.width, opacity: 100, fill: false };
  if (type === 'text') Object.assign(s, { size: style.size, font: '', bold: true, italic: false, bg: null, border: null, borderWidth: 2, radius: 0 });
  if (type === 'rect') Object.assign(s, { radius: 0, border: style.color, bg: null });
  if (type === 'balloon') Object.assign(s, { color: '#000000', size: style.size, font: '', bold: true, italic: false, bg: '#ffffff', border: style.color, radius: 12 });
  if (HEADED.includes(type)) Object.assign(s, { start: 'none', end: type === 'arrow' ? 'triangle' : 'none', headSize: 100 });
  if (type === 'image') return { color: '#e5262b', width: 4, opacity: 100, fill: true, border: null, borderWidth: 2, radius: 0 }; // 貼るときは必ず素のまま
  Object.assign(s, style.by[type]);
  if (type === 'mosaic') Object.assign(s, { fill: true, opacity: 100 });
  if (FRAMED.includes(type)) { s.fill = false; if (!s.border && !s.bg) s.border = style.color; }
  return s;
}
const usesKey = (type, k) => ({
  size: WORDED.includes(type), font: WORDED.includes(type), bold: WORDED.includes(type), italic: WORDED.includes(type), radius: ['rect', 'text', 'image', 'balloon'].includes(type), bg: ['text', 'rect', 'balloon'].includes(type),
  border: ['text', 'image', 'rect', 'balloon'].includes(type), borderWidth: type === 'text' || type === 'image', fill: FILLABLE.includes(type), closed: type === 'bezier',
  start: HEADED.includes(type), end: HEADED.includes(type), headSize: HEADED.includes(type),
  opacity: type !== 'mosaic', color: !['mosaic', 'image', 'rect'].includes(type), width: !['text', 'image'].includes(type),
})[k];

// ---------- レイヤー ----------

const layerOf = (s) => doc.layers.find((l) => l.id === s.layer);
const editable = (s) => { const l = layerOf(s); return l.visible && !l.locked; };
const current = () => doc.layers.find((l) => l.id === active) || doc.layers[doc.layers.length - 1];
function canDraw() {
  const l = current();
  if (l.visible && !l.locked) return true;
  say(tr(l.locked ? 'layer.noDraw.locked' : 'layer.noDraw.hidden', { name: l.name }));
  return false;
}
// 図形をレイヤー順に並べ直す。選択は同じ図形を指したままにする
function arrange() {
  const on = new Set(picked()), order = new Map(doc.layers.map((l, i) => [l.id, i]));
  doc.shapes.sort((a, b) => order.get(a.layer) - order.get(b.layer));
  sel = new Set(doc.shapes.flatMap((s, i) => (on.has(s) && editable(s) ? [i] : [])));
}
function pushShape(s) {
  s.layer = current().id;
  doc.shapes.push(s);
  arrange();
  return doc.shapes.indexOf(s);
}

// ---------- 履歴 ----------

const snap = () => JSON.stringify(doc);
const reportState = () => api.setState({ open: !!base, dirty: !!base && snap() !== saved });
function change(fn) {
  const before = snap();
  fn();
  arrange();
  commit(before);
}
function commit(before) {
  if (snap() === before) return;
  undoStack.push(before);
  if (undoStack.length > 200) undoStack.shift();
  redoStack = [];
  refresh();
}
function travel(from, to) {
  finishText();
  if (path) { // 曲線を描いている途中は、最後の点だけを取り消す
    if (from === undoStack) { path.shape.nodes.pop(); if (!path.shape.nodes.length) path = null; draw(); }
    return;
  }
  if (!from.length || drag) return;
  to.push(snap());
  const was = JSON.stringify(doc.crop);
  doc = JSON.parse(from.pop());
  base = bases.get(doc.base);
  sel.clear();
  if (tool === 'crop') cropDraft = { ...doc.crop };
  if (fitted && was !== JSON.stringify(doc.crop)) fit();
  refresh();
}
const undo = () => travel(undoStack, redoStack), redo = () => travel(redoStack, undoStack);

// ---------- 読み込みと書き出し ----------

const rectOf = (image) => ({ x: 0, y: 0, w: image.width, h: image.height });
const fullCrop = () => (doc.crop ? unionRect(rectOf(base), doc.crop) : rectOf(base)); // 切り抜きで選べる範囲
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const sizeOk = (w, h) => w >= 1 && h >= 1 && w <= 30000 && h <= 30000 && w * h <= 2e8;
function hasClear(c) { // 透けている部分があるか。大きい画像でもメモリーを使いすぎないよう、少しずつ読む
  const g = c.getContext('2d');
  for (let y = 0; y < c.height; y += 256) {
    const d = g.getImageData(0, y, c.width, Math.min(256, c.height - y)).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  }
  return false;
}
function addBase(bmp) {
  const c = document.createElement('canvas'), id = `b${++baseCount}`;
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0);
  c.hasClear = hasClear(c);
  bases.set(id, c);
  return id;
}

async function setImage(blob, extra) {
  const bmp = await createImageBitmap(blob), loaded = await loadAssets(extra?.assets);
  finishText();
  finishPath();
  bases.clear(); baseCount = 0;
  const id = addBase(bmp);
  base = bases.get(id);
  assets.clear(); // 前の画像の履歴も消えるので、貼り付けた画像も手放す
  loaded.forEach(([id, c]) => assets.set(id, c));
  doc = { ...cleanDoc(extra?.layers, extra?.shapes), crop: extra?.crop || rectOf(base), base: id, bg: extra?.bg || null };
  active = doc.layers[doc.layers.length - 1].id; path = null;
  undoStack = []; redoStack = []; sel.clear(); drag = null; fitted = true;
  arrange();
  saved = snap();
  document.body.classList.remove('empty');
  layoutColumns();
  setTool('select');
  resize();
}

// 図形とレイヤーを残して、元画像だけを差し替える
async function replaceBase(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob); } catch (err) {
    console.warn(err);
    return say(tr('image.unreadable'));
  }
  finishText(); finishPath();
  if (tool !== 'select') setTool('select');
  change(() => {
    const old = rectOf(base), c = doc.crop, cut = inside(c, old) && (c.w < old.w || c.h < old.h);
    doc.base = addBase(bmp);
    base = bases.get(doc.base);
    if (!cut || !inside(c, rectOf(base))) doc.crop = rectOf(base); // 切り抜いてあれば、収まるかぎり同じ範囲を使う
  });
  const used = new Set([snap(), ...undoStack, ...redoStack].map((t) => JSON.parse(t).base));
  for (const id of bases.keys()) if (!used.has(id)) bases.delete(id);
  fitView();
  say(tr('base.replaced'));
  return true;
}
async function replaceFrom(where) {
  if (where === 'clip') {
    const c = await api.readClipboard();
    return c?.kind === 'image' ? replaceBase(new Blob([c.bytes])) : say(tr('clip.noImage'));
  }
  const item = await api.openFile({ imageOnly: true });
  if (item && await replaceBase(new Blob([item.bytes]))) api.used(item.path);
}

// ---------- 貼り付ける画像 ----------

async function toCanvas(blob) {
  const bmp = await createImageBitmap(blob), c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
  return c;
}
const pngBytes = (url) => Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
async function loadAssets(raw) {
  const out = [];
  for (const [id, url] of Object.entries(raw || {})) {
    if (typeof url === 'string' && url.startsWith('data:image/png;base64,')) out.push([id, await toCanvas(new Blob([pngBytes(url)]))]);
  }
  return out;
}
const packAssets = (shapes) => Object.fromEntries([...new Set(shapes.filter((s) => s.type === 'image').map((s) => s.src))]
  .map((id) => [id, assets.get(id).toDataURL('image/png')]));

// at は置く中心（画像座標）。なければ今見えている範囲の中央
async function placeImage(blob, at) {
  finishText(); finishPath();
  if (!canDraw()) return;
  let c;
  try { c = await toCanvas(blob); } catch (err) {
    console.warn(err);
    return say(tr('image.unreadable'));
  }
  if (tool !== 'select') setTool('select');
  const r = doc.crop, k = c.width > r.w || c.height > r.h ? Math.min(r.w / c.width, r.h / c.height) * 0.9 : 1;
  const w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k));
  const p = at || toImg(stage.clientWidth / 2, stage.clientHeight / 2);
  const x = Math.min(Math.max(p.x, r.x), r.x + r.w), y = Math.min(Math.max(p.y, r.y), r.y + r.h);
  const id = crypto.randomUUID();
  assets.set(id, c);
  change(() => { sel = new Set([pushShape({ type: 'image', src: id, ...styleFor('image'), x: Math.round(x - w / 2), y: Math.round(y - h / 2), w, h })]); });
  say(tr(k < 1 ? 'image.pastedSmaller' : 'image.pasted'));
  return true;
}
// 画像の幅に収まらない行を、単語の切れ目で折り返す
function wrapText(s, max) {
  const words = new Intl.Segmenter('ja', { granularity: 'word' });
  const width = (t) => textSize({ ...s, text: t }).w;
  return s.text.split('\n').flatMap((line) => {
    if (width(line) <= max) return [line];
    const out = [];
    let now = '';
    for (const { segment } of words.segment(line)) {
      for (const part of width(segment) > max ? [...segment] : [segment]) {
        if (now && width(now + part) > max) { out.push(now.trimEnd()); now = part.trimStart(); } else now += part;
      }
    }
    return [...out, now];
  }).join('\n');
}
function placeText(raw) {
  finishText(); finishPath();
  const text = raw.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/\s+$/, '').replace(/^\n+/, '');
  if (!text) return say(tr('clip.nothing'));
  if (text.length > 5000) return say(tr('text.tooLong'));
  if (!canDraw()) return;
  if (tool !== 'select') setTool('select');
  const r = doc.crop, s = { ...styleFor('text'), type: 'text', x: 0, y: 0, text }, p = toImg(stage.clientWidth / 2, stage.clientHeight / 2);
  s.text = wrapText(s, Math.max(s.size * 2, r.w * 0.9 - textPad(s).x * 2));
  // 見えている範囲の中央に置き、書き出し範囲からはみ出すときは左上を合わせる
  const b = bounds(s), fitIn = (c, size, start, len) => Math.max(start, Math.min(c - size / 2, start + len - size));
  moveShape(s, Math.round(fitIn(p.x, b.w, r.x, r.w) - b.x), Math.round(fitIn(p.y, b.h, r.y, r.h) - b.y));
  change(() => { sel = new Set([pushShape(s)]); });
  say(tr('text.pasted'));
}
async function pickImage() {
  if (!base || !canDraw()) return;
  const item = await api.openFile({ imageOnly: true });
  if (item && await placeImage(new Blob([item.bytes]))) api.used(item.path);
}

async function openItem(item) {
  if (!item) return;
  if (item.failed) return alert(tr('file.failed', { file: item.failed }));
  if (item.missing) { await showRecent(); return alert(tr('file.missing', { file: item.missing })); }
  try {
    if (base && snap() !== saved && !confirm(tr('file.replace.ask'))) return;
    if (item.kind !== 'project') { await setImage(new Blob([item.bytes])); return void (item.path && api.used(item.path)); }
    const p = JSON.parse(new TextDecoder().decode(item.bytes));
    if (p.app !== 'sauerpaint' || !/^data:image\/png;base64,/.test(p.image)) throw new Error('format');
    const bytes = pngBytes(p.image);
    const c = p.crop || {}, ok = [c.x, c.y, c.w, c.h].every((v) => Number.isFinite(v) && Math.abs(v) < 1e6) && sizeOk(c.w, c.h);
    const crop = ok ? { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w), h: Math.round(c.h) } : null;
    await setImage(new Blob([bytes]), { layers: p.layers, shapes: p.shapes, assets: p.assets, crop, bg: /^#[0-9a-f]{6}$/i.test(p.bg) ? p.bg : null });
    if (item.path) api.used(item.path);
  } catch (err) {
    console.error(err);
    alert(tr('file.broken'));
  }
}

function clampRect(r, f) {
  const x = Math.round(Math.min(Math.max(f.x, r.x), f.x + f.w - 1)), y = Math.round(Math.min(Math.max(f.y, r.y), f.y + f.h - 1));
  return { x, y, w: Math.round(Math.min(Math.max(1, r.w), f.x + f.w - x)), h: Math.round(Math.min(Math.max(1, r.h), f.y + f.h - y)) };
}

async function renderPng() {
  const { x, y, w, h } = doc.crop;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (doc.bg) { g.fillStyle = doc.bg; g.fillRect(0, 0, w, h); }
  g.translate(-x, -y);
  g.drawImage(base, 0, 0);
  drawLayers(g, doc, base);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

async function output(fn) {
  if (!base) return;
  finishText();
  finishPath();
  if (tool === 'crop') applyCrop();
  const state = snap();
  try {
    const text = await fn();
    if (text) { saved = state; reportState(); say(text); }
  } catch (err) {
    console.error(err);
    say(tr('failed', { reason: String(err.message || err).replace(/^Error invoking.*?: /, '') }));
  }
}
const copyImage = () => output(async () => { await api.copyImage(await renderPng()); return tr('image.copied'); });
const saveImage = () => output(async () => {
  const name = await api.save('image', await renderPng());
  return name && tr('saved', { name });
});
const saveProject = () => output(async () => {
  const json = JSON.stringify({ app: 'sauerpaint', v: 4, image: base.toDataURL('image/png'), assets: packAssets(doc.shapes), ...doc, base: undefined }); // 差し替える前の画像は入れない
  const name = await api.save('project', new TextEncoder().encode(json));
  return name && tr('saved', { name });
});

let msgTimer;
function say(text) {
  $('msg').textContent = text;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => { $('msg').textContent = ''; }, 5000);
}

// ---------- 表示 ----------

const dpr = () => devicePixelRatio || 1;
const region = () => (tool === 'crop' ? fullCrop() : doc.crop);

function fit() {
  const r = region(), pad = 28, W = stage.clientWidth, H = stage.clientHeight;
  zoom = Math.max(0.02, Math.min(1 / dpr(), (W - pad * 2) / r.w, (H - pad * 2) / r.h));
  center();
  fitted = true;
}
function center() {
  const r = region(), snapPx = (v) => Math.round(v * dpr()) / dpr();
  ox = snapPx((stage.clientWidth - r.w * zoom) / 2 - r.x * zoom);
  oy = snapPx((stage.clientHeight - r.h * zoom) / 2 - r.y * zoom);
}
function zoomTo(z, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) {
  z = Math.min(16, Math.max(0.05, z));
  const p = toImg(cx, cy);
  zoom = z; ox = cx - p.x * z; oy = cy - p.y * z;
  fitted = false;
  draw();
}
function resize() {
  if (!base) return;
  view.width = Math.round(stage.clientWidth * dpr());
  view.height = Math.round(stage.clientHeight * dpr());
  if (fitted) fit();
  draw();
}

const toImg = (x, y) => ({ x: (x - ox) / zoom, y: (y - oy) / zoom });
const isTwo = (s) => s.type === 'line' || s.type === 'arrow';

function handlesOf(b, corners) {
  const { x, y, w, h } = b, X = x + w, Y = y + h, mx = x + w / 2, my = y + h / 2;
  const c = [['nw', x, y], ['ne', X, y], ['se', X, Y], ['sw', x, Y]];
  return corners ? c : [...c, ['n', mx, y], ['e', X, my], ['s', mx, Y], ['w', x, my]];
}
function activeHandles() {
  if (tool === 'crop') return handlesOf(cropDraft);
  if (sel.size !== 1) return [];
  const s = doc.shapes[[...sel][0]];
  if (isTwo(s)) return s.pts.map((p, i) => [i, p[0], p[1]]);
  if (s.nodes) return [
    ...s.nodes.map((n, i) => [`n${i}`, n.x, n.y]),
    ...s.nodes.flatMap((n, i) => [['i', n.ix, n.iy], ['o', n.ox, n.oy]].filter(([, x, y]) => x !== n.x || y !== n.y).map(([k, x, y]) => [k + i, x, y])),
  ];
  if (s.tip) return [['tip', ...s.tip], ...handlesOf(bounds(s))];
  return handlesOf(bounds(s), s.type === 'text');
}

let queued = false;
function draw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; paint(); });
}
function paint() {
  if (!base) return;
  const d = dpr(), k = zoom * d, r = region(), u = 1 / zoom;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.setTransform(k, 0, 0, k, ox * d, oy * d);
  ctx.save();
  ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
  const sheet = $('checker'); // 透明な余白や、元画像の透けている部分の下に市松模様を見せる
  sheet.hidden = !!doc.bg || (!base.hasClear && inside(r, rectOf(base)));
  if (!sheet.hidden) Object.assign(sheet.style, { left: `${ox + r.x * zoom}px`, top: `${oy + r.y * zoom}px`, width: `${r.w * zoom}px`, height: `${r.h * zoom}px` });
  if (doc.bg) { ctx.fillStyle = doc.bg; ctx.fillRect(r.x, r.y, r.w, r.h); }
  ctx.imageSmoothingEnabled = k < 1 || (k > 1 && k < 2);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(base, 0, 0);
  let extra = drag?.shape;
  if (path) {
    const n = path.shape.nodes, h = path.hover;
    extra = h && !drag ? { ...path.shape, nodes: [...n, corner(h.x, h.y)] } : path.shape;
  }
  if (editing?.style.type === 'balloon') extra = { ...editing.style, ...bounds({ ...editing.style, text: ta.value }), text: '' }; // 文字は入力欄が見せる
  drawLayers(ctx, doc, base, { extra, skip: doc.shapes[editing?.index] });
  ctx.restore();

  if (tool === 'crop') {
    const c = cropDraft;
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.rect(c.x, c.y, c.w, c.h); ctx.fill('evenodd');
    frame(c, u, false);
  } else {
    for (const i of sel) if (i !== editing?.index && !isTwo(doc.shapes[i]) && !(doc.shapes[i].nodes && sel.size === 1)) frame(bounds(doc.shapes[i]), u, true);
    if (drag?.mode === 'marquee') frame(drag.rect, u, true);
  }
  if (editing) return;
  const nodes = path ? path.shape.nodes : sel.size === 1 && doc.shapes[[...sel][0]].nodes;
  if (nodes && tool !== 'crop') {
    ctx.strokeStyle = '#2f7fd6'; ctx.lineWidth = u;
    for (const n of nodes) { ctx.beginPath(); ctx.moveTo(n.ix, n.iy); ctx.lineTo(n.x, n.y); ctx.lineTo(n.ox, n.oy); ctx.stroke(); }
  }
  const marks = path ? path.shape.nodes.map((n) => ['n', n.x, n.y]) : activeHandles();
  for (const [k, x, y] of marks) {
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#2f7fd6'; ctx.lineWidth = 1.5 * u;
    ctx.beginPath();
    if (k === 'tip' || /^[io]\d/.test(k)) ctx.arc(x, y, 4 * u, 0, 7); else ctx.rect(x - 4.5 * u, y - 4.5 * u, 9 * u, 9 * u);
    ctx.fill(); ctx.stroke();
  }
}
function frame(b, u, dashed) {
  ctx.lineWidth = u;
  ctx.setLineDash([]); ctx.strokeStyle = '#fff'; ctx.strokeRect(b.x, b.y, b.w, b.h);
  if (dashed) ctx.setLineDash([4 * u, 4 * u]);
  ctx.strokeStyle = '#2f7fd6'; ctx.strokeRect(b.x, b.y, b.w, b.h);
  ctx.setLineDash([]);
}

function refresh() {
  $('undo').disabled = !undoStack.length;
  $('redo').disabled = !redoStack.length;
  const c = tool === 'crop' ? cropDraft : doc.crop;
  $('info').textContent = c ? `${c.w} × ${c.h} px` : '';
  buildProps();
  if (base) buildLayers();
  if (base) reportState();
  draw();
}

// ---------- ツールと設定欄 ----------

$('tools').innerHTML = TOOLS.map(([id, name, key, d]) =>
  `<button data-tool="${id}" title="${name} (${key})"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${name}</button>`).join('');
$('tools').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) { setTool(b.dataset.tool); view.focus(); }
});

function setTool(next) {
  if (next === 'image') { pickImage(); return; }
  finishText();
  finishPath();
  const was = tool;
  tool = next;
  if (next !== 'select') sel.clear();
  if (next === 'crop' && base) cropDraft = { ...doc.crop };
  if ((next === 'crop') !== (was === 'crop') && base) fit();
  document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === tool));
  view.style.cursor = tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
  refresh();
}

function applyCrop() {
  const c = { ...cropDraft };
  change(() => { doc.crop = c; });
  setTool('select');
}

const picked = () => [...sel].sort((a, b) => a - b).map((i) => doc.shapes[i]);

let propsKey = '';
let target = 'color'; // 色ボタンで変える対象。文字では color / bg / border、四角では bg / border
const HINTS = { select: tr('hint.select'), bezier: tr('hint.bezier'), balloon: tr('hint.balloon') };
function buildProps() {
  const list = picked(), types = list.length ? list.map((s) => s.type) : [tool];
  const any = (k) => tool !== 'crop' && types.some((t) => TOOLS.some((x) => x[0] === t) && t !== 'select' && usesKey(t, k));
  const cur = list[0] || styleFor(tool);
  const all = (t) => types.every((x) => x === t);
  const targets = [['color', tr(types.some((t) => WORDED.includes(t)) ? 'color.text' : 'color.line')], ['bg', tr('color.bg')], ['border', tr('color.border')]].filter(([k]) => any(k));
  if (!targets.some(([k]) => k === target)) target = any('border') && !any('color') ? 'border' : 'color';
  const keys = ['opacity', 'font', 'size', 'bold', 'italic', 'width', 'borderWidth', 'radius', 'fill', 'closed', 'start', 'end', 'headSize'];
  const layerIds = doc.layers.map((l) => l.id + l.name).join();
  const key = JSON.stringify([tool, target, targets, any('font') ? [fonts.length, cur.font] : 0, keys.map(any), list.length, all('mosaic'), list.length ? layerIds : '']);
  if (key !== propsKey) {
    propsKey = key;
    const range = (id, name, min, max, step = 1) => `<label>${name}<input type="range" id="p-${id}" min="${min}" max="${max}" step="${step}"><output id="p-${id}-v"></output></label>`;
    const tick = (id, name) => `<label class="tick"><input type="checkbox" id="p-${id}">${name}</label>`;
    const heads = (id, name) => `<label>${name}<select id="p-${id}">${HEADS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>`;
    let h = '';
    if (tool === 'crop') h = `<span class="hint">${tr('hint.crop')}</span><button id="crop-ok" class="main">${tr('crop.apply')}</button><button id="crop-all" class="block">${tr('crop.all')}</button><button id="crop-no" class="block">${tr('crop.cancel')}</button>`;
    if (all('image')) h += `<span>${tr('color.ofBorder')}</span>`;
    if (targets.length > 1) h += `<div class="tabs" role="group" aria-label="${tr('color.target')}">` + targets.map(([k, n]) => `<button data-target="${k}" aria-pressed="${k === target}">${n}</button>`).join('') + '</div>';
    if (targets.length) h += '<div class="swatches">' + palette.map((_, i) => `<button class="sw" data-i="${i}"></button>`).join('')
      + (target === 'color' ? '' : `<button class="sw none" data-c="" title="${tr('none')}" aria-label="${tr('none')}"></button>`)
      + `<input type="color" id="p-slot" tabindex="-1" aria-hidden="true"></div><button id="p-colors" class="block">${tr('color.reset')}</button>`;
    if (any('opacity')) h += range('opacity', tr('prop.opacity'), 5, 100, 5);
    if (any('font')) h += `<label>${tr('prop.font')}<select id="p-font"></select></label>`;
    if (any('size')) h += `<label>${tr('prop.size')}<input type="number" id="p-size" min="6" max="400"></label>`;
    if (any('bold')) h += `<div class="ticks">${tick('bold', tr('prop.bold'))}${tick('italic', tr('prop.italic'))}</div>`;
    if (any('width')) h += range('width', tr(all('mosaic') ? 'prop.grain' : types.every((t) => FRAMED.includes(t)) ? 'prop.borderWidth' : 'prop.width'), 1, 24);
    if (any('borderWidth')) h += range('borderWidth', tr('prop.borderWidth'), 1, 24);
    if (any('radius')) h += range('radius', tr('prop.radius'), 0, 100);
    if (any('fill')) h += tick('fill', tr('prop.fill'));
    if (list.length && any('closed')) h += tick('closed', tr('prop.closed'));
    if (any('start')) h += heads('start', tr('prop.start')) + heads('end', tr('prop.end')) + range('headSize', tr('prop.headSize'), 50, 300, 10);
    if (list.length) {
      h += `<label>${tr('layer')}<select id="p-layer"></select></label><button id="p-del" class="block" title="Delete">${tr('delete')}</button>`;
      if (all('image')) h += `<button id="p-natural" class="block">${tr('prop.natural')}</button><span class="hint">${tr('hint.image')}</span>`;
      if (list.length === 1 && all('balloon')) h += `<span class="hint">${tr('hint.tail')}</span>`;
      if (list.length === 1 && all('bezier')) h += `<span class="hint">${tr('hint.nodes')}</span>`;
    } else if (HINTS[tool]) h += `<span class="hint">${HINTS[tool]}</span>`;
    $('props').innerHTML = h;
    if ($('p-font')) fillFonts($('p-font'), cur.font);
    if ($('p-layer')) $('p-layer').append(...[...doc.layers].reverse().map((l) => new Option(l.name, l.id)));
  }
  document.querySelectorAll('.sw').forEach((b) => {
    const c = palette[b.dataset.i];
    if (c && b.dataset.c !== c) {
      b.dataset.c = c; b.style.setProperty('--c', c); b.setAttribute('aria-label', tr('color.name', { color: c }));
      b.title = tr('color.about', { color: c });
    }
    b.setAttribute('aria-pressed', b.dataset.c === (cur[target] || ''));
  });
  if ($('p-colors')) $('p-colors').hidden = palette.every((c, i) => c === COLORS[i]);
  for (const k of keys) {
    const e = $(`p-${k}`), v = cur[k] ?? { fill: false, closed: false, font: '', bold: true, italic: false, size: style.size, radius: 0, borderWidth: 2, headSize: 100, start: 'none', end: 'none' }[k];
    if (!e) continue;
    if (e.type === 'checkbox') e.checked = !!v;
    else if (document.activeElement !== e || e.type !== 'number') e.value = k === 'size' ? Math.round(v) : v;
    if ($(`p-${k}-v`)) $(`p-${k}-v`).textContent = k === 'opacity' || k === 'headSize' ? `${v}%` : v;
  }
  if ($('p-layer')) $('p-layer').value = list[0].layer;
}

// パソコンに入っているフォントの一覧。取得には一度の操作が必要なので、最初のクリックかキー入力で読む
let fonts = [];
async function loadFonts() {
  if (fonts.length) return;
  try { fonts = [...new Set((await queryLocalFonts()).map((f) => cleanFont(f.family)))].filter((f) => f && f[0] !== '@' && f[0] !== '.').sort((a, b) => a.localeCompare(b, LANG)); } catch (err) { console.warn(err); }
  if (!fonts.length) fonts = MAC ? ['Hiragino Sans', 'Hiragino Mincho ProN', 'Hiragino Maru Gothic ProN', 'Arial', 'Helvetica Neue', 'Menlo', 'Times New Roman'] : ['Meiryo', 'MS Gothic', 'MS Mincho', 'Yu Gothic', 'Yu Mincho', 'Arial', 'Consolas', 'Segoe UI', 'Times New Roman'];
  if (base) buildProps();
}
for (const type of ['pointerup', 'keydown']) addEventListener(type, () => loadFonts(), { once: true, capture: true });
function fillFonts(select, now) {
  const add = (value, name) => { const o = new Option(name, value); o.style.fontFamily = value ? `"${value}"` : ''; select.append(o); };
  add('', tr('prop.font.default'));
  if (now && !fonts.includes(now)) add(now, fonts.length ? tr('prop.font.missing', { name: now }) : now);
  fonts.forEach((f) => add(f, f));
}

let styleBefore = null; // スライダーを動かしている間は履歴を1つにまとめる
function setStyle(k, v, final = true) {
  const type = sel.size ? picked()[0].type : tool;
  // 四角と吹き出しの枠線と背景を両方なしにすると見えなくなるので、最後の1つは消さない
  const vanish = (s) => FRAMED.includes(s.type) && !v && (k === 'bg' ? !s.border : k === 'border' && !s.bg);
  if ((sel.size ? picked() : [{ ...styleFor(tool), type: tool }]).every(vanish)) return say(tr('rect.needsOne'));
  if (FRAMED.includes(type) && k === 'border' && v) { style.color = v; delete style.by[type]?.border; } // 枠線の色はほかの図形と共通
  else if (SHARED.includes(k) && !(k === 'color' && (type === 'marker' || type === 'balloon'))) style[k] = v;
  else if (k !== 'closed' && type !== 'image') style.by[type] = { ...style.by[type], [k]: v };
  api.saveSetting('style', style);
  if (editing) { editing.style[k] = v; layoutText(); }
  if (path && usesKey('bezier', k)) path.shape[k] = v;
  styleBefore ??= snap();
  for (const s of picked()) if (usesKey(s.type, k) && !vanish(s)) s[k] = v;
  if (final) { const b = styleBefore; styleBefore = null; commit(b); }
  refresh();
}
// 色ボタンの色を、色ダイアログで変える
let slot = -1;
function editSlot(b) {
  const e = $('p-slot');
  slot = +b.dataset.i;
  e.style.left = `${b.offsetLeft}px`; e.style.top = `${b.offsetTop}px`; // ダイアログはボタンのそばに出る
  e.value = palette[slot];
  e.showPicker();
}
function storePalette() { api.saveSetting('palette', palette); }
for (const type of ['dblclick', 'contextmenu']) $('props').addEventListener(type, (e) => {
  const b = e.target.closest('.sw[data-i]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  editSlot(b);
});
$('props').addEventListener('mousedown', (e) => { if (editing && e.target.closest('button')) e.preventDefault(); });
$('props').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.target) { target = b.dataset.target; return buildProps(); }
  if (b.dataset.c !== undefined) return setStyle(target, b.dataset.c || null);
  const fn = {
    'crop-ok': applyCrop, 'crop-all': () => { cropDraft = fullCrop(); refresh(); }, 'crop-no': () => setTool('select'),
    'p-natural': () => change(() => picked().forEach((s) => { const a = assets.get(s.src); Object.assign(s, { w: a.width, h: a.height }); })),
    'p-del': removeSelected,
    'p-colors': () => { palette = [...COLORS]; storePalette(); buildProps(); },
  }[b.id];
  if (fn) fn();
});
function onProp(e, final) {
  const t = e.target, k = t.id.slice(2);
  if (k === 'layer') { if (final) moveToLayer(t.value); return; }
  if (t.type === 'checkbox' || t.tagName === 'SELECT') { if (final) setStyle(k, t.type === 'checkbox' ? t.checked : t.value); return; }
  if (k === 'slot') { palette[slot] = t.value; if (final) storePalette(); return setStyle(target, t.value, final); }
  if (k === 'size') { if (t.value >= 6) setStyle(k, Math.min(400, +t.value), final); return; }
  setStyle(k, t.type === 'range' ? +t.value : t.value, final);
}
$('props').addEventListener('input', (e) => onProp(e, false));
$('props').addEventListener('change', (e) => onProp(e, true));

function removeSelected() {
  change(() => { doc.shapes = doc.shapes.filter((_, i) => !sel.has(i)); sel.clear(); });
}
// 描画順はレイヤーの中で変える
function ordered(to) {
  const on = new Set(picked());
  return doc.layers.flatMap((l) => {
    const a = doc.shapes.filter((s) => s.layer === l.id), hit = a.filter((s) => on.has(s)), rest = a.filter((s) => !on.has(s));
    if (to === 'front') return [...rest, ...hit];
    if (to === 'back') return [...hit, ...rest];
    if (to === 'up') { for (let i = a.length - 2; i >= 0; i--) if (on.has(a[i]) && !on.has(a[i + 1])) [a[i], a[i + 1]] = [a[i + 1], a[i]]; }
    else for (let i = 1; i < a.length; i++) if (on.has(a[i]) && !on.has(a[i - 1])) [a[i], a[i - 1]] = [a[i - 1], a[i]];
    return a;
  });
}
function reorder(to) {
  if (!sel.size) return;
  change(() => {
    const on = new Set(picked());
    doc.shapes = ordered(to);
    sel = new Set(doc.shapes.flatMap((s, i) => (on.has(s) ? [i] : [])));
  });
}

// 右クリックメニュー
const ORDER = [['front', tr('order.front'), tr('order.front.key')], ['up', tr('order.up'), tr('order.up.key')], ['down', tr('order.down'), tr('order.down.key')], ['back', tr('order.back'), tr('order.back.key')]];
const menu = $('menu');
function openMenu(x, y) {
  menu.innerHTML = ORDER.map(([to, name, key]) =>
    `<button role="menuitem" data-order="${to}"${ordered(to).every((s, i) => s === doc.shapes[i]) ? ' disabled' : ''}>${name}<kbd>${key}</kbd></button>`).join('');
  menu.setAttribute('aria-label', tr('order'));
  showMenu(x, y);
}
function showMenu(x, y) {
  menu.hidden = false;
  menu.style.left = `${Math.max(0, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(0, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`;
  menu.tabIndex = -1;
  menu.focus();
}
function closeMenu() {
  if (menu.hidden) return;
  const inside = menu.contains(document.activeElement);
  menu.hidden = true;
  if (inside) view.focus();
}
menu.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  closeMenu();
  if (b.dataset.order) reorder(b.dataset.order); else if (b.dataset.base) replaceFrom(b.dataset.base); else useRecent(b);
});
menu.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); return closeMenu(); }
  const d = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...menu.querySelectorAll('button:enabled')];
  if (!d || !all.length) return;
  e.preventDefault();
  const i = all.indexOf(document.activeElement);
  all[i < 0 ? (d > 0 ? 0 : all.length - 1) : (i + d + all.length) % all.length].focus();
});
addEventListener('pointerdown', (e) => { if (!menu.contains(e.target)) closeMenu(); }, true);
addEventListener('wheel', (e) => { if (!menu.contains(e.target)) closeMenu(); }, { capture: true, passive: true });
addEventListener('blur', closeMenu);
addEventListener('resize', closeMenu);
addEventListener('contextmenu', (e) => {
  if (e.target.matches('input, textarea')) return;
  e.preventDefault();
  if (!base || drag || path || tool === 'crop') return;
  const item = e.target.closest('.item');
  let i = -1;
  if (item) i = +item.dataset.shape;
  else if (e.target === view) {
    const p = at(e);
    i = shapeAt(p);
    if (i < 0) i = [...sel].find((k) => { const b = bounds(doc.shapes[k]); return p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h; }) ?? -1;
  }
  if (i < 0) return;
  if (!editable(doc.shapes[i])) return say(tr('layer.noOrder'));
  if (!sel.has(i)) { sel = new Set([i]); refresh(); }
  openMenu(e.clientX, e.clientY);
});
function moveToLayer(id) {
  const l = doc.layers.find((x) => x.id === id);
  if (!l.visible || l.locked) say(tr(l.locked ? 'layer.moved.locked' : 'layer.moved.hidden', { name: l.name }));
  change(() => picked().forEach((s) => { s.layer = id; }));
}
function addShapes(list, shift, keepLayer) {
  if (!keepLayer && !canDraw()) return;
  change(() => {
    list.forEach((s) => { moveShape(s, shift, shift); if (!keepLayer) s.layer = current().id; });
    sel = new Set(list.map((_, i) => doc.shapes.length + i));
    doc.shapes.push(...list);
  });
}

// ---------- レイヤー一覧 ----------

const ICON = {
  visible: 'M2 12c5-8 15-8 20 0c-5 8-15 8-20 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', locked: 'M5 11h14v9H5zM8 11V7a4 4 0 0 1 8 0v4',
};
const labelOf = (s) => (s.type === 'balloon' && s.text ? tr('layer.balloon', { text: s.text.split('\n')[0] }) : s.type === 'text' ? tr('layer.text', { text: s.text.split('\n')[0] }) : TOOLS.find((t) => t[0] === s.type)[1]);
let layersKey = '';
// レイヤー欄のいちばん下。元画像とキャンバス
const basis = document.createElement('div');
basis.className = 'basis';
basis.innerHTML = `<div><span>${tr('base')}</span><button data-act="replace" aria-haspopup="menu">${tr('base.replace')}</button></div><div><span class="size"></span><button data-act="canvas" aria-haspopup="dialog">${tr('change')}</button></div>`;
basis.addEventListener('click', (e) => {
  e.stopPropagation();
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.act === 'canvas') return openCanvasBox();
  const r = b.getBoundingClientRect();
  menu.innerHTML = `<button role="menuitem" data-base="file">${tr('base.replace.file')}</button><button role="menuitem" data-base="clip">${tr('base.replace.clip')}</button>`;
  menu.setAttribute('aria-label', tr('base.replace.title'));
  showMenu(r.left, r.bottom + 2);
});

// キャンバスの大きさと背景色。画像と図形は動かさず、書き出す範囲だけを変える
const canvasBox = $('canvas-box');
let anchor = [0.5, 0.5];
$('canvas-anchor').innerHTML = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => { const name = tr(`anchor.${x}${y}`); return `<button type="button" data-x="${x / 2}" data-y="${y / 2}" aria-label="${name}" title="${name}"></button>`; })).join('');
function showAnchor() { for (const b of $('canvas-anchor').children) b.setAttribute('aria-pressed', +b.dataset.x === anchor[0] && +b.dataset.y === anchor[1]); }
function openCanvasBox() {
  finishText(); finishPath();
  if (tool === 'crop') setTool('select');
  $('canvas-w').value = doc.crop.w; $('canvas-h').value = doc.crop.h;
  $('canvas-clear').checked = !doc.bg; $('canvas-bg').value = doc.bg || '#ffffff';
  $('canvas-error').textContent = '';
  anchor = [0.5, 0.5]; showAnchor();
  canvasBox.showModal(); $('canvas-w').select();
}
function setCanvas(rect) {
  change(() => { doc.crop = rect; doc.bg = $('canvas-clear').checked ? null : $('canvas-bg').value; });
  canvasBox.close();
  fitView();
}
canvasBox.addEventListener('keydown', (e) => e.stopPropagation()); // 図形の操作には使わない
canvasBox.addEventListener('close', () => view.focus());
$('canvas-anchor').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { anchor = [+b.dataset.x, +b.dataset.y]; showAnchor(); } });
$('canvas-bg').addEventListener('input', () => { $('canvas-clear').checked = false; });
$('canvas-cancel').addEventListener('click', () => canvasBox.close());
$('canvas-fit').addEventListener('click', () => setCanvas(rectOf(base)));
canvasBox.querySelector('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const w = Math.round(+$('canvas-w').value), h = Math.round(+$('canvas-h').value), c = doc.crop;
  if (!sizeOk(w, h)) { $('canvas-error').textContent = tr('canvas.tooBig'); return; }
  setCanvas({ x: Math.round(c.x + (c.w - w) * anchor[0]), y: Math.round(c.y + (c.h - h) * anchor[1]), w, h });
});
function buildLayers() {
  const cur = current(), i = doc.layers.indexOf(cur);
  const key = JSON.stringify([doc.layers.map((l) => ({ ...l, opacity: 0 })), doc.shapes.map((s) => [s.layer, labelOf(s)]), cur.id, [...sel]]);
  if (key !== layersKey) {
    layersKey = key;
    const button = (cls, text, data) => { const b = document.createElement('button'); b.className = cls; b.textContent = text; Object.assign(b.dataset, data); return b; };
    const rows = [];
    for (const l of [...doc.layers].reverse()) {
      const row = document.createElement('div');
      row.className = l === cur ? 'layer on' : 'layer';
      for (const [k, name] of [['visible', tr('layer.visible')], ['locked', tr('layer.locked')]]) {
        const b = button('ic', '', { toggle: k, layer: l.id });
        b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[k]}"/></svg>`;
        b.title = name; b.setAttribute('aria-label', tr('layer.toggle', { action: name, name: l.name })); b.setAttribute('aria-pressed', l[k]);
        row.append(b);
      }
      const name = button('name', l.name, { layer: l.id });
      name.title = tr('layer.name.about');
      row.append(name);
      rows.push(row);
      doc.shapes.map((s, n) => [s, n]).filter(([s]) => s.layer === l.id).reverse().forEach(([s, n]) => {
        const b = button('item', labelOf(s), { shape: n, layer: l.id });
        b.setAttribute('aria-pressed', sel.has(n));
        rows.push(b);
      });
    }
    $('layer-list').replaceChildren(...rows, basis);
  }
  basis.querySelector('.size').textContent = tr('canvas.size', doc.crop);
  $('layer-opacity').value = cur.opacity;
  $('layer-opacity-v').textContent = `${cur.opacity}%`;
  $('layer-up').disabled = i === doc.layers.length - 1;
  $('layer-down').disabled = i === 0;
  $('layer-del').disabled = doc.layers.length === 1;
}
$('layer-list').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  finishText(); finishPath();
  const l = doc.layers.find((x) => x.id === b.dataset.layer);
  if (!l) return refresh();
  if (b.dataset.toggle) return change(() => { l[b.dataset.toggle] = !l[b.dataset.toggle]; });
  active = l.id;
  if (b.dataset.shape) {
    if (tool !== 'select') setTool('select');
    const n = +b.dataset.shape;
    if (!editable(doc.shapes[n])) say(tr(l.locked ? 'layer.isLocked' : 'layer.isHidden', { name: l.name }));
    else if (!e.shiftKey) sel = new Set([n]);
    else if (!sel.delete(n)) sel.add(n);
  }
  refresh();
});
$('layer-list').addEventListener('dblclick', (e) => {
  const b = e.target.closest('.name'), l = b && doc.layers.find((x) => x.id === b.dataset.layer);
  if (!l) return;
  const input = document.createElement('input');
  input.value = l.name; input.maxLength = 60; input.setAttribute('aria-label', tr('layer.name'));
  let keep = true;
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.isComposing) return;
    if (ev.key === 'Escape') keep = false;
    if (ev.key === 'Escape' || ev.key === 'Enter') input.blur();
  });
  input.addEventListener('blur', () => {
    layersKey = '';
    change(() => { const now = doc.layers.find((x) => x.id === l.id); if (keep && now && input.value.trim()) now.name = input.value.trim(); });
    refresh();
  });
  b.replaceWith(input);
  input.select();
});
$('layer-add').addEventListener('click', () => {
  finishText(); finishPath();
  change(() => {
    let n = doc.layers.length + 1;
    while (doc.layers.some((l) => l.name === tr('layer.numbered', { n }))) n++;
    const l = newLayer(n);
    doc.layers.splice(doc.layers.indexOf(current()) + 1, 0, l);
    active = l.id;
    sel.clear();
  });
});
$('layer-del').addEventListener('click', () => {
  finishText(); finishPath();
  change(() => {
    const l = current(), i = doc.layers.indexOf(l);
    sel.clear();
    doc.shapes = doc.shapes.filter((s) => s.layer !== l.id);
    doc.layers.splice(i, 1);
    active = doc.layers[Math.max(0, i - 1)].id;
  });
  say(tr('layer.deleted'));
});
function shiftLayer(d) {
  finishText(); finishPath();
  change(() => {
    const l = current(), i = doc.layers.indexOf(l);
    if (!doc.layers[i + d]) return;
    doc.layers.splice(i, 1);
    doc.layers.splice(i + d, 0, l);
  });
}
$('layer-up').addEventListener('click', () => shiftLayer(1));
$('layer-down').addEventListener('click', () => shiftLayer(-1));
let layerBefore = null;
$('layer-opacity').addEventListener('input', (e) => { layerBefore ??= snap(); current().opacity = +e.target.value; refresh(); });
$('layer-opacity').addEventListener('change', () => { const b = layerBefore; layerBefore = null; if (b) commit(b); });

// ---------- ベジエ曲線 ----------

function finishPath() {
  if (!path) return;
  const { shape } = path;
  path = null;
  if (drag?.mode === 'path') drag = null;
  if (shape.nodes.length < 2) return refresh();
  const before = snap();
  sel = new Set([pushShape(shape)]);
  commit(before);
}
function pathDown(p) {
  const nodes = path?.shape.nodes, close = (n) => Math.hypot(n.x - p.x, n.y - p.y) * zoom <= 7;
  if (nodes?.length > 1) {
    if (close(nodes[nodes.length - 1])) return finishPath();
    if (close(nodes[0])) { path.shape.closed = true; return finishPath(); }
  }
  if (!path) path = { shape: { type: 'bezier', ...styleFor('bezier'), closed: false, nodes: [], layer: current().id } };
  if (!nodes || !close(nodes[nodes.length - 1])) path.shape.nodes.push(corner(p.x, p.y));
  drag = { mode: 'path', p, node: path.shape.nodes[path.shape.nodes.length - 1] };
  refresh();
}
function dragNode(s, d, p, alt) {
  const i = +d.h.slice(1), k = d.h[0], n = s.nodes[i], o = d.orig.nodes[i];
  if (k === 'n') {
    const dx = p.x - d.p.x, dy = p.y - d.p.y;
    Object.assign(n, { x: o.x + dx, y: o.y + dy, ix: o.ix + dx, iy: o.iy + dy, ox: o.ox + dx, oy: o.oy + dy });
    return;
  }
  const q = k === 'i' ? 'o' : 'i', ax = o[k + 'x'] - o.x, ay = o[k + 'y'] - o.y, bx = o[q + 'x'] - o.x, by = o[q + 'y'] - o.y;
  n[k + 'x'] = p.x; n[k + 'y'] = p.y;
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), l = Math.hypot(p.x - o.x, p.y - o.y);
  const smooth = lb > 0 && ax * bx + ay * by < -0.999 * la * lb; // 一直線の点は反対側も連動させる
  if (smooth && !alt && l) { n[q + 'x'] = o.x - (p.x - o.x) / l * lb; n[q + 'y'] = o.y - (p.y - o.y) / l * lb; }
  else { n[q + 'x'] = o[q + 'x']; n[q + 'y'] = o[q + 'y']; }
}

// ---------- 文字入力 ----------

// 描いたばかりの吹き出しのしっぽ。左下に出し、キャンバスの下に出てしまうときは左上にする
function firstTip(s) {
  const b = bounds(s), long = Math.max(s.size, s.h * 0.4), under = b.y + b.h + long, c = doc.crop;
  return [b.x + b.w * 0.2, under > c.y + c.h && b.y - long >= c.y ? b.y - long : under];
}
// before は、吹き出しを描いてすぐ文字を入れるときの、描く前の状態。描くことと文字の入力を1回で元に戻せるようにする
function startText(x, y, index = -1, before = null) {
  const s = index >= 0 ? doc.shapes[index] : null;
  sel.clear();
  editing = { index, x, y, style: s ? { ...s } : styleFor('text'), before: before || snap(), fresh: !!before };
  ta.value = s ? s.text : '';
  ta.hidden = false;
  ta.classList.toggle('wrap', editing.style.type === 'balloon');
  layoutText();
  refresh();
  setTimeout(() => ta.focus());
}
function layoutText() {
  const t = editing.style, m = textSize({ ...t, text: ta.value || ' ' }), p = textPad(t), boxed = t.bg || t.border;
  if (t.type === 'balloon') {
    if (editing.fresh) t.tip = firstTip({ ...t, text: ta.value }); // 本体が広がっても、しっぽが隠れないようにする
    const b = balloonBody({ ...t, text: ta.value }), h = b.lines.length * t.size * LINE_H;
    Object.assign(ta.style, {
      left: `${(b.x + b.pad) * zoom + ox}px`, top: `${(b.y + (b.h - h) / 2) * zoom + oy}px`, width: `${(b.w - b.pad * 2) * zoom}px`, height: `${h * zoom + 2}px`,
      padding: '0', fontSize: `${t.size * zoom}px`, fontFamily: familyOf(t), fontWeight: weightOf(t), fontStyle: t.italic ? 'italic' : 'normal',
      color: t.color, background: 'none', opacity: (t.opacity ?? 100) / 100, borderRadius: '0', boxShadow: 'none',
    });
    ta.scrollTop = 0;
    return draw();
  }
  const half = t.border ? t.borderWidth * zoom / 2 : 0;
  Object.assign(ta.style, {
    left: `${(editing.x - p.x) * zoom + ox}px`, top: `${(editing.y - p.y) * zoom + oy}px`,
    width: `${(m.w + p.x * 2 + t.size * (boxed ? 0.1 : 1.5)) * zoom}px`, height: `${(m.h + p.y * 2) * zoom + 2}px`,
    padding: `${p.y * zoom}px 0 0 ${p.x * zoom}px`, fontSize: `${t.size * zoom}px`, fontFamily: familyOf(t), fontWeight: weightOf(t), fontStyle: t.italic ? 'italic' : 'normal',
    color: t.color, background: t.bg || 'none', opacity: (t.opacity ?? 100) / 100,
    borderRadius: boxed ? `${t.radius * zoom}px` : '0', boxShadow: half ? `0 0 0 ${half}px ${t.border}, inset 0 0 0 ${half}px ${t.border}` : 'none',
  });
  ta.scrollLeft = 0;
}
function finishText() {
  if (!editing) return;
  const e = editing, text = ta.value.replace(/\s+$/, '');
  editing = null;
  ta.hidden = true;
  if (e.index >= 0) {
    if (text || e.style.type === 'balloon') Object.assign(doc.shapes[e.index], e.style, { text });
    else doc.shapes.splice(e.index, 1);
  }
  const index = e.index < 0 && text ? pushShape({ ...e.style, type: 'text', x: e.x, y: e.y, text }) : e.index;
  sel = new Set(text || e.style.type === 'balloon' ? [index] : []);
  commit(e.before);
  refresh();
}
ta.addEventListener('input', layoutText);
ta.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.isComposing) return; // 日本語変換中のEnterやEscは変換の操作
  if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || (MAC && e.metaKey)))) { e.preventDefault(); finishText(); view.focus(); }
});

// ---------- マウス操作 ----------

const at = (e) => { const r = view.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top, ...toImg(e.clientX - r.left, e.clientY - r.top) }; };
const handleAt = (p) => activeHandles().find(([, x, y]) => Math.abs(x - p.x) * zoom <= 8 && Math.abs(y - p.y) * zoom <= 8);
// only は描画ツール用：選択中の図形だけを見る。面のある図形の上には続けて描けるよう、つかまない
function shapeAt(p, only) {
  for (let i = doc.shapes.length - 1; i >= 0; i--) if ((!only || (sel.has(i) && !solid(doc.shapes[i]))) && editable(doc.shapes[i]) && hitShape(doc.shapes[i], p.x, p.y, 5 / zoom)) return i;
  return -1;
}
const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };

view.addEventListener('pointerdown', (e) => {
  if (!base) return;
  if (editing) { finishText(); view.focus(); if (WORDED.includes(tool)) return; }
  view.focus();
  const p = at(e);
  view.setPointerCapture(e.pointerId);
  if (e.button === 1 || (e.button === 0 && spaceDown)) { drag = { mode: 'pan', p, ox, oy }; return; }
  if (e.button !== 0 || (MAC && e.ctrlKey)) return; // Mac では Control + クリックが右クリックになる
  const h = handleAt(p);
  if (tool === 'crop') {
    const c = cropDraft, inside = p.x > c.x && p.y > c.y && p.x < c.x + c.w && p.y < c.y + c.h;
    const f = fullCrop(), whole = c.w === f.w && c.h === f.h; // 全体が選ばれている間は中のドラッグで新しく囲む
    drag = h ? { mode: 'crop-size', p, h: h[0], from: { ...c } }
      : inside && !whole ? { mode: 'crop-move', p, from: { ...c } } : { mode: 'crop-new', p, from: { ...c } };
    return;
  }
  if (path) return pathDown(p);
  const before = snap();
  if (h) {
    const i = [...sel][0], s = doc.shapes[i];
    if (e.altKey && s.nodes && h[0][0] === 'n') {
      if (s.nodes.length > 2) change(() => { s.nodes.splice(+h[0].slice(1), 1); });
      return;
    }
    const orig = JSON.parse(JSON.stringify(doc.shapes[i]));
    drag = { mode: 'size', p, h: h[0], i, orig, box: bounds(orig), before };
    return;
  }
  const i = shapeAt(p, tool !== 'select');
  const inSel = tool === 'select' && i < 0 && [...sel].some((k) => { const b = bounds(doc.shapes[k]); return p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h; });
  if (i >= 0 || (inSel && !e.shiftKey)) {
    if (i >= 0 && e.shiftKey) { if (sel.has(i)) sel.delete(i); else sel.add(i); refresh(); return; }
    if (i >= 0 && !sel.has(i)) { sel = new Set([i]); refresh(); }
    drag = { mode: 'move', p, before, orig: JSON.stringify(picked()) };
    return;
  }
  if (tool === 'select') {
    drag = { mode: 'marquee', p, keep: e.shiftKey ? new Set(sel) : new Set(), rect: { x: p.x, y: p.y, w: 0, h: 0 } };
    sel = new Set(drag.keep); refresh();
    return;
  }
  sel.clear();
  if (tool === 'text') {
    // クリックした位置が1行目の中央になるように置く
    e.preventDefault();
    const hit = shapeAt(p);
    if (hit >= 0 && doc.shapes[hit].type === 'text') startText(doc.shapes[hit].x, doc.shapes[hit].y, hit);
    else if (canDraw()) startText(p.x, p.y - style.size * LINE_H / 2);
    return;
  }
  if (!canDraw()) return refresh();
  if (tool === 'bezier') return pathDown(p);
  const s = { type: tool, ...styleFor(tool), layer: current().id };
  if (POINTS.includes(tool)) s.pts = isTwo(s) ? [[p.x, p.y], [p.x, p.y]] : [[p.x, p.y]];
  else Object.assign(s, { x: p.x, y: p.y, w: 0, h: 0 }, tool === 'balloon' && { tip: [p.x, p.y], text: '' });
  drag = { mode: 'new', p, shape: s, before };
  refresh();
});

// Shiftで正方形・45度に揃える
function snapAngle(a, p) {
  const len = Math.hypot(p.x - a[0], p.y - a[1]), t = Math.round(Math.atan2(p.y - a[1], p.x - a[0]) / (Math.PI / 4)) * Math.PI / 4;
  return { x: a[0] + len * Math.cos(t), y: a[1] + len * Math.sin(t) };
}
function boxFrom(a, p, square) {
  let w = p.x - a.x, h = p.y - a.y;
  if (square) { const m = Math.max(Math.abs(w), Math.abs(h)); w = (w < 0 ? -1 : 1) * m; h = (h < 0 ? -1 : 1) * m; }
  return { x: Math.min(a.x, a.x + w), y: Math.min(a.y, a.y + h), w: Math.abs(w), h: Math.abs(h) };
}
function dragBox(b, h, dx, dy, ratio) {
  let l = b.x, t = b.y, r = b.x + b.w, d = b.y + b.h;
  if (h.includes('w')) l = Math.min(l + dx, r - 2);
  if (h.includes('e')) r = Math.max(r + dx, l + 2);
  if (h.includes('n')) t = Math.min(t + dy, d - 2);
  if (h.includes('s')) d = Math.max(d + dy, t + 2);
  if (ratio && h.length === 2 && b.w && b.h) {
    const k = Math.max((r - l) / b.w, (d - t) / b.h);
    if (h.includes('w')) l = r - b.w * k; else r = l + b.w * k;
    if (h.includes('n')) t = d - b.h * k; else d = t + b.h * k;
  }
  return { x: l, y: t, w: r - l, h: d - t };
}
function cropBox(b) { // 画像の外にはみ出した分は切る
  const f = fullCrop(), x = Math.max(f.x, b.x), y = Math.max(f.y, b.y);
  return clampRect({ x, y, w: b.x + b.w - x, h: b.y + b.h - y }, f);
}

view.addEventListener('pointermove', (e) => {
  if (!base) return;
  const p = at(e);
  if (!drag) {
    if (path) { path.hover = p; view.style.cursor = spaceDown ? 'grab' : 'crosshair'; return draw(); }
    const h = handleAt(p);
    view.style.cursor = spaceDown ? 'grab' : h ? CURSORS[h[0]] || 'move' : tool === 'select' ? (shapeAt(p) >= 0 ? 'move' : 'default')
      : shapeAt(p, true) >= 0 ? 'move' : tool === 'text' ? 'text' : 'crosshair';
    return;
  }
  const dx = p.x - drag.p.x, dy = p.y - drag.p.y;
  if (drag.mode === 'pan') { ox = drag.ox + p.sx - drag.p.sx; oy = drag.oy + p.sy - drag.p.sy; fitted = false; return draw(); }
  if (drag.mode === 'path') {
    const n = drag.node, on = Math.hypot(p.x - n.x, p.y - n.y) * zoom > 4;
    Object.assign(n, on ? { ox: p.x, oy: p.y, ix: 2 * n.x - p.x, iy: 2 * n.y - p.y } : corner(n.x, n.y));
    path.hover = null;
    return draw();
  }
  if (drag.mode === 'new') {
    const s = drag.shape;
    if (isTwo(s)) { const q = e.shiftKey ? snapAngle(s.pts[0], p) : p; s.pts[1] = [q.x, q.y]; }
    else if (s.pts) {
      if (s.type === 'marker' && e.shiftKey) { const q = snapAngle(s.pts[0], p); s.pts = [s.pts[0], [q.x, q.y]]; }
      else { const l = s.pts[s.pts.length - 1]; if (Math.hypot(p.x - l[0], p.y - l[1]) * zoom > 2) s.pts.push([p.x, p.y]); }
    } else Object.assign(s, boxFrom(drag.p, p, e.shiftKey));
    if (s.tip) s.tip = firstTip(s);
    return draw();
  }
  if (drag.mode === 'move') {
    const orig = JSON.parse(drag.orig), keys = [...sel].sort((a, b) => a - b);
    if (Math.hypot(dx, dy) * zoom < 3 && !drag.moved) return;
    drag.moved = true;
    orig.forEach((s, i) => { moveShape(s, dx, dy); Object.assign(doc.shapes[keys[i]], s); });
    return draw();
  }
  if (drag.mode === 'size') {
    const s = doc.shapes[drag.i];
    if (s.nodes) dragNode(s, drag, p, e.altKey);
    else if (drag.h === 'tip') s.tip = [p.x, p.y];
    else if (typeof drag.h === 'number') {
      const q = e.shiftKey ? snapAngle(drag.orig.pts[1 - drag.h], p) : p;
      s.pts[drag.h] = [q.x, q.y];
    } else fitShape(s, drag.orig, drag.box, dragBox(drag.box, drag.h, dx, dy, e.shiftKey !== (s.type === 'image') || s.type === 'text'));
    return refresh();
  }
  if (drag.mode === 'marquee') {
    const r = drag.rect = boxFrom(drag.p, p);
    sel = new Set(drag.keep);
    doc.shapes.forEach((s, i) => { const b = bounds(s); if (editable(s) && b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h && (!s.tip || (s.tip[0] >= r.x && s.tip[1] >= r.y && s.tip[0] <= r.x + r.w && s.tip[1] <= r.y + r.h))) sel.add(i); });
    return refresh();
  }
  const f = drag.from;
  if (drag.mode === 'crop-new' && Math.hypot(dx, dy) * zoom > 3) cropDraft = cropBox(boxFrom(drag.p, p, e.shiftKey));
  if (drag.mode === 'crop-size') cropDraft = cropBox(dragBox(f, drag.h, dx, dy, false));
  if (drag.mode === 'crop-move') { const a = fullCrop(); cropDraft = { ...f, x: Math.round(Math.min(Math.max(a.x, f.x + dx), a.x + a.w - f.w)), y: Math.round(Math.min(Math.max(a.y, f.y + dy), a.y + a.h - f.h)) }; }
  refresh();
});

function endDrag() {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.mode === 'new') {
    const b = bounds(d.shape), dot = d.shape.type === 'pen';
    if (dot || Math.max(b.w, b.h) * zoom > 3) {
      const i = pushShape(d.shape);
      if (d.shape.type === 'balloon') return startText(0, 0, i, d.before); // 続けて文字を入れる
      // 手書きは続けて描くことが多いので選択しない
      if (d.shape.type !== 'pen' && d.shape.type !== 'marker') sel = new Set([i]);
    }
  }
  if (d.before) commit(d.before);
  refresh();
}
view.addEventListener('pointerup', endDrag);
view.addEventListener('pointercancel', endDrag);
view.addEventListener('dblclick', (e) => {
  if (tool === 'crop') return applyCrop();
  if (tool !== 'select') return;
  const p = at(e), one = sel.size === 1 && doc.shapes[[...sel][0]];
  if (one && one.nodes) {
    const h = handleAt(p);
    if (h && h[0][0] === 'n') return change(() => toggleNode(one, +h[0].slice(1)));
    if (!h && hitShape(one, p.x, p.y, 5 / zoom)) return change(() => insertNode(one, p.x, p.y));
    return;
  }
  const i = shapeAt(p);
  if (i >= 0 && WORDED.includes(doc.shapes[i].type)) startText(doc.shapes[i].x, doc.shapes[i].y, i);
});
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!base) return;
  finishText();
  const p = at(e);
  // Mac では、トラックパッドのピンチが Ctrl つきの小さな動きとして届き、Shift を押すと横の動きに変わって届く
  if (e.ctrlKey || (MAC && e.metaKey)) return zoomTo(zoom * Math.exp(-e.deltaY * (MAC && e.ctrlKey ? 0.01 : 0.0015)), p.sx, p.sy), zoomLabel();
  if (e.shiftKey) ox -= MAC ? e.deltaX + e.deltaY : e.deltaY; else { ox -= e.deltaX; oy -= e.deltaY; }
  fitted = false;
  draw();
}, { passive: false });

// ---------- キー操作とボタン ----------

function zoomLabel() { $('zoom-100').textContent = `${Math.round(zoom * dpr() * 100)}%`; }
const setZoom = (z) => { finishText(); zoomTo(z); zoomLabel(); };
const actual = () => { finishText(); zoom = 1 / dpr(); center(); fitted = false; draw(); zoomLabel(); };
const fitView = () => { finishText(); fit(); draw(); zoomLabel(); };

async function copySelected() {
  if (!sel.size) return copyImage();
  await api.copyShapes(JSON.stringify({ shapes: picked(), assets: packAssets(picked()) }));
  pasteShift = 0;
  say(tr('shapes.copied', { n: sel.size }));
}
async function paste() {
  const c = await api.readClipboard();
  if (!c) return say(tr('clip.nothing'));
  if (c.kind === 'image') return base ? placeImage(new Blob([c.bytes])) : openItem(c);
  if (!base) return;
  if (c.kind === 'text') return placeText(c.text);
  finishPath();
  let list = [];
  try {
    const p = JSON.parse(c.json);
    for (const [id, a] of await loadAssets(p.assets)) if (!assets.has(id)) assets.set(id, a);
    list = p.shapes.map(cleanShape).filter(Boolean);
  } catch { /* 読めないものは無視 */ }
  if (tool !== 'select') setTool('select');
  if (list.length) addShapes(list, pasteShift += 16);
}

addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const field = e.target.matches('input[type=number], select'), k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    const map = {
      z: e.shiftKey ? redo : undo, y: redo, s: e.shiftKey ? saveProject : saveImage, o: e.shiftKey ? () => recentMenu(true) : openFile, n: api.newWindow,
      c: e.shiftKey ? copyImage : copySelected, v: paste, '0': fitView, '1': actual,
      '=': () => setZoom(zoom * 1.25), '+': () => setZoom(zoom * 1.25), ';': () => setZoom(zoom * 1.25), '-': () => setZoom(zoom / 1.25),
      a: selectAll,
      d: () => { if (sel.size) addShapes(JSON.parse(JSON.stringify(picked())), 16, true); },
      ']': () => reorder(MAC && e.shiftKey ? 'front' : 'up'), '[': () => reorder(MAC && e.shiftKey ? 'back' : 'down'), // Mac では Shift を押しても ] のまま届く配列がある
      '}': () => reorder('front'), '{': () => reorder('back'),
    };
    const fn = map[k];
    if (!fn || (field && 'acvzy'.includes(k)) || (!base && !'nov'.includes(k))) return;
    e.preventDefault();
    if (!drag) fn();
    return;
  }
  if (!base || field || e.altKey) return;
  if (k === ' ' && !e.target.closest('button')) { e.preventDefault(); spaceDown = true; view.style.cursor = 'grab'; return; }
  if (k === 'enter' && tool === 'crop' && !e.target.closest('button')) return applyCrop();
  if (path && k === 'enter') return finishPath();
  if (path && (k === 'backspace' || k === 'delete')) return undo();
  if (path && k === 'escape') { path = null; drag = null; return refresh(); }
  if (k === 'escape') {
    if (drag?.mode === 'new') { drag = null; return draw(); }
    if (drag) return;
    if (tool !== 'select') return setTool('select');
    sel.clear(); return refresh();
  }
  if (drag) return;
  if ((k === 'delete' || k === 'backspace') && sel.size) return removeSelected();
  const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (step && !e.target.matches('input')) {
    const n = e.shiftKey ? 10 : 1;
    if (sel.size) { e.preventDefault(); change(() => picked().forEach((s) => moveShape(s, step[0] * n, step[1] * n))); }
    return;
  }
  const t = TOOLS.find((x) => x[2].toLowerCase() === k);
  if (t && !e.shiftKey) setTool(t[0]);
});
addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; view.style.cursor = 'default'; } });

function selectAll() { setTool('select'); sel = new Set(doc.shapes.flatMap((s, i) => (editable(s) ? [i] : []))); refresh(); }
// Mac のメニューバーから選んだとき。キー操作はここより先に上の keydown が受け取り、受け取らなかったものだけがメニューに届く
api.onCommand((name) => {
  const field = document.activeElement.matches('textarea, input:not([type=range], [type=checkbox], [type=color])');
  if (field && ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'].includes(name)) return api.edit(name);
  const fn = { open: openFile, settings: openSettings, saveProject, saveImage, copyImage, undo, redo, copy: copySelected, paste, selectAll }[name];
  if (!fn || drag || document.querySelector('dialog[open]') || (!base && !['open', 'settings', 'paste'].includes(name))) return;
  fn();
});

async function openFile() { openItem(await api.openFile()); }

// 設定画面
const settingsBox = $('settings-box');
function showShortcuts(s) {
  for (const kind of ['start', 'desktop']) {
    const b = $(`short-${kind}`);
    b.textContent = tr(`shortcut.${s[kind]}`);
    b.disabled = s[kind] === 'ok';
  }
  $('short-target').textContent = s.target;
}
function showOpenWith(state) {
  $('openwith-add').textContent = tr(`openWith.${state}`);
  $('openwith-add').disabled = state === 'ok'; $('openwith-remove').disabled = state === 'none';
}
async function openSettings() {
  finishText(); finishPath();
  $('settings-msg').textContent = '';
  if (MAC) $('screen-state').textContent = tr(await api.screenAllowed() ? 'screen.allowed' : 'screen.denied');
  else {
    showShortcuts(await api.shortcuts());
    showOpenWith(await api.openWith('state'));
  }
  if (!settingsBox.open) settingsBox.showModal();
}
for (const kind of ['start', 'desktop']) {
  $(`short-${kind}`).addEventListener('click', async () => {
    try {
      showShortcuts(await api.addShortcut(kind));
      $('settings-msg').textContent = tr(`shortcut.${kind}.added`);
      $('settings-close').focus();
    } catch (err) {
      console.warn(err);
      $('settings-msg').textContent = tr(`shortcut.${kind}.failed`);
    }
  });
}
for (const action of ['add', 'remove']) {
  $(`openwith-${action}`).addEventListener('click', async () => {
    $('openwith-add').disabled = $('openwith-remove').disabled = true; // 終わるまで二重に押せないようにする
    let result = 'done';
    try { await api.openWith(action); } catch (err) { console.warn(err); result = 'failed'; }
    showOpenWith(await api.openWith('state'));
    $('settings-msg').textContent = tr(`openWith.${action}.${result}`);
    $('settings-close').focus();
  });
}
$('screen-open').addEventListener('click', () => api.openScreenSettings());
settingsBox.addEventListener('keydown', (e) => e.stopPropagation()); // 図形の操作には使わない
$('settings-close').addEventListener('click', () => settingsBox.close());

// 最近使ったファイルとフォルダー。起動直後の画面と、上のボタンのメニューに出す
function recentList({ files, dirs }, className, role) {
  const button = (kind, p) => {
    const b = document.createElement('button'), at = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
    b.className = className; b.title = p; b.dataset[kind] = p;
    if (role) b.setAttribute('role', role);
    b.append(p.slice(at + 1) || p);
    if (at > 0) { const s = document.createElement('small'); s.textContent = p.slice(0, at); b.append(s); }
    return b;
  };
  const group = (name, kind, list) => {
    const s = document.createElement('section'), h = document.createElement('h2');
    h.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${kind === 'file' ? 'M6 3h8l5 5v13H6zM14 3v5h5' : 'M3 19V5h6l2 3h10v11z'}"/></svg>`;
    h.append(name); s.append(h, ...list.map((p) => button(kind, p)));
    return s;
  };
  if (!files.length && !dirs.length) return [];
  const clear = document.createElement('button');
  clear.className = `${className} clear`; clear.dataset.clear = '1'; clear.textContent = tr('recent.clear');
  if (role) clear.setAttribute('role', role);
  return [...(files.length ? [group(tr('recent.files'), 'file', files)] : []), ...(dirs.length ? [group(tr('recent.dirs'), 'dir', dirs)] : []), clear];
}
async function showRecent() { $('home-recent').replaceChildren(...recentList(await api.recent(), 'link')); }
async function useRecent({ dataset: d }) {
  if (d.file) return openItem(await api.openRecent(d.file));
  if (d.dir) return openItem(await api.openFile({ dir: d.dir })); // そのフォルダーを開いた状態で選ぶ
  if (d.clear) { await api.clearRecent(); return showRecent(); }
}
async function recentMenu(byKey) {
  const items = recentList(await api.recent(), 'path', 'menuitem'), r = $('recent').getBoundingClientRect();
  if (!items.length) { const b = document.createElement('button'); b.disabled = true; b.textContent = tr('recent.empty'); items.push(b); }
  menu.replaceChildren(...items);
  menu.setAttribute('aria-label', tr('recent'));
  showMenu(r.left, r.bottom + 2);
  if (byKey === true) menu.querySelector('button:enabled')?.focus(); // キーで開いたら、そのまま矢印とEnterで選べる
}
$('home-recent').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) useRecent(b); });

for (const [id, fn] of Object.entries({
  'new-window': () => api.newWindow(), open: openFile, 'home-open': openFile, 'home-github': () => api.openGithub(), recent: recentMenu, settings: openSettings, undo, redo, save: saveImage,
  'save-project': saveProject, copy: copyImage, 'zoom-in': () => setZoom(zoom * 1.25), 'zoom-out': () => setZoom(zoom / 1.25),
  'zoom-100': actual, 'zoom-fit': fitView,
})) $(id).addEventListener('click', fn);

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (!f) return;
  const project = /\.sauerpaint$/i.test(f.name), path = api.pathOf(f);
  if (base && !project) { if (await placeImage(f, at(e)) && path) api.used(path); return; }
  openItem({ kind: project ? 'project' : 'image', path, bytes: await f.arrayBuffer() });
});
new ResizeObserver(() => { finishText(); resize(); if (base) zoomLabel(); }).observe(stage);

// プロパティ欄とレイヤー欄の幅。選んだ幅は覚えておき、窓が狭い間だけ縮める
const COLS = { side: { normal: 240, min: 200 }, layers: { normal: 216, min: 180 } }, STAGE_MIN = 240;
const colWidth = { side: COLS.side.normal, layers: COLS.layers.normal };
function useColumns(saved) { for (const [id, w] of Object.entries(saved || {})) if (COLS[id] && Number.isFinite(w)) colWidth[id] = Math.max(COLS[id].min, w); }
useColumns(settings.columns);
const colRoom = () => innerWidth - $('tools').offsetWidth - STAGE_MIN; // 2つの欄に使える幅
function layoutColumns() {
  if (!base) return;
  const layers = Math.max(COLS.layers.min, Math.min(colWidth.layers, colRoom() - COLS.side.min));
  const side = Math.max(COLS.side.min, Math.min(colWidth.side, colRoom() - layers));
  $('layers').style.width = `${layers}px`; $('side').style.width = `${side}px`;
}
function setColumn(id, w) {
  const other = $(id === 'side' ? 'layers' : 'side').offsetWidth;
  colWidth[id] = Math.round(Math.max(COLS[id].min, Math.min(w, colRoom() - other)));
  layoutColumns();
}
const storeColumns = () => api.saveSetting('columns', colWidth);
document.querySelectorAll('.grip').forEach((g) => {
  const id = g.dataset.col;
  let from = null;
  g.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    g.setPointerCapture(e.pointerId); g.classList.add('on');
    from = { x: e.clientX, w: $(id).offsetWidth };
  });
  g.addEventListener('pointermove', (e) => { if (from) setColumn(id, from.w + from.x - e.clientX); });
  for (const type of ['pointerup', 'pointercancel']) g.addEventListener(type, () => { if (!from) return; from = null; g.classList.remove('on'); g.blur(); storeColumns(); });
  g.addEventListener('dblclick', () => { setColumn(id, COLS[id].normal); storeColumns(); });
  g.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: 10, ArrowRight: -10 }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation(); // 図形の移動には使わない
    setColumn(id, $(id).offsetWidth + d); storeColumns();
  });
});
addEventListener('resize', layoutColumns);

setTool('select');
showRecent();
// ほかのウィンドウでの変更に合わせる
api.onRecent(showRecent);
api.onSetting((name, value) => {
  if (name === 'palette') { palette = paletteFrom(value); if (base) buildProps(); }
  if (name === 'columns') { useColumns(value); layoutColumns(); }
});
// 右クリックの「プログラムから開く」で渡されたファイルや、タスクバーの「クリップボードから作成」
async function openPending() { return openItem(await api.pending()); }
api.onPending(openPending);
openPending();
