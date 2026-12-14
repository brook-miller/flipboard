'use strict';
// Split-flap tile engine. A tile is two static halves; while it is changing, two extra
// "flap" elements fall through the drum one character at a time. Idle tiles have no
// running animations and no timers.
(function () {
  const DRUM = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;'\"!?&@#$%+-=/()*…";
  const INDEX = new Map([...DRUM].map((c, i) => [c, i]));
  const MAP = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '_': '-', '[': '(', ']': ')', '{': '(', '}': ')', '|': '/', '\\': '/', '~': '-', '<': '(', '>': ')' };

  const state = { active: 0, idleCbs: [], stepMs: 80, maxSteps: 9, sound: null };

  /** Normalise arbitrary text to what the drum can show. */
  function sanitize(s) {
    let out = '';
    for (const ch of String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()) {
      const c = MAP[ch] || ch;
      out += INDEX.has(c) ? c : ' ';
    }
    return out;
  }

  function half(cls) {
    const el = document.createElement('div');
    el.className = cls;
    const g = document.createElement('span');
    g.className = 'g';
    el.appendChild(g);
    return el;
  }
  function setFace(el, v) {
    if (el.dataset.v === v) return;
    el.dataset.v = v;
    el.firstChild.textContent = v;
  }

  class Tile {
    /** opts.words: tile shows whole words and flips directly between them (status flap). */
    constructor(opts = {}) {
      this.words = !!opts.words;
      this.el = document.createElement('div');
      this.el.className = 'tile' + (this.words ? ' wide' : '');
      this.top = half('half top');
      this.bot = half('half bot');
      this.el.append(this.top, this.bot);
      this.cur = this.words ? '' : ' ';
      this.target = this.cur;
      this.busy = false;
      this.timer = null;
      setFace(this.top, this.cur);
      setFace(this.bot, this.cur);
    }

    set(value, delay = 0) {
      if (!this.words && !INDEX.has(value)) value = ' ';
      this.target = value;
      if (this.busy || value === this.cur) return;
      this.busy = true;
      state.active++;
      this.timer = setTimeout(() => { this.timer = null; this.step(); }, delay);
    }

    /** Show a value immediately, no animation. */
    snap(value) {
      if (this.busy) return this.set(value);
      this.cur = this.target = value;
      setFace(this.top, value);
      setFace(this.bot, value);
    }

    next() {
      if (this.words) return this.target;
      const L = DRUM.length;
      const ci = INDEX.get(this.cur), ti = INDEX.get(this.target);
      const dist = (ti - ci + L) % L;
      const left = Math.min(dist, state.maxSteps);
      return DRUM[(ti - left + 1 + L) % L];
    }

    step() {
      if (this.dead) return;
      if (this.cur === this.target) return this.finish();
      const from = this.cur, to = this.next();
      if (!this.ft) {
        this.ft = half('flap top'); this.fb = half('flap bot');
        for (const f of [this.ft, this.fb]) { const s = document.createElement('div'); s.className = 'shade'; f.appendChild(s); }
        this.el.append(this.ft, this.fb);
      }
      // new top is revealed behind the falling flap; old bottom stays until the new one lands
      setFace(this.top, to);
      setFace(this.bot, from);
      setFace(this.ft, from);
      setFace(this.fb, to);
      const d = state.stepMs * (this.words ? 2.2 : 1), h = d / 2;
      this.ft.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }], { duration: h, easing: 'ease-in', fill: 'forwards' });
      this.ft.lastChild.animate([{ opacity: 0 }, { opacity: 0.55 }], { duration: h, easing: 'ease-in', fill: 'forwards' });
      this.fb.lastChild.animate([{ opacity: 0.5 }, { opacity: 0 }], { duration: h, delay: h, easing: 'ease-out', fill: 'both' });
      const a = this.fb.animate([{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], { duration: h, delay: h, easing: 'ease-out', fill: 'both' });
      if (state.sound) state.sound();
      a.onfinish = () => {
        if (this.dead) return;
        this.cur = to;
        setFace(this.bot, to);
        if (this.cur === this.target) this.finish(); else this.step();
      };
    }

    finish() {
      if (this.ft) { this.ft.remove(); this.fb.remove(); this.ft = this.fb = null; }
      setFace(this.top, this.cur);
      setFace(this.bot, this.cur);
      this.busy = false;
      if (--state.active === 0) { const cbs = state.idleCbs; state.idleCbs = []; cbs.forEach((cb) => cb()); }
    }

    /** Stop and detach (row removed while flipping). */
    destroy() {
      this.dead = true;
      if (this.timer) clearTimeout(this.timer);
      if (this.busy) { this.target = this.cur; this.busy = false; if (--state.active === 0) { const cbs = state.idleCbs; state.idleCbs = []; cbs.forEach((cb) => cb()); } }
      this.el.remove();
    }
  }

  /** A strip of character tiles. */
  class Strip {
    constructor(container, length) {
      this.tiles = [];
      this.container = container;
      this.resize(length);
    }
    resize(length) {
      while (this.tiles.length < length) { const t = new Tile(); this.tiles.push(t); this.container.appendChild(t.el); }
      while (this.tiles.length > length) this.tiles.pop().destroy();
    }
    /** rowIndex staggers rows so a board refresh ripples top-to-bottom, left-to-right. */
    set(text, rowIndex = 0, instant = false) {
      const s = sanitize(text).padEnd(this.tiles.length, ' ');
      this.tiles.forEach((t, i) => {
        if (instant) t.snap(s[i]);
        else t.set(s[i], rowIndex * 55 + i * 16 + Math.random() * 70);
      });
    }
  }

  window.Flap = {
    Tile, Strip, sanitize, state,
    whenIdle(cb) { if (state.active === 0) cb(); else state.idleCbs.push(cb); },
  };
})();
