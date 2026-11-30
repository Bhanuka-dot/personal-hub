/* Calendar files (.ics). iOS web apps cannot fire their own notifications,
   so real alerts come from Apple Calendar: export an event with an alarm and add it there. */
const pad = n => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '00Z'; };
const txt = s => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const FREQ = { d: 'DAILY', w: 'WEEKLY', m: 'MONTHLY', y: 'YEARLY' };

function event(o) {
  const L = ['BEGIN:VEVENT', 'UID:' + o.uid + '@personal-hub', 'DTSTAMP:' + stamp(), 'SUMMARY:' + txt(o.title)];
  const d = o.date.replace(/-/g, '');
  if (o.time) {
    const t = o.time.replace(':', '') + '00';
    L.push('DTSTART:' + d + 'T' + t);
    const [h, m] = o.time.split(':').map(Number), end = h * 60 + m + (o.mins || 15);
    L.push('DTEND:' + d + 'T' + pad(Math.floor(end / 60) % 24) + pad(end % 60) + '00');
  } else {
    L.push('DTSTART;VALUE=DATE:' + d);
  }
  if (o.rrule) L.push('RRULE:' + o.rrule);
  L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + txt(o.title), 'TRIGGER:' + (o.time ? '-PT0M' : 'PT9H'), 'END:VALARM', 'END:VEVENT');
  return L.join('\r\n');
}
const wrap = evs => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Personal Hub//EN', 'CALSCALE:GREGORIAN'].concat(evs).concat(['END:VCALENDAR']).join('\r\n');

export function taskIcs(t) {
  return wrap([event({ uid: t.id, title: t.title, date: t.due, time: t.time, rrule: t.recur ? 'FREQ=' + FREQ[t.recur.f] + ';INTERVAL=' + (t.recur.n || 1) : '' })]);
}
/* windows: [{day:0..6, from:'19:00', to:'21:00'}] */
export function callHomeIcs(label, windows, startDate) {
  return wrap(windows.map((w, i) => {
    const [fh, fm] = w.from.split(':').map(Number), [th, tm] = w.to.split(':').map(Number);
    const d = new Date(+startDate.slice(0, 4), +startDate.slice(5, 7) - 1, +startDate.slice(8, 10));
    d.setDate(d.getDate() + ((w.day - d.getDay() + 7) % 7));
    const date = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    return event({ uid: 'callhome-' + i, title: label, date, time: w.from, mins: Math.max(15, (th * 60 + tm) - (fh * 60 + fm)), rrule: 'FREQ=WEEKLY;BYDAY=' + BYDAY[w.day] });
  }));
}
