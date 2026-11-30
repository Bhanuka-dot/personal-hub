/* Call Home: weekly time windows. Shows on Home only while a window is open and you haven't called today. */
import { getSetting, setSetting } from './db.js';
import { today, nowHM, WD, timeLabel } from './util.js';

export const DEFAULT_CALLHOME = { on: false, label: 'Call home', windows: [{ day: 5, from: '19:00', to: '21:00' }] };
export const getCallHome = () => getSetting('callHome', DEFAULT_CALLHOME);
export const saveCallHome = cfg => setSetting('callHome', cfg);
export const lastCalled = () => getSetting('callHomeLast', '');
export const markCalled = () => setSetting('callHomeLast', today());

export function openWindow(cfg, d) {
  if (!cfg || !cfg.on) return null;
  d = d || new Date(); const hm = nowHM();
  return cfg.windows.find(w => w.day === d.getDay() && hm >= w.from && hm < w.to) || null;
}
export function nextWindowLabel(cfg) {
  if (!cfg || !cfg.on || !cfg.windows.length) return '';
  const d = new Date(), hm = nowHM();
  for (let i = 0; i < 8; i++) {
    const day = (d.getDay() + i) % 7;
    const w = cfg.windows.filter(x => x.day === day && (i > 0 || x.to > hm)).sort((a, b) => a.from < b.from ? -1 : 1)[0];
    if (w) return (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : WD[day]) + ' ' + timeLabel(w.from) + '–' + timeLabel(w.to);
  }
  return '';
}
