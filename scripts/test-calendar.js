'use strict';
// node scripts/test-calendar.js : parses an Outlook-style ICS and checks today's expansion.
const ical = require('node-ical');
const { eventsBetween } = require('../src/calendar');
const assert = require('node:assert');
const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:Microsoft Exchange Server 2010
BEGIN:VTIMEZONE
TZID:Pacific Standard Time
BEGIN:STANDARD
DTSTART:16010101T020000
TZOFFSETFROM:-0700
TZOFFSETTO:-0800
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:-0800
TZOFFSETTO:-0700
RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:weekly-1
SUMMARY:Weekly sync
DTSTART;TZID=Pacific Standard Time:20261104T100000
DTEND;TZID=Pacific Standard Time:20261104T103000
RRULE:FREQ=WEEKLY;BYDAY=WE
END:VEVENT
BEGIN:VEVENT
UID:weekly-1
RECURRENCE-ID;TZID=Pacific Standard Time:20261209T100000
SUMMARY:Weekly sync (moved)
DTSTART;TZID=Pacific Standard Time:20261209T140000
DTEND;TZID=Pacific Standard Time:20261209T143000
END:VEVENT
BEGIN:VEVENT
UID:one-off
SUMMARY:Client call
DTSTART;TZID=Pacific Standard Time:20261209T090000
DTEND;TZID=Pacific Standard Time:20261209T094500
END:VEVENT
BEGIN:VEVENT
UID:cancel
SUMMARY:Canceled: Old thing
STATUS:CANCELLED
DTSTART;TZID=Pacific Standard Time:20261209T110000
DTEND;TZID=Pacific Standard Time:20261209T113000
END:VEVENT
BEGIN:VEVENT
UID:allday
SUMMARY:Holiday
DTSTART;VALUE=DATE:20261209
DTEND;VALUE=DATE:20261210
END:VEVENT
BEGIN:VEVENT
UID:other-day
SUMMARY:Tomorrow thing
DTSTART;TZID=Pacific Standard Time:20261210T090000
DTEND;TZID=Pacific Standard Time:20261210T100000
END:VEVENT
END:VCALENDAR`;
const from = new Date(2026, 11, 9).getTime(), to = from + 864e5;
const got = eventsBetween(ical.sync.parseICS(ics), from, to, 'PIA').sort((a, b) => a.start - b.start);
const fmt = (m) => `${m.allDay ? 'ALLDAY' : new Date(m.start).toTimeString().slice(0, 5)} ${m.title}`;
console.log(got.map(fmt));
assert.deepStrictEqual(got.map(fmt), ['00:00 Holiday'.replace('00:00', 'ALLDAY'), '09:00 Client call', '14:00 Weekly sync (moved)']);
console.log('calendar test ok');
