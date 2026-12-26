'use strict';

const state = {
  companies: [],
  filtered: [],
  query: '',
  stateFilter: '',
  statusFilter: ''
};

const els = {
  search: document.getElementById('searchInput'),
  clear: document.getElementById('clearSearch'),
  state: document.getElementById('stateFilter'),
  status: document.getElementById('statusFilter'),
  reset: document.getElementById('resetFilters'),
  results: document.getElementById('results'),
  empty: document.getElementById('emptyState'),
  count: document.getElementById('resultCount'),
  year: document.getElementById('year')
};

els.year.textContent = new Date().getFullYear();

const LEGAL_ENDINGS = [
  'private limited', 'private ltd', 'pvt limited', 'pvt ltd',
  'one person company', 'opc', 'limited', 'ltd', 'llp'
];

function normalize(value) {
  let text = String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  // Strip legal entity suffixes from the end of both the query and names.
  let previous;
  do {
    previous = text;
    for (const ending of LEGAL_ENDINGS) {
      const escaped = ending.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      text = text.replace(new RegExp(`(?:^|\\s)${escaped}$`, 'i'), '').trim();
    }
  } while (text !== previous);

  return text.replace(/\s+/g, '');
}

function words(value) {
  let text = String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  let previous;
  do {
    previous = text;
    for (const ending of LEGAL_ENDINGS) {
      const escaped = ending.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      text = text.replace(new RegExp(`(?:^|\\s)${escaped}$`, 'i'), '').trim();
    }
  } while (text !== previous);
  return text ? text.split(/\s+/) : [];
}

// Damerau-Levenshtein distance handles insertions, deletions, substitutions and adjacent transpositions.
function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const matrix = Array.from({ length: a.length + 1 }, (_, i) => {
    const row = new Array(b.length + 1);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        matrix[i][j] = Math.min(matrix[i][j], matrix[i - 2][j - 2] + 1);
      }
    }
  }
  return matrix[a.length][b.length];
}

function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return Math.min(a.length, b.length) / Math.max(a.length, b.length) * 0.35 + 0.65;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

function nameScore(query, candidate) {
  const queryTokens = words(query);
  const candidateTokens = words(candidate);
  if (!queryTokens.length || !candidateTokens.length) return 0;

  // Score by the weakest typed word, not the average: every query word matters.
  const tokenScores = queryTokens.map(qw => {
    let best = 0;
    for (const cw of candidateTokens) {
      best = Math.max(best, similarity(qw, cw));
    }
    return best;
  });
  return Math.min(...tokenScores);
}

function companyScore(company, query) {
  const q = normalize(query);
  if (!q) return 1;
  const cin = normalize(company.company_number);
  if (cin.includes(q)) return 2 + q.length / Math.max(cin.length, 1);
  const current = nameScore(query, company.name);
  const former = company.old_name ? nameScore(query, company.old_name) * 0.995 : 0;
  return Math.max(current, former);
}

function bestNameScore(company, query) {
  return Math.max(nameScore(query, company.name), company.old_name ? nameScore(query, company.old_name) : 0);
}

function matchesQuery(company, query) {
  if (!query.trim()) return true;
  const q = normalize(query);
  const cin = normalize(company.company_number);
  if (q && cin.includes(q)) return true;

  const queryTokens = words(query);
  if (!queryTokens.length) return true;

  // Evaluate current and former names separately. Words from two different
  // names must not be combined to create an accidental match.
  const threshold = queryTokens.some(token => token.length <= 3) ? 0.78 : 0.72;
  const currentScore = nameScore(query, company.name);
  const formerScore = company.old_name ? nameScore(query, company.old_name) : 0;
  return Math.max(currentScore, formerScore) >= threshold;
}

function formatINR(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 'Not available';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
}

function formatDate(value) {
  if (!value) return 'Not available';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function statusClass(status) {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'active') return 'status-active';
  if (normalized.includes('strike')) return 'status-strike';
  return 'status-other';
}

function populateFilters() {
  const states = [...new Set(state.companies.map(c => c.state).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const statuses = [...new Set(state.companies.map(c => c.status).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  for (const value of states) els.state.add(new Option(value, value));
  for (const value of statuses) els.status.add(new Option(value, value));
}

function getFilteredCompanies() {
  return state.companies
    .filter(company => !state.stateFilter || company.state === state.stateFilter)
    .filter(company => !state.statusFilter || company.status === state.statusFilter)
    .filter(company => matchesQuery(company, state.query))
    .sort((a, b) => companyScore(b, state.query) - companyScore(a, state.query) || a.name.localeCompare(b.name));
}

function renderCard(company) {
  const oldName = company.old_name && company.old_name.trim()
    ? `<p class="company-former"><strong>Formerly</strong> ${escapeHTML(company.old_name)}</p>` : '';
  return `
    <article class="company-card">
      <div class="card-top">
        <div>
          <h3 class="company-name">${escapeHTML(company.name)}</h3>
          ${oldName}
        </div>
        <span class="status ${statusClass(company.status)}">${escapeHTML(company.status || 'Status unavailable')}</span>
      </div>
      <div class="company-number">${escapeHTML(company.company_number || 'CIN unavailable')}</div>
      <div class="meta-grid">
        <div><span class="meta-label">Registered state</span><span class="meta-value">${escapeHTML(company.state || 'Not available')}</span></div>
        <div><span class="meta-label">Incorporated</span><span class="meta-value">${escapeHTML(formatDate(company.incorporated))}</span></div>
        <div><span class="meta-label">Paid-up capital</span><span class="meta-value">${escapeHTML(formatINR(company.paid_up_capital_inr))}</span></div>
      </div>
    </article>`;
}

function closestSuggestions() {
  if (!state.query.trim()) return [];
  return state.companies
    .filter(c => !state.stateFilter || c.state === state.stateFilter)
    .filter(c => !state.statusFilter || c.status === state.statusFilter)
    .map(company => ({
      company,
      score: Math.max(nameScore(state.query, company.name), company.old_name ? nameScore(state.query, company.old_name) : 0)
    }))
    .filter(item => item.score >= 0.25)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}

function render() {
  state.filtered = getFilteredCompanies();
  els.clear.hidden = !state.query;
  els.count.textContent = `${state.filtered.length.toLocaleString('en-IN')} ${state.filtered.length === 1 ? 'company' : 'companies'} found`;

  if (state.filtered.length) {
    els.results.innerHTML = state.filtered.map(renderCard).join('');
    els.empty.hidden = true;
    return;
  }

  els.results.innerHTML = '';
  const suggestions = closestSuggestions();
  const suggestionHTML = suggestions.length
    ? `<div class="suggestions">${suggestions.map(({ company }) =>
        `<button class="suggestion" type="button" data-company="${escapeHTML(company.company_number)}">${escapeHTML(company.name)}</button>`
      ).join('')}</div>`
    : '';
  els.empty.innerHTML = `
    <p class="empty-title">No companies match your search</p>
    <p class="empty-copy">${state.query.trim()
      ? 'Try a different spelling, a shorter company name, part of the CIN, or clear one of the filters.'
      : 'There are no records for the selected filters. Try changing the state or status.'}
    </p>${suggestions.length ? '<p class="empty-copy" style="margin-top:12px">Closest company names:</p>' + suggestionHTML : ''}`;
  els.empty.hidden = false;
}

function resetAll() {
  state.query = '';
  state.stateFilter = '';
  state.statusFilter = '';
  els.search.value = '';
  els.state.value = '';
  els.status.value = '';
  render();
}

els.search.addEventListener('input', () => {
  state.query = els.search.value;
  render();
});
els.clear.addEventListener('click', () => {
  els.search.value = '';
  state.query = '';
  els.search.focus();
  render();
});
els.state.addEventListener('change', () => {
  state.stateFilter = els.state.value;
  render();
});
els.status.addEventListener('change', () => {
  state.statusFilter = els.status.value;
  render();
});
els.reset.addEventListener('click', resetAll);
els.empty.addEventListener('click', event => {
  const button = event.target.closest('[data-company]');
  if (!button) return;
  const company = state.companies.find(c => c.company_number === button.dataset.company);
  if (company) {
    els.search.value = company.name;
    state.query = company.name;
    render();
    els.search.focus();
  }
});

async function loadCompanies() {
  try {
    const response = await fetch('data/companies.csv');
    if (!response.ok) throw new Error(`Could not load data/companies.csv (${response.status})`);
    const csvText = await response.text();
    state.companies = parseCSV(csvText);
    if (!state.companies.length) throw new Error('The CSV file contains no company records.');
    populateFilters();
    render();
  } catch (error) {
    els.count.textContent = 'Unable to load records';
    els.results.innerHTML = '';
    els.empty.hidden = false;
    els.empty.innerHTML = `<p class="empty-title">Company data could not be loaded</p><p class="empty-copy">${escapeHTML(error.message)}<br>Run this folder through a local web server; opening index.html directly may block fetch requests.</p>`;
  }
}

// CSV parser supports quoted fields, commas and escaped double quotes.
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i], next = text[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += char;
  }
  if (field.length || row.length) { row.push(field.replace(/\\r$/, '')); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows.shift().map(h => h.trim());
  return rows.filter(r => r.some(v => v.trim() !== '')).map(values => {
    const record = {};
    headers.forEach((header, index) => record[header] = (values[index] ?? '').trim());
    return record;
  });
}

loadCompanies();
