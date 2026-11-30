/* Global search. Each module registers a source; all words must match the record's _q text.
   Later phases add: register({table:'vault', label:'Vault', ...}) etc. */
import { all } from './db.js';
import { dayLabel } from './util.js';

const SOURCES = [];
export const registerSource = s => SOURCES.push(s);

registerSource({
  table: 'tasks', label: 'Tasks', icon: 'tasks',
  title: r => r.title,
  sub: r => [r.status === 'done' ? 'Done' : r.list === 'call' ? 'Call' : r.list === 'wait' ? 'Waiting on' : 'Task', r.due ? dayLabel(r.due) : '', (r.tags || []).map(t => '#' + t).join(' ')].filter(Boolean).join(' · '),
  href: r => '#/task/' + r.id
});
registerSource({
  table: 'checkins', label: 'Check-ins', icon: 'bolt',
  filter: r => !!r.note,
  title: r => r.note,
  sub: r => dayLabel(r.id) + (r.energy ? ' · energy ' + r.energy + '/5' : ''),
  href: () => '#/home'
});

export async function search(q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const groups = [];
  for (const s of SOURCES) {
    if (s.locked && s.locked()) { groups.push({ label: s.label, icon: s.icon, items: [{ title: s.lockedTitle, sub: s.lockedSub, href: s.lockedHref, id: '' }] }); continue; }
    if (s.query) { const items = s.query(words); if (items.length) groups.push({ label: s.label, icon: s.icon, items: items.slice(0, 30) }); continue; }
    const rows = (await all(s.table)).filter(r => (!s.filter || s.filter(r)) && words.every(w => (r._q || '').indexOf(w) >= 0));
    rows.sort((a, b) => (b.up || 0) - (a.up || 0));
    if (rows.length) groups.push({ label: s.label, icon: s.icon, items: rows.slice(0, 30).map(r => ({ title: s.title(r), sub: s.sub(r), href: s.href(r), id: r.id })) });
  }
  return groups;
}
