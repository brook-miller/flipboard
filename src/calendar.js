'use strict';
// Today's and tomorrow's meetings, plus a wider window (4 weeks back, 9 ahead) for the week view, from published ICS calendar links (Outlook "Publish a calendar", Google
// "Secret address in iCal format"). Links live in calendars.json in the data folder (~/.flipboard), never in the repo:
//   { "refreshMinutes": 5,
//     "calendars": [ { "name": "WRK", "url": "https://outlook.office365.com/owa/calendar/.../calendar.ics" } ] }
// "name" is a short tag shown on each row (3 letters fits the status tile best).
const fs = require('node:fs');
const ical = require('node-ical');

const DAY = 24 * 3600 * 1000;

function loadSources(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    return { refreshMinutes: j.refreshMinutes || 5, calendars: (j.calendars || []).filter((c) => c && c.url) };
  } catch (e) {
    return { refreshMinutes: 5, calendars: [], error: e.code === 'ENOENT' ? null : 'calendars.json: ' + e.message };
  }
}

const text = (v) => (v == null ? '' : typeof v === 'string' ? v : v.val || String(v));

/** Instances of every VEVENT that overlap [from, to). */
function eventsBetween(data, from, to, tag) {
  const out = [];
  for (const ev of Object.values(data)) {
    if (!ev || ev.type !== 'VEVENT' || !ev.start) continue;
    if (String(text(ev.status)).toUpperCase() === 'CANCELLED') continue;
    let instances;
    try {
      instances = ical.expandRecurringEvent(ev, { from: new Date(from - DAY), to: new Date(to), expandOngoing: true });
    } catch { continue; }
    for (const inst of instances) {
      const start = new Date(inst.start).getTime();
      const dur = ev.end && ev.start ? new Date(ev.end) - new Date(ev.start) : 0;
      const end = inst.end ? new Date(inst.end).getTime() : start + (dur || (inst.isFullDay ? DAY : 0));
      if (end <= from || start >= to) continue;
      const title = text(inst.summary || ev.summary).trim();
      if (!title || /^canceled:|^cancelled:/i.test(title)) continue;
      out.push({ start, end, allDay: !!inst.isFullDay, title, tag, uid: ev.uid || '' });
    }
  }
  return out;
}

/** One meeting per title+start: the same invite can arrive from several calendars. */
function dedupe(list) {
  const seen = new Map();
  for (const m of list.sort((a, b) => a.start - b.start)) {
    const k = m.title.toLowerCase() + '|' + m.start;
    if (!seen.has(k)) seen.set(k, m);
  }
  return [...seen.values()];
}

function createCalendar({ file, log, onChange }) {
  let meetings = [], tomorrow = [], week = [], range = null, error = null, lastOk = 0, timer = null, sig = '';

  async function refresh() {
    const src = loadSources(file);
    if (!src.calendars.length) {
      const next = src.error ? { meetings: [], error: 'CALENDAR CONFIG ERROR' } : null;
      const s = JSON.stringify(next);
      if (s !== sig) { sig = s; meetings = []; tomorrow = []; week = []; range = null; error = next && next.error; onChange(); }
      if (src.error) log(src.error);
      return schedule(5);
    }
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const to = from + DAY;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    const wFrom = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 28).getTime();
    const wTo = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 63).getTime();
    const all = [];
    let failed = 0;
    await Promise.all(src.calendars.map(async (c, i) => {
      const tag = (c.name || `CAL${i + 1}`).toUpperCase();
      try {
        const res = await fetch(c.url, { headers: { 'user-agent': 'flipboard/1.0' }, signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const body = await res.text();
        if (!/BEGIN:VCALENDAR/.test(body)) throw new Error('not an ICS feed');
        all.push(...eventsBetween(ical.sync.parseICS(body), wFrom, wTo, tag));
      } catch (e) { failed++; log(`calendar ${tag} fetch failed:`, e.message); }   // never log the URL
    }));
    if (failed === src.calendars.length) {
      error = lastOk ? null : 'CALENDAR OFFLINE';            // keep showing the last good list
    } else {
      week = dedupe(all);
      const within = (a, b) => week.filter((m) => m.end > a && m.start < b);
      meetings = within(from, to);
      tomorrow = within(to, to + DAY);
      range = { from: wFrom, to: wTo };
      error = null;
      lastOk = Date.now();
    }
    const s = JSON.stringify({ week, error, from });   // "from" makes midnight a change
    if (s !== sig) { sig = s; log(`calendar: ${meetings.length} event(s) today, ${tomorrow.length} tomorrow, ${week.length} in range`); onChange(); }
    schedule(src.refreshMinutes);
  }
  function schedule(min) { clearTimeout(timer); timer = setTimeout(() => refresh().catch((e) => log('calendar refresh', e.message)), Math.max(1, min) * 60000); }

  return {
    start: () => refresh().catch((e) => log('calendar refresh', e.message)),
    refresh: () => refresh().catch((e) => log('calendar refresh', e.message)),
    enabled: () => loadSources(file).calendars.length > 0 || !!error,
    section: () => ({ meetings, tomorrow, week, range, error }),
  };
}

module.exports = { createCalendar, eventsBetween };
