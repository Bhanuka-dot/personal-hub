import { esc, icon, $ } from '../js/util.js';
import { search } from '../js/search.js';
import { editSheet } from './taskui.js';

let lastQ = '';
export async function renderSearch(root) {
  root.innerHTML = '<header class="top"><div class="top-t left"><b class="title">Search</b></div></header>' +
    '<div class="searchbox">' + icon('search', 20) + '<input class="field" type="search" id="q" placeholder="Search everything" autocomplete="off" aria-label="Search everything" value="' + esc(lastQ) + '"></div><div id="res"></div>';
  const q = $('#q', root), res = $('#res', root);
  let tm = null;
  const run = async () => {
    lastQ = q.value;
    const g = await search(q.value);
    res.innerHTML = !q.value.trim() ? '<p class="empty">Search tasks, notes and check-ins. More modules join as they are built.</p>'
      : !g.length ? '<p class="empty">No matches for “' + esc(q.value) + '”.</p>'
      : g.map(x => '<section class="card"><h2>' + icon(x.icon, 18) + esc(x.label) + '<span class="count">' + x.items.length + '</span></h2>' +
        x.items.map(i => '<a class="pick" href="' + esc(i.href) + '"><b>' + esc(i.title) + '</b><small>' + esc(i.sub) + '</small></a>').join('') + '</section>').join('');
  };
  q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(run, 120); });
  res.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#/task/"]'); if (!a) return;
    e.preventDefault(); editSheet(a.getAttribute('href').slice(7));
  });
  run();
  setTimeout(() => q.focus(), 50);
}
