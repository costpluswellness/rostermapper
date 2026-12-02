// Fields: the open sheet as it will be exported, one line per row and one column per field that has a
// value in any row, in the data dictionary's order. A value with a problem is marked like on the cards:
// red when it can't be used, amber when it's missing or flagged; green when a source changed it.
// Rows left out are listed too, struck through.
import { $, FIELD_IDS, esc, fieldTip, plural } from '../lib.js';
import { isDropped } from '../rostermapper.js';
import { state } from '../state.js';

const MAX = 500; // rows drawn; the download holds every one
let filter = '';

export function renderFields() {
  const records = state.result.records;
  const ids = FIELD_IDS.filter((f) => records.some((r) => r.values[f]));
  const rows = records.filter((r) => !filter || Object.values(r.values).some((v) => String(v).toLowerCase().includes(filter)));
  const out = records.filter(isDropped).length;
  $('fields-caption').textContent = `${plural(records.length, 'row')} · ${plural(ids.length, 'field')}${out ? ` · ${out} left out` : ''}` +
    (filter ? ` · ${rows.length} shown` : '') + (rows.length > MAX ? ` · first ${MAX}` : '');
  const kind = (f) => f.split('.')[0];
  const head = `<tr><th class="rn">Row</th>${ids.map((f) => `<th class="${kind(f)}" title="${esc(`${f}\n${fieldTip(f)}`)}"><small>${kind(f)}</small>${esc(f.split('.')[1].replace(/_/g, ' '))}</th>`).join('')}</tr>`;
  const cell = (r, f) => {
    const issue = r.issues.find((i) => i.field === f);
    const acc = state.accepted.get(r.row)?.get(f);
    const cls = issue ? (issue.drop || issue.kind === 'format' ? 'fail' : 'warn') : acc ? 'ok' : '';
    const tip = issue ? issue.message : acc ? `From ${acc.source}; the roster had ${state.before.get(r.row)?.[f] || 'nothing'}` : '';
    return `<td${cls ? ` class="${cls}"` : ''}${tip ? ` title="${esc(tip)}"` : ''}>${esc(r.values[f] ?? '')}</td>`;
  };
  $('fields').innerHTML = head + rows.slice(0, MAX).map((r) => {
    const drop = r.issues.find((i) => i.drop);
    return `<tr${drop ? ` class="dropped" title="${esc(`Left out: ${drop.message}`)}"` : ''}><td class="rn">${r.row}</td>${ids.map((f) => cell(r, f)).join('')}</tr>`;
  }).join('');
}

$('open-fields').onclick = () => { $('fields-dialog').showModal(); renderFields(); };
$('fields-dialog').onclick = (e) => { if (e.target === $('fields-dialog')) $('fields-dialog').close(); }; // click outside closes
$('fields-filter').oninput = (e) => { filter = e.target.value.trim().toLowerCase(); renderFields(); };
