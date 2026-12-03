// Export: the sheets reviewed and done, from every file, like a cart. Add to Export on a sheet's Review
// takes it out of the files to review (the rail) and adds its rows here; × drops a file. Each file gets
// its contract ID here, written into its rows. Export to CSV (after a confirm): one CSV
// of every row moving forward, each starting with its source, export time, file and sheet.
import { counts, isDropped, outputName, recordRows } from './rostermapper.js';
import { $, download, esc, plural } from './lib.js';
import { INPUTS, inputsFor, isApproved, sheetKey, state } from './state.js';
import { checkedWith, confirmDrop, go, host, openFile, pickSheet, remember, sheetMemo, timestamp } from './app.js';
import { isIgnored } from './results.js';


// A sheet's result as it was left: the open one live, another as remembered, or as the run made it.
const resultOf = (f, sheet) => (f.name === state.name && sheet === state.sheet && state.result ? { ...state.result, sheet } : sheetMemo.get(sheetKey(f.name, sheet))?.result ?? f.results?.find((r) => r.sheet === sheet));

/** The approved sheets by file, in the files' order, with each file's contract ID written into its rows. */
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
  $('approved-sub').hidden = !sheets;
  $('approved-body').hidden = !sheets;
  $('download-approved').disabled = !c.movedForward;
  $('send-approved').hidden = !state.send;
  $('send-approved').textContent = state.send?.label ?? '';
  $('send-approved').disabled = !c.movedForward;
  if (!sheets) return;
  $('download-name').textContent = downloadName(files);

  // One tree: each file (contract ID, its counts), each of its sheets ("Sheet" and its name, counts, ×),
  // and under each sheet its providers. × on a file drops it; on a tab, leaves the tab out. Files and
  // tabs fold; with more than three files, files start folded.
  const input = (file, [id, label, type]) => `<input type="${type}" data-file-input="${id}" data-file="${esc(file)}" value="${esc(inputsFor(file)[id] ?? '')}" placeholder="${label}" aria-label="${label} for ${esc(file)}" title="${label}: written into every row of this file" autocomplete="off" spellcheck="false">`;
  const tally = (records) => { const n = counts(records); return `<span class="tally">${plural(n.movedForward, 'row')}${n.leftOut ? ` · <span class="bad">${n.leftOut} left out</span>` : ''}</span>`; };
  // × drops a file from Export and the run; on a tab, leaves that tab out (ignored, as × in the rail).
  const dropX = (i, file) => `<button type="button" class="drop-x" data-drop-file="${i}" title="${esc(`Drop ${file} from Export and this run`)}" aria-label="Drop ${esc(file)}">×</button>`;
  const dropTab = (file, sheet) => `<button type="button" class="drop-x" data-drop-sheet="${esc(sheetKey(file, sheet))}" title="${esc(`Leave ${sheet} out of Export`)}" aria-label="Leave ${esc(sheet)} out">×</button>`;
  const fold = (key, open) => `<button type="button" class="fold" data-fold="${esc(key)}" aria-expanded="${open}" title="${open ? 'Fold' : 'Unfold'}">${open ? '▾' : '▸'}</button>`;
  const isOpen = (key, byDefault) => folds.get(key) ?? byDefault;
  const kept = (r) => r.records.filter((rec) => !isDropped(rec));
  $('approved-tree').innerHTML = files.map(({ file, i, results }) => {
    const fKey = `f|${file}`;
    const fOpen = isOpen(fKey, files.length <= 3);
    const one = state.files[i].results.length === 1 && results.length === 1 ? results[0] : null;
    const name = `<a href="#" class="file" data-open="${i}" data-sheet="${esc(results[0].sheet)}" title="${esc(`${file}\nOpen it at Review`)}">${esc(file)}</a>`;
    const head = `<div class="node-line file-line">${fold(fKey, fOpen)}${name}${tally(results.flatMap((r) => r.records))}` +
      `<span class="inputs">${INPUTS.map((x) => input(file, x)).join('')}</span>${dropX(i, file)}</div>`;
    if (!fOpen) return `<li class="file-node">${head}</li>`;
    if (one) return `<li class="file-node">${head}<ul class="providers">${providersHtml(kept(one))}</ul></li>`;
    return `<li class="file-node">${head}<ul class="sheets">${results.map((r) => {
      const sKey = `s|${sheetKey(file, r.sheet)}`;
      const sOpen = isOpen(sKey, true);
      return `<li class="sheet-node"><div class="node-line sheet-line">${fold(sKey, sOpen)}<span class="sheet"><span class="label">Sheet</span> ${esc(r.sheet)}</span>${tally(r.records)}${dropTab(file, r.sheet)}</div>` +
        (sOpen ? `<ul class="providers">${providersHtml(kept(r))}</ul>` : '') + '</li>';
    }).join('')}</ul></li>`;
  }).join('');
}

// Which files and tabs the user folded or unfolded ("f|file", "s|file|sheet" → open).
const folds = new Map();

// The rows as a tree, one line per thing: the provider (action, NPI, name, network tags, date), under it
// each billing entity it's sent with (name, TIN, type 2 NPI, then its address), and under that one
// line per practice location. The action and date sit on the provider when its rows agree, else on each
// location. The file and tab are the lines above; each location's rows are on hover.
const TREE_PROVIDERS = 200;
const DIR = { 1: 'dir', 0: 'no dir' };
function providersHtml(rows) {
  const v = (x, f) => x.values[f] ?? '';
  const join = (parts, sep = ' ') => parts.filter(Boolean).join(sep);
  const address = (x, g) => join([join([v(x, `${g}.address_1`), v(x, `${g}.address_2`)], ', '), v(x, `${g}.city`), join([v(x, `${g}.state`), v(x, `${g}.zip`)])], ', ');
  const tag = (text, title, cls = '') => (text ? `<span class="tag${cls ? ` ${cls}` : ''}" title="${esc(title)}">${esc(text)}</span>` : '');
  const action = (x) => v(x, 'network.action_type') || 'ADD';
  const badge = (a) => `<span class="badge ${a.toLowerCase()}">${esc(a)}</span>`;
  const date = (a, d) => (d ? `<span class="date">${a === 'TERM' ? 'term ' : 'eff '}${esc(d)}</span>` : '');
  const only = (list, f) => { const set = new Set(list.map(f)); return set.size === 1 ? [...set][0] : null; };
  const from = (rs) => esc(rs.map((r) => `${v(r, 'file.name')} › ${v(r, 'file.sheet')}, row ${r.row}`).join('\n'));
  const group = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };

  const providers = group(rows, (x) => v(x, 'provider.npi') || join([v(x, 'provider.last_name'), v(x, 'provider.first_name')]));

  const provider = (rs) => {
    const x = rs[0];
    const name = join([join([v(x, 'provider.first_name'), v(x, 'provider.middle_name'), v(x, 'provider.last_name'), v(x, 'provider.suffix')]), v(x, 'provider.degree')], ', ');
    const distinct = (f) => [...new Set(rs.map((r) => v(r, f)).filter(Boolean))];
    // Provider type and directory listing, when the roster has them.
    const tags = [...distinct('network.provider_type').map((t) => tag(t, 'Provider type')),
      ...distinct('network.show_in_dir').map((d) => tag(DIR[d] ?? d, d === '0' ? 'Not shown in the directory' : 'Shown in the directory', d === '0' ? 'off' : 'dir')),
      distinct('network.is_pcp').includes('1') ? tag('PCP', 'Primary care provider') : ''].join('');
    // One action and date for the provider when every row agrees; otherwise each location says its own.
    const a = only(rs, action);
    const d = a && only(rs, (r) => v(r, 'network.effective_date'));
    const loc = (ls) => {
      const y = ls[0];
      const primary = ls.some((r) => v(r, 'network.is_primary_location') === '1' || v(r, 'network.location_type') === 'Primary');
      const own = a ? '' : badge(only(ls, action) ?? 'mixed');
      const dd = d === null || d === undefined || !a ? only(ls, (r) => v(r, 'network.effective_date')) : '';
      return `<li class="loc" title="${from(ls)}"><span class="kind">practice</span>${own}<span class="addr">${esc(address(y, 'practice')) || '<span class="muted">no address</span>'}</span>` +
        `${primary ? tag('P', 'The provider\'s primary location', 'primary') : ''}${dd ? date(only(ls, action), dd) : ''}</li>`;
    };
    const bill = (bs) => {
      const y = bs[0];
      const ids = join([v(y, 'billing.tax_id') && `TIN ${v(y, 'billing.tax_id')}`, v(y, 'billing.npi') && `TYPE 2 NPI ${v(y, 'billing.npi')}`], ' · ');
      const addr = address(y, 'billing');
      // The billing address follows the TIN and type 2 NPI on the billing line, when there is one.
      return `<li class="bill"><span class="name">${esc(v(y, 'billing.legal_name')) || '<span class="muted">No billing name</span>'}</span>${ids ? `<span class="ids">${esc(ids)}</span>` : ''}` +
        `${addr ? `<span class="sep">·</span><span class="baddr" title="Billing address">${esc(addr)}</span>` : ''}<ul>` +
        [...group(bs, (r) => address(r, 'practice')).values()].map(loc).join('') + '</ul></li>';
    };
    return `<li class="prov"><div class="who">${a ? badge(a) : ''}${v(x, 'provider.npi') ? `<span class="npi">NPI ${esc(v(x, 'provider.npi'))}</span>` : ''}` +
      `<span class="name">${esc(name) || '<span class="muted">No name</span>'}</span>${tags ? `<span class="tags">${tags}</span>` : ''}${a && d ? date(a, d) : ''}</div>` +
      `<ul>${[...group(rs, (r) => [v(r, 'billing.tax_id'), v(r, 'billing.npi'), v(r, 'billing.legal_name'), address(r, 'billing')].join('|')).values()].map(bill).join('')}</ul></li>`;
  };
  return [...providers.values()].slice(0, TREE_PROVIDERS).map(provider).join('') +
    (providers.size > TREE_PROVIDERS ? `<li class="muted">+${providers.size - TREE_PROVIDERS} more providers: all of them are in the download.</li>` : '') ||
    '<li class="muted">No rows move forward.</li>';
}

// One file: named as its workbook would be (RM_<file>.xlsx); several: RM_<timestamp>.xlsx.
function downloadName(files, ext = 'csv') {
  if (files.length > 1) return `RM_${timestamp()}.${ext}`;
  const [{ file, results }] = files;
  return results.length === 1 ? outputName(results[0].file, ext) : `RM_${file.replace(/\.[^.]+$/, '').replace(/\s+/g, '')}.${ext}`;
}

$('step-approved').onclick = (e) => {
  const f = e.target.closest('[data-fold]');
  if (f) { folds.set(f.dataset.fold, f.getAttribute('aria-expanded') !== 'true'); return renderApproved(); }
  const drop = e.target.closest('[data-drop-file]');
  if (drop) {
    const name = state.files[+drop.dataset.dropFile]?.name;
    if (name) confirmDrop(name);
    return;
  }
  const tab = e.target.closest('[data-drop-sheet]');
  if (tab) { state.approved.delete(tab.dataset.dropSheet); state.ignored.add(tab.dataset.dropSheet); return go('approved'); }
  const open = e.target.closest('[data-open]');
  if (open) { e.preventDefault(); openFile(+open.dataset.open, open.dataset.sheet); }
};
// Typing a contract ID changes nothing on screen; it's written into the rows on download.
$('step-approved').oninput = (e) => {
  const el = e.target.closest('[data-file-input]');
  if (!el) return;
  const inputs = state.fileInputs.get(el.dataset.file) ?? state.fileInputs.set(el.dataset.file, { ...state.inputs }).get(el.dataset.file);
  inputs[el.dataset.fileInput] = el.value.trim();
};
$('step-approved').onchange = (e) => { if (e.target.closest('[data-file-input]')) renderApproved(); };

// The export: one CSV of every row moving forward from every file, contract ID written in. It opens
// with where it came from and when: `source` (Rostermapper.com) and `exported_at` (local time,
// YYYY-MM-DD HH:MM:SS), then the file fields; the sheet's line number (`row`) is left out.
export const SOURCE = 'Rostermapper.com';
const two = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
const quote = (s) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export function exportCsv(records, at = new Date()) {
  const [head, ...body] = recordRows(records);
  const keep = head.map((_, k) => k).filter((k) => head[k] !== 'row');
  const lines = [['source', 'exported_at', ...keep.map((k) => head[k])], ...body.map((r) => [SOURCE, stamp(at), ...keep.map((k) => r[k])])];
  return lines.map((l) => l.map(quote).join(',')).join('\r\n') + '\r\n';
}
const kept = (files) => files.flatMap((x) => x.results.flatMap((r) => r.records.filter((rec) => !isDropped(rec))));

// Export to CSV asks first: how many rows from how many files and sheets, the file's name, and any
// file without a contract ID. Export in the dialog saves it.
$('download-approved').onclick = () => {
  const files = approvedFiles();
  const rows = kept(files);
  if (!rows.length) return;
  const sheets = files.reduce((n, x) => n + x.results.length, 0);
  const left = counts(files.flatMap((x) => x.results.flatMap((r) => r.records))).leftOut;
  const noContract = files.filter((x) => !inputsFor(x.file)['network.contract_id']).length;
  $('export-summary').innerHTML = `<b>${plural(rows.length, 'row')}</b> from ${plural(files.length, 'file')} (${plural(sheets, 'sheet')})` +
    (left ? ` · <span class="bad">${left} left out</span>` : '');
  $('export-note').textContent = !noContract ? '' : noContract === files.length ? 'No contract ID typed (optional).' : `${noContract} of ${plural(files.length, 'file')} have no contract ID (optional).`;
  $('export-note').hidden = !noContract;
  $('export-name').textContent = downloadName(files);
  $('export-dialog').returnValue = '';
  $('export-dialog').showModal();
};
$('export-dialog').onclose = () => {
  if ($('export-dialog').returnValue !== 'export') return;
  const files = approvedFiles();
  const rows = kept(files);
  if (rows.length) download(exportCsv(rows), 'text/csv', downloadName(files));
};

// What a host gets from Send: per sheet approved, what the workbook holds as data. Records are every
// row, left-out ones included (each with the issues that dropped it), so the host can account for every
// line the sender sent; each carries file.name. The host answers { message?, open? }: open is a URL to go to next.
export function sendBody(files) {
  return {
    name: downloadName(files, 'xlsx'),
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
