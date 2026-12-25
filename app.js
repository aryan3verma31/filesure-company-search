/* ------------------------------------------------------------------
   FileSure · company search
   Vanilla JS, no build step, no dependencies. The whole index is
   rebuilt in the browser from the CSV that ships with the repo.

   Read order: data -> text normalisation -> scoring -> rendering.
   ------------------------------------------------------------------ */
'use strict';

const DATA_URL = 'data/companies.csv';
const MAX_QUERY = 80;
const MATCH_FLOOR = 0.6;   // below this a company is not a match at all
const SUGGEST_FLOOR = 0.3; // below this we offer no "did you mean"
const MAX_RENDER = 60;     // never paint the whole register in one go

let RECORDS = [];
let NAME_COUNTS = new Map();
let state = { q: '', state: '', status: '', activeIndex: -1, openNumber: null };

const $ = (sel) => document.querySelector(sel);

/* ============================ data ============================ */

/** Minimal RFC 4180 CSV parser: handles quotes, escaped quotes, CRLF. */
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch === '\r') { /* ignore */ }
    else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function toRecords(rows) {
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const raw = {};
    header.forEach((h, i) => { raw[h] = (r[i] ?? '').trim(); });
    const full = normalise(raw.name);
    const core = stripLegal(full);
    const oldFull = normalise(raw.old_name);
    return {
      raw,
      number: raw.company_number,
      digits: raw.company_number.replace(/\D/g, ''),
      name: raw.name,
      oldName: raw.old_name,
      state: raw.state,
      status: raw.status,
      incorporated: raw.incorporated,
      capital: Number(raw.paid_up_capital_inr) || 0,
      nFull: full,
      nCore: core,
      oFull: oldFull,
      oCore: stripLegal(oldFull),
      nameKey: core
    };
  });
}

/* ====================== text normalisation ====================== */

/** Lowercase, & -> and, punctuation -> space, collapse whitespace. */
function normalise(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Drop the legal-form words so "Chandika Textiles Pvt Ltd" and
 * "Chandika Textiles Private Limited" land on the same key.
 */
function stripLegal(s) {
  return s
    .replace(/\b(private|pvt|limited|ltd|llp|opc|company|co)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Levenshtein distance with a cheap bail-out once the row is too long. */
function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

function similarity(a, b) {
  const max = Math.max(a.length, b.length);
  if (!max) return 0;
  return 1 - levenshtein(a, b) / max;
}

/* ========================== scoring ========================== */

/**
 * Words that carry no identity: the legal ending and the honorifics people
 * type in front of a company name. They are dropped from the query and from
 * the record before anything is compared, otherwise "Chandika Textiles
 * Private Limited" would score every company that ends in "Private Limited".
 */
const GENERIC = new Set([
  'private', 'pvt', 'limited', 'ltd', 'llp', 'opc', 'company', 'co',
  'and', 'ms', 'm/s', 'shri', 'sri', 'the', 'late'
]);

function contentTokens(str) {
  return normalise(str).split(' ')
    .filter((t) => t.length > 1 && !GENERIC.has(t));
}

/**
 * How well does the query match one target string? The target is a
 * normalised name; the query arrives both whole and as content words.
 * Exact beats prefix beats substring beats "every word starts here"
 * beats fuzzy, so a true match always outranks a near one.
 */
function quality(qNorm, qTokens, target) {
  if (!qNorm || !target) return { score: 0, sim: 0 };
  const qContent = qTokens.join(' ');
  if (target === qNorm) return { score: 1, sim: 1 };
  if (qContent && target === qContent) return { score: 0.99, sim: 1 };
  if (qContent && target.startsWith(qContent)) return { score: 0.93, sim: 1 };
  if (qContent && target.includes(qContent)) return { score: 0.85, sim: 1 };

  const tw = target.split(' ').filter(Boolean);
  if (!qTokens.length || !tw.length) return { score: 0, sim: 0 };

  // Every query word starts a word in the record: "chand text".
  if (qTokens.every((t) => tw.some((w) => w.startsWith(t)))) {
    return { score: 0.8, sim: 0.95 };
  }

  // Fuzzy: score each query word against its closest word in the record.
  // The weakest word has to be close too, or "chandika textiles" would
  // ride into "Lotusfield Textiles" on the strength of "textiles" alone.
  let sum = 0;
  let weakest = 1;
  for (const t of qTokens) {
    let best = 0;
    for (const w of tw) {
      const s = similarity(t, w);
      if (s > best) best = s;
    }
    sum += best;
    if (best < weakest) weakest = best;
  }
  const avg = sum / qTokens.length;
  const ok = weakest >= 0.65 && avg >= 0.75;
  // Prefer the record that needs the fewest extra words to absorb the query:
  // "Chandika Textiles" should beat "Chandika Textiles India".
  const extra = Math.max(0, tw.length - qTokens.length);
  const penalty = 1 - Math.min(0.12, 0.04 * extra);
  return { score: ok ? (0.4 + avg * 0.4) * penalty : 0, sim: avg };
}

/** Best score for one record across its name, its former name and its number. */
function scoreRecord(rec, qNorm, qTokens, qDigits) {
  if (!qNorm) return { score: 1, sim: 1, via: 'none' };

  if (qDigits.length >= 4 && rec.digits.includes(qDigits)) {
    return { score: 1.4, sim: 1, via: 'number' };
  }
  if (!qTokens.length) return { score: 0, sim: 0, via: 'none' };

  let best = { score: 0, sim: 0, via: 'none' };
  let closest = 0;
  const candidates = [
    [rec.nFull, 'name'],
    [rec.nCore, 'name'],
    [rec.oFull, 'old'],
    [rec.oCore, 'old']
  ];
  for (const [target, via] of candidates) {
    if (!target) continue;
    const { score, sim } = quality(qNorm, qTokens, target);
    // A former name is still a real answer, but rank it just under the current name.
    const adjusted = via === 'old' ? score * 0.96 : score;
    if (adjusted > best.score) best = { score: adjusted, sim, via };
    if (sim > closest) closest = sim;
  }
  // Nothing cleared the bar, but keep how close it got: that powers "did you mean".
  if (!best.score) best.sim = closest;
  return best;
}

/* ========================== searching ========================== */

function runSearch() {
  const q = normalise(state.q);
  const qTokens = contentTokens(state.q);
  const qDigits = String(state.q).replace(/\D/g, '');
  const legalOnly = !!q && !qTokens.length && qDigits.length < 4;

  const scored = RECORDS.map((rec) => ({ rec, ...scoreRecord(rec, q, qTokens, qDigits) }));

  const matched = q && !legalOnly
    ? scored.filter((s) => s.score >= MATCH_FLOOR)
    : [];

  const filtered = matched.filter(
    (s) => (!state.state || s.rec.state === state.state) &&
           (!state.status || s.rec.status === state.status)
  );

  filtered.sort((a, b) =>
    b.score - a.score ||
    a.rec.name.localeCompare(b.rec.name) ||
    a.rec.state.localeCompare(b.rec.state) ||
    a.rec.incorporated.localeCompare(b.rec.incorporated)
  );

  const near = q && !legalOnly
    ? scored
        .filter((s) => s.score < MATCH_FLOOR && s.sim >= SUGGEST_FLOOR)
        .sort((a, b) => b.sim - a.sim)
        .slice(0, 3)
    : [];

  return { results: filtered, matchedCount: matched.length, near, hasQuery: !!q, legalOnly };
}

/* ========================= rendering ========================= */

function money(n) {
  if (!n) return '—';
  if (n >= 1e7) return `₹${(n / 1e7).toLocaleString('en-IN', { maximumFractionDigits: 2 })} crore`;
  if (n >= 1e5) return `₹${(n / 1e5).toLocaleString('en-IN', { maximumFractionDigits: 2 })} lakh`;
  return `₹${n.toLocaleString('en-IN')}`;
}

function dateText(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(d)} ${months[Number(m) - 1]} ${y}`;
}

function statusClass(status) {
  switch (status) {
    case 'Active': return 'active';
    case 'Strike Off': return 'off';
    case 'Amalgamated': return 'amalgamated';
    case 'Under Liquidation': return 'liquidation';
    default: return 'active';
  }
}

/** Wrap the parts of the name the query actually hit in <mark>. */
function highlighted(text, q) {
  const frag = document.createDocumentFragment();
  const tokens = contentTokens(q);
  if (!tokens.length) { frag.append(text); return frag; }

  text.split(/(\s+)/).forEach((word) => {
    const plain = normalise(word);
    if (!plain) { frag.append(word); return; }
    const hit = tokens.some((t) => plain.startsWith(t) || similarity(t, plain) >= 0.75);
    if (!hit) { frag.append(word); return; }
    const mark = document.createElement('mark');
    mark.textContent = word;
    frag.append(mark);
  });
  return frag;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function cardFor({ rec, via }, index, q) {
  const li = el('li', 'card');
  li.dataset.number = rec.number;

  const btn = el('button', 'card-main');
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', `detail-${rec.number}`);

  const title = el('div', 'card-title');
  const name = el('div', 'card-name');
  name.append(highlighted(rec.name, q));
  title.append(name);

  if (rec.oldName) {
    const former = el('div', 'former');
    former.append(el('span', '', via === 'old' ? 'Formerly' : 'Former name:'));
    const em = el('em', '', rec.oldName);
    former.append(em);
    title.append(former);
  }

  const pill = el('span', `pill ${statusClass(rec.status)}`, rec.status);

  const meta = el('div', 'card-meta');
  const num = el('span', 'num', rec.number);
  meta.append(num);
  meta.append(el('span', 'meta', `${rec.state} · incorporated ${dateText(rec.incorporated)}`));
  meta.append(el('span', 'meta', `${money(rec.capital)} paid-up`));

  const twins = NAME_COUNTS.get(rec.nameKey) || 1;
  if (twins > 1) meta.append(el('span', 'twin', `${twins} companies share this name`));

  btn.append(title, pill, meta);

  const detail = el('div', 'card-detail');
  detail.id = `detail-${rec.number}`;
  detail.hidden = true;
  detail.append(detailBody(rec));

  btn.addEventListener('click', () => toggleDetail(li, btn, detail, rec));
  li.append(btn, detail);
  li.dataset.index = String(index);
  return li;
}

function detailBody(rec) {
  const frag = document.createDocumentFragment();
  const dl = el('dl', 'dl');
  const rows = [
    ['Registered name', rec.name, false],
    ['Company number', rec.number, true],
    ['Former name', rec.oldName || '—', false],
    ['State', rec.state, false],
    ['Status', rec.status, false],
    ['Incorporated', dateText(rec.incorporated), false],
    ['Paid-up capital', money(rec.capital), false]
  ];
  rows.forEach(([k, v, mono]) => {
    dl.append(el('dt', '', k));
    const dd = el('dd', mono ? 'num-cell' : '', v);
    dl.append(dd);
  });

  const actions = el('div', 'detail-actions');
  const copyBtn = el('button', 'btn', 'Copy company number');
  copyBtn.type = 'button';
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(rec.number);
      copyBtn.textContent = 'Copied';
      setTimeout(() => { copyBtn.textContent = 'Copy company number'; }, 1600);
    } catch {
      copyBtn.textContent = 'Press Ctrl+C to copy';
    }
  });
  const link = el('a', 'btn', 'Search this number');
  link.href = `?q=${encodeURIComponent(rec.number)}`;
  actions.append(copyBtn, link);
  frag.append(dl, actions);
  return frag;
}

function toggleDetail(li, btn, detail, rec) {
  const open = detail.hidden;
  detail.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  li.classList.toggle('is-active', open);
  state.openNumber = open ? rec.number : null;
}

/* ========================== empty states ========================== */

const EXAMPLES = [
  { label: 'Chandika Textiles', q: 'chandika textiles' },
  { label: 'Harbourly Electricals (old name)', q: 'harbourly electricals' },
  { label: 'U63241UP2023', q: 'U63241UP2023' }
];

function emptyState({ results, matchedCount, near, hasQuery, legalOnly }) {
  const box = $('#empty');
  box.replaceChildren();
  box.hidden = false;

  const filtersOn = state.state || state.status;

  // Results are on screen: the empty panel has nothing to say.
  if (results.length) { box.hidden = true; return; }

  if (legalOnly) {
    box.append(el('h3', '', 'That is only the legal ending'));
    box.append(el('p', '', '“Private Limited”, “Pvt Ltd”, “LLP” and “M/s” are ignored because every second company has them. Add part of the name, or a company number.'));
    box.append(tipsList());
    return;
  }

  if (!hasQuery && !filtersOn) {
    box.append(el('h3', '', 'Start with a name, a former name or a number'));
    box.append(el('p', '', 'The register holds 600 companies. Try one of these:'));
    const ul = el('ul', 'chips');
    EXAMPLES.forEach((ex) => {
      const li = el('li');
      const b = el('button', 'chip', ex.label);
      b.type = 'button';
      b.addEventListener('click', () => { setQuery(ex.q); $('#q').focus(); });
      li.append(b);
      ul.append(li);
    });
    box.append(ul, tipsList());
    return;
  }

  if (hasQuery && matchedCount === 0) {
    box.append(el('h3', '', `No company matches “${state.q.trim()}”`));
    box.append(el('p', '', near.length
      ? 'No registered name matches all of that. The closest names in the register are below.'
      : 'Nothing in the register is close to that. Check the spelling, or search a shorter part of the name.'));
    if (near.length) {
      box.append(el('p', '', 'Did you mean:'));
      const ul = el('ul', 'did-you-mean');
      near.forEach(({ rec, sim }) => {
        const li = el('li');
        const b = el('button');
        b.type = 'button';
        b.append(el('span', '', rec.name));
        b.append(el('span', 'why', `${rec.state} · ${rec.status} · ${rec.number}`));
        b.addEventListener('click', () => setQuery(rec.name));
        li.append(b);
        ul.append(li);
      });
      box.append(ul);
    }
    box.append(tipsList());
    return;
  }

  if (hasQuery && results.length === 0 && filtersOn) {
    box.append(el('h3', '', `${matchedCount} ${matchedCount === 1 ? 'company matches' : 'companies match'} the name, none match the filters`));
    const parts = [state.state, state.status].filter(Boolean).join(' + ');
    box.append(el('p', '', `Filters in use: ${parts}.`));
    const clear = el('button', 'btn', 'Clear filters');
    clear.type = 'button';
    clear.addEventListener('click', () => { state.state = ''; state.status = ''; $('#stateFilter').value = ''; $('#statusFilter').value = ''; sync(); });
    box.append(clear);
    return;
  }

  box.append(el('h3', '', 'No companies with these filters'));
  box.append(el('p', '', 'Every company in the register is outside this combination. Widen the filters, or clear them.'));
  const clear = el('button', 'btn', 'Clear filters');
  clear.type = 'button';
  clear.addEventListener('click', () => { state.state = ''; state.status = ''; $('#stateFilter').value = ''; $('#statusFilter').value = ''; sync(); });
  box.append(clear);
}

function tipsList() {
  const ul = el('ul', 'tips');
  [
    'Leave out “Private Limited” or “Pvt Ltd” — the search ignores them anyway.',
    'A company number works too, in full or just the first few characters.',
    'Search a former name if the company was renamed; renamed records are marked.'
  ].forEach((t) => ul.append(el('li', '', t)));
  return ul;
}

/* ========================== the render loop ========================== */

function sync() {
  const q = $('#q').value;
  state.q = q;

  const { results, matchedCount, near, hasQuery, legalOnly } = runSearch();
  const filtersOn = !!(state.state || state.status);
  const showStart = !hasQuery && !filtersOn;
  const total = RECORDS.length;

  const cards = $('#cards');
  cards.replaceChildren();
  state.activeIndex = -1;
  state.openNumber = null;

  // The first screen teaches the search instead of dumping 600 rows at you.
  if (!showStart) {
    results.slice(0, MAX_RENDER).forEach((item, i) => cards.append(cardFor(item, i, q)));
  }

  // count line
  let countText;
  if (showStart) countText = `${total} companies in the register`;
  else if (!results.length) countText = 'No matches';
  else countText = `${results.length} ${results.length === 1 ? 'company' : 'companies'}`;
  $('#resultsHeading').textContent = countText;

  const bits = [];
  if (hasQuery) bits.push(`for “${q.trim()}”`);
  if (state.state) bits.push(`in ${state.state}`);
  if (state.status) bits.push(`status ${state.status}`);
  if (results.length && hasQuery) bits.push('best match first');
  if (results.length > MAX_RENDER) bits.push(`showing the first ${MAX_RENDER}`);
  $('#resultsHint').textContent = bits.join(' · ');

  emptyState({ results, matchedCount, near, hasQuery, legalOnly });
  $('#empty').hidden = !showStart && results.length > 0;

  document.body.classList.toggle('is-searching', !!(hasQuery || filtersOn));
  $('#clearInput').hidden = !q;
  $('#resetAll').hidden = !(q || filtersOn);
  $('#stateFilter').classList.toggle('is-set', !!state.state);
  $('#statusFilter').classList.toggle('is-set', !!state.status);

  writeURL();
}

function setQuery(q) {
  $('#q').value = q;
  sync();
}

/* ========================== url state ========================== */

let urlTimer = null;
function writeURL() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.state) params.set('state', state.state);
    if (state.status) params.set('status', state.status);
    const qs = params.toString();
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
  }, 200);
}

function readURL() {
  const params = new URLSearchParams(location.search);
  state.q = params.get('q') || '';
  state.state = params.get('state') || '';
  state.status = params.get('status') || '';
  $('#q').value = state.q;
  if (state.state) $('#stateFilter').value = state.state;
  if (state.status) $('#statusFilter').value = state.status;
}

/* ========================== wiring ========================== */

function fillFilters() {
  const states = [...new Set(RECORDS.map((r) => r.state))].sort();
  const statuses = [...new Set(RECORDS.map((r) => r.status))].sort();
  const stateSel = $('#stateFilter');
  states.forEach((s) => {
    const o = document.createElement('option');
    o.value = s;
    o.textContent = `${s} (${RECORDS.filter((r) => r.state === s).length})`;
    stateSel.append(o);
  });
  const statusSel = $('#statusFilter');
  statuses.forEach((s) => {
    const o = document.createElement('option');
    o.value = s;
    o.textContent = s;
    statusSel.append(o);
  });
  $('#registerNote').textContent = `${RECORDS.length} companies · ${states.length} states`;
}

function wire() {
  let t = null;
  $('#q').addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(sync, 110);
  });

  $('#q').addEventListener('paste', (e) => {
    const pasted = e.clipboardData?.getData('text') || '';
    if (pasted.length > MAX_QUERY) {
      const help = $('#searchHelp');
      help.textContent = `That was long, so the search was cut to ${MAX_QUERY} characters.`;
      help.classList.add('warn');
      setTimeout(() => {
        help.textContent = 'Name, former name or company number. Filters below narrow the list.';
        help.classList.remove('warn');
      }, 4000);
    }
  });

  $('#stateFilter').addEventListener('change', (e) => { state.state = e.target.value; sync(); });
  $('#statusFilter').addEventListener('change', (e) => { state.status = e.target.value; sync(); });

  $('#clearInput').addEventListener('click', () => { setQuery(''); $('#q').focus(); });
  $('#resetAll').addEventListener('click', () => {
    state.state = ''; state.status = '';
    $('#stateFilter').value = ''; $('#statusFilter').value = '';
    setQuery('');
    $('#q').focus();
  });

  $('#searchForm').addEventListener('submit', (e) => e.preventDefault());

  document.addEventListener('keydown', (e) => {
    const cards = [...document.querySelectorAll('.card')];
    if (e.key === '/' && document.activeElement !== $('#q')) {
      e.preventDefault(); $('#q').focus(); return;
    }
    if (e.key === 'Escape' && document.activeElement === $('#q')) {
      if ($('#q').value) setQuery('');
      else $('#q').blur();
      return;
    }
    if (!cards.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      state.activeIndex = Math.min(cards.length - 1, Math.max(0, state.activeIndex + step));
      cards.forEach((c, i) => c.classList.toggle('is-active', i === state.activeIndex));
      const card = cards[state.activeIndex];
      card.scrollIntoView({ block: 'nearest' });
      card.querySelector('.card-main').focus();
    }
    if (e.key === 'Enter' && document.activeElement?.classList.contains('card-main')) {
      e.preventDefault();
      document.activeElement.click();
    }
  });
}

/* ========================== boot ========================== */

async function boot() {
  try {
    const res = await fetch(DATA_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    RECORDS = toRecords(parseCSV(text));
    RECORDS.forEach((r) => NAME_COUNTS.set(r.nameKey, (NAME_COUNTS.get(r.nameKey) || 0) + 1));
    fillFilters();
    wire();
    readURL();
    sync();
  } catch (err) {
    $('#resultsHeading').textContent = 'The register could not be loaded';
    const box = $('#empty');
    box.hidden = false;
    box.replaceChildren(el('h3', '', 'The register could not be loaded'),
      el('p', '', `The page could not read ${DATA_URL}. If you opened this file directly, run it from a web server instead (python3 -m http.server).`));
    console.error(err);
  }
}

boot();
