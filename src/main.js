'use strict';
const { app, BrowserWindow, Menu, Tray, desktopCapturer, screen, ipcMain, session, shell,
  dialog, clipboard, ClipboardItem, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const { execFile } = require('child_process');
const { i18n, tr } = require('./i18n');
const { homepage } = require('../package.json');

const APP_NAME = 'Sauer Paint';
const PROJECT_EXT = 'sauerpaint';
// 図形をコピーするときの、独自のクリップボード形式。図形のデータの形を変えて前の版と合わなくなったら、末尾の番号を上げる。番号が違うものは貼り付けない
const SHAPES = 'electron application/osclipboard;format="SauerPaint.Shapes.v1"';
const webPreferences = { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false };

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];

const editors = new Map(); // webContents.id -> { win, dirty }
let lastDir = null;
let quitting = false;      // 「終了」を選んだあと、未保存の確認を待っている

// ---------- 保存先 ----------

// 設定は Roaming、キャッシュなど Chromium が作るものは消えてもよいので Temp に分ける。SAUERPAINT_HOME はテスト用
const HOME = process.env.SAUERPAINT_HOME;
const APP_ID = HOME ? 'SauerPaint.Test' : 'SauerPaint'; // タスクバーでの区別に使う
const configDir = path.join(HOME ? path.join(HOME, 'Roaming') : app.getPath('appData'), APP_NAME);
const cacheDir = path.join(HOME ? path.join(HOME, 'Temp') : app.getPath('temp'), APP_NAME);
const settingsFile = path.join(configDir, 'settings.json');
fsSync.mkdirSync(configDir, { recursive: true });
fsSync.mkdirSync(cacheDir, { recursive: true });
app.setPath('userData', cacheDir);

// 前の版は設定を Roaming の Local Storage に入れていた。初回だけ写し、編集画面が読んで settings.json に移す
function copyOldStorage() {
  const from = path.join(configDir, 'Local Storage'), to = path.join(cacheDir, 'Local Storage');
  if (fsSync.existsSync(settingsFile) || fsSync.existsSync(to) || !fsSync.existsSync(from)) return;
  try { fsSync.cpSync(from, to, { recursive: true, filter: (p) => path.basename(p) !== 'LOCK' }); } catch (err) { console.warn(err); }
}

const SETTINGS = ['palette', 'style', 'columns'];
let settings = {}, settingsTimer = null;
function loadSettings() {
  try {
    const raw = JSON.parse(fsSync.readFileSync(settingsFile, 'utf8'));
    for (const k of SETTINGS) if (raw?.[k] && typeof raw[k] === 'object') settings[k] = raw[k];
  } catch { /* 初回や壊れたときは初期値から始める */ }
}
function writeSettings() { // 途中で止まっても壊れないよう、別名で書いてから置き換える
  clearTimeout(settingsTimer); settingsTimer = null;
  try {
    fsSync.writeFileSync(`${settingsFile}.tmp`, JSON.stringify(settings, null, 2));
    fsSync.renameSync(`${settingsFile}.tmp`, settingsFile);
    return true;
  } catch (err) { console.warn(err); return false; }
}
function setSetting(name, value) {
  if (!SETTINGS.includes(name) || !value || typeof value !== 'object') return false;
  settings[name] = value;
  return true;
}
ipcMain.on('settings:get', (e) => { e.returnValue = editorOf(e) ? settings : {}; });
ipcMain.on('settings:set', (e, name, value) => { // ドラッグ中は続けて届くので、まとめて書く
  if (!editorOf(e) || !setSetting(name, value)) return;
  settingsTimer ??= setTimeout(writeSettings, 200);
  // 線の色や太さはウィンドウごとに保ち、色ボタンと欄の幅はすべてのウィンドウでそろえる
  if (name !== 'style') for (const [id, s] of editors) if (id !== e.sender.id) s.win.webContents.send('settings:changed', name, value);
});
ipcMain.on('settings:import', (e, old) => { // 書けたときだけ true を返す
  e.returnValue = !!editorOf(e) && Object.entries(old).filter(([k, v]) => !settings[k] && setSetting(k, v)).length > 0 && writeSettings();
});

ipcMain.on('github:open', (e) => { if (editorOf(e)) shell.openExternal(homepage); });
ipcMain.on('i18n', (e) => { e.returnValue = i18n(); });

// ---------- 編集ウィンドウ ----------

function createEditor(file = null) {
  // 2つ目からは、前のウィンドウと重ならないよう少しずらす
  const near = BrowserWindow.getFocusedWindow() || [...editors.values()].pop()?.win, from = near?.getNormalBounds();
  const area = (from ? screen.getDisplayMatching(from) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea;
  // 表示倍率の高い画面でも下端のレイヤー欄がはみ出さない大きさにする
  const width = Math.min(1320, area.width), height = Math.min(780, area.height);
  const shift = (pos, size, start, room) => (pos + 28 + size <= start + room ? Math.max(start, pos + 28) : start); // はみ出すなら端に戻す
  const win = new BrowserWindow({
    ...(from && { x: shift(from.x, width, area.x, area.width), y: shift(from.y, height, area.y, area.height) }),
    width, height, minWidth: Math.min(900, area.width), minHeight: 480, show: false,
    title: APP_NAME, icon: path.join(__dirname, 'icon.png'), webPreferences,
  });
  const id = win.webContents.id;
  const state = { win, dirty: false, open: false, asking: false, pending: file }; // open: 画像があるか。pending: 画面の準備ができたら開くファイルのパスか、読み込み済みの画像
  editors.set(id, state);
  win.removeMenu();
  if (process.platform === 'win32') win.setAppDetails(appDetails());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  win.on('close', (e) => {
    if (!state.dirty) return;
    e.preventDefault();
    if (state.asking) return;
    state.asking = true;
    dialog.showMessageBox(win, { // 答えを待つ間も、ほかのウィンドウは使える
      type: 'warning', title: APP_NAME, message: tr('close.ask'),
      buttons: [tr('close.discard'), tr('cancel')], defaultId: 1, cancelId: 1, noLink: true,
    }).then(({ response }) => {
      state.asking = false;
      if (response !== 0) { quitting = false; return; }
      win.destroy();
      if (quitting) app.quit(); // 残りのウィンドウも閉じて終了する
    });
  });
  win.on('closed', () => editors.delete(id));
  win.loadFile(path.join(__dirname, 'editor.html'));
  return win;
}

// もう一度起動されたとき。新しいウィンドウを開く。ファイルやクリップボードの画像は、まだ何も開いていないウィンドウがあればそこで開く
function openAgain(file) {
  const empty = file && [...editors.values()].findLast((s) => !s.open && !s.pending);
  if (!empty) return createEditor(file);
  empty.pending = file;
  empty.win.webContents.send('pending');
  if (empty.win.isMinimized()) empty.win.restore();
  empty.win.show();
  empty.win.focus();
}

// ---------- スクリーンショット ----------

let capturing = false;
let overlays = []; // 選択中の、モニターごとの { win, image, windows, finish }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 表示倍率が端数だと DIP からの逆算が 1〜2px ずれるので、実在する解像度に寄せる
function snapPixels(v) {
  const eight = Math.round(v / 8) * 8;
  return Math.abs(v - eight) <= 1.5 ? eight : Math.round(v / 2) * 2;
}
async function grabDisplay(display, index) {
  const thumbnailSize = { width: snapPixels(display.bounds.width * display.scaleFactor), height: snapPixels(display.bounds.height * display.scaleFactor) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize });
  const src = sources.find((s) => s.display_id === String(display.id)) || sources[index];
  if (!src || src.thumbnail.isEmpty()) throw new Error(tr('shot.noScreen'));
  return src.thumbnail;
}
// 見えているウィンドウの位置。手前から順に、画面全体の物理ピクセルで返す
const listWindows = () => new Promise((resolve, reject) => {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  execFile(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'windows.ps1')], { windowsHide: true, timeout: 10000 }, (err, text) => {
    if (err) return reject(new Error(tr('shot.noWindows'), { cause: err }));
    resolve(text.trim().split(/\r?\n/).filter(Boolean).map((line) => line.split(',').map(Number)));
  });
});
// モニターの画像の中での位置に直す。はみ出した部分は切り落とす
function windowsOn(display, image, list) {
  const { width, height } = image.getSize(), o = screen.dipToScreenPoint({ x: display.bounds.x, y: display.bounds.y });
  return list.map(([x, y, w, h]) => {
    const l = Math.max(0, x - o.x), t = Math.max(0, y - o.y);
    return { x: l, y: t, w: Math.min(width, x - o.x + w) - l, h: Math.min(height, y - o.y + h) - t };
  }).filter((r) => r.w > 0 && r.h > 0);
}

// 選んだウィンドウか四角形の範囲を撮って、編集を始める
async function capture(byWindow) {
  if (capturing) return;
  capturing = true;
  const hidden = [...editors.values()].map((s) => s.win).filter((w) => w.isVisible() && !w.isMinimized()); // 自分のウィンドウは写さない
  const restore = () => hidden.forEach((w) => { if (!w.isDestroyed()) w.showInactive(); });
  try {
    hidden.forEach((w) => w.hide());
    await sleep(300); // ウィンドウや右クリックメニューが消えるのを待つ
    const displays = screen.getAllDisplays();
    const [list, ...shots] = await Promise.all([byWindow ? listWindows() : null, ...displays.map(grabDisplay)]);
    const png = await select(displays.map((display, i) => ({ display, image: shots[i], windows: list && windowsOn(display, shots[i], list) })));
    restore();
    if (png) openAgain({ kind: 'image', bytes: png });
  } catch (err) {
    console.warn(err);
    restore();
    await dialog.showMessageBox({ type: 'none', title: APP_NAME, message: tr('shot.failed'), detail: String(err.message || err), buttons: [tr('ok')], noLink: true });
  } finally { capturing = false; }
}

// 止めた画面をモニターごとに重ねて出し、選んだ範囲の PNG を返す。中止なら null
function select(targets) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (png) => {
      if (done) return;
      done = true;
      const list = overlays;
      overlays = [];
      list.forEach((o) => { if (!o.win.isDestroyed()) o.win.destroy(); });
      resolve(png);
    };
    overlays = targets.map(({ display, image, windows }) => {
      const win = new BrowserWindow({
        ...display.bounds, show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
        skipTaskbar: true, alwaysOnTop: true, hasShadow: false, thickFrame: false, roundedCorners: false,
        enableLargerThanScreen: true, backgroundColor: '#000000', title: APP_NAME, webPreferences,
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setBounds(display.bounds); // 倍率の違うモニターでは作成時の指定だけだとずれることがある
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.on('will-navigate', (e) => e.preventDefault());
      win.on('closed', () => finish(null));
      win.loadFile(path.join(__dirname, 'overlay.html'));
      return { win, image, windows, finish };
    });
  });
}
const overlayOf = (e) => overlays.find((o) => !o.win.isDestroyed() && o.win.webContents.id === e.sender.id);
ipcMain.handle('overlay:init', (e) => { const o = overlayOf(e); return o ? { png: o.image.toPNG(), windows: o.windows } : null; });
ipcMain.on('overlay:ready', (e) => {
  const o = overlayOf(e);
  if (!o) return;
  o.win.show();
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  if (screen.getDisplayMatching(o.win.getBounds()).id === d.id) o.win.focus(); // Esc や Enter を受け取る
});
ipcMain.on('overlay:done', (e, rect) => {
  const o = overlayOf(e);
  if (!o) return;
  if (!rect) return o.finish(null);
  const { width, height } = o.image.getSize();
  const x = Math.min(Math.max(0, Math.round(rect.x)), width - 1), y = Math.min(Math.max(0, Math.round(rect.y)), height - 1);
  const w = Math.max(1, Math.min(Math.round(rect.w), width - x)), h = Math.max(1, Math.min(Math.round(rect.h), height - y));
  o.finish(o.image.crop({ x, y, width: w, height: h }).toPNG());
});

// ---------- 最近使ったファイルとフォルダー ----------

const MAX_RECENT = { files: 10, dirs: 6 };
let recent = { files: [], dirs: [] };
let recentWrite = Promise.resolve();
const recentFile = () => path.join(configDir, 'recent.json');
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
const canOpen = (file) => [...IMAGE_EXT, PROJECT_EXT].includes(path.extname(file).slice(1).toLowerCase());

async function loadRecent() {
  try {
    const raw = JSON.parse(await fs.readFile(recentFile(), 'utf8'));
    for (const k of Object.keys(recent)) recent[k] = (Array.isArray(raw[k]) ? raw[k] : []).filter((p) => typeof p === 'string' && path.isAbsolute(p)).slice(0, MAX_RECENT[k]);
  } catch { /* 初回や壊れたときは空から始める */ }
}
function storeRecent() { // 続けて呼ばれても順に書く
  for (const s of editors.values()) s.win.webContents.send('recent:changed');
  const json = JSON.stringify(recent);
  recentWrite = recentWrite.then(() => fs.writeFile(recentFile(), json)).catch((err) => console.warn(err));
}
function forget(kind, p) {
  recent[kind] = recent[kind].filter((x) => !samePath(x, p));
}
function remember(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !canOpen(file)) return;
  for (const [kind, p] of [['files', path.normalize(file)], ['dirs', path.dirname(path.normalize(file))]]) {
    forget(kind, p);
    recent[kind] = [p, ...recent[kind]].slice(0, MAX_RECENT[kind]);
  }
  storeRecent();
}

// ---------- 編集画面からの依頼 ----------

const editorOf = (e) => editors.get(e.sender.id);

function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `Screenshot_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

ipcMain.on('editor:state', (e, { dirty, open }) => {
  const s = editorOf(e);
  if (s) Object.assign(s, { dirty: !!dirty, open: !!open });
});
ipcMain.on('window:new', (e) => { if (editorOf(e)) createEditor(); });

async function readItem(file) {
  const kind = path.extname(file).toLowerCase() === `.${PROJECT_EXT}` ? 'project' : 'image';
  return { kind, path: file, bytes: await fs.readFile(file) };
}
ipcMain.handle('file:open', async (e, { imageOnly, dir } = {}) => {
  const s = editorOf(e);
  if (!s) return null;
  let defaultPath;
  if (dir) {
    if (!recent.dirs.includes(dir)) return null;
    try { await fs.access(dir); } catch { forget('dirs', dir); storeRecent(); return { missing: dir }; }
    defaultPath = dir;
  }
  const r = await dialog.showOpenDialog(s.win, {
    defaultPath, properties: ['openFile'],
    filters: [{ name: tr(imageOnly ? 'file.images' : 'file.all'), extensions: [...IMAGE_EXT, ...(imageOnly ? [] : [PROJECT_EXT])] }],
  });
  return r.canceled ? null : readItem(r.filePaths[0]);
});
ipcMain.handle('file:pending', async (e) => {
  const s = editorOf(e), file = s?.pending;
  if (!file) return null;
  s.pending = null; s.open = true; // 読み込む間に、別のファイルをここで開かない
  if (typeof file !== 'string') return file;
  try { return await readItem(file); } catch { s.open = false; return { failed: file }; }
});
ipcMain.handle('recent:list', (e) => (editorOf(e) ? recent : null));
ipcMain.handle('recent:open', async (e, file) => {
  if (!editorOf(e) || !recent.files.includes(file)) return null; // 一覧にあるものだけを読む
  try { return await readItem(file); } catch { forget('files', file); storeRecent(); return { missing: file }; }
});
ipcMain.handle('recent:clear', (e) => { if (editorOf(e)) { recent = { files: [], dirs: [] }; storeRecent(); } });
ipcMain.on('recent:used', (e, file) => { if (editorOf(e)) remember(file); });
// JPEGは透明を扱えないので、白の上に重ねる。toBitmap は透明度を掛け済みの BGRA
function onWhite(image) {
  const b = image.toBitmap(), { width, height } = image.getSize();
  for (let i = 0; i < b.length; i += 4) {
    const rest = 255 - b[i + 3];
    if (rest) { b[i] += rest; b[i + 1] += rest; b[i + 2] += rest; b[i + 3] = 255; }
  }
  return nativeImage.createFromBitmap(b, { width, height });
}
ipcMain.handle('file:save', async (e, kind, data) => {
  const s = editorOf(e);
  if (!s) return null;
  const project = kind === 'project';
  const r = await dialog.showSaveDialog(s.win, {
    defaultPath: path.join(lastDir || app.getPath('pictures'), `${stamp()}.${project ? PROJECT_EXT : 'png'}`),
    filters: project ? [{ name: tr('file.project'), extensions: [PROJECT_EXT] }]
      : [{ name: 'PNG', extensions: ['png'] }, { name: 'JPEG', extensions: ['jpg', 'jpeg'] }],
  });
  if (r.canceled || !r.filePath) return null;
  lastDir = path.dirname(r.filePath);
  let out = Buffer.from(data);
  if (!project && /\.jpe?g$/i.test(r.filePath)) out = onWhite(nativeImage.createFromBuffer(out)).toJPEG(92);
  await fs.writeFile(r.filePath, out);
  remember(r.filePath);
  return path.basename(r.filePath);
});
ipcMain.handle('clip:image', async (e, png) => {
  if (editorOf(e)) await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
});
// 独自の形式だけを置くので、ほかのアプリには何も貼り付けられない
ipcMain.handle('clip:shapes', async (e, json) => {
  if (editorOf(e)) await clipboard.write([new ClipboardItem({ [SHAPES]: new Blob([json], { type: SHAPES }) })]);
});
async function clipboardImage() {
  for (const item of await clipboard.read()) {
    if (!item.types.includes('image/png')) continue;
    const blob = await item.getType('image/png');
    if (blob.size) return { kind: 'image', bytes: new Uint8Array(await blob.arrayBuffer()) };
  }
  return null;
}
ipcMain.handle('clip:read', async (e) => {
  if (!editorOf(e)) return null;
  if (await clipboard.has(SHAPES)) {
    const item = (await clipboard.read()).find((i) => i.types.includes(SHAPES));
    if (item) return { kind: 'shapes', json: await (await item.getType(SHAPES)).text() };
  }
  const text = await clipboard.has('text/plain') ? await clipboard.readText() : '';
  return await clipboardImage() || (text ? { kind: 'text', text } : null); // 画像と文字の両方があれば画像を優先
});

// ---------- ショートカット ----------

const shortcutFile = (kind) => path.join(kind === 'start' ? path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs') : app.getPath('desktop'), `${APP_NAME}.lnk`);
// 今動いているものを起動する。npm start で動かしているときは、Electron にこのフォルダーを渡す
function shortcutLink() {
  const dir = app.getAppPath(), common = { target: process.execPath, description: APP_NAME, appUserModelId: APP_ID };
  if (app.isPackaged) return { ...common, args: '', cwd: path.dirname(process.execPath), icon: process.execPath, iconIndex: 0 };
  return { ...common, args: `"${dir}"`, cwd: dir, icon: path.join(__dirname, 'icon.ico'), iconIndex: 0 };
}
function shortcutState(kind) { // none: まだない / other: 別の版や場所を指している / ok: 今のものを指している
  let now;
  try { now = shell.readShortcutLink(shortcutFile(kind)); } catch { return 'none'; }
  const want = shortcutLink();
  return samePath(now.target, want.target) && samePath(now.args || '', want.args) ? 'ok' : 'other';
}
const shortcutStates = () => ({ start: shortcutState('start'), desktop: shortcutState('desktop'), target: app.isPackaged ? process.execPath : app.getAppPath() });
ipcMain.handle('shortcut:state', (e) => (editorOf(e) ? shortcutStates() : null));
ipcMain.handle('shortcut:add', async (e, kind) => {
  if (!editorOf(e) || !['start', 'desktop'].includes(kind)) return null;
  const file = shortcutFile(kind);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const exists = await fs.access(file).then(() => true, () => false);
  if (!shell.writeShortcutLink(file, exists ? 'replace' : 'create', shortcutLink())) throw new Error('could not write the shortcut');
  return shortcutStates();
});

// ---------- タスクバーの右クリックメニュー ----------

// 起動の指定。タスクバーのメニューは、これを付けてもう一度起動する
const CLIPBOARD = '--clipboard', SHOT_WINDOW = '--shot-window', SHOT_REGION = '--shot-region';
const COMMANDS = [
  ['command.clipboard', CLIPBOARD], // 名前の文字列のキー。説明は .about を付けたもの
  ['command.window', SHOT_WINDOW],
  ['command.region', SHOT_REGION],
];
// Windows が出す起動用の項目の名前とアイコン。指定しないと「Electron」になる
function appDetails() {
  const { target, args, icon, iconIndex } = shortcutLink();
  return { appId: APP_ID, appIconPath: icon, appIconIndex: iconIndex, relaunchCommand: `"${target}"${args && ` ${args}`}`, relaunchDisplayName: APP_NAME };
}
function setTaskbarMenu() {
  const { target, args, icon, iconIndex, cwd } = shortcutLink();
  // 新しいウィンドウは、Windows が出す Sauer Paint の項目で開ける
  const result = app.setJumpList([{ type: 'tasks', items: COMMANDS.map(([key, option]) => ({
    type: 'task', title: tr(key), description: tr(`${key}.about`), program: target, args: [args, option].filter(Boolean).join(' '), iconPath: icon, iconIndex, workingDirectory: cwd,
  })) }]);
  if (result !== 'ok') console.warn('jump list:', result);
}

// ---------- 通知領域のアイコン ----------

// ウィンドウをすべて閉じても常駐する。ウィンドウがないとタスクバーのアイコンも消えるので、同じ操作をここにも置く
let tray = null;
function showTray() {
  tray = new Tray(path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png'));
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: tr('newWindow'), click: () => createEditor() },
    ...COMMANDS.map(([key, option]) => ({ label: tr(key), click: () => openRequest(option) })),
    { type: 'separator' },
    { label: tr('quit'), click: () => app.quit() },
  ]));
  tray.on('click', () => {
    const last = [...editors.values()].pop()?.win;
    if (!last) return createEditor();
    if (last.isMinimized()) last.restore();
    last.show();
    last.focus();
  });
}

// ---------- 画像ファイルの「プログラムから開く」 ----------

// 今のユーザーの登録だけを使い、既定のアプリは変えない。テストでは別のキーに書く
const CLASSES = process.env.SAUERPAINT_CLASSES || 'HKCU\\Software\\Classes';
const PROG_ID = 'SauerPaint.Image';
const reg = (...args) => new Promise((resolve, reject) => {
  execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), args, { windowsHide: true }, (err) => (err ? reject(err) : resolve()));
});
const regOk = (...args) => reg(...args).then(() => true, () => false);
function openCommand() {
  const { target, args } = shortcutLink();
  return `"${target}" ${args ? `${args} ` : ''}"%1"`;
}
async function openWithState() { // none / other / ok の意味は shortcutState と同じ
  const key = `${CLASSES}\\${PROG_ID}\\shell\\open\\command`;
  if (!await regOk('query', key)) return 'none';
  return await regOk('query', key, '/f', openCommand(), '/d', '/e') ? 'ok' : 'other';
}
function tellExplorer() { // 登録が変わったことを知らせる。失敗しても、次にサインインすれば反映される
  const code = "Add-Type -Namespace S -Name N -MemberDefinition '[DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int e, uint f, System.IntPtr a, System.IntPtr b);'; [S.N]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)";
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')], { windowsHide: true }, (err) => { if (err) console.warn(err); });
}
async function addOpenWith() {
  const root = `${CLASSES}\\${PROG_ID}`, { icon } = shortcutLink();
  const set = (key, name, data) => reg('add', key, ...(name ? ['/v', name] : ['/ve']), '/t', 'REG_SZ', '/d', data, '/f');
  await set(root, '', tr('openWith.type'));
  await set(`${root}\\DefaultIcon`, '', icon);
  await set(`${root}\\Application`, 'ApplicationName', APP_NAME);
  await set(`${root}\\Application`, 'ApplicationIcon', icon);
  await set(`${root}\\shell\\open`, 'FriendlyAppName', APP_NAME);
  await set(`${root}\\shell\\open\\command`, '', openCommand());
  for (const ext of IMAGE_EXT) await set(`${CLASSES}\\.${ext}\\OpenWithProgids`, PROG_ID, '');
}
async function removeOpenWith() { // 自分が書いたものだけを消す
  for (const ext of IMAGE_EXT) await regOk('delete', `${CLASSES}\\.${ext}\\OpenWithProgids`, '/v', PROG_ID, '/f');
  if (await openWithState() !== 'none') await reg('delete', `${CLASSES}\\${PROG_ID}`, '/f');
}
ipcMain.handle('openwith', async (e, action) => {
  if (!editorOf(e)) return null;
  if (action === 'add') await addOpenWith();
  if (action === 'remove') await removeOpenWith();
  if (action === 'add' || action === 'remove') tellExplorer();
  return openWithState();
});

// ---------- 起動と終了 ----------

const fileFrom = (argv) => argv.slice(1).find((a) => !a.startsWith('-') && path.isAbsolute(a) && canOpen(a)) || null;

async function openRequest(file) {
  if (file === SHOT_WINDOW || file === SHOT_REGION) return capture(file === SHOT_WINDOW);
  if (file !== CLIPBOARD) return openAgain(file);
  const image = await clipboardImage();
  if (image) return openAgain(image);
  // 画像がなければ知らせるだけで、ウィンドウは開かない。none 以外にすると音が鳴る
  await dialog.showMessageBox({ type: 'none', title: APP_NAME, message: tr('clip.noImage.box'), buttons: [tr('ok')], noLink: true });
}
const requestFrom = (argv) => (COMMANDS.find((c) => argv.includes(c[1]))?.[1] || fileFrom(argv));

app.commandLine.appendSwitch('disable-component-update'); // 外部と通信しない

if (!app.requestSingleInstanceLock({ file: requestFrom(process.argv) })) app.quit();
else {
  app.on('second-instance', (_e, _argv, _dir, data) => openRequest(typeof data?.file === 'string' ? data.file : null));
  app.on('window-all-closed', () => {}); // 常駐する。終了は通知領域のアイコンから
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { if (settingsTimer) writeSettings(); });
  copyOldStorage();
  loadSettings();
  app.whenReady().then(async () => {
    app.setAppUserModelId(APP_ID);
    if (process.platform === 'win32') setTaskbarMenu();
    session.defaultSession.setSpellCheckerLanguages([]);
    session.defaultSession.setSpellCheckerEnabled(false); // 辞書のダウンロードを止める
    await loadRecent();
    showTray();
    await openRequest(requestFrom(process.argv));
    if (!editors.size && !capturing) app.quit(); // 画像がない、撮影を中止した、というだけなら常駐しない
  });
}
