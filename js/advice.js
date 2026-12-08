/* Wallet advice: plain rules over numbers Wallet already has. Pure (no DB, no DOM), runs offline.
   advise(x) → [{key, tone:'bad'|'warn'|'info'|'ok', title, text, urgent}] best first. Every line says the numbers it used.
   x = {
     today:'YYYY-MM-DD', period:'YYYY-MM' (salary period being spent), received:bool,
     cur: monthStats(period), prev:[monthStats of up to 3 earlier received periods],
     loans:[{id, name, c, rem, owe:bool, paid:[{a, d}]}], ratesUpdated:'YYYY-MM-DD'|'', um (USD→MVR), cats:{k:name}
   } */
const r0 = n => Math.round(n);
const usd = n => (n < 0 ? '−$' : '$') + Math.abs(r0(n)).toLocaleString('en-US');
const pct = n => r0(n * 100) + '%';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pd = s => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) || 1);
const daysIn = ym => new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
const avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;

export function advise(x) {
  const out = [], t = x.today, day = +t.slice(8, 10), cur = x.cur || {}, prev = (x.prev || []).filter(p => p && p.salUsd > 0);
  const add = a => out.push(a);
  const catName = k => (x.cats && x.cats[k]) || (k ? k.charAt(0).toUpperCase() + k.slice(1) : 'Other');

  /* 1. salary not logged */
  if (!x.received && day > 5) add({ key: 'salary', tone: 'warn', urgent: true, title: 'Salary not marked received', text: 'It is the ' + day + 'th. Mark it in Wallet so balances are right.' });

  if (x.received && cur.salUsd > 0) {
    /* 2. pace: Maldives spending per day vs what is left */
    const ym = t.slice(0, 7), left = cur.leftUsd, dim = daysIn(ym), gone = Math.max(1, day), rest = dim - day;
    const burn = (cur.mvEq || 0) / gone;
    if (burn > 0 && rest > 0) {
      const need = burn * rest;
      if (left < need) {
        const lastDay = Math.min(dim, day + Math.floor(Math.max(0, left) / burn));
        add({ key: 'pace', tone: left <= 0 ? 'bad' : 'warn', urgent: true, title: 'Money runs out around ' + lastDay + ' ' + MON[+ym.slice(5, 7) - 1], text: 'Spending ' + usd(burn) + '/day here; ' + usd(left) + ' left for ' + rest + ' days (needs ' + usd(need) + ').' });
      } else add({ key: 'pace', tone: 'ok', title: 'On track this month', text: usd(burn) + '/day leaves about ' + usd(left - need) + ' spare at month end.' });
    }

    /* 3. category up more than 25% vs the average of earlier months (and at least $10) */
    if (prev.length) {
      const spikes = [];
      Object.keys(cur.mvCat || {}).forEach(k => {
        const now = (cur.mvCat[k] || {}).eq || 0, before = avg(prev.map(p => ((p.mvCat || {})[k] || {}).eq || 0));
        if (before > 0 && now > before * 1.25 && now - before >= 10) spikes.push({ k, now, before });
      });
      spikes.sort((a, b) => (b.now - b.before) - (a.now - a.before));
      spikes.slice(0, 2).forEach(s => add({ key: 'cat:' + s.k, tone: 'warn', urgent: spikes[0] === s && s.now > s.before * 1.5, title: catName(s.k) + ' up ' + pct(s.now / s.before - 1), text: usd(s.now) + ' this month vs ' + usd(s.before) + ' average of the last ' + prev.length + '.' }));
    }

    /* 4. savings */
    const rate = cur.sal > 0 ? (cur.lkSaved || 0) / cur.sal : 0;
    const before = avg(prev.map(p => p.sal > 0 ? (p.lkSaved || 0) / p.sal : 0));
    if (!(cur.lkSaved > 0)) { if (day >= 20) add({ key: 'save', tone: 'warn', urgent: day >= 25, title: 'Nothing saved yet this salary', text: prev.length && before > 0 ? 'You usually save ' + pct(before) + ' of salary.' : 'Even a small amount builds the habit.' }); }
    else add({ key: 'save', tone: rate >= before ? 'ok' : 'info', title: 'Saved ' + pct(rate) + ' of salary', text: prev.length ? (rate >= before ? 'At or above' : 'Below') + ' your ' + pct(before) + ' average.' : 'Keep it steady each month.' });

    /* 5. sent home */
    if (cur.remUsd > 0) {
      const share = cur.remUsd / cur.salUsd, b = avg(prev.map(p => p.remUsd / p.salUsd));
      add({ key: 'home', tone: 'info', title: 'Sent home ' + pct(share) + ' of salary', text: usd(cur.remUsd) + (prev.length ? ' · average ' + pct(b) + '.' : '.') });
    }
  }

  /* 6. loans: payoff month at the pace of the last 90 days */
  const since = new Date(pd(t).getTime() - 90 * 864e5);
  (x.loans || []).filter(l => l.owe && l.rem > 0).forEach(l => {
    const paid = (l.paid || []).filter(p => p.d && pd(p.d) >= since).reduce((s, p) => s + (+p.a || 0), 0);
    if (paid <= 0) { add({ key: 'loan:' + l.id, tone: 'warn', urgent: false, title: l.name + ': no payment in 3 months', text: l.rem.toLocaleString('en-US') + ' ' + l.c + ' still owed.' }); return; }
    const perMonth = paid / 3, months = Math.ceil(l.rem / perMonth), d = pd(t); d.setMonth(d.getMonth() + months);
    add({ key: 'loan:' + l.id, tone: 'info', title: l.name + ' paid off by ' + MON[d.getMonth()] + ' ' + d.getFullYear(), text: 'At ' + r0(perMonth).toLocaleString('en-US') + ' ' + l.c + '/month; ' + l.rem.toLocaleString('en-US') + ' left.' });
  });

  /* 7. exchange rates */
  if (x.ratesUpdated) { const age = Math.round((pd(t) - pd(x.ratesUpdated)) / 864e5); if (age > 30) add({ key: 'rates', tone: 'info', title: 'Rates are ' + age + ' days old', text: 'Update them in Wallet settings so LKR amounts stay right.' }); }

  const rank = { bad: 0, warn: 1, info: 2, ok: 3 };
  return out.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || rank[a.tone] - rank[b.tone]);
}

/* ---------- accounts: where the money sits (light: you type the balance, no tagging) ---------- */
/* account {id, name, c:'MVR'|'USD'|'LKR', bal, on:'YYYY-MM-DD', hist:[{d, bal}] newest first, last 12} */
export function setBalance(acct, bal, d) {
  const hist = (acct.hist || []).slice();
  if (acct.on) hist.unshift({ d: acct.on, bal: +acct.bal || 0 });
  return Object.assign({}, acct, { bal: Math.round(+bal * 100) / 100, on: d, hist: hist.slice(0, 12) });
}
/* change since the check before; null when there is none */
export const changeOf = acct => acct.hist && acct.hist.length ? Math.round(((+acct.bal || 0) - (+acct.hist[0].bal || 0)) * 100) / 100 : null;
/* rates = LKR for 1 unit {MVR, USD, LKR:1}; returns {lkr, usd} */
export function accountsTotal(accts, rates) {
  let lkr = 0;
  (accts || []).forEach(a => { if (!a.del && !a.archived) lkr += (+a.bal || 0) * (+rates[a.c] || 0); });
  return { lkr: Math.round(lkr), usd: rates.USD ? Math.round(lkr / rates.USD) : 0 };
}
/* days since the most recent check of any open account; null when no accounts */
export function daysSinceCheck(accts, today) {
  const on = (accts || []).filter(a => !a.del && !a.archived).map(a => a.on || '').sort();
  if (!on.length) return null;
  const last = on[on.length - 1];
  return last ? Math.round((pd(today) - pd(last)) / 864e5) : 999;
}
