'use strict';
// `npm run shot` — renders the board offscreen at 3840x2160 with fixture tasks and writes
// PNGs to screenshots/. Nothing is shown on any display and the real task file is not read.
//   npm run shot -- --bright=<photo file> --dark=<photo file> --only=bright,dark
const { BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const item = (line, text, done = false) => ({ line, raw: `- [${done ? 'x' : ' '}] ${text}`, text, done });
// Made-up sample data: screenshots never show anyone's real tasks or calendar.
const TODAY = ['Water the plants', 'Book a dentist appointment', 'Return library books before Friday', 'Renew car registration online', 'Pick up dry cleaning'];
const PROJECTS = ['Plan the summer trip', 'Learn three songs on guitar', 'Run three times a week', 'Repaint the back fence'];
const FIXTURES = {
  normal: [['Today', TODAY.map((t) => [t])], ['Projects', PROJECTS.map((t) => [t])]],
  checked: [['Today', TODAY.map((t, i) => [t, i % 2 === 0])], ['Projects', PROJECTS.map((t, i) => [t, i === 1])]],
  alt: [
    ['Today', [['Call the bank about the new card'], ['Send birthday card to Grandma', 1], ['Fix the squeaky door'], ['Order printer ink'], ['Sunrise walk at the lake']]],
    ['Projects', [['Clean out the garage'], ['Drink more water', 1], ['Ten minutes of stretching each morning'], ['Build a bookshelf']]],
  ],
  full: [
    ['Today', [...TODAY, 'Call the plumber', 'Donate old clothes', 'Fix the bike tire', 'Book a haircut', 'Pay the water bill', 'Wax the surfboard before Saturday', 'Order more coffee beans'].map((t, i) => [t, i % 4 === 1])],
    ['Projects', [...PROJECTS, 'Read one book a month', 'Start a vegetable garden', 'Organize photo library', 'Learn basic Spanish'].map((t, i) => [t, i === 7])],
  ],
  empty: [['Today', []], ['Projects', []]],
};

module.exports = function createShot({ E2E, startWatchers, ROOT, config, readPhotos, waitSignal, log, setWin, send }) {
  const arg = (name) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || '').split('=').slice(1).join('=');
  const outDir = path.join(ROOT, 'screenshots');
  const api = {
    params: { photo: '', now: '2026-12-08T16:42:00' },
    fixture(name) {
      let line = 0;
      const at = (h, m) => new Date(2026, 11, 8, h, m).getTime();
      const mt = (h, m, mins, title) => ({ start: at(h, m), end: at(h, m) + mins * 60000, allDay: false, title, tag: 'WRK' });
      const wk = (d, h, m, mins, title) => { const st = new Date(2026, 11, d, h, m).getTime(); return { start: st, end: st + mins * 60000, allDay: false, title, tag: 'WRK' }; };
      const week = [
        { start: at(0, 0), end: at(24, 0), allDay: true, title: "Sam's Birthday", tag: 'HOM' },
        wk(7, 9, 0, 30, 'Team standup'), wk(7, 11, 0, 60, 'Quarterly planning review'), wk(7, 14, 30, 90, 'Customer research workshop'),
        wk(8, 9, 0, 30, 'Team standup'), wk(8, 12, 0, 60, 'Design review'), wk(8, 16, 30, 30, 'Budget check-in with finance'),
        wk(8, 17, 0, 45, 'Website launch go/no-go'), wk(8, 18, 30, 30, 'Call with Alex'),
        wk(9, 8, 30, 30, 'Coffee with Jordan'), wk(9, 10, 0, 120, 'Product roadmap kickoff'), wk(9, 15, 0, 30, 'Dentist'),
        wk(10, 9, 0, 30, 'Team standup'), wk(10, 13, 0, 60, 'Hiring panel'), wk(10, 13, 30, 30, 'Vendor demo'),
        wk(11, 10, 15, 45, 'Support escalation review'), wk(11, 16, 0, 60, 'Friday wrap'),
        wk(12, 9, 0, 120, 'Saturday morning surf'),
      ];
      const calendar = name === 'empty' ? { meetings: [] } : { week, range: { from: at(0, 0) - 32 * 864e5, to: at(0, 0) + 60 * 864e5 }, meetings: [
        { start: at(0, 0), end: at(24, 0), allDay: true, title: "Sam's Birthday", tag: 'HOM' },
        mt(9, 0, 30, 'Team standup'), mt(12, 0, 60, 'Design review'),
        mt(16, 30, 30, 'Budget check-in with finance'), mt(17, 0, 45, 'Website launch go/no-go'),
        mt(18, 30, 30, 'Call with Alex'),
      ], tomorrow: [mt(24 + 8, 30, 30, 'Coffee with Jordan'), mt(24 + 10, 0, 120, 'Product roadmap kickoff'), mt(24 + 15, 0, 30, 'Dentist')] };
      return { calendar, sections: FIXTURES[name].map(([sec, items]) => ({ name: sec, items: items.map(([t, d]) => item(line++, t, !!d)) })) };
    },
    async run() {
      fs.mkdirSync(outDir, { recursive: true });
      const photos = readPhotos().map((p) => p.file);
      const pick = (want, fallback) => photos.find((f) => f === want) || photos.find((f) => f.includes(want || '\0')) || photos[fallback % Math.max(1, photos.length)] || '';
      const bright = pick(arg('bright'), 0), dark = pick(arg('dark'), 1), third = pick(arg('third'), 2);
      const only = arg('only') ? arg('only').split(',') : null;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      let win = null;

      const open = async (photo) => {
        if (win) win.destroy();
        api.params.photo = photo;
        win = new BrowserWindow({
          width: 1280, height: 720, show: false, frame: false, useContentSize: true, enableLargerThanScreen: true,
          webPreferences: { offscreen: { deviceScaleFactor: 3 }, preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false },
        });
        win.setContentSize(1280, 720);
        setWin(win);
        win.webContents.setFrameRate(60);
        win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) log('renderer error:', e.message, String(e.sourceId || '').split('/').pop() + ':' + e.lineNumber); });
        const settled = waitSignal('settled');
        await win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
        await settled;
        await sleep(1500);
      };
      const capture = async (name) => {
        const img = await win.webContents.capturePage();
        const file = path.join(outDir, name + '.png');
        fs.writeFileSync(file, img.toPNG());
        log('wrote', file, img.getSize(), 'scale', img.getScaleFactors());
      };
      const change = async (fixture, captureAt, name) => {
        const settled = waitSignal('settled');
        send('tasks', api.fixture(fixture));
        if (captureAt) { await sleep(captureAt); await capture(name); }
        await settled;
        await sleep(1200);
      };
      const want = (n) => !only || only.includes(n);

      if (E2E) {
        // Real pipeline against a throwaway file: file watch -> board, click -> file.
        const os = require('node:os');
        const assert = require('node:assert');
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'flipboard-e2e-')), 'tasks.md');
        const EOL = String.fromCharCode(13, 10);
        fs.writeFileSync(file, ['## Today', '', '- [ ] first thing', '- [x] second thing', '', '## Projects', '', '- [ ] a project', ''].join(EOL));
        config.tasksFile = file;
        await startWatchers();
        await open(bright);
        const rowsText = () => win.webContents.executeJavaScript("[...document.querySelectorAll('.row.task')].map(r => [...r.querySelectorAll('.tile:not(.wide) .top .g')].map(g => g.textContent).join('').trim() + (r.classList.contains('done') ? ' [done]' : ''))");
        assert.deepStrictEqual(await rowsText(), ['FIRST THING', 'SECOND THING [done]', 'A PROJECT']);
        // 1. click the first row
        const r = await win.webContents.executeJavaScript("(() => { const b = document.querySelector('.row.task').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 3), y: Math.round(b.top + b.height / 2) }; })()");
        let settled = waitSignal('settled');
        for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
        await settled; await sleep(400);
        const after = fs.readFileSync(file, 'utf8');
        assert.strictEqual(after, ['## Today', '', '- [x] first thing', '- [x] second thing', '', '## Projects', '', '- [ ] a project', ''].join(EOL), 'click must flip exactly one checkbox and keep CRLF');
        assert.deepStrictEqual(await rowsText(), ['FIRST THING [done]', 'SECOND THING [done]', 'A PROJECT']);
        // 2. edit the file from outside (as an editor would)
        settled = waitSignal('settled');
        fs.writeFileSync(file, after.replace('- [ ] a project', '- [ ] a project' + EOL + '- [ ] added in editor'));
        await settled; await sleep(400);
        assert.deepStrictEqual(await rowsText(), ['FIRST THING [done]', 'SECOND THING [done]', 'A PROJECT', 'ADDED IN EDITOR']);
        fs.unlinkSync(file);
        log('e2e ok: click toggles the file byte-exactly, external edits appear on the board');
        // 3. thumbs up / down. Only against a throwaway data folder (FLIPBOARD_HOME), since
        // thumbs down moves the photo file.
        const paths = require('./paths');
        if (process.env.FLIPBOARD_HOME && readPhotos().length >= 2) {
          const cur = () => win.webContents.executeJavaScript("decodeURIComponent(document.querySelector('#photos .layer:last-child img').src.split('/').pop())");
          const rate = async (r) => { await win.webContents.executeJavaScript(`document.querySelector('#photo-rate [data-rate="${r}"]').click()`); await sleep(2500); };
          const ratings = () => JSON.parse(fs.readFileSync(paths.RATINGS, 'utf8'));
          const files = () => readPhotos().map((p) => p.file);
          const before = files();
          await rate(1);
          const likedFile = Object.keys(ratings().liked)[0];
          assert.ok(before.includes(likedFile), 'thumbs up records the photo on screen');
          assert.ok(await win.webContents.executeJavaScript("document.querySelector('#photo-rate [data-rate=\"1\"]').classList.contains('on')"), 'thumbs up shows as on');
          const shown = await cur();
          await rate(-1);
          assert.ok(!files().includes(likedFile), 'thumbs down takes the file out of photos/');
          assert.ok(fs.existsSync(path.join(paths.REJECTED, likedFile)), 'and moves it to rejected/');
          assert.ok(ratings().disliked[likedFile] && !ratings().liked[likedFile], 'ratings.json moves it from liked to disliked');
          assert.notStrictEqual(await cur(), shown, 'the board moves on to another photo');
          log('e2e ok: thumbs up is recorded; thumbs down moves the photo to rejected/ and shows the next one');
        } else log('e2e: photo rating check skipped (needs FLIPBOARD_HOME with 2+ photos)');
        win.destroy();
        return;
      }

      if (want('bright') || want('midflip')) {
        await open(bright);
        if (want('bright')) await capture('01-bright');
        if (want('midflip')) await change('alt', 620, '03-midflip');
      }
      if (want('dark')) { await open(dark); await change('checked'); await capture('02-dark-checked'); }
      if (want('full')) { await open(third); await change('full'); await capture('04-full-20-items'); }
      if (want('tomorrow')) {
        await open(bright);
        await win.webContents.executeJavaScript("document.querySelector('#rows .cap [data-act=tmrw]').click()");
        await new Promise((r) => { const settled = waitSignal('settled'); win.webContents.executeJavaScript("setTimeout(() => Flap.whenIdle(() => requestAnimationFrame(() => tv.signal('settled'))), 150)"); settled.then(r); });
        await sleep(1200);
        await capture('06-tomorrow');
      }
      if (want('week')) {
        await open(dark);
        await win.webContents.executeJavaScript("document.querySelector('#rows .cap [data-act=week]').click()");
        await new Promise((r) => { const settled = waitSignal('settled'); win.webContents.executeJavaScript("setTimeout(() => Flap.whenIdle(() => requestAnimationFrame(() => tv.signal('settled'))), 300)"); settled.then(r); });
        await sleep(1500);
        await capture('07-week');
        const settledNext = waitSignal('settled');
        await win.webContents.executeJavaScript("document.querySelector('#week-nav [data-act=\"1\"]').click(); setTimeout(() => Flap.whenIdle(() => requestAnimationFrame(() => tv.signal('settled'))), 300)");
        await settledNext; await sleep(1200);
        await capture('08-week-next');
        log('week title after NEXT:', await win.webContents.executeJavaScript("[...document.querySelectorAll('#week-title .top .g')].map(g => g.textContent).join('').trim()"));
      }
      if (want('photonav')) {
        await open(bright);
        const cap = () => win.webContents.executeJavaScript("[...document.querySelectorAll('#caption-tiles .top .g')].map(g => g.textContent).join('').trim() + ' | ' + document.querySelector('#caption-credit').textContent");
        const click = async (dir) => { await win.webContents.executeJavaScript(`document.querySelector('#photo-nav [data-dir="${dir}"]').click()`); await sleep(2500); };
        const first = await cap();
        const backOff = await win.webContents.executeJavaScript("document.querySelector('#photo-nav [data-dir=\"-1\"]').classList.contains('off')");
        await click(1); const second = await cap();
        await click(-1); const again = await cap();
        await click(1); const forward = await cap();
        log('photonav:', { first, second, again, forward, backOffAtStart: backOff });
        if (!backOff || first === second || again !== first || forward !== second) throw new Error('photo pager failed');
        await capture('09-photo-nav');
        log('photonav ok: next, back and forward again all land on the right photo');
      }
      if (want('empty')) { await open(bright); await change('empty'); await capture('05-empty'); }
      if (win) win.destroy();
    },
  };
  return api;
};
