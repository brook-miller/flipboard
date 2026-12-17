'use strict';
const { app, BrowserWindow, ipcMain, screen, globalShortcut } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const tasks = require('./tasks');
const { createCalendar } = require('./calendar');
const paths = require('./paths');

const ROOT = paths.REPO;
const MAC = process.platform === 'darwin';
const E2E = process.argv.includes('--e2e');     // offscreen end-to-end test against a temp task file
const SHOT = process.argv.includes('--shot') || E2E;
const LIST_DISPLAYS = process.argv.includes('--list-displays');
const SELFTEST = process.argv.includes('--selftest');   // launch for real, capture one frame, quit
const IMAGE_RE = /\.(jpe?g|png|webp|avif)$/i;

const DEFAULTS = {
  mode: 'fullscreen',          // "fullscreen" on a chosen display, or "window" (a normal window)
  windowSize: [1280, 800],
  display: 'auto',
  tasksFile: 'tasks.md',
  photosDir: 'photos',
  photoIntervalMinutes: 15,
  crossfadeSeconds: 5,
  kenBurns: true,
  clock24h: false,
  sound: false,
  showCredit: true,
  alwaysOnTop: false,
  board: { side: 'right', vertical: 'bottom', columns: 44, widthPct: 50, flipMs: 80 },
};
const WINDOWED = () => config.mode === 'window';

// ---------------------------------------------------------------- logging
const created = paths.ensureHome();
const LOG_FILE = paths.LOG;
function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
  console.log(line);
  if (SHOT) return;
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 512 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.1');
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch { /* logging must never crash the app */ }
}

// ---------------------------------------------------------------- config
function loadConfig() {
  let user = {};
  const file = paths.CONFIG;
  try { user = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); }
  catch (e) { if (e.code !== 'ENOENT') log('config.json is invalid, using defaults:', e.message); }
  const cfg = { ...DEFAULTS, ...user, board: { ...DEFAULTS.board, ...(user.board || {}) } };
  cfg.photosDir = paths.resolve(cfg.photosDir);
  cfg.tasksFile = paths.resolve(cfg.tasksFile);
  return cfg;
}
let config = loadConfig();

// ---------------------------------------------------------------- displays
function describeDisplays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, index) => ({
    index, id: d.id, label: d.label, primary: d.id === primary, bounds: d.bounds,
    scaleFactor: d.scaleFactor,
    pixels: `${Math.round(d.bounds.width * d.scaleFactor)}x${Math.round(d.bounds.height * d.scaleFactor)}`,
  }));
}

/**
 * config.display can be:
 *   "auto"                         largest non-primary display (ties: highest scale factor)
 *   2                              index into the list logged at startup
 *   { "label": "LG" }              substring of the monitor name
 *   { "id": 2249873902 }           Electron display id
 *   { "x": -50, "y": -720 }        the display containing that point (or exact bounds)
 * Returns null when a specifically requested display is not connected.
 */
function pickDisplay() {
  const all = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const want = config.display;
  if (typeof want === 'number') return all[want] || null;
  if (want && typeof want === 'object') {
    if (want.id != null) return all.find((d) => d.id === want.id) || null;
    if (want.label) return all.find((d) => (d.label || '').toLowerCase().includes(String(want.label).toLowerCase())) || null;
    if (want.x != null && want.y != null) {
      return all.find((d) => want.x >= d.bounds.x && want.x < d.bounds.x + d.bounds.width
        && want.y >= d.bounds.y && want.y < d.bounds.y + d.bounds.height) || null;
    }
  }
  const others = all.filter((d) => d.id !== primary.id);
  if (!others.length) return primary;
  const px = (d) => d.bounds.width * d.bounds.height * d.scaleFactor * d.scaleFactor;
  const max = Math.max(...others.map(px));
  return others.filter((d) => px(d) > max * 0.97).sort((a, b) => b.scaleFactor - a.scaleFactor)[0];
}

// ---------------------------------------------------------------- data: tasks + photos
let calendar = null;   // created at startup (not in screenshot mode)
function readTasks() {
  let m;
  try {
    m = { ...tasks.parse(fs.readFileSync(config.tasksFile)), file: config.tasksFile };
  } catch (e) {
    m = { sections: [], error: e.code === 'ENOENT' ? 'TASK FILE NOT FOUND' : 'CANNOT READ TASK FILE', file: config.tasksFile };
  }
  if (calendar && calendar.enabled()) m.calendar = calendar.section();
  return m;
}

function readPhotos() {
  let manifest = {};
  try {
    const m = JSON.parse(fs.readFileSync(path.join(config.photosDir, 'manifest.json'), 'utf8'));
    for (const p of m.photos || []) manifest[p.file.toLowerCase()] = p;
  } catch { /* manifest is optional */ }
  let files = [];
  try { files = fs.readdirSync(config.photosDir).filter((f) => IMAGE_RE.test(f)).sort(); } catch { /* empty */ }
  return files.map((file) => {
    const m = manifest[file.toLowerCase()] || {};
    return {
      file,
      url: pathToFileURL(path.join(config.photosDir, file)).href,
      caption: m.caption || '',
      author: m.author || '',
      license: m.license || '',
      kind: m.kind || '',
    };
  });
}

function debounce(fn, ms) {
  let t = null;
  return () => { clearTimeout(t); t = setTimeout(fn, ms); };
}

let win = null;
const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };

async function startWatchers() {
  const chokidar = await import('chokidar');
  const pushTasks = debounce(() => send('tasks', readTasks()), 150);
  const pushPhotos = debounce(() => send('photos', readPhotos()), 1500);
  // Watch the folder, not the file: editors that save by rename would otherwise drop the watch.
  const taskName = path.basename(config.tasksFile).toLowerCase();
  chokidar.watch(path.dirname(config.tasksFile), { depth: 0, ignoreInitial: true })
    .on('all', (_ev, p) => { if (path.basename(p).toLowerCase() === taskName) pushTasks(); })
    .on('error', (e) => log('task watcher error', String(e)));
  chokidar.watch(config.photosDir, { depth: 0, ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 1500 } })
    .on('all', pushPhotos)
    .on('error', (e) => log('photo watcher error', String(e)));
}

// ---------------------------------------------------------------- window
let quitting = false;
let lastBeat = Date.now();
let currentDisplayId = null;

function createWindowed() {
  const wa = screen.getPrimaryDisplay().workArea;
  const [w, h] = (config.windowSize || [1280, 800]).map((n, i) => Math.min(n | 0 || 800, i ? wa.height : wa.width));
  win = new BrowserWindow({
    x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) / 2), width: w, height: h,
    minWidth: 640, minHeight: 400, show: false, title: 'Flipboard', backgroundColor: '#000000',
    alwaysOnTop: !!config.alwaysOnTop,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  if (!MAC) win.setMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.show(); log('window mode', win.getBounds()); });
  wireWindow();
  win.on('close', () => { quitting = true; });      // closing the window quits the app
  win.on('closed', () => { win = null; app.quit(); });
  lastBeat = Date.now();
}

function createWindow(display) {
  if (WINDOWED()) return createWindowed();
  currentDisplayId = display.id;
  const b = display.bounds;
  win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    show: false, frame: false, thickFrame: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: true,
    skipTaskbar: true, type: 'toolbar',      // tool window: no taskbar button, not in Alt-Tab
    alwaysOnTop: !!config.alwaysOnTop,
    backgroundColor: '#000000', hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.setMenu(null);
  win.setBounds(b);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.setBounds(b);          // re-apply: mixed-DPI moves can resize the window on first placement
    win.showInactive();        // never steal focus from the work monitors
    if (MAC) win.setSimpleFullScreen(true);   // cover the menu bar on that display
    log('window shown on display', display.label || display.id, b, 'focused:', win.isFocused());
  });
  wireWindow();
  win.on('close', (e) => { if (!quitting) e.preventDefault(); });   // only the quit key closes it
  win.on('closed', () => { win = null; });
  lastBeat = Date.now();
}

/** Keys, crash recovery and hang detection shared by both modes. */
function wireWindow() {
  const wc = win.webContents;
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    const k = (input.key || '').toLowerCase();
    const mod = MAC ? input.meta : input.control;          // Cmd on a Mac, Ctrl elsewhere
    if (mod && input.shift && k === 'q') { e.preventDefault(); quitting = true; app.quit(); }
    else if (mod && input.shift && k === 'n') { e.preventDefault(); send('next-photo'); }
    else if (mod && input.shift && k === 'r') { e.preventDefault(); wc.reloadIgnoringCache(); }
    else if (!WINDOWED() && (k === 'escape' || k === 'f11' || (input.alt && k === 'f4') || (mod && (k === 'w' || k === 'r')))) e.preventDefault();
  });
  wc.on('render-process-gone', (_e, details) => {
    log('renderer gone:', details.reason, details.exitCode);
    if (!quitting) setTimeout(recreateWindow, 1000);
  });
  wc.on('did-fail-load', (_e, code, desc) => { log('load failed', code, desc); if (!quitting) setTimeout(() => wc.reload(), 3000); });
  win.on('unresponsive', () => {
    log('renderer unresponsive');
    setTimeout(() => { if (win && !win.isDestroyed() && !quitting) { try { wc.forcefullyCrashRenderer(); } catch { recreateWindow(); } } }, 10000);
  });
}

function recreateWindow() {
  if (quitting) return;
  const old = win;
  win = null;
  if (old && !old.isDestroyed()) { old.removeAllListeners('close'); old.removeAllListeners('closed'); old.destroy(); }
  if (WINDOWED()) return createWindowed();
  const d = pickDisplay();
  if (d) createWindow(d); else log('target display not connected; waiting for it');
}

/** Keep the window glued to its display; hide it if that display disconnects instead of jumping to a work monitor. */
function syncToDisplay() {
  if (quitting || WINDOWED()) return;
  const d = pickDisplay();
  if (!d) {
    if (win && !win.isDestroyed() && win.isVisible()) { log('target display gone; hiding'); win.hide(); }
    return;
  }
  if (!win || win.isDestroyed()) { createWindow(d); return; }
  const b = win.getBounds();
  if (win.isMinimized()) { win.restore(); log('restored from minimized'); }
  const off = (k) => Math.abs(b[k] - d.bounds[k]) > 2;   // mixed-DPI rounding leaves 1-2 px drift; ignore it
  if (d.id !== currentDisplayId || off('x') || off('y') || off('width') || off('height')) {
    currentDisplayId = d.id;
    win.setBounds(d.bounds);
    log('repositioned to', d.label || d.id, d.bounds);
  }
  if (!win.isVisible()) win.showInactive();
}

// ---------------------------------------------------------------- ipc
ipcMain.handle('init', () => ({ config, tasks: SHOT && !E2E ? shot.fixture('normal') : readTasks(), photos: readPhotos(), liked: Object.keys(readRatings().liked), shot: SHOT ? shot.params : null }));

// ---------------------------------------------------------------- photo ratings
// ~/.flipboard/ratings.json: { liked: { file: info }, disliked: { file: info } }. Liked photos
// are the examples to search for more like; disliked ones are moved to ~/.flipboard/rejected
// (not deleted) and `npm run photos` never downloads them again.
function readRatings() {
  try {
    const r = JSON.parse(fs.readFileSync(paths.RATINGS, 'utf8').replace(/^\uFEFF/, ''));
    return { liked: r.liked || {}, disliked: r.disliked || {} };
  } catch { return { liked: {}, disliked: {} }; }
}
function photoInfo(file) {
  let m = {};
  try { m = (JSON.parse(fs.readFileSync(path.join(config.photosDir, 'manifest.json'), 'utf8')).photos || []).find((p) => p.file === file) || {}; } catch { /* own photo, no manifest */ }
  return { caption: m.caption || '', author: m.author || '', source: m.source || '', kind: m.kind || '', at: new Date().toISOString() };
}
ipcMain.handle('rate', (_e, { file, rating }) => {
  if (typeof file !== 'string' || path.basename(file) !== file || !IMAGE_RE.test(file)) return false;
  if (SHOT && !E2E) return true;                       // screenshots never touch real photos
  const src = path.join(config.photosDir, file);
  const r = readRatings();
  try {
    if (rating > 0) r.liked[file] = photoInfo(file);
    else if (rating === 0) delete r.liked[file];
    else {
      if (!fs.existsSync(src)) return false;
      r.disliked[file] = photoInfo(file);
      delete r.liked[file];
      fs.mkdirSync(paths.REJECTED, { recursive: true });
      fs.renameSync(src, path.join(paths.REJECTED, file));
    }
    fs.writeFileSync(paths.RATINGS, JSON.stringify(r, null, 2) + '\n');
    log('photo rated', rating > 0 ? 'up' : rating < 0 ? 'down (moved to rejected/)' : 'cleared', file);
    return true;
  } catch (e) { log('rate failed', e.message); return false; }
});
ipcMain.handle('toggle', (_e, { line, raw }) => {
  if (SHOT && !E2E) return false;
  try {
    const out = tasks.toggle(fs.readFileSync(config.tasksFile), line, raw);
    if (!out) { log('toggle: item not found, refreshing'); send('tasks', readTasks()); return false; }
    fs.writeFileSync(config.tasksFile, out);
    send('tasks', readTasks());
    return true;
  } catch (e) { log('toggle failed', e.message); return false; }
});
ipcMain.on('heartbeat', () => { lastBeat = Date.now(); });
const signalWaiters = new Map();
ipcMain.on('signal', (_e, name) => {
  const w = signalWaiters.get(name);
  if (w) { signalWaiters.delete(name); w(); }
});
const waitSignal = (name, timeout = 60000) => new Promise((resolve, reject) => {
  const t = setTimeout(() => { signalWaiters.delete(name); reject(new Error('timeout waiting for ' + name)); }, timeout);
  signalWaiters.set(name, () => { clearTimeout(t); resolve(); });
});
const shot = SHOT ? require('./shot')({ E2E, startWatchers, ROOT, config, readPhotos, waitSignal, log, getWin: () => win, setWin: (w) => { win = w; }, send }) : null;

// ---------------------------------------------------------------- lifecycle
// Screenshots emulate a 4K display at 300% scaling: a 1280x720 viewport at 300% scaling = 3840x2160 pixels.
if (SHOT) app.commandLine.appendSwitch('force-device-scale-factor', '3');
if (SHOT || LIST_DISPLAYS) app.setPath('userData', path.join(app.getPath('temp'), 'flipboard-tools'));
else if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

/** Force the board back: full TV bounds, un-minimized, on top of whatever covered it, without taking focus. */
function bringBack(reason) {
  if (quitting) return;
  log('bring back:', reason);
  if (WINDOWED()) { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } return; }
  syncToDisplay();
  if (!win || win.isDestroyed()) return;
  const d = pickDisplay();
  if (d) win.setBounds(d.bounds);
  win.showInactive();
  win.moveTop();
  if (!config.alwaysOnTop) {           // a brief always-on-top pulse lifts it over maximized windows on that display
    win.setAlwaysOnTop(true, 'screen-saver');
    setTimeout(() => { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); }, 500);
  }
}
// Launching the app again (Startup/Desktop shortcut) while it runs = bring the board back.
if (!SHOT && !LIST_DISPLAYS) app.on('second-instance', () => bringBack('launched again'));

app.on('window-all-closed',() => { if (quitting && !SHOT) app.quit(); });
app.on('before-quit', () => { quitting = true; });

app.whenReady().then(async () => {
  if (LIST_DISPLAYS) {
    for (const d of describeDisplays()) console.log(JSON.stringify(d));
    const p = pickDisplay();
    console.log('config.display =', JSON.stringify(config.display), '-> picks', p ? `${p.label} (id ${p.id})` : 'nothing connected');
    app.quit();
    return;
  }
  if (SHOT) { try { await shot.run(); } catch (e) { console.error(e); process.exitCode = 1; } app.quit(); return; }

  log('--- flipboard starting ---', 'home:', paths.HOME, '| mode:', config.mode);
  for (const f of created) log('first run: created', f);
  for (const d of describeDisplays()) log('display', d);
  const d = WINDOWED() ? null : pickDisplay();
  if (!WINDOWED()) log('config.display =', config.display, '-> using', d ? { id: d.id, label: d.label, bounds: d.bounds } : 'none (waiting)');
  log('tasks file:', config.tasksFile, '| photos:', readPhotos().length, 'in', config.photosDir);
  if (WINDOWED()) createWindowed(); else if (d) createWindow(d);
  if (SELFTEST) {
    setTimeout(async () => {
      try {
        const img = await win.webContents.capturePage();
        const out = path.join(paths.HOME, 'selftest.png');
        fs.writeFileSync(out, img.toPNG());
        log('selftest: wrote', out, img.getSize(), 'bounds', win.getBounds(), 'focused', win.isFocused(), 'visible', win.isVisible());
      } catch (e) { log('selftest failed', e.message); }
      quitting = true; app.quit();
    }, 9000);
  }

  calendar = createCalendar({ file: paths.CALENDARS, log, onChange: () => send('tasks', readTasks()) });
  calendar.start();
  fs.watchFile(paths.CALENDARS, { interval: 5000 }, () => calendar.refresh());
  startWatchers().catch((e) => log('watchers failed', e.message));
  // Global hotkey (works from any app, board needn't be focused).
  const HOTKEY = config.bringBackHotkey || 'CommandOrControl+Alt+Shift+B';
  if (!globalShortcut.register(HOTKEY, () => bringBack('hotkey'))) log('could not register hotkey', HOTKEY);
  app.on('will-quit', () => globalShortcut.unregisterAll());
  // Self-heal (fullscreen mode): every 30 s un-minimize and re-snap to the display if something knocked it off.
  setInterval(syncToDisplay, 30000);

  const resync = debounce(syncToDisplay, 2000);
  screen.on('display-added', resync);
  screen.on('display-removed', resync);
  screen.on('display-metrics-changed', resync);

  // Watchdog: the renderer pings every 20 s. If it goes silent for 2 minutes, rebuild it.
  setInterval(() => {
    if (quitting || !win || win.isDestroyed() || !win.isVisible()) { lastBeat = Date.now(); return; }
    if (Date.now() - lastBeat > 120000) { log('watchdog: no heartbeat, recreating window'); recreateWindow(); }
  }, 30000);
});

process.on('uncaughtException', (e) => log('uncaughtException', e.stack || String(e)));
