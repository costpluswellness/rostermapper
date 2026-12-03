// The top of Review: Data (the header row and the first rows, as written) and Mapping (only the
// fields that should be filled and aren't, each with its likely columns). Both short and fixed:
// every field and every row stay in the Mapping and Raw data dialogs.
import { $, MAPPABLE_IDS, esc, fieldTip, oneLine, plural, shortHeader, show, specOf } from '../lib.js';
import { fieldLevel } from '../rostermapper.js';
import { state } from '../state.js';
import { openMap } from '../app.js';
import { assign, columnsFor } from './map.js';

const PEEK_ROWS = 5;
const KIND = (f) => f.split('.')[0];

/** Data: the header row, then the first rows under it. A mapped column's header is tinted by its entity. */
export function renderPeek() {
  const { columns, mapping, rowCount } = state.result;
  const field = new Map(Object.entries(mapping).map(([f, a]) => [a.column, f]));
  const cols = columns.filter((c) => oneLine(c.header) || c.filled);
  const body = state.rows.slice(state.headerRow + 1).filter((r) => r?.some((v) => show(v).trim())).slice(0, PEEK_ROWS);
  $('data-caption').textContent = `header on row ${state.headerRow + 1} · first ${Math.min(PEEK_ROWS, rowCount)} of ${plural(rowCount, 'row')}`;
  const th = (c) => {
    const f = field.get(c.index);
    const tip = `${c.letter} · ${oneLine(c.header)}${f ? `\n→ ${f}` : '\nNot mapped'}`;
    return `<th class="${f ? `mapped ${KIND(f)}` : 'unmapped'}"${f ? ` data-field="${f}"` : ''} title="${esc(tip + (f ? '\nClick to change' : ''))}"><span class="col">${c.letter}</span>${esc(shortHeader(c.header))}</th>`;
  };
  $('peek').innerHTML = `<tr>${cols.map(th).join('')}</tr>` +
    body.map((r) => `<tr>${cols.map((c) => { const v = esc(show(r[c.index])); return `<td title="${v}">${v}</td>`; }).join('')}</tr>`).join('');
}

// The fields worth asking about: required or preferred for the sheet's actions, with no column and no
// value set for every row, plus any field the matcher has a suggestion for. Typed-in fields (contract
// ID) and the action (detected from the file) are left out. An address with its street mapped needs
// its city, state and ZIP whatever the action: a TERM's address without a ZIP is still incomplete.
const ADDRESS_PARTS = ['city', 'state', 'zip'];
const isSet = (id) => state.result.mapping[id] || state.constants[id]?.trim();
const incompleteAddress = (id) => { const [g, n] = id.split('.'); return ADDRESS_PARTS.includes(n) && !!isSet(`${g}.address_1`); };
function toMap() {
  const { action, suggestions } = state.result;
  const actions = new Set(action.rows);
  const suggested = new Map(suggestions.map((s) => [s.field, s]));
  const level = (id) => (incompleteAddress(id) ? 'required' : fieldLevel(specOf(id), actions));
  return MAPPABLE_IDS.filter((id) => {
    if (isSet(id) || id === 'network.action_type') return false;
    if (id === 'network.effective_date' && state.effectiveDate) return false;
    return suggested.has(id) || level(id) !== 'optional';
  }).map((id) => ({ id, level: level(id), suggestion: suggested.get(id) }))
    .sort((a, b) => (a.level === 'required' ? 0 : 1) - (b.level === 'required' ? 0 : 1));
}

// Columns with data that no field takes and that weren't ignored (SSN, notes the schema has no
// field for): their values won't be exported, so they're listed under the fields to map.
function lostColumns() {
  const taken = new Set(Object.values(state.result.mapping).map((a) => a.column));
  return state.result.columns.filter((c) => c.filled && oneLine(c.header) && !taken.has(c.index) && c.status !== 'ignored');
}

/** Mapping: one line per field to map — its name, the suggested column (one click), any other column, and its values. */
export function renderToMap() {
  const { columns } = state.result;
  const list = toMap();
  const lost = lostColumns();
  const required = list.filter((x) => x.level === 'required').length;
  $('map-caption').textContent = [list.length && `${plural(list.length, 'field')} to map${required ? ` · ${required} required` : ''}`, lost.length && plural(lost.length, 'column') + ' not mapped'].filter(Boolean).join(' · ');
  // Columns not mapped: their headers, each opening Mapping, under the fields.
  const lostRow = lost.length ? `<tr class="lost"><td><span class="warn" title="These columns have data but no field: their values won't be exported">⚠ not mapped</span></td>` +
    `<td colspan="2">${lost.map((c) => `<button class="textlink small" data-lost title="${esc(`${c.letter} · ${oneLine(c.header)}\n${c.samples.slice(0, 3).join(' · ')}\nClick to map it`)}">${esc(`${c.letter} · ${shortHeader(c.header)}`)}</button>`).join(' ')}</td></tr>` : '';
  if (!list.length) return void ($('to-map').innerHTML = (lost.length ? '' : '<tr><td class="done" colspan="3">✓ Every field this sheet needs has a column.</td></tr>') + lostRow);
  const label = (c) => `${c.letter} · ${shortHeader(c.header)}`;
  const taken = new Set(Object.values(state.result.mapping).map((a) => a.column));
  $('to-map').innerHTML = list.map(({ id, level, suggestion: s }) => {
    // Only columns no field holds yet: moving a mapped one is for the full Mapping.
    const free = (c) => oneLine(c.header) && !taken.has(c.index);
    const likely = columnsFor(id, 0.2).filter((a) => a.column !== s?.column && free(columns[a.column]));
    const rest = columns.filter((c) => free(c) && !likely.some((a) => a.column === c.index));
    const options = `<option value="">${likely.length || rest.length ? 'pick a column…' : 'no unmapped columns'}</option>` +
      (likely.length ? `<optgroup label="Likely">${likely.map((a) => `<option value="${a.column}">${esc(label(columns[a.column]))}</option>`).join('')}</optgroup>` : '') +
      (rest.length ? `<optgroup label="Unmapped columns">${rest.map((c) => `<option value="${c.index}">${esc(label(c))}</option>`).join('')}</optgroup>` : '');
    const use = s ? `<button class="use" data-map="${id}" data-col="${s.column}" title="${esc(`${s.why.join('; ')} (${s.score.toFixed(2)})`)}">Use ${esc(label(columns[s.column]))}</button>` : '';
    const sample = s ? `<span class="muted small values">${columns[s.column].samples.slice(0, 2).map(esc).join(' · ')}</span>` : '';
    return `<tr class="${KIND(id)}"><td><span class="tip ent-name" title="${esc(`${id}\n${fieldTip(id)}`)}">${esc(id.split('.')[1].replace(/_/g, ' '))}</span>` +
      `${level === 'required' ? ` <span class="req" title="${incompleteAddress(id) ? 'The address has a street but no ' + esc(id.split('.')[1]) : 'Required for this sheet\'s actions'}">required</span>` : ''}</td>` +
      `<td>${use} <select class="colpick" data-map-pick="${id}" aria-label="Column for ${esc(id)}">${options}</select> ${sample}</td>` +
      `<td><button class="textlink small" data-map-value="${id}" title="One value for every row, or every option">value…</button></td></tr>`;
  }).join('') + lostRow;
}

$('to-map').onclick = (e) => {
  if (e.target.closest('[data-lost]')) { openMap(); return void ($('map-dialog').querySelector('details.unmapped').open = true); }
  const b = e.target.closest('[data-map], [data-map-value]');
  if (!b) return;
  if (b.dataset.map) assign(b.dataset.map, +b.dataset.col);
  else openMap(b.dataset.mapValue);
};
$('to-map').onchange = (e) => {
  const sel = e.target.closest('[data-map-pick]');
  if (sel?.value) assign(sel.dataset.mapPick, +sel.value);
};

// The Mapping heading opens every field; a mapped column's header in Data opens its field.
$('open-map-head').onclick = () => openMap();
$('peek').onclick = (e) => { const th = e.target.closest('th[data-field]'); if (th) openMap(th.dataset.field); };
