/* Quick Capture parser. Plain words in, task fields out. Removes recognised tokens from the title.
   Understands:
   - lists:  @call  @wait  (or a title starting "call ..." / "waiting on ..." / "follow up ...")
   - date:   today tonight tmrw tomorrow  mon..sun  next week  in 3 days  3d  12 dec  dec 12  12/12 (day/month)
   - time:   7pm  7:30pm  19:00  at 7
   - repeat: daily  weekly  monthly  yearly  every day|week|month|year|mon..sun
   - !  or !1 !2 !3   today priority
   - #tag */
import { today, addDays, ymd } from './util.js';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const dayIdx = w => DAYS.indexOf(w.slice(0, 3));
const monIdx = w => MONS.indexOf(w.slice(0, 3));
const pad = n => String(n).padStart(2, '0');

function nextWeekday(i, includeToday) {
  const d = new Date(); let n = (i - d.getDay() + 7) % 7;
  if (n === 0 && !includeToday) n = 7;
  return addDays(today(), n);
}
function dayMonth(day, mon) {
  const y = new Date().getFullYear();
  const d = new Date(y, mon, day);
  if (d.getMonth() !== mon) return '';
  let s = ymd(d);
  if (s < today()) s = ymd(new Date(y + 1, mon, day));
  return s;
}
function hm(h, m, ap) {
  h = +h; m = +(m || 0);
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (!ap && h >= 1 && h <= 6) h += 12;          // "at 7" without am/pm: 1–6 means afternoon
  if (h > 23 || m > 59) return '';
  return pad(h) + ':' + pad(m);
}

export function parseCapture(input) {
  let s = ' ' + String(input || '').replace(/\s+/g, ' ').trim() + ' ';
  const out = { title: '', list: 'task', due: '', time: '', tags: [], pri: false, recur: null };
  const take = (re, fn) => { s = s.replace(re, function () { const r = fn.apply(null, arguments); return r === false ? arguments[0] : ' '; }); };

  take(/ @call\b/i, () => { out.list = 'call'; });
  take(/ @wait(ing)?\b/i, () => { out.list = 'wait'; });
  take(/ #([\w-]+)/g, (m, t) => { out.tags.push(t.toLowerCase()); });
  take(/ !([1-3])?(?= )/, () => { out.pri = true; });

  take(/ (every|each) (day|week|month|year|mon\w*|tue\w*|wed\w*|thu\w*|fri\w*|sat\w*|sun\w*)\b/i, (m, e, w) => {
    w = w.toLowerCase();
    if (w === 'day') out.recur = { f: 'd', n: 1 };
    else if (w === 'week') out.recur = { f: 'w', n: 1 };
    else if (w === 'month') out.recur = { f: 'm', n: 1 };
    else if (w === 'year') out.recur = { f: 'y', n: 1 };
    else if (dayIdx(w) >= 0) { out.recur = { f: 'w', n: 1 }; out.due = nextWeekday(dayIdx(w), true); }
    else return false;
  });
  take(/ (daily|weekly|monthly|yearly)\b/i, (m, w) => { out.recur = { f: w[0].toLowerCase(), n: 1 }; });

  // time first so "7pm" is not read as a date
  take(/ (?:at )?(\d{1,2}):(\d{2}) ?(am|pm)?\b/i, (m, h, mi, ap) => { const t = hm(h, mi, ap && ap.toLowerCase()); if (!t) return false; out.time = t; });
  if (!out.time) take(/ (?:at )?(\d{1,2}) ?(am|pm)\b/i, (m, h, ap) => { const t = hm(h, 0, ap.toLowerCase()); if (!t) return false; out.time = t; });
  if (!out.time) take(/ at (\d{1,2})\b(?![\/.])/i, (m, h) => { const t = hm(h, 0, ''); if (!t) return false; out.time = t; });

  if (!out.due) {
    take(/ (today|tod)\b/i, () => { out.due = today(); });
    if (!out.due) take(/ tonight\b/i, () => { out.due = today(); if (!out.time) out.time = '20:00'; });
    if (!out.due) take(/ (tmrw|tmr|tomorrow|tom)\b/i, () => { out.due = addDays(today(), 1); });
    if (!out.due) take(/ next week\b/i, () => { out.due = nextWeekday(1, false); });
    if (!out.due) take(/ in (\d{1,3}) ?(days?|d|weeks?|w)\b/i, (m, n, u) => { out.due = addDays(today(), +n * (u[0].toLowerCase() === 'w' ? 7 : 1)); });
    if (!out.due) take(/ (\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i, (m, d, mo) => { const v = dayMonth(+d, monIdx(mo.toLowerCase())); if (!v) return false; out.due = v; });
    if (!out.due) take(/ (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})\b/i, (m, mo, d) => { const v = dayMonth(+d, monIdx(mo.toLowerCase())); if (!v) return false; out.due = v; });
    if (!out.due) take(/ (\d{1,2})[\/.](\d{1,2})\b/, (m, d, mo) => { const v = dayMonth(+d, +mo - 1); if (!v) return false; out.due = v; });
    if (!out.due) take(/ (?:on |next )?(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(day|nesday|sday|urday)?\b/i, (m, w) => { out.due = nextWeekday(dayIdx(w.toLowerCase()), false); });
  }

  let title = s.replace(/\s+/g, ' ').trim();
  if (out.list === 'task') {
    if (/^call\b/i.test(title)) out.list = 'call';
    else if (/^(waiting (on|for)|wait on|follow[ -]?up)\b/i.test(title)) out.list = 'wait';
  }
  if (out.time && !out.due) out.due = out.time > ('' + new Date().getHours()).padStart(2, '0') + ':' + ('' + new Date().getMinutes()).padStart(2, '0') ? today() : addDays(today(), 1);
  if (out.recur && !out.due) out.due = today();
  out.title = title ? title.charAt(0).toUpperCase() + title.slice(1) : '';
  return out;
}
