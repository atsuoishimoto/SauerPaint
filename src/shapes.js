'use strict';
// 図形のデータと、描画・当たり判定・変形。座標は元画像のピクセル。
//   箱型   rect / ellipse / mosaic : x, y, w, h
//   四角   rect はさらに                    : border, bg（なしは null。両方なしにはしない）, radius。width は枠線の太さ
//   画像   image  : x, y, w, h, src（assets の id）, border, borderWidth, radius
//   文字   text                            : x, y, text, size, font（標準は空文字）, bold, italic, bg, border（なしは null）, borderWidth, radius
//   吹き出し balloon : x, y, w, h（本体）, tip [x, y]（しっぽの先）, text（空でもよい）, size, font, bold, italic, bg, border（両方なしにはしない）, radius。color は文字の色、width は枠線の太さ
//   点列   line / arrow / pen / marker     : pts [[x, y], ...]
//   曲線   bezier : nodes [{ x, y, ix, iy, ox, oy }], closed（i は入る側、o は出る側の制御点）
const FONT = '"Yu Gothic UI", "Meiryo", "Hiragino Sans", sans-serif';
const BOX = ['rect', 'ellipse', 'mosaic', 'image', 'balloon'], POINTS = ['line', 'arrow', 'pen', 'marker'];
const HEADED = ['line', 'arrow', 'bezier'], FILLABLE = ['ellipse', 'bezier'];
const solid = (s) => (s.type === 'rect' ? !!s.bg : s.type === 'balloon' || s.fill); // 内側もクリックできる図形か
const HEADS = ['none', 'triangle', 'open', 'diamond', 'circle', 'bar'].map((v) => [v, tr(`head.${v}`)]);
const LINE_H = 1.35;
const assets = new Map(); // 貼り付けた画像の中身。id -> canvas。取り消し履歴を軽くするため図形とは別に持つ
const measure = document.createElement('canvas').getContext('2d');
const familyOf = (s) => (s.font ? `"${s.font}", ${FONT}` : FONT);
const weightOf = (s) => (s.bold === false ? 400 : 600);
const fontOf = (s) => `${s.italic ? 'italic ' : ''}${weightOf(s)} ${s.size}px ${familyOf(s)}`;
const cleanFont = (v) => (typeof v === 'string' ? v.replace(/["\\\x00-\x1f]/g, '').slice(0, 100) : '');

function textSize(s) {
  measure.font = fontOf(s);
  const lines = s.text.split('\n');
  return { w: Math.max(s.size * 0.5, ...lines.map((l) => measure.measureText(l).width)), h: lines.length * s.size * LINE_H };
}

// ---------- 吹き出し ----------

// 行を分けてよい単位。入力欄（CSS の line-break: strict）と同じ位置で折り返すよう、行頭と行末に置けない文字は隣とまとめる
const CJK = '\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\u3000-\\u303f\\uff00-\\uffef';
const NO_END = '\\p{Ps}\\p{Pi}'; // 行末に置けない、始めのかっこ
// 行頭に置けない、終わりのかっこ、句読点、長音、くり返し記号、小さいかな
const NO_START = '\\p{Pe}\\p{Pf}\\u3001\\u3002\\uff0c\\uff0e\\u30fb\\uff1a\\uff1b\\uff1f\\uff01\\u2026\\u30fc\\u3005\\u3041\\u3043\\u3045\\u3047\\u3049\\u3063\\u3083\\u3085\\u3087\\u308e\\u30a1\\u30a3\\u30a5\\u30a7\\u30a9\\u30c3\\u30e3\\u30e5\\u30e7\\u30ee\\u30f5\\u30f6';
const CHUNK = new RegExp(`\\s+|[${NO_END}]*(?:[^\\s${CJK}]+|[${CJK}]|$)[${NO_START}]*`, 'gu');
const wrapped = new Map(); // 描くたびに測り直さないよう、折り返した結果を覚える
function balloonLines(s, max) {
  const key = JSON.stringify([fontOf(s), max, s.text]);
  if (wrapped.has(key)) return wrapped.get(key);
  measure.font = fontOf(s);
  const over = (t) => measure.measureText(t.trimEnd()).width > max + 0.01;
  const lines = s.text.split('\n').flatMap((line) => {
    const out = [];
    let now = '';
    for (const [chunk] of line.matchAll(CHUNK)) {
      if (!over(now + chunk)) { now += chunk; continue; }
      if (now) out.push(now.trimEnd());
      now = '';
      for (const ch of over(chunk) ? chunk : [chunk]) { if (now && over(now + ch)) { out.push(now); now = ''; } now += ch; }
    }
    return [...out, now.trimEnd()];
  });
  if (wrapped.size > 200) wrapped.clear();
  wrapped.set(key, lines);
  return lines;
}
// 本体の範囲と、折り返した文字。文字が入りきらなければ、本体を下に広げる
function balloonBody(s) {
  const pad = s.width / 2 + Math.max(s.size * 0.3, Math.min(s.radius, s.w / 2, s.h / 2) * 0.3);
  if (!s.text) return { x: s.x, y: s.y, w: s.w, h: s.h, pad, lines: [''] };
  const w = Math.max(s.w, s.size * 1.2 + pad * 2), lines = balloonLines(s, w - pad * 2);
  return { x: s.x, y: s.y, w, h: Math.max(s.h, lines.length * s.size * LINE_H + pad * 2), pad, lines };
}
// 本体としっぽをひと続きの輪郭にする。しっぽは、先端がいちばん離れている辺から出す
function traceBalloon(c, s) {
  const { x, y, w, h } = balloonBody(s), [tx, ty] = s.tip, X = x + w, Y = y + h;
  const out = { top: y - ty, right: tx - X, bottom: ty - Y, left: x - tx };
  const side = Object.keys(out).reduce((a, b) => (out[b] > out[a] ? b : a)), tail = out[side] > 0;
  const flat = side === 'top' || side === 'bottom', len = flat ? w : h;
  const half = Math.min(len / 2, Math.max(s.size * 0.7, Math.min(w, h) * 0.3)) / 2;
  const r = Math.min(s.radius, w / 2, h / 2, tail ? len / 2 - half : Infinity);
  const start = flat ? x : y, mid = Math.min(Math.max(flat ? tx : ty, start + r + half), start + len - r - half);
  const corners = [['top', x, y, X, y], ['right', X, y, X, Y], ['bottom', X, Y, x, Y], ['left', x, Y, x, y]];
  c.beginPath();
  c.moveTo(x + r, y);
  for (const [name, ax, ay, bx, by] of corners) {
    if (tail && name === side) {
      const d = Math.sign(bx - ax || by - ay) * half;
      if (flat) { c.lineTo(mid - d, ay); c.lineTo(tx, ty); c.lineTo(mid + d, ay); } else { c.lineTo(ax, mid - d); c.lineTo(tx, ty); c.lineTo(ax, mid + d); }
    }
    const next = { top: [X, Y], right: [x, Y], bottom: [x, y], left: [X, y] }[name];
    c.arcTo(bx, by, ...next, r);
  }
  c.closePath();
}

// ---------- 曲線 ----------

const corner = (x, y) => ({ x, y, ix: x, iy: y, ox: x, oy: y });
const nodesOf = (s) => s.nodes || s.pts.map(([x, y]) => corner(x, y));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const segOf = (a, b) => [[a.x, a.y], [a.ox, a.oy], [b.ix, b.iy], [b.x, b.y]];
// 3次ベジエを t で2つに分ける
function splitSeg([p0, p1, p2, p3], t) {
  const a = mix(p0, p1, t), b = mix(p1, p2, t), c = mix(p2, p3, t), d = mix(a, b, t), e = mix(b, c, t), f = mix(d, e, t);
  return [[p0, a, d, f], [f, e, c, p3]];
}
function segsOf(nodes, closed) {
  const out = nodes.slice(1).map((n, i) => segOf(nodes[i], n));
  if (closed && nodes.length > 1) out.push(segOf(nodes[nodes.length - 1], nodes[0]));
  return out;
}
const STEPS = 24;
function samplePath(s) {
  const pts = [[s.nodes[0].x, s.nodes[0].y]];
  for (const g of segsOf(s.nodes, s.closed)) for (let i = 1; i <= STEPS; i++) pts.push(splitSeg(g, i / STEPS)[0][3]);
  return pts;
}
function tracePath(c, segs, closed) {
  c.beginPath();
  if (!segs.length) return;
  c.moveTo(...segs[0][0]);
  for (const [, a, b, p] of segs) c.bezierCurveTo(...a, ...b, ...p);
  if (closed) c.closePath();
}
function insertNode(s, x, y) {
  let best = { d: Infinity };
  segsOf(s.nodes, s.closed).forEach((g, i) => {
    for (let k = 1; k < 60; k++) {
      const q = splitSeg(g, k / 60)[0][3], d = Math.hypot(q[0] - x, q[1] - y);
      if (d < best.d) best = { d, i, t: k / 60, g };
    }
  });
  const [l, m] = splitSeg(best.g, best.t), a = s.nodes[best.i], b = s.nodes[(best.i + 1) % s.nodes.length];
  [a.ox, a.oy] = l[1]; [b.ix, b.iy] = m[2];
  s.nodes.splice(best.i + 1, 0, { x: l[3][0], y: l[3][1], ix: l[2][0], iy: l[2][1], ox: m[1][0], oy: m[1][1] });
}
// 角の点と滑らかな点を切り替える
function toggleNode(s, i) {
  const n = s.nodes[i], N = s.nodes.length;
  if (n.ix !== n.x || n.iy !== n.y || n.ox !== n.x || n.oy !== n.y) { Object.assign(n, corner(n.x, n.y)); return; }
  const a = s.nodes[i - 1] || (s.closed ? s.nodes[N - 1] : n), b = s.nodes[i + 1] || (s.closed ? s.nodes[0] : n);
  const dx = (b.x - a.x) / 4, dy = (b.y - a.y) / 4;
  Object.assign(n, { ix: n.x - dx, iy: n.y - dy, ox: n.x + dx, oy: n.y + dy });
}

function drawHead(c, kind, tip, dir, len, width) {
  const [x, y] = tip, [ux, uy] = dir, half = len * 0.45;
  const P = (back, side) => [x - ux * back - uy * side, y - uy * back + ux * side];
  c.beginPath();
  if (kind === 'triangle') { c.moveTo(x, y); c.lineTo(...P(len, half)); c.lineTo(...P(len, -half)); c.closePath(); c.fill(); }
  if (kind === 'diamond') { c.moveTo(x, y); c.lineTo(...P(len / 2, half * 0.8)); c.lineTo(...P(len, 0)); c.lineTo(...P(len / 2, -half * 0.8)); c.closePath(); c.fill(); }
  if (kind === 'circle') { c.arc(x, y, Math.max(len * 0.32, width * 0.8), 0, 7); c.fill(); }
  if (kind === 'open') { c.moveTo(...P(len * 0.85, half)); c.lineTo(x, y); c.lineTo(...P(len * 0.85, -half)); c.stroke(); }
  if (kind === 'bar') { c.moveTo(...P(0, half)); c.lineTo(...P(0, -half)); c.stroke(); }
}
// 線の端から back だけ離れた位置で切る。戻り値は残りの線と、端での向き
function trimEnd(seg, back) {
  let t = 1;
  while (t > 0 && Math.hypot(...splitSeg(seg, t)[0][3].map((v, i) => v - seg[3][i])) < back) t -= 1 / 100;
  const cut = splitSeg(seg, Math.max(0, t))[0], dx = seg[3][0] - cut[3][0], dy = seg[3][1] - cut[3][1], l = Math.hypot(dx, dy) || 1;
  return { cut, dir: [dx / l, dy / l] };
}
const flip = (g) => [...g].reverse();
function drawLine(c, s) {
  const segs = segsOf(nodesOf(s), s.closed);
  if (s.closed || s.fill) { tracePath(c, segs, s.closed); if (s.fill) c.fill(); else c.stroke(); return; }
  const ends = ['start', 'end'].filter((k) => s[k] !== 'none');
  const total = segs.reduce((n, g) => n + Math.hypot(g[3][0] - g[0][0], g[3][1] - g[0][1]), 0);
  if (total < 1) return;
  const len = Math.min(total / Math.max(1, ends.length), (s.width * 3.2 + 8) * s.headSize / 100);
  const todo = [];
  for (const k of ends) {
    const i = k === 'end' ? segs.length - 1 : 0, g = k === 'end' ? segs[i] : flip(segs[i]);
    const { cut, dir } = trimEnd(g, len);
    todo.push([s[k], g[3], dir]);
    if (s[k] === 'triangle' || s[k] === 'diamond') { // 線が先端からはみ出さないよう、内側で止める
      const near = trimEnd(g, len * 0.7).cut;
      segs[i] = k === 'end' ? near : flip(near);
    }
  }
  tracePath(c, segs, false); c.stroke();
  for (const [kind, tip, dir] of todo) drawHead(c, kind, tip, dir, len, s.width);
}

// ---------- 大きさ・移動・当たり判定 ----------

// 背景か枠線があるときの、文字と箱の間の余白
const textPad = (s) => (s.bg || s.border ? { x: s.size * 0.4, y: s.size * 0.2 } : { x: 0, y: 0 });

function bounds(s) {
  if (s.type === 'text') {
    const t = textSize(s), p = textPad(s);
    return { x: s.x - p.x, y: s.y - p.y, w: t.w + p.x * 2, h: t.h + p.y * 2 };
  }
  if (s.type === 'balloon') { const { x, y, w, h } = balloonBody(s); return { x, y, w, h }; } // しっぽは含めない
  if (!s.pts && !s.nodes) return { x: s.x, y: s.y, w: s.w, h: s.h };
  const pts = s.pts || samplePath(s), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function moveShape(s, dx, dy) {
  if (s.pts) s.pts = s.pts.map(([x, y]) => [x + dx, y + dy]);
  else if (s.nodes) s.nodes = s.nodes.map((n) => ({ x: n.x + dx, y: n.y + dy, ix: n.ix + dx, iy: n.iy + dy, ox: n.ox + dx, oy: n.oy + dy }));
  else { s.x += dx; s.y += dy; if (s.tip) s.tip = [s.tip[0] + dx, s.tip[1] + dy]; }
}

// orig を、外枠 a が b になるように変形して s に書き込む
function fitShape(s, orig, a, b) {
  const kx = a.w ? b.w / a.w : 1, ky = a.h ? b.h / a.h : 1;
  if (s.pts) s.pts = orig.pts.map(([x, y]) => [b.x + (x - a.x) * kx, b.y + (y - a.y) * ky]);
  else if (s.type === 'text') { s.size = Math.max(6, orig.size * ky); const p = textPad(s); s.x = b.x + p.x; s.y = b.y + p.y; }
  else Object.assign(s, b);
  if (s.type === 'balloon') { // しっぽの先は動かさない。文字が入る大きさより縮めたときは、動かしていない側の辺を保つ
    const now = balloonBody(s);
    if (b.x !== a.x) s.x = b.x + b.w - now.w;
    if (b.y !== a.y) s.y = b.y + b.h - now.h;
  }
}

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function hitShape(s, x, y, tol) {
  if (s.nodes) {
    if (s.fill) { tracePath(measure, segsOf(s.nodes, s.closed), s.closed); if (measure.isPointInPath(x, y)) return true; }
    const pts = samplePath(s);
    return pts.some((p, i) => i && segDist(x, y, pts[i - 1], p) <= tol + s.width / 2);
  }
  if (s.pts) {
    const r = tol + (s.type === 'marker' ? s.width * 2 : s.width / 2);
    if (s.pts.length === 1) return Math.hypot(x - s.pts[0][0], y - s.pts[0][1]) <= r;
    return s.pts.some((p, i) => i && segDist(x, y, s.pts[i - 1], p) <= r);
  }
  if (s.type === 'balloon') {
    traceBalloon(measure, s);
    measure.lineWidth = s.width + tol * 2; measure.lineJoin = 'round';
    return measure.isPointInPath(x, y) || measure.isPointInStroke(x, y);
  }
  const b = bounds(s), t = tol + (s.type === 'rect' || s.type === 'ellipse' ? s.width / 2 : 0);
  if (x < b.x - t || y < b.y - t || x > b.x + b.w + t || y > b.y + b.h + t) return false;
  const hollow = !solid(s);
  if (s.type === 'rect' && hollow) return x < b.x + t || y < b.y + t || x > b.x + b.w - t || y > b.y + b.h - t;
  if (s.type === 'ellipse') {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const inside = (g) => b.w / 2 + g > 0 && b.h / 2 + g > 0
      && ((x - cx) / (b.w / 2 + g)) ** 2 + ((y - cy) / (b.h / 2 + g)) ** 2 <= 1;
    return inside(t) && !(hollow && inside(-t));
  }
  return true;
}

const mosaicCache = new WeakMap();
// under は、このモザイクより下にある貼り付け画像。ground は { area: 描く範囲, bg: キャンバスの背景色 }
function mosaicOf(s, base, under = [], ground = { area: { x: 0, y: 0, w: base.width, h: base.height }, bg: null }) {
  const { area, bg } = ground;
  const x = Math.max(area.x, Math.floor(s.x)), y = Math.max(area.y, Math.floor(s.y));
  const w = Math.min(area.x + area.w, Math.ceil(s.x + s.w)) - x, h = Math.min(area.y + area.h, Math.ceil(s.y + s.h)) - y;
  if (w < 1 || h < 1) return null;
  const block = Math.max(8, s.width * 3), key = JSON.stringify([x, y, w, h, block, under, bg]);
  const old = mosaicCache.get(s);
  if (old && old.key === key && old.base === base) return old;
  const cols = Math.ceil(w / block), rows = Math.ceil(h / block);
  let source = base, sx = x, sy = y;
  if (under.length) {
    source = document.createElement('canvas'); source.width = w; source.height = h; sx = sy = 0;
    const g = source.getContext('2d', { willReadFrequently: true });
    g.translate(-x, -y); g.drawImage(base, 0, 0);
    under.forEach((u) => drawShape(g, u, base));
  }
  const src = source.getContext('2d').getImageData(sx, sy, w, h).data;
  const sum = new Float64Array(cols * rows * 4), back = bg && [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i += 4) {
    const c = ((j / block | 0) * cols + (k / block | 0)) * 4;
    const a = src[i + 3] / 255;
    for (let n = 0; n < 3; n++) sum[c + n] += src[i + n] * a + (back ? back[n] * (1 - a) : 0);
    sum[c + 3] += back ? 1 : a;
  }
  const small = new ImageData(cols, rows);
  let hole = false; // 何もない（透明な）ますがある
  for (let c = 0; c < sum.length; c += 4) {
    if (!sum[c + 3]) { hole = true; continue; }
    for (let k = 0; k < 3; k++) small.data[c + k] = sum[c + k] / sum[c + 3];
    small.data[c + 3] = 255;
  }
  const canvas = document.createElement('canvas');
  canvas.width = cols; canvas.height = rows;
  canvas.getContext('2d').putImageData(small, 0, 0);
  const made = { key, base, canvas, x, y, w, h, block, hole };
  mosaicCache.set(s, made);
  return made;
}

// fn の描画を一枚にまとめてから alpha で重ねる。重なった部分だけ濃くなるのを防ぐ
const spare = [];
function grouped(c, alpha, withBackdrop, fn) {
  const t = spare.pop() || document.createElement('canvas'), g = t.getContext('2d');
  t.width = c.canvas.width; t.height = c.canvas.height; // 代入で中身も消える
  if (withBackdrop) g.drawImage(c.canvas, 0, 0);
  g.setTransform(c.getTransform());
  fn(g);
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = alpha;
  c.drawImage(t, 0, 0);
  c.restore();
  spare.push(t);
}

function unionRect(a, b) {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

// レイヤーの下から順に描く。extra は描きかけの図形、skip は描かない図形
function drawLayers(c, doc, base, { extra, skip } = {}) {
  const under = [], ground = { area: unionRect({ x: 0, y: 0, w: base.width, h: base.height }, doc.crop), bg: doc.bg };
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    const list = doc.shapes.filter((s) => s.layer === layer.id && s !== skip);
    if (extra?.layer === layer.id) list.push(extra);
    const below = new Map(); // モザイクごとの、下にある画像
    for (const s of list) {
      if (s.type === 'image') under.push({ ...s, opacity: s.opacity * layer.opacity / 100 });
      if (s.type === 'mosaic') below.set(s, [...under]);
    }
    if (layer.opacity >= 100) { list.forEach((s) => drawShape(c, s, base, below.get(s), ground)); continue; }
    // モザイクは透けると隠した内容が見えるので、レイヤーの不透明度を適用しない
    let run = [];
    const flush = () => {
      const now = run;
      run = [];
      if (now.length) grouped(c, layer.opacity / 100, now.some((s) => s.type === 'marker'), (g) => now.forEach((s) => drawShape(g, s, base)));
    };
    for (const s of list) if (s.type === 'mosaic') { flush(); drawShape(c, s, base, below.get(s), ground); } else run.push(s);
    flush();
  }
}

function drawShape(c, s, base, under, ground) {
  const alpha = s.type === 'mosaic' ? 1 : (s.opacity ?? 100) / 100;
  if (alpha < 1 && (HEADED.includes(s.type) || s.type === 'balloon' || (s.type === 'text' && (s.bg || s.border)) || (s.type === 'image' && s.border) || (s.type === 'rect' && s.bg && s.border))) {
    return grouped(c, alpha, false, (g) => drawShape(g, { ...s, opacity: 100 }, base));
  }
  c.save();
  c.globalAlpha = alpha;
  c.strokeStyle = c.fillStyle = s.color;
  c.lineWidth = s.width; c.lineCap = c.lineJoin = 'round';
  if (s.type === 'rect') {
    c.lineJoin = 'miter';
    c.beginPath();
    if (s.radius) c.roundRect(s.x, s.y, s.w, s.h, Math.min(s.radius, s.w / 2, s.h / 2)); else c.rect(s.x, s.y, s.w, s.h);
    if (s.bg) { c.fillStyle = s.bg; c.fill(); }
    if (s.border) { c.strokeStyle = s.border; c.stroke(); }
  } else if (s.type === 'ellipse') {
    c.beginPath(); c.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, 7);
    if (s.fill) c.fill(); else c.stroke();
  } else if (s.type === 'mosaic') {
    const m = mosaicOf(s, base, under, ground);
    if (m) {
      c.beginPath(); c.rect(m.x, m.y, m.w, m.h); c.clip();
      if (m.hole) c.clearRect(m.x, m.y, m.w, m.h); // 透明なますから、下の図形が見えないようにする
      c.imageSmoothingEnabled = false;
      c.drawImage(m.canvas, m.x, m.y, m.canvas.width * m.block, m.canvas.height * m.block);
    }
  } else if (s.type === 'image') {
    const box = () => { c.beginPath(); c.roundRect(s.x, s.y, s.w, s.h, Math.min(s.radius, s.w / 2, s.h / 2)); };
    c.save();
    if (s.radius) { box(); c.clip(); }
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(assets.get(s.src), s.x, s.y, s.w, s.h);
    c.restore();
    if (s.border) { box(); c.strokeStyle = s.border; c.lineWidth = s.borderWidth; c.lineJoin = 'miter'; c.stroke(); }
  } else if (s.type === 'balloon') {
    const b = balloonBody(s), top = b.y + (b.h - b.lines.length * s.size * LINE_H) / 2;
    traceBalloon(c, s);
    if (s.bg) { c.fillStyle = s.bg; c.fill(); }
    if (s.border) { c.strokeStyle = s.border; c.stroke(); }
    c.fillStyle = s.color; c.font = fontOf(s); c.textBaseline = 'middle'; c.textAlign = 'center';
    b.lines.forEach((l, i) => c.fillText(l, b.x + b.w / 2, top + (i + 0.5) * s.size * LINE_H));
  } else if (s.type === 'text') {
    if (s.bg || s.border) {
      const b = bounds(s);
      c.beginPath(); c.roundRect(b.x, b.y, b.w, b.h, Math.min(s.radius, b.w / 2, b.h / 2));
      if (s.bg) { c.fillStyle = s.bg; c.fill(); }
      if (s.border) { c.strokeStyle = s.border; c.lineWidth = s.borderWidth; c.lineJoin = 'miter'; c.stroke(); }
      c.fillStyle = s.color;
    }
    c.font = fontOf(s); c.textBaseline = 'middle';
    s.text.split('\n').forEach((l, i) => c.fillText(l, s.x, s.y + (i + 0.5) * s.size * LINE_H));
  } else if (HEADED.includes(s.type)) {
    drawLine(c, s);
  } else {
    const pts = s.pts;
    if (s.type === 'marker') { c.globalAlpha = 0.4 * alpha; c.lineWidth = s.width * 4; c.globalCompositeOperation = 'multiply'; }
    c.beginPath(); c.moveTo(...pts[0]);
    if (pts.length < 3) c.lineTo(...pts[pts.length - 1]);
    else {
      for (let i = 1; i < pts.length - 1; i++) {
        c.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
      }
      c.lineTo(...pts[pts.length - 1]);
    }
    c.stroke();
  }
  c.restore();
}

// ファイルやクリップボードから来た図形は、知っている形だけを取り出す
function cleanShape(s) {
  if (!s || typeof s !== 'object') return null;
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  const out = {
    type: s.type, color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#e5262b',
    width: Math.min(60, Math.max(1, num(s.width, 4))), fill: !!s.fill && !['line', 'arrow', 'text', 'rect', 'balloon'].includes(s.type), opacity: Math.min(100, Math.max(5, num(s.opacity, 100))),
  };
  if (typeof s.layer === 'string') out.layer = s.layer;
  if (HEADED.includes(s.type)) {
    const head = (v, d) => (HEADS.some(([k]) => k === v) ? v : d);
    out.start = head(s.start, 'none'); out.end = head(s.end, s.type === 'arrow' ? 'triangle' : 'none');
    out.headSize = Math.min(300, Math.max(50, num(s.headSize, 100)));
  }
  if (s.type === 'bezier') {
    if (!Array.isArray(s.nodes)) return null;
    out.nodes = s.nodes.filter((n) => n && Number.isFinite(n.x) && Number.isFinite(n.y))
      .map((n) => ({ x: n.x, y: n.y, ix: num(n.ix, n.x), iy: num(n.iy, n.y), ox: num(n.ox, n.x), oy: num(n.oy, n.y) }));
    out.closed = !!s.closed;
    return out.nodes.length > 1 ? out : null;
  }
  if (POINTS.includes(s.type)) {
    if (!Array.isArray(s.pts)) return null;
    out.pts = s.pts.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1]]);
    const two = s.type === 'line' || s.type === 'arrow';
    return (two ? out.pts.length === 2 : out.pts.length > 0) ? out : null;
  }
  out.x = num(s.x, 0); out.y = num(s.y, 0);
  const hex = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : null);
  if (s.type === 'text' || s.type === 'balloon') {
    out.text = String(s.text ?? ''); out.size = Math.min(1000, Math.max(6, num(s.size, 28)));
    out.font = cleanFont(s.font); out.bold = s.bold !== false; out.italic = !!s.italic;
  }
  if (s.type === 'text') {
    out.bg = hex(s.bg); out.border = hex(s.border);
    out.borderWidth = Math.min(24, Math.max(1, num(s.borderWidth, 2))); out.radius = Math.min(500, Math.max(0, num(s.radius, 0)));
    return out.text ? out : null;
  }
  if (!BOX.includes(s.type)) return null;
  out.w = Math.max(1, num(s.w, 1)); out.h = Math.max(1, num(s.h, 1));
  if (s.type === 'image') {
    if (!assets.has(s.src)) return null;
    out.src = s.src; out.fill = true; out.border = hex(s.border); out.borderWidth = Math.min(24, Math.max(1, num(s.borderWidth, 2)));
  }
  if (s.type === 'rect') { // 色が1つだった頃のデータは、塗りつぶしなら背景、そうでなければ枠線の色にする
    const old = s.bg === undefined && s.border === undefined;
    out.bg = old ? (s.fill ? out.color : null) : hex(s.bg);
    out.border = old ? (s.fill ? null : out.color) : hex(s.border);
    if (!out.bg && !out.border) out.border = out.color;
  }
  if (s.type === 'balloon') {
    out.tip = [num(s.tip?.[0], out.x + out.w / 4), num(s.tip?.[1], out.y + out.h * 1.5)];
    out.bg = hex(s.bg); out.border = hex(s.border);
    if (!out.bg && !out.border) out.border = out.color;
  }
  if (['rect', 'image', 'balloon'].includes(s.type)) out.radius = Math.min(500, Math.max(0, num(s.radius, 0)));
  return out;
}

// 使えるレイヤーがなければ1枚作り、行き先のない図形はいちばん下のレイヤーに入れる
function cleanDoc(rawLayers, rawShapes) {
  const layers = [];
  for (const l of Array.isArray(rawLayers) ? rawLayers : []) {
    if (!l || typeof l.id !== 'string' || layers.some((x) => x.id === l.id)) continue;
    layers.push({
      id: l.id, name: String(l.name || tr('layer')).slice(0, 60), visible: l.visible !== false, locked: !!l.locked,
      opacity: Number.isFinite(l.opacity) ? Math.min(100, Math.max(0, l.opacity)) : 100,
    });
  }
  if (!layers.length) layers.push(newLayer(1));
  const shapes = (Array.isArray(rawShapes) ? rawShapes : []).map(cleanShape).filter(Boolean);
  for (const s of shapes) if (!layers.some((l) => l.id === s.layer)) s.layer = layers[0].id;
  return { layers, shapes };
}
const newLayer = (n) => ({ id: crypto.randomUUID(), name: tr('layer.numbered', { n }), visible: true, locked: false, opacity: 100 });
