'use strict';
/* global Flap, tv */
(async function () {
  const { config, tasks: firstTasks, photos: firstPhotos, liked: firstLiked, shot } = await tv.init();
  const B = config.board;
  const COLS = Math.max(12, Math.min(60, B.columns | 0));
  const STATUS = 3;                       // the status flap is exactly three tiles wide
  const N = COLS + STATUS;
  const TW = 0.68, GAP = 0.07, RGAP = 0.13, PAD = 0.6, CAP = 0.78 + 0.42;   // must match style.css
  const INDENT = 2;                       // continuation lines of a wrapped item are indented
  const $ = (id) => document.getElementById(id);
  if (shot) document.body.classList.add('shot');
  const root = document.documentElement;
  const panel = $('panel'), rowsEl = $('rows');

  Flap.state.stepMs = B.flipMs || 80;
  if (B.side === 'right') { panel.classList.add('right'); $('caption').classList.add('left'); }
  if (B.vertical === 'bottom' || B.vertical === 'top') panel.classList.add(B.vertical);
  root.style.setProperty('--fade', (shot ? 0 : config.crossfadeSeconds) + 's');

  // ------------------------------------------------------------ optional clack
  if (config.sound && !shot) {
    let ctx = null, last = 0, noise = null;
    Flap.state.sound = () => {
      const now = performance.now();
      if (now - last < 28) return;
      last = now;
      try {
        if (!ctx) {
          ctx = new AudioContext();
          noise = ctx.createBuffer(1, ctx.sampleRate * 0.03, ctx.sampleRate);
          const d = noise.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
        }
        const src = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        src.buffer = noise; src.playbackRate.value = 0.8 + Math.random() * 0.5;
        f.type = 'bandpass'; f.frequency.value = 1800 + Math.random() * 900; f.Q.value = 0.8;
        g.gain.value = 0.05;
        src.connect(f).connect(g).connect(ctx.destination);
        src.start();
      } catch { /* audio is best-effort */ }
    };
  }

  // ------------------------------------------------------------ clock header
  const header = new Flap.Strip($('header'), N);
  const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  function headerText(now) {
    const date = `${DAYS[now.getDay()]} ${String(now.getDate()).padStart(2, '0')} ${MONTHS[now.getMonth()]}`;
    let h = now.getHours();
    const m = String(now.getMinutes()).padStart(2, '0');
    let time;
    if (config.clock24h) time = `${String(h).padStart(2, '0')}:${m}`;
    else { const ap = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12; time = `${h}:${m} ${ap}`; }
    return date + ' '.repeat(Math.max(1, N - date.length - time.length)) + time;
  }
  function tickClock() {
    const now = shot ? new Date(shot.now) : new Date();
    header.set(headerText(now), 0);
    if (model && model.calendar && rows.length) render(model);   // NOW / NXT move with the clock
    if (week.isOpen()) week.render();
    if (!shot) setTimeout(tickClock, 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 40);
  }

  // ------------------------------------------------------------ board layout
  function wrap(text, maxLines) {
    const words = Flap.sanitize(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    const width = () => (lines.length ? COLS - INDENT : COLS);
    for (let w of words) {
      while (w.length > width()) {                    // a single word longer than the row
        const room = width() - (cur ? cur.length + 1 : 0);
        if (room >= 4) { cur = (cur ? cur + ' ' : '') + w.slice(0, room); w = w.slice(room); }
        lines.push(cur); cur = '';
      }
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= width()) cur += ' ' + w;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) {
      const max = maxLines > 1 ? COLS - INDENT : COLS;
      let last = lines.slice(maxLines - 1).join(' ');
      if (last.length > max) last = last.slice(0, max - 1).replace(/\s+$/, '') + '…';
      lines.length = maxLines - 1;
      lines.push(last);
    }
    return (lines.length ? lines : ['']).map((l, i) => (i ? ' '.repeat(INDENT) + l : l));
  }

  // ------------------------------------------------------------ meetings (from calendars.local.json)
  const nowMs = () => (shot ? new Date(shot.now).getTime() : Date.now());
  function hhmm(ms) {
    const d = new Date(ms);
    let h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0');
    if (config.clock24h) return `${String(h).padStart(2, '0')}:${m}`;
    h = h % 12 || 12;
    return `${String(h).padStart(2, ' ')}:${m}`;
  }
  // A faint "TMRW" link in the Meetings caption swaps the section to tomorrow's meetings;
  // it swaps back by itself so the board never sits on tomorrow.
  let showTomorrow = false, tomorrowTimer = null;
  const week = window.createWeek({ config, nowMs, onToggle: () => {} });
  function setTomorrow(on) {
    showTomorrow = on;
    clearTimeout(tomorrowTimer);
    if (on) tomorrowTimer = setTimeout(() => setTomorrow(false), 120000);
    render(model);
  }
  function tomorrowSection(cal) {
    const list = (cal.tomorrow || []).slice().sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
    const items = list.map((m) => ({ meeting: true, text: m.allDay ? 'ALL DAY ' + m.title : hhmm(m.start) + ' ' + m.title, done: false, status: '' }));
    const d = new Date(nowMs() + 86400000);
    return {
      name: 'Tomorrow · ' + DAYS[d.getDay()], items, hidden: 0, total: items.length, doneCount: 0,
      countText: `${items.filter((i) => !i.text.startsWith('ALL DAY')).length} MTGS`, empty: 'NO MEETINGS',
      peek: [['WEEK ›', 'week'], ['‹ TODAY', 'tmrw']],
    };
  }
  function meetingSection(cal) {
    if (showTomorrow) return tomorrowSection(cal);
    const now = nowMs();
    const list = (cal.meetings || []).slice().sort((a, b) => (b.allDay - a.allDay) || (a.start - b.start));
    const timed = list.filter((m) => !m.allDay);
    const past = timed.filter((m) => m.end <= now);
    const keepPast = new Set(past.slice(-1));                 // only the meeting that just ended stays, dimmed
    const next = timed.find((m) => m.start > now);
    const items = [];
    for (const m of list) {
      if (!m.allDay && m.end <= now && !keepPast.has(m)) continue;
      const live = !m.allDay && m.start <= now && now < m.end;
      items.push({
        meeting: true, text: m.allDay ? 'ALL DAY ' + m.title : hhmm(m.start) + ' ' + m.title,
        done: !m.allDay && m.end <= now, status: live ? 'NOW' : m === next ? 'NXT' : '',
      });
    }
    const left = timed.filter((m) => m.end > now).length;
    return {
      name: 'Meetings', items, hidden: 0, total: items.length, doneCount: 0,
      countText: cal.error && !list.length ? '' : `${left} LEFT`,
      empty: cal.error && !list.length ? cal.error : 'NO MEETINGS',
      peek: [['WEEK ›', 'week'], ['TMRW ›', 'tmrw']],
    };
  }

  function buildEntries(model, maxLines, rowBudget) {
    const sections = model.sections.map((s) => ({ name: s.name, items: s.items.slice(), hidden: 0, total: s.items.length, doneCount: s.items.filter((i) => i.done).length }));
    if (model.calendar) sections.unshift(meetingSection(model.calendar));
    const count = () => sections.reduce((n, s) => n + Math.max(1, s.items.reduce((k, i) => k + wrap(i.text, maxLines).length, 0) + (s.hidden ? 1 : 0)), 0);
    if (rowBudget) {
      while (count() > rowBudget) {
        const big = sections.reduce((a, b) => (b.items.length > a.items.length ? b : a));
        if (big.items.length <= 1) break;
        big.items.pop(); big.hidden++;
      }
    }
    const entries = [];
    for (const s of sections) {
      entries.push({ type: 'cap', name: s.name, peek: s.peek || [], count: s.countText != null ? s.countText : s.total ? `${s.doneCount} / ${s.total}` : '' });
      if (!s.total) entries.push({ type: 'row', text: s.empty || 'ALL CLEAR', item: null, done: false, note: true });
      for (const item of s.items) {
        wrap(item.text, item.meeting ? 1 : maxLines).forEach((line, k) => entries.push({ type: 'row', text: line, item, done: item.done, first: k === 0, status: item.status }));
      }
      if (s.hidden) entries.push({ type: 'row', text: `+ ${s.hidden} MORE`, item: null, done: false, note: true });
    }
    if (!sections.length) {
      entries.push({ type: 'cap', name: model.error ? 'NO SIGNAL' : 'TASKS', count: '' });
      entries.push({ type: 'row', text: model.error || 'NO TASKS YET', item: null, done: false });
      if (!model.error) entries.push({ type: 'row', text: 'ADD - ( ) ITEMS TO ' + String(model.file || 'tasks.md').split(/[\\/]/).pop(), item: null, done: false });
    }
    return entries;
  }

  /** Pick the largest tile size (and wrapping mode) that fits everything on screen. */
  function plan(model) {
    const W = window.innerWidth, H = window.innerHeight;
    const rowW = N * TW + (N - 1) * GAP + 2 * PAD;
    const tWide = (W * (B.widthPct || 48) / 100) / rowW;
    const availH = H * 0.93;
    const fit = (entries) => {
      const caps = entries.filter((e) => e.type === 'cap').length, rows = entries.length - caps;
      return Math.min(tWide, availH / (2 * PAD + 1 + caps * CAP + rows * (1 + RGAP)));
    };
    let entries = buildEntries(model, 2);
    let t = fit(entries);
    if (t < tWide * 0.80) { entries = buildEntries(model, 1); t = fit(entries); }
    if (t < tWide * 0.62) {
      t = tWide * 0.62;
      const caps = entries.filter((e) => e.type === 'cap').length;
      const budget = Math.floor((availH / t - 2 * PAD - 1 - caps * CAP) / (1 + RGAP));
      entries = buildEntries(model, 1, Math.max(caps, budget));
    }
    return { entries, t };
  }

  class Row {
    constructor() {
      this.el = document.createElement('div');
      this.el.className = 'row task';
      this.strip = new Flap.Strip(this.el, COLS);
      this.status = new Flap.Tile({ words: true });
      this.el.appendChild(this.status.el);
      this.entry = null;
      this.el.addEventListener('click', () => {
        const it = this.entry && this.entry.item;
        if (it && !it.meeting) tv.toggle(it.line, it.raw);
      });
    }
    update(entry, index) {
      this.entry = entry;
      this.strip.set(entry.text, index);
      this.el.classList.toggle('done', !!entry.done);
      this.el.style.cursor = entry.item && !entry.item.meeting ? '' : 'default';
      this.el.classList.toggle('meeting', !!(entry.item && entry.item.meeting));
      this.status.set(entry.first && entry.status ? entry.status : entry.done && entry.first && !(entry.item && entry.item.meeting) ? 'DONE' : '', index * 55 + COLS * 16 + 60);
    }
    destroy() { this.strip.resize(0); this.status.destroy(); this.el.remove(); }
  }

  let rows = [], caps = [], signature = '';
  function render(model) {
    const { entries, t } = plan(model);
    root.style.setProperty('--t', t.toFixed(3) + 'px');
    const sig = entries.map((e) => e.type[0]).join('');
    if (sig !== signature) {
      signature = sig;
      const need = entries.filter((e) => e.type === 'row').length;
      while (rows.length > need) rows.pop().destroy();
      while (rows.length < need) rows.push(new Row());
      caps.forEach((c) => c.remove());
      caps = [];
      let r = 0;
      for (const e of entries) {
        if (e.type === 'cap') {
          const c = document.createElement('div');
          c.className = 'cap';
          c.innerHTML = '<span class="name"></span><span class="rule"></span><span class="peeks"></span><span class="count"></span>';
          c.querySelector('.peeks').addEventListener('click', (ev) => {
            const act = ev.target.dataset && ev.target.dataset.act;
            if (!act) return;
            ev.stopPropagation();
            if (act === 'tmrw') setTomorrow(!showTomorrow);
            else if (act === 'week') week.open();
          });
          caps.push(c); rowsEl.appendChild(c);
        } else rowsEl.appendChild(rows[r++].el);
      }
    }
    let r = 0, c = 0;
    entries.forEach((e, i) => {
      if (e.type === 'cap') {
        caps[c].firstChild.textContent = e.name;
        caps[c].lastChild.textContent = e.count;
        const peek = e.peek || [];
        const pk = caps[c].querySelector(".peeks"), key = peek.map((p) => p.join('|')).join('/');
        if (pk.dataset.k !== key) {
          pk.dataset.k = key;
          pk.replaceChildren(...peek.map(([label, act]) => { const sp = document.createElement('span'); sp.className = 'peek'; sp.textContent = label; sp.dataset.act = act; return sp; }));
        }
        c++;
      } else rows[r++].update(e, i);
    });
    requestAnimationFrame(alignGlass);
  }

  // ------------------------------------------------------------ photos
  const photosEl = $('photos'), glassEl = $('panel-bg-inner');
  const captionStrip = new Flap.Strip($('caption-tiles'), 0);
  let photos = firstPhotos, queue = [], current = null, kbTimer = null, rotateTimer = null;
  // Photos shown so far, so the ‹ › arrows can step back and forward through them.
  let history = [], histIdx = -1, navBusy = false;

  function alignGlass() {
    // the blurred copy inside the panel must sit exactly over the full-screen photo
    const r = $('panel-bg').getBoundingClientRect();
    glassEl.style.transform = `translate(${-r.left}px, ${-r.top}px)`;
  }

  function nextPhoto() {
    if (!photos.length) return null;
    const known = new Set(photos.map((p) => p.file));
    queue = queue.filter((f) => known.has(f));
    if (!queue.length) {
      let seen = [];
      try { seen = JSON.parse(localStorage.getItem('seen') || '[]'); } catch { /* fresh start */ }
      let pool = photos.map((p) => p.file).filter((f) => !seen.includes(f));
      if (!pool.length) { pool = photos.map((p) => p.file); seen = []; localStorage.setItem('seen', '[]'); }
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      if (current && pool.length > 1 && pool[0] === current.photo.file) pool.push(pool.shift());
      queue = pool;
    }
    const file = queue.shift();
    return photos.find((p) => p.file === file);
  }
  function markSeen(file) {
    try {
      const seen = JSON.parse(localStorage.getItem('seen') || '[]');
      if (!seen.includes(file)) seen.push(file);
      localStorage.setItem('seen', JSON.stringify(seen));
    } catch { /* not critical */ }
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('cannot load ' + url));
      img.src = url;
    });
  }
  /** Small pre-blurred copy for the glass panel: cheap to composite, unlike backdrop-filter. */
  function blurred(img) {
    const w = 320, h = Math.max(1, Math.round(w * img.naturalHeight / img.naturalWidth));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.filter = 'blur(5px) saturate(1.25)';
    ctx.drawImage(img, -12, -12, w + 24, h + 24);
    return new Promise((resolve) => c.toBlob((b) => resolve(URL.createObjectURL(b)), 'image/jpeg', 0.85));
  }

  function kenBurns(layer) {
    if (!config.kenBurns) return;
    const k = layer.kb;
    const p = shot ? 0.5 : Math.min(1, (performance.now() - layer.start) / layer.span);
    const e = p;   // linear: the motion is slow enough that easing would only stall it
    const tr = `translate(${(k.x0 + (k.x1 - k.x0) * e).toFixed(3)}%, ${(k.y0 + (k.y1 - k.y0) * e).toFixed(3)}%) scale(${(k.s0 + (k.s1 - k.s0) * e).toFixed(5)})`;
    layer.main.firstChild.style.transform = tr;
    layer.glass.firstChild.style.transform = tr;
  }

  function showNoPhotos() {
    const msg = 'NO PHOTOS YET';
    captionStrip.resize(msg.length);
    captionStrip.set(msg, 2);
    $('caption-credit').textContent = 'Add images to ~/.flipboard/photos, or run: npm run photos';
    $('caption').classList.add('ready');
  }
  async function showPhoto(photo, fromHistory = false) {
    if (!photo) { if (!photos.length) showNoPhotos(); return; }
    let img;
    try { img = await loadImage(photo.url); await img.decode().catch(() => {}); }
    catch { return; }                                   // unreadable file: keep the current photo
    const blurUrl = await blurred(img);
    const blurImg = await loadImage(blurUrl);
    const mk = (el) => { const d = document.createElement('div'); d.className = 'layer'; d.appendChild(el); return d; };
    const zoomIn = Math.random() < 0.5, dx = (Math.random() - 0.5) * 2.4, dy = (Math.random() - 0.5) * 1.6;
    const layer = {
      photo, main: mk(img), glass: mk(blurImg), blurUrl, start: performance.now(),
      span: Math.max(60000, config.photoIntervalMinutes * 60000 + config.crossfadeSeconds * 1000),
      kb: zoomIn ? { s0: 1.03, s1: 1.10, x0: -dx / 2, x1: dx / 2, y0: -dy / 2, y1: dy / 2 }
                 : { s0: 1.10, s1: 1.03, x0: dx / 2, x1: -dx / 2, y0: dy / 2, y1: -dy / 2 },
    };
    kenBurns(layer);
    photosEl.appendChild(layer.main);
    glassEl.appendChild(layer.glass);
    layer.main.getBoundingClientRect();                 // commit opacity:0 before fading in
    layer.main.classList.add('on'); layer.glass.classList.add('on');
    const old = current;
    current = layer;
    markSeen(photo.file);
    if (!fromHistory) {
      history = history.slice(0, histIdx + 1).concat(photo).slice(-50);
      histIdx = history.length - 1;
    }
    $('photo-nav').firstElementChild.classList.toggle('off', histIdx <= 0);
    showRating();
    if (old) setTimeout(() => { old.main.remove(); old.glass.remove(); URL.revokeObjectURL(old.blurUrl); }, (shot ? 0 : config.crossfadeSeconds * 1000) + 500);
    clearInterval(kbTimer);
    // One tiny step twice a second is visually continuous at this speed and lets the GPU idle in between.
    if (config.kenBurns && !shot) kbTimer = setInterval(() => kenBurns(current), 500);

    const cap = Flap.sanitize(photo.caption || '').trim().slice(0, 40);
    captionStrip.resize(cap.length);
    captionStrip.set(cap, 2);
    const credit = [photo.author && `Photo: ${photo.author}`, photo.license, photo.author && 'Wikimedia Commons'].filter(Boolean).join('  ·  ');
    $('caption-credit').textContent = config.showCredit ? credit : '';
    $('caption').classList.add('ready');
  }

  function schedule() {
    clearTimeout(rotateTimer);
    if (shot) return;
    rotateTimer = setTimeout(advance, Math.max(0.25, config.photoIntervalMinutes) * 60000);
  }
  async function advance() {
    if (histIdx < history.length - 1) await showPhoto(history[++histIdx], true);   // after going back
    else await showPhoto(nextPhoto());
    schedule();
  }
  async function back() {
    if (histIdx <= 0) return;
    await showPhoto(history[--histIdx], true);
    schedule();
  }
  // Thumbs up marks a photo to find more like it; thumbs down removes it from the rotation
  // (main moves the file to ~/.flipboard/rejected) and moves on to the next photo.
  const liked = new Set(firstLiked || []);
  function showRating() {
    $('photo-rate').firstElementChild.classList.toggle('on', !!current && liked.has(current.photo.file));
  }
  $('photo-rate').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-rate]');
    if (!btn || !current || navBusy) return;
    const file = current.photo.file;
    navBusy = true;
    try {
      if (btn.dataset.rate === '1') {
        const on = !liked.has(file);
        if (await tv.rate(file, on ? 1 : 0)) { if (on) liked.add(file); else liked.delete(file); }
        showRating();
      } else if (await tv.rate(file, -1)) {
        liked.delete(file);
        photos = photos.filter((p) => p.file !== file);
        queue = queue.filter((f) => f !== file);
        const before = history.slice(0, histIdx + 1).filter((p) => p.file !== file).length;
        history = history.filter((p) => p.file !== file);
        histIdx = before - 1;
        if (histIdx < history.length - 1) history = history.slice(0, histIdx + 1);   // drop forward history
        await showPhoto(nextPhoto());
        schedule();
      }
    } finally { navBusy = false; }
  });
  $('photo-nav').addEventListener('click', async (ev) => {
    const dir = ev.target.dataset && ev.target.dataset.dir;
    if (!dir || navBusy) return;
    navBusy = true;
    try { await (dir === '1' ? advance() : back()); } finally { navBusy = false; }
  });

  // ------------------------------------------------------------ wiring
  let model = firstTasks;
  week.setCalendar(model.calendar);
  tv.on('tasks', (m) => { model = m; render(model); week.setCalendar(m.calendar); });
  tv.on('photos', (list) => {
    // Photos added while running join the current shuffle at random spots, instead of
    // waiting until every older photo has had its turn.
    const known = new Set(photos.map((p) => p.file));
    photos = list;
    for (const p of list) if (!known.has(p.file)) queue.splice(Math.floor(Math.random() * (queue.length + 1)), 0, p.file);
    if (!current) advance();
  });
  tv.on('next-photo', advance);
  window.addEventListener('resize', () => { render(model); week.render(); });

  let idleTimer = null;
  window.addEventListener('mousemove', () => {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => document.body.classList.add('idle'), 4000);
  });
  document.body.classList.add('idle');

  await Promise.all(["600 20px 'Flap'", "700 20px 'Flap'", "500 20px 'Flap'", "600 20px 'FlapGlyph'"].map((f) => document.fonts.load(f).catch(() => {})));
  await document.fonts.ready;
  if (shot) await showPhoto(photos.find((p) => p.file === shot.photo) || photos[0]);
  else { showPhoto(nextPhoto()).then(schedule); }
  panel.classList.add('ready');
  tickClock();
  render(model);

  if (shot) {
    tv.on('shot-cmd', () => {});
    const settle = () => setTimeout(() => Flap.whenIdle(() => requestAnimationFrame(() => requestAnimationFrame(() => tv.signal('settled')))), 150);
    tv.on('tasks', settle);
    settle();
  } else {
    setInterval(() => tv.heartbeat(), 20000);
    tv.heartbeat();
  }
})();
