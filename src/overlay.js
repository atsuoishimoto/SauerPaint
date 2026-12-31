'use strict';
// 止めた画面の上で、ウィンドウか四角形の範囲を選ぶ。座標はすべて画像のピクセルで持つ
const cv = document.getElementById('c'), ctx = cv.getContext('2d');
let img = null, windows = null, start = null, cur = null;
let u = 1; // 画面上の1pxに当たる画像ピクセル数

// 倍率によってはこの画面がモニターより数px大きくなる。伸ばさずに左上から等倍で置き、はみ出す分は捨てる
function layout() {
  u = Math.abs(innerWidth * devicePixelRatio - img.width) <= 16 ? devicePixelRatio : img.width / innerWidth;
  cv.style.width = `${img.width / u}px`; cv.style.height = `${img.height / u}px`;
}
const toPx = (e) => ({
  x: Math.min(img.width, Math.max(0, Math.round(e.clientX * u))),
  y: Math.min(img.height, Math.max(0, Math.round(e.clientY * u))),
});
const whole = () => ({ x: 0, y: 0, w: img.width, h: img.height });
// 手前から順に並んでいるので、最初に当たったものが見えているウィンドウ。何もなければ画面全体
const windowAt = (p) => windows.find((r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h) || whole();
const dragged = () => ({ x: Math.min(start.x, cur.x), y: Math.min(start.y, cur.y), w: Math.abs(start.x - cur.x), h: Math.abs(start.y - cur.y) });

function draw() {
  ctx.drawImage(img, 0, 0);
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.fillRect(0, 0, cv.width, cv.height);
  const r = !cur ? null : windows ? windowAt(cur) : start && dragged();
  if (r?.w && r.h) {
    const line = windows ? 3 * u : u;
    ctx.drawImage(img, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
    ctx.strokeStyle = windows ? '#f7c51e' : '#fff'; ctx.lineWidth = line;
    if (windows) ctx.strokeRect(r.x + line / 2, r.y + line / 2, r.w - line, r.h - line); // 画面の端でも見えるよう内側に引く
    else ctx.strokeRect(r.x - line / 2, r.y - line / 2, r.w + line, r.h + line);
  }
  if (!cur || (windows && !start)) label(tr(windows ? 'shot.window' : 'shot.region'), img.width / 2, 40 * u, true);
  if (!cur || windows) return;
  if (!start) {
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.fillRect(cur.x, 0, u, cv.height); ctx.fillRect(0, cur.y, cv.width, u);
  }
  loupe();
}
function label(text, x, y, center) {
  ctx.font = `${14 * u}px "Yu Gothic UI", "Meiryo", "Hiragino Sans", sans-serif`;
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 20 * u;
  if (center) x -= w / 2;
  ctx.fillStyle = 'rgba(20,22,26,.92)'; ctx.fillRect(x, y, w, 28 * u);
  ctx.fillStyle = '#fff'; ctx.fillText(text, x + 10 * u, y + 14 * u);
}
function loupe() { // カーソルのまわりを拡大する
  const n = 17, cell = 8 * u, size = n * cell, gap = 20 * u, total = size + 28 * u;
  const x = cur.x + gap + size > img.width ? cur.x - gap - size : cur.x + gap;
  const y = cur.y + gap + total > img.height ? cur.y - gap - total : cur.y + gap;
  ctx.save();
  ctx.fillStyle = '#000'; ctx.fillRect(x, y, size, size);
  ctx.beginPath(); ctx.rect(x, y, size, size); ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, cur.x - (n >> 1), cur.y - (n >> 1), n, n, x, y, size, size);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = u;
  ctx.strokeRect(x + (n >> 1) * cell, y + (n >> 1) * cell, cell, cell);
  ctx.restore();
  ctx.strokeStyle = '#17324d'; ctx.lineWidth = 2 * u; ctx.strokeRect(x, y, size, size);
  const r = start && dragged();
  label(r ? `${r.w} × ${r.h}` : `${cur.x}, ${cur.y}`, x, y + size);
}

addEventListener('pointerdown', (e) => {
  if (!img) return;
  if (e.button === 2 || (MAC && e.ctrlKey)) return api.overlayDone(null);
  if (e.button !== 0) return;
  cv.setPointerCapture(e.pointerId);
  start = cur = toPx(e); draw();
});
addEventListener('pointermove', (e) => { if (img) { cur = toPx(e); draw(); } });
addEventListener('pointerup', (e) => {
  if (!start || e.button !== 0) return;
  cur = toPx(e);
  if (windows) return api.overlayDone(windowAt(cur));
  const r = dragged();
  if (r.w < 3 || r.h < 3) { start = null; return draw(); }
  api.overlayDone(r);
});
document.addEventListener('pointerleave', () => { if (img && !start) { cur = null; draw(); } }); // ほかのモニターに移った
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.overlayDone(null);
  if (e.key === 'Enter' && img) api.overlayDone(whole());
});
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('resize', () => { if (img) { layout(); draw(); } });

(async () => {
  const init = await api.overlayInit();
  if (!init) return;
  img = await createImageBitmap(new Blob([init.png])); windows = init.windows;
  cv.width = img.width; cv.height = img.height;
  layout(); draw();
  api.overlayReady();
})();
