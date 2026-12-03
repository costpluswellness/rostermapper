// Results: what a run did to every file, as the CLI's workbook tells it. The tabs are the workbook's
// tables (see export/tables.ts), across every file: Sheets (one line per sheet, with its workbook),
// Mapping, Issues and Left out. Each file opens in the steps from here, to see or change what happened;
// Add all to Export moves every sheet still to review to Export, where the download is.
import { counts, issueRows, leftOutRows, mappingRows } from './rostermapper.js';
import { $, esc, plural } from './lib.js';
import { isApproved, state } from './state.js';
import { confirmDrop, go, openFile, pickSheet, remember, runFiles } from './app.js';
import { approveAll, approvedFiles, toReview } from './approved.js';

const MAX = 500; // rows drawn per tab; the workbooks hold every one
let tab = 'sheets';
let filter = '';

// Sheets the user ignored (× on a file's sheet tabs) stay in the run but are left out of Results and the downloads.
export const isIgnored = (file, sheet) => state.ignored.has(`${file}|${sheet}`);
const kept = (f) => (f.results ?? []).filter((r) => !isIgnored(f.name, r.sheet));

/** The rail: Export's sheet count, and the files to review: each file's name and how its run went (sheets ignored left out). */
export function renderFiles() {
  renderApprovedRail();
  const status = (f) => {
    if (f.status === 'error') return f.error;
    if (f.status !== 'done') return f.status === 'running' ? 'running…' : '';
    const c = counts(toReview(f).flatMap((r) => r.records));
    return `${c.movedForward} in · ${c.leftOut} out`;
  };
  // A file whose every sheet is in Export has nothing left to review: it's under Export only.
  const staged = state.files.map((f, i) => ({ f, i })).filter(({ f }) => f.status !== 'done' || toReview(f, true).length);
  $('rail-files').hidden = !staged.length;
  // One line per file: its name (in full on hover), and under it how it went: rows in, rows out (in red when any).
  const line = (f) => {
    if (f.status !== 'done') return `<small class="${f.status === 'error' ? 'bad' : ''}">${esc(status(f))}</small>`;
    const c = counts(toReview(f).flatMap((r) => r.records));
    return `<small>${c.movedForward} in · <span class="${c.leftOut ? 'bad' : ''}">${c.leftOut} out</span>${c.withIssues ? ` · <span class="warn">${c.withIssues} with issues</span>` : ''}</small>`;
  };
  // Under each file, its sheets still to review (tabs), each opening at Review; an ignored one struck through.
  const open = (i) => state.step === 'review' && i === state.current;
  // Each sheet's row count, and × (↺ once ignored) to leave it out of Results and Export.
  const sheets = (f, i) => f.status === 'done' && (f.results.length > 1 || toReview(f, true).length < f.results.length)
    ? `<ul class="rail-sheets">${toReview(f, true).map((r) => {
      const off = isIgnored(f.name, r.sheet);
      return `<li><a href="#" data-file="${i}" data-sheet="${esc(r.sheet)}" class="${off ? 'ignored' : ''}"${open(i) && r.sheet === state.sheet ? ' aria-current="true"' : ''} title="${esc(off ? `${r.sheet}: ignored, left out of Results and Export` : r.sheet)}">` +
        `<span class="name">${esc(r.sheet)}</span><small>${r.records.length}</small>` +
        `<span class="x" data-ignore="${esc(r.sheet)}" title="${off ? 'Bring this sheet back' : 'Ignore this sheet: leave it out of Results and Export'}">${off ? '↺' : '×'}</span></a></li>`;
    }).join('')}</ul>`
    : '';
  // × (on hover) removes the file from the run, wherever it is.
  const x = (f) => `<span class="x file-x" data-remove="${esc(f.name)}" title="${esc(`Remove ${f.name}`)}" role="button" aria-label="Remove ${esc(f.name)}">×</span>`;
  $('file-list').innerHTML = staged.map(({ f, i }) =>
    `<li><a href="#" data-file="${i}"${open(i) ? ' class="open"' : ''} title="${esc(f.name)}"><span class="name">${esc(f.name)}</span>${line(f)}${x(f)}</a>${sheets(f, i)}</li>`).join('');
}
$('file-list').onclick = (e) => {
  const a = e.target.closest('[data-file]');
  if (!a) return;
  e.preventDefault();
  const rm = e.target.closest('[data-remove]');
  if (rm) return confirmDrop(rm.dataset.remove);
  const i = +a.dataset.file;
  const f = state.files[i];
  const x = e.target.closest('[data-ignore]');
  if (x) return toggleIgnored(f.name, x.dataset.ignore);
  const sheet = a.dataset.sheet ?? (f.status === 'done' ? toReview(f)[0]?.sheet ?? toReview(f, true)[0]?.sheet : undefined);
  if (i === state.current && state.step === 'review' && sheet !== state.sheet) { remember(); return pickSheet(sheet); }
  openFile(i, sheet);
};

// The rail's Export section, at its foot: the number of sheets in it, then each file with sheets in it,
// and those sheets with their rows moving forward. A file opens Export (its contract ID is
// there); a sheet opens at Review. Shown once a run has files, so there's always somewhere to add to.
function renderApprovedRail() {
  const files = approvedFiles();
  const rows = (results) => counts(results.flatMap((r) => r.records)).movedForward;
  const sheets = files.reduce((n, x) => n + x.results.length, 0);
  $('rail-approved-files').hidden = !state.files.length;
  $('approved-count').textContent = sheets;
  $('approved-count').title = sheets ? `${plural(sheets, 'sheet')} · ${plural(rows(files.flatMap((x) => x.results)), 'row')} moving forward` : 'Nothing added yet';
  $('approved-list').innerHTML = files.map(({ file, i, results }) =>
    `<li><a href="#" data-approved-file title="${esc(`${file}\nOpen Export`)}"${state.step === 'approved' ? ' class="open"' : ''}><span class="name">${esc(file)}</span><small>${plural(rows(results), 'row')}</small><span class="x file-x" data-remove="${esc(file)}" title="${esc(`Remove ${file}`)}" role="button" aria-label="Remove ${esc(file)}">×</span></a>` +
    (state.files[i].results.length > 1 ? `<ul class="rail-sheets">${results.map((r) => `<li><a href="#" data-file="${i}" data-sheet="${esc(r.sheet)}"${state.step === 'review' && i === state.current && r.sheet === state.sheet ? ' aria-current="true"' : ''} title="${esc(`${r.sheet}: in Export. Open it`)}"><span class="name">${esc(r.sheet)}</span><small>${rows([r])}</small></a></li>`).join('')}</ul>` : '') +
    '</li>').join('');
}
$('approved-list').onclick = (e) => {
  const a = e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  const rm = e.target.closest('[data-remove]');
  if (rm) return confirmDrop(rm.dataset.remove);
  remember();
  if (a.dataset.file === undefined) return go('approved');
  const i = +a.dataset.file;
  if (i === state.current && state.step === 'review') return pickSheet(a.dataset.sheet);
  openFile(i, a.dataset.sheet);
};

/** Ignore a sheet, or bring it back. Ignoring the sheet open moves to the file's next one still kept. */
export function toggleIgnored(file, sheet) {
  const key = `${file}|${sheet}`;
  if (!state.ignored.delete(key)) state.ignored.add(key);
  if (state.step === 'review' && file === state.name && sheet === state.sheet && state.ignored.has(key)) {
    const next = state.sheets.find((s) => !isIgnored(file, s.name) && !isApproved(file, s.name));
    if (next) { remember(); return pickSheet(next.name); }
  }
  go(state.step);
}

// Every sheet of every file that ran, but the ignored ones: { f (the file), i (its index), r (the sheet's result) }.
const sheetsDone = () => state.files.flatMap((f, i) => kept(f).map((r) => ({ f, i, r })));

// A table's rows with a "File" column first, for tables built per file.
const withFile = (name, rows, head) => (head ? [['File', ...rows[0]]] : []).concat(rows.slice(1).map((row) => [name, ...row]));

function tables() {
  const done = sheetsDone();
  const byFile = state.files.filter((f) => kept(f).length);
  const leftOut = byFile.flatMap((f, k) => {
    const rows = leftOutRows(kept(f).flatMap((r) => r.records));
    const keep = ['file.sheet', 'row', 'reason', 'other_issues', 'provider.last_name', 'provider.first_name', 'provider.npi', 'billing.legal_name'].map((h) => rows[0].indexOf(h)).filter((x) => x >= 0);
    return withFile(f.name, rows.map((row) => keep.map((x) => row[x])), k === 0);
  });
  return {
    mapping: byFile.flatMap((f, k) => withFile(f.name, mappingRows(kept(f)), k === 0)),
    issues: byFile.flatMap((f, k) => withFile(f.name, issueRows(kept(f).flatMap((r) => r.records)), k === 0)),
    leftOut,
    done,
  };
}

export function renderResults() {
  const { mapping, issues, leftOut, done } = tables();
  const all = counts(done.flatMap(({ r }) => r.records));
  const pending = state.files.filter((f) => f.status === 'waiting' || f.status === 'running').length;
  $('results-summary').textContent = [plural(state.files.length, 'file'), plural(all.rows, 'row'), `${all.movedForward} moved forward`, `${all.leftOut} left out`, `${all.withIssues} with issues`].join(' · ') +
    (pending ? ` · ${pending} to go…` : '');
  $('approve-all').disabled = pending > 0 || !state.files.some((f) => toReview(f).length);
  $('rerun').hidden = pending > 0 || !state.files.length;
  const count = (rows) => Math.max(0, rows.length - 1);
  const tabs = { sheets: ['Sheets', done.length], mapping: ['Mapping', count(mapping)], issues: ['Issues', count(issues)], leftOut: ['Left out', count(leftOut)] };
  $('results-tabs').innerHTML = Object.entries(tabs).map(([k, [label, n]]) => `<button type="button" data-tab="${k}"${k === tab ? ' class="on"' : ''}>${label} <span class="muted">${n}</span></button>`).join('');

  if (tab === 'sheets') return void ($('results').innerHTML = sheetsTable());
  const rows = { mapping, issues, leftOut }[tab];
  $('results').innerHTML = rows.length ? grid(rows) : '<tr><td class="muted">None.</td></tr>';
}

// One line per sheet: counts, the file's link into the steps, and its workbook.
function sheetsTable() {
  const num = (n) => `<td class="num">${n}</td>`;
  const match = (...cells) => !filter || cells.join(' ').toLowerCase().includes(filter);
  return '<tr><th>File</th><th>Sheet</th><th>Action</th><th>Category</th><th class="num">Rows</th><th class="num">Moved forward</th><th class="num">Left out</th><th class="num">With issues</th><th></th></tr>' +
    state.files.map((f, i) => {
      if (f.status !== 'done') return match(f.name, f.error ?? '') ? `<tr><td>${esc(f.name)}</td><td colspan="8" class="${f.status === 'error' ? 'bad' : 'muted'}">${esc(f.error ?? (f.status === 'running' ? state.progress || 'running…' : 'waiting'))}</td></tr>` : '';
      return f.results.filter((r) => match(f.name, r.sheet, r.action.action, r.category.category)).map((r) => {
        // An ignored sheet stays listed, faded, with a way back.
        if (isIgnored(f.name, r.sheet)) return `<tr class="ignored"><td>${esc(f.name)}</td><td>${esc(r.sheet)}</td><td colspan="6" class="muted">ignored</td><td><button type="button" class="textlink" data-restore="${i}" data-sheet="${esc(r.sheet)}">restore</button></td></tr>`;
        const c = counts(r.records);
        return `<tr><td><a href="#" data-open="${i}" data-sheet="${esc(r.sheet)}" title="Open in the steps">${esc(f.name)}</a></td><td>${esc(r.sheet)}</td><td>${esc(r.action.action)}</td><td>${esc(r.category.category)}</td>` +
          `${num(c.rows)}${num(c.movedForward)}${num(c.leftOut)}${num(c.withIssues)}<td class="muted small">${isApproved(f.name, r.sheet) ? 'in Export' : ''}</td></tr>`;
      }).join('');
    }).join('');
}

// A report table, header first, filtered by the box above it. The File and Sheet cells open that sheet in the steps.
function grid([head, ...rows]) {
  const shown = filter ? rows.filter((row) => row.join(' ').toLowerCase().includes(filter)) : rows;
  const files = new Map(state.files.map((f, i) => [f.name, i]));
  const cell = (v, j, row) => (j === 0 && files.has(v) ? `<td><a href="#" data-open="${files.get(v)}" data-sheet="${esc(row[1])}">${esc(v)}</a></td>` : `<td${String(v).length > 40 ? ' class="long"' : ''}>${esc(v)}</td>`);
  return `<tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>` +
    shown.slice(0, MAX).map((row) => `<tr>${row.map(cell).join('')}</tr>`).join('') +
    (shown.length > MAX ? `<tr><td colspan="${head.length}" class="muted">… ${shown.length - MAX} more in the workbooks</td></tr>` : '') +
    (!shown.length ? `<tr><td colspan="${head.length}" class="muted">${filter ? 'No match.' : 'None.'}</td></tr>` : '');
}

$('results-tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; renderResults(); } };
$('results-filter').oninput = (e) => { filter = e.target.value.trim().toLowerCase(); renderResults(); };
$('step-results').onclick = (e) => {
  const open = e.target.closest('[data-open]');
  if (open) { e.preventDefault(); return openFile(+open.dataset.open, open.dataset.sheet); }
  const restore = e.target.closest('[data-restore]');
  if (restore) return toggleIgnored(state.files[+restore.dataset.restore].name, restore.dataset.sheet);
};
$('approve-all').onclick = approveAll;
$('rerun').onclick = () => runFiles();
$('rail-results').onclick = (e) => { e.preventDefault(); if (state.files.some((f) => f.status !== 'waiting')) go('results'); else runFiles(); };
