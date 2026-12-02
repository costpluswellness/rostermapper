// Approved: the sheets reviewed and done, from every file. Approving a sheet on its Review takes it
// out of the files to review (the rail) and adds its rows here; Send back returns it. Each file gets
// its contract ID and sender email here, written into its rows. One Download for all of it: one
// workbook (Summary, Mapping, Data, Issues, Left out), every row carrying its file, sheet and line.
import { counts, isDropped, outputName, toCombinedReport } from './rostermapper.js';
import { $, XLSX, download, esc, plural } from './lib.js';
import { INPUTS, inputsFor, isApproved, sheetKey, state } from './state.js';
import { checkedWith, go, host, openFile, pickSheet, remember, sheetMemo, timestamp } from './app.js';
import { isIgnored } from './results.js';

const PREVIEW_ROWS = 12;

// A sheet's result as it was left: the open one live, another as remembered, or as the run made it.
const resultOf = (f, sheet) => (f.name === state.name && sheet === state.sheet && state.result ? { ...state.result, sheet } : sheetMemo.get(sheetKey(f.name, sheet))?.result ?? f.results?.find((r) => r.sheet === sheet));

/** The approved sheets by file, in the files' order, with each file's contract ID and sender email written into its rows. */
export function approvedFiles() {
  return state.files.map((f) => {
    const results = (f.results ?? []).filter((r) => isApproved(f.name, r.sheet)).map((r) => resultOf(f, r.sheet)).filter(Boolean);
    const set = Object.entries(inputsFor(f.name)).filter(([, v]) => v);
    const withInputs = set.length ? results.map((r) => ({ ...r, records: r.records.map((x) => ({ ...x, values: { ...x.values, ...Object.fromEntries(set) } })) })) : results;
    return { file: f.name, i: state.files.indexOf(f), results: withInputs };
  }).filter((x) => x.results.length);
}

/** Sheets of a file still to review: not approved, and not ignored unless `ignored`. */
export const toReview = (f, ignored = false) => (f.status === 'done' ? f.results.filter((r) => !isApproved(f.name, r.sheet) && (ignored || !isIgnored(f.name, r.sheet))) : []);

/** Approve the sheet open, then open what's next: the file's next sheet to review, else the next file's, else Approved. */
export function approveOpen() {
  remember();
  state.approved.add(sheetKey(state.name, state.sheet));
  const f = state.files[state.current];
  const next = toReview(f)[0];
  if (next) return pickSheet(next.sheet);
  const k = state.files.findIndex((g, j) => j !== state.current && toReview(g).length);
  if (k >= 0) return openFile(k, toReview(state.files[k])[0].sheet);
  go('approved');
}

/** Every sheet that ran and isn't ignored, approved as the run left it (Results' Approve all). */
export function approveAll() {
  remember();
  for (const f of state.files) for (const r of toReview(f)) state.approved.add(sheetKey(f.name, r.sheet));
  go('approved');
}

export function renderApproved() {
  const files = approvedFiles();
  const records = files.flatMap((x) => x.results.flatMap((r) => r.records));
  const c = counts(records);
  const sheets = files.reduce((n, x) => n + x.results.length, 0);
  $('approved-totals').textContent = sheets ? [plural(files.length, 'file'), plural(sheets, 'sheet'), `${c.movedForward} moving forward`, `${c.leftOut} left out`].join(' · ') : '';
  $('approved-empty').hidden = !!sheets;
  $('approved-body').hidden = !sheets;
  $('download-approved').disabled = !c.movedForward;
  $('send-approved').hidden = !state.send;
  $('send-approved').textContent = state.send?.label ?? '';
  $('send-approved').disabled = !c.movedForward;
  if (!sheets) return;
  $('download-name').textContent = downloadName(files);

  // A line per sheet; the file's name, contract ID and sender email span its lines.
  const num = (n, cls = '') => `<td class="num${cls ? ` ${cls}` : ''}">${n}</td>`;
  const input = (file, [id, label, type]) => `<input type="${type}" data-file-input="${id}" data-file="${esc(file)}" value="${esc(inputsFor(file)[id] ?? '')}" placeholder="${label}" aria-label="${label} for ${esc(file)}" title="${label}: written into every row of this file" autocomplete="off" spellcheck="false">`;
  $('approved-sheets').innerHTML = '<tr><th>File</th><th>Sheet</th><th>Action</th><th class="num">Rows</th><th class="num">Left out</th><th>Contract ID</th><th>Sender email</th><th></th></tr>' +
    files.map(({ file, i, results }) => results.map((r, k) => {
      const n = counts(r.records);
      const span = `rowspan="${results.length}"`;
      return `<tr>${k ? '' : `<td ${span} class="file"><a href="#" data-open="${i}" data-sheet="${esc(r.sheet)}" title="${esc(file)}">${esc(file)}</a></td>`}` +
        `<td>${esc(r.sheet)}</td><td>${esc(r.action.action)}</td>${num(n.movedForward)}${num(n.leftOut, n.leftOut ? 'bad' : '')}` +
        (k ? '' : INPUTS.map((x) => `<td ${span}>${input(file, x)}</td>`).join('')) +
        `<td><button type="button" class="textlink small" data-back="${esc(sheetKey(file, r.sheet))}" title="Move this sheet back to the files to review">send back</button></td></tr>`;
    }).join('')).join('');

  // The first rows of the download: who, where, billed through whom, and where each came from.
  const rows = files.flatMap((x) => x.results.flatMap((r) => r.records.filter((rec) => !isDropped(rec))));
  const v = (x, f) => x.values[f] ?? '';
  const cols = [['File', (x) => v(x, 'file.name')], ['Sheet', (x) => v(x, 'file.sheet')], ['Row', (x) => x.row], ['Action', (x) => v(x, 'network.action_type')],
    ['Provider', (x) => [v(x, 'provider.last_name'), v(x, 'provider.first_name')].filter(Boolean).join(', ')], ['NPI', (x) => v(x, 'provider.npi')],
    ['Location', (x) => [v(x, 'practice.address_1'), v(x, 'practice.city'), v(x, 'practice.state')].filter(Boolean).join(', ')],
    ['Billing', (x) => v(x, 'billing.legal_name') || v(x, 'billing.tax_id')], ['Contract', (x) => v(x, 'network.contract_id')]];
  $('approved-rows').textContent = rows.length > PREVIEW_ROWS ? `first ${PREVIEW_ROWS} of ${rows.length}` : plural(rows.length, 'row');
  $('approved-preview').innerHTML = `<tr>${cols.map(([h]) => `<th>${h}</th>`).join('')}</tr>` +
    (rows.slice(0, PREVIEW_ROWS).map((x) => `<tr>${cols.map(([, get]) => `<td>${esc(get(x))}</td>`).join('')}</tr>`).join('') ||
    `<tr><td colspan="${cols.length}" class="muted">No rows move forward.</td></tr>`);
}

// One file: named as its workbook would be (RM_<file>.xlsx); several: RM_<timestamp>.xlsx.
function downloadName(files) {
  if (files.length > 1) return `RM_${timestamp()}.xlsx`;
  const [{ file, results }] = files;
  return results.length === 1 ? outputName(results[0].file, 'xlsx') : `RM_${file.replace(/\.[^.]+$/, '').replace(/\s+/g, '')}.xlsx`;
}

$('step-approved').onclick = (e) => {
  const back = e.target.closest('[data-back]');
  if (back) { state.approved.delete(back.dataset.back); return go('approved'); }
  const open = e.target.closest('[data-open]');
  if (open) { e.preventDefault(); openFile(+open.dataset.open, open.dataset.sheet); }
};
// Typing a contract ID or sender email changes nothing on screen but the preview's Contract column.
$('step-approved').oninput = (e) => {
  const el = e.target.closest('[data-file-input]');
  if (!el) return;
  const inputs = state.fileInputs.get(el.dataset.file) ?? state.fileInputs.set(el.dataset.file, { ...state.inputs }).get(el.dataset.file);
  inputs[el.dataset.fileInput] = el.value.trim();
};
$('step-approved').onchange = (e) => { if (e.target.closest('[data-file-input]')) renderApproved(); };

$('download-approved').onclick = () => {
  const files = approvedFiles();
  if (files.length) download(toCombinedReport(files, { notes: { Checked: checkedWith() } }), XLSX, downloadName(files));
};

// What a host gets from Send: per sheet approved, what the workbook holds as data. Records are every
// row, left-out ones included (each with the issues that dropped it), so the host can account for every
// line the sender sent; each carries file.name. The host answers { message?, open? }: open is a URL to go to next.
export function sendBody(files) {
  return {
    name: downloadName(files),
    checked: checkedWith(),
    sheets: files.flatMap(({ file, results }) => results.map((r) => ({
      file,
      sheet: r.sheet,
      headerRow: r.headerRow + 1,
      action: r.action.action,
      category: r.category.category,
      mapping: Object.fromEntries(Object.entries(r.mapping).map(([field, a]) => [field, r.columns.find((c) => c.index === a.column)?.header ?? ''])),
      counts: counts(r.records),
      records: r.records,
    }))),
  };
}
$('send-approved').onclick = async () => {
  const files = approvedFiles();
  if (!files.length || !state.send) return;
  const button = $('send-approved');
  const note = (text, bad) => { $('send-note').hidden = false; $('send-note').textContent = text; $('send-note').classList.toggle('bad', !!bad); };
  button.disabled = true;
  note('Sending…');
  try {
    const res = await fetch(host('send'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sendBody(files)) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || out.message || `${res.status} ${res.statusText}`);
    note(out.message || 'Sent.');
    if (out.open) {
      // Framed by the host (the portal) the next page replaces the frame's parent; alone, this page.
      try { (window.top ?? window).location.assign(out.open); } catch { location.assign(out.open); }
    }
  } catch (err) {
    note(`Not sent: ${err.message}`, true);
  } finally {
    button.disabled = false;
  }
};
