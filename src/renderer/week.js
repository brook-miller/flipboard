'use strict';
/* global Flap */
// Week view: Monday-Sunday columns, one row per half hour, in the same split-flap tiles.
// Opened from the WEEK link in the Meetings caption; closes itself after 2 minutes idle.
(function () {
  const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const SLOT = 30 * 60000;
  const LABEL = 5;                       // " 9 AM" / "09:00"
  const MIN_D = 10;                      // narrowest day column, in tiles
  const AUTO_CLOSE = 120000;
  // Geometry in tile heights; must match style.css (.tile width 0.68, gap 0.07, row gap 0.13).
  const PER = 0.75, PAD = 0.6, BAR = 0.26, COLGAP = 0.35, ROW = 1.13, TOPROW = 1.55;

  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const mondayOf = (d) => addDays(dayStart(d), -((d.getDay() + 6) % 7));
  const two = (n) => String(n).padStart(2, '0');

  function wrapLines(text, width, max) {
    const words = Flap.sanitize(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (let w of words) {
      while (w.length > width) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, width - 1) + '-'); w = w.slice(width - 1); }
      if (!w) continue;
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= width) cur += ' ' + w;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length > max) {
      let last = lines.slice(max - 1).join(' ');
      if (last.length > width) last = last.slice(0, width - 1).replace(/\s+$/, '') + '…';
      lines.length = max - 1;
      lines.push(last);
    }
    return lines;
  }

  window.createWeek = function ({ config, nowMs, onToggle }) {
    const $ = (id) => document.getElementById(id);
    const el = $('week'), grid = $('week-grid'), title = new Flap.Strip($('week-title'), 0);
    let open = false, offset = 0, timer = null, cal = null, layout = '', D = MIN_D;
    let rowsEls = [];    // [{ label: Strip, labelEl, cells: [{ el, strip }] }]

    function hourLabel(h) {
      if (config.clock24h) return `${two(h)}:00`;
      return `${String(h % 12 || 12).padStart(2, ' ')} ${h < 12 ? 'AM' : 'PM'}`;
    }

    function arm() { clearTimeout(timer); if (open) timer = setTimeout(close, AUTO_CLOSE); }
    function show() { offset = 0; open = true; document.body.classList.add('week-open'); onToggle(true); arm(); render(); }
    function close() { if (!open) return; open = false; clearTimeout(timer); document.body.classList.remove('week-open'); onToggle(false); }
    function page(n) {
      const next = n === 0 ? 0 : offset + n;
      if (!canGo(next)) return;
      offset = next; arm(); render();
    }
    function canGo(off) {
      if (!cal || !cal.range) return off === 0;
      const start = addDays(mondayOf(new Date(nowMs())), off * 7).getTime();
      return start >= cal.range.from && addDays(new Date(start), 7).getTime() <= cal.range.to;
    }

    el.addEventListener('click', (ev) => {
      arm();
      const a = ev.target.closest('[data-act]');
      if (!a) return;
      if (a.dataset.act === 'close') close();
      else page(+a.dataset.act);
    });
    window.addEventListener('keydown', (ev) => {
      if (!open) return;
      if (ev.key === 'Escape') close();
      else if (ev.key === 'ArrowLeft') page(-1);
      else if (ev.key === 'ArrowRight') page(1);
    });

    /** Fill one day's slots: [{ text, state: past|live|next, bar: start|cont }] */
    function daySlots(day, startH, n, meetings, now) {
      const slots = new Array(n).fill(null);
      const base = new Date(day.getFullYear(), day.getMonth(), day.getDate(), startH).getTime();
      for (const m of meetings) {
        let s = Math.floor((m.start - base) / SLOT), e = Math.ceil((m.end - base) / SLOT);
        if (e <= s) e = s + 1;
        s = Math.max(0, s); e = Math.min(n, e);
        if (s >= n || e <= 0) continue;
        if (slots[s] && slots[s].bar !== 'start') slots[s] = null;   // a run-on line gives way
        if (slots[s] && slots[s].bar === 'start') {       // two meetings start in one slot
          slots[s].more = true;
          continue;
        }
        const st = new Date(m.start);
        const off = st.getMinutes() % 30 && m.start >= base ? `:${two(st.getMinutes())} ` : '';
        let lines = wrapLines(off + m.title, D, e - s);
        // A cut-off title may run on into the next slot if it is free; that slot gets no bar,
        // so the bar still shows the real length. A meeting starting there takes it back.
        const taken = meetings.some((o) => o !== m && Math.floor((o.start - base) / SLOT) === e);
        const runOn = e < n && !slots[e] && !taken && wrapLines(off + m.title, D, e - s + 1);
        if (runOn && runOn.length > e - s) lines = runOn;
        const state = m.end <= now ? 'past' : m.start <= now ? 'live' : 'next';
        for (let i = s; i < e; i++) {
          if (i > s && slots[i]) break;                     // a later meeting already starts here
          slots[i] = { text: lines[i - s] || '', state, bar: i === s ? 'start' : 'cont' };
        }
        if (lines.length > e - s) slots[e] = { text: lines[e - s], state, bar: 'spill' };
      }
      return slots;
    }

    function build(nRows) {
      grid.innerHTML = '';
      rowsEls = [];
      for (let r = 0; r < nRows; r++) {
        const row = document.createElement('div');
        row.className = 'wrow';
        const labelEl = document.createElement('div');
        labelEl.className = 'wlabel';
        row.appendChild(labelEl);
        const label = new Flap.Strip(labelEl, LABEL);
        const cells = [];
        for (let d = 0; d < 7; d++) {
          const c = document.createElement('div');
          c.className = 'wcell';
          row.appendChild(c);
          cells.push({ el: c, strip: new Flap.Strip(c, D) });
        }
        grid.appendChild(row);
        rowsEls.push({ el: row, label, labelEl, cells });
      }
    }

    function render() {
      if (!open) return;
      const now = nowMs();
      const monday = addDays(mondayOf(new Date(now)), offset * 7);
      const days = [...Array(7)].map((_, i) => addDays(monday, i));
      const weekEnd = addDays(monday, 7).getTime();
      const list = ((cal && cal.week) || []).filter((m) => m.end > monday.getTime() && m.start < weekEnd);
      const timed = list.filter((m) => !m.allDay), allDay = list.filter((m) => m.allDay);

      // Hours shown: 8 AM-6 PM, stretched to fit this week's meetings.
      let startH = 8, endH = 18;
      for (const m of timed) {
        const s = new Date(m.start), e = new Date(m.end);
        startH = Math.min(startH, s.getHours());
        endH = Math.max(endH, e.getHours() + (e.getMinutes() ? 1 : 0) || 24);   // ends at midnight -> 24
      }
      startH = Math.max(0, startH); endH = Math.min(24, Math.max(endH, startH + 1));
      const n = (endH - startH) * 2;
      const hasAll = allDay.length > 0;
      const nRows = 1 + (hasAll ? 1 : 0) + n;

      // Tile size: as big as the 80% box allows with day columns at least MIN_D tiles wide.
      const W = innerWidth * 0.8, H = innerHeight * 0.8;
      const widthFor = (d) => 2 * PAD + (LABEL * PER - 0.07) + 7 * (COLGAP + BAR + d * PER - 0.07);
      const tH = H / (2 * PAD + TOPROW + nRows * ROW);
      const t = Math.min(tH, W / widthFor(MIN_D));
      D = Math.max(MIN_D, Math.min(24, Math.floor(((W / t - 2 * PAD - (LABEL * PER - 0.07)) / 7 - COLGAP - BAR + 0.07) / PER)));
      el.style.setProperty('--t', t.toFixed(3) + 'px');

      const sig = `${nRows}|${D}|${hasAll}`;
      if (sig !== layout) { layout = sig; build(nRows); }

      // Title strip + pager.
      const last = days[6];
      const text = monday.getMonth() === last.getMonth()
        ? `${two(monday.getDate())} - ${two(last.getDate())} ${MONTHS[monday.getMonth()]}`
        : `${two(monday.getDate())} ${MONTHS[monday.getMonth()]} - ${two(last.getDate())} ${MONTHS[last.getMonth()]}`;
      const titleText = (offset === 0 ? 'THIS WEEK  ' : 'WEEK  ') + text;
      title.resize(Math.max(title.tiles.length, titleText.length, 24));
      title.set(titleText, 0);
      el.querySelector('[data-act="-1"]').classList.toggle('off', !canGo(offset - 1));
      el.querySelector('[data-act="1"]').classList.toggle('off', !canGo(offset + 1));
      el.querySelector('[data-act="0"]').classList.toggle('off', offset === 0);

      // Day header row.
      const today = dayStart(new Date(now)).getTime();
      let r = 0;
      const head = rowsEls[r++];
      head.el.classList.add('whead');
      head.label.set('', 0);
      days.forEach((d, i) => {
        head.cells[i].strip.set(`${DAYS[d.getDay()]} ${two(d.getDate())}`, i);
        head.cells[i].el.className = 'wcell' + (d.getTime() === today ? ' today' : d.getTime() < today ? ' gone' : '');
      });

      if (hasAll) {
        const row = rowsEls[r++];
        row.label.set('  ALL', r);
        days.forEach((d, i) => {
          const a = d.getTime(), b = addDays(d, 1).getTime();
          const here = allDay.filter((m) => m.end > a && m.start < b);
          const txt = here.length ? wrapLines(here[0].title, D, 1)[0] || '' : '';
          const more = here.length > 1;
          row.cells[i].strip.set(more ? txt.slice(0, D - 1).padEnd(D - 1) + '+' : txt, r + i * 2);
          row.cells[i].el.className = 'wcell' + (here.length ? ' on allday' + (b <= now ? ' past' : '') : '');
        });
      }

      const slotsByDay = days.map((d) => {
        const a = d.getTime(), b = addDays(d, 1).getTime();
        return daySlots(d, startH, n, timed.filter((m) => m.end > a && m.start < b).sort((x, y) => x.start - y.start), now);
      });
      const nowSlot = offset === 0 ? Math.floor((now - new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate(), startH).getTime()) / SLOT) : -1;
      for (let k = 0; k < n; k++, r++) {
        const row = rowsEls[r];
        row.label.set(k % 2 ? '' : hourLabel(startH + k / 2), r);
        row.labelEl.classList.toggle('now', k === nowSlot || (k % 2 === 0 && k + 1 === nowSlot));
        row.el.classList.toggle('half', k % 2 === 1);
        days.forEach((d, i) => {
          const s = slotsByDay[i][k];
          let txt = s ? s.text : '';
          if (s && s.more) txt = txt.slice(0, D - 1).padEnd(D - 1) + '+';
          row.cells[i].strip.set(txt, r + i * 2);
          row.cells[i].el.className = 'wcell' + (s ? ` on ${s.state} ${s.bar}` : '');
        });
      }
    }

    return {
      open: show, close, render,
      isOpen: () => open,
      setCalendar(c) { cal = c; if (open) render(); },
    };
  };
})();
