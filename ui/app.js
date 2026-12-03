// Roster Mapper's UI, served by the CLI (rostermapper --ui [roster.xlsx]). A workbench: the rail on the
// left lists the files; the main pane shows New run (files and options), one file's Review, or Results
// (what the run did to every file, from the rail); the status bar at the bottom shows progress.
// Dropped files open straight at Review: the first one, while the rest run and wait in the rail.
//
// Every file runs through every step, as `rostermapper <files>` does (runSheets). A file opens at Review,
// its one page: its sheets along the top, its providers, locations and billing as a graph or table with
// the checks on each card, its issues with their fixes, and Mapping and Raw data as dialogs. Every change
// is recalculated live (automap on the open sheet). Download saves one workbook for the file.
// Files are read in this browser; only NPIs and addresses go out, to NPPES and the Census geocoder.
import { automap, detectHeaderRow, groupEntities, isDropped, parseMapping, readWorkbook, runSheets } from './rostermapper.js';
import { $, LOOKUP, esc, oneLine } from './lib.js';
import { SOURCES_KEY, allowedOption, state } from './state.js';
import { renderFiles, renderResults } from './results.js';
import { renderUpload } from './steps/upload.js';
import { renderMap } from './steps/map.js';
import { applyFixes } from './steps/standardize.js';
import { applyValidation, runChecks } from './steps/validate.js';
import { renderReview } from './steps/review.js';
import { renderFields } from './steps/fields.js';
import { renderApproved } from './approved.js';

// ─── Sources: which lookups may send data out ───────────────
export function setSource(kind, on) {
  state.sources[kind] = on;
  try { localStorage.setItem(SOURCES_KEY, JSON.stringify(state.sources)); } catch { /* not remembered */ }
  $(`use-${kind}`).checked = on;
  if (state.result) run(); // hides or shows that source's checks
  // Turned on with checks already run: look this source up now (the CLI's server keeps earlier answers).
  if (on && state.checked && !state.checking) runChecks([kind]);
}
for (const kind of ['nppes', 'census']) {
  $(`use-${kind}`).checked = state.sources[kind];
  $(`use-${kind}`).onchange = (e) => setSource(kind, e.target.checked);
}

// ─── Theme: dark unless switched to light, remembered in this browser ───
// Only when served on its own: a portal embedding Roster Mapper sets its own colours.
const THEME_KEY = 'rostermapper.theme';
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* not remembered */ }
  $('theme').textContent = theme === 'dark' ? '☀︎' : '☾';
  $('theme').title = theme === 'dark' ? 'Light mode' : 'Dark mode';
}
setTheme(document.documentElement.dataset.theme || 'dark');
$('theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

// ─── How it works ───────────────────────────────────────────
// One dialog for every step; it opens with the current step's section marked and in view.
$('how').onclick = () => {
  let on;
  $('how-dialog').querySelectorAll('[data-how]').forEach((s) => s.classList.toggle('on', s.dataset.how === state.step) && (on = s));
  $('how-dialog').showModal();
  on?.scrollIntoView({ block: 'nearest' });
};
$('how-dialog').onclick = (e) => { if (e.target === $('how-dialog')) $('how-dialog').close(); }; // click outside closes

// ─── Navigation ─────────────────────────────────────────────
// Views: upload (a new run's files and options), results, review (the file open) and approved.
const VIEWS = ['upload', 'results', 'review', 'approved'];
export function go(step) {
  if (step === 'review' && !state.result) step = 'upload';
  state.step = step;
  for (const s of VIEWS) $(`step-${s}`).hidden = s !== step;
  $('rail-new').toggleAttribute('aria-current', step === 'upload');
  $('rail-results').toggleAttribute('aria-current', step === 'results');
  $('rail-approved').toggleAttribute('aria-current', step === 'approved');
  render();
  // Lookups run the first time a sheet opens (answers the run already got are reused); "Re-run checks" repeats them.
  if (step === 'review' && !state.checked) { state.checked = true; runChecks(); }
}
$('rail-new').onclick = (e) => { e.preventDefault(); remember(); state.opening = null; closeFile(); go('upload'); };
$('rail-approved').onclick = (e) => { e.preventDefault(); remember(); go('approved'); };

// ─── Mapping and Raw data: dialogs over the file's page ─────
// The page behind recalculates with every change made in them.
export function openMap(field) {
  $('map-dialog').showModal();
  renderMap();
  const tr = field && document.querySelector(`#mapped tr[data-field="${CSS.escape(field)}"]`);
  if (!tr) return;
  tr.scrollIntoView({ block: 'center' });
  tr.classList.add('flash');
  setTimeout(() => tr.classList.remove('flash'), 1600);
}
$('open-map').onclick = () => openMap();
$('open-raw').onclick = () => { $('raw-dialog').showModal(); renderUpload(); $('raw').querySelector('tr.header')?.scrollIntoView({ block: 'center' }); };
for (const d of ['map-dialog', 'raw-dialog']) $(d).onclick = (e) => { if (e.target === $(d)) $(d).close(); }; // click outside closes

/** The status bar's left side: progress while something runs, else what the open view holds. */
export function status(text) {
  state.progress = text;
  renderStatus();
}

function renderStatus() {
  let text = state.progress;
  if (!text && state.step === 'results' && state.files.length) text = `Lookups: ${checkedWith()}`;
  // On Review the sheet's figures are at the top of the page: the bar only shows progress.
  $('status').textContent = text;
}

// ─── Loading ────────────────────────────────────────────────
// The CLI passes the files and flags it was given; with none, the user starts at Upload.
// The page's query string goes to every host route, so a host can say which roster to open
// (index.html?attachment=…): the CLI has one session and ignores it.
export const host = (route) => route + location.search;
async function boot() {
  const session = await (await fetch(host('session'))).json();
  state.send = session.send?.label ? session.send : null;
  state.action = session.action ?? '';
  state.category = session.category ?? ''; // from --category; not shown, written into the export
  state.effectiveDate = session.effectiveDate ?? '';
  $('action').value = state.action;
  state.inputs = { ...session.inputs }; // each file's contract ID until one is typed on Export
  // --allow: added to the values allowed in this browser, for this session.
  for (const [f, list] of Object.entries(session.allowed ?? {})) for (const v of list) (state.allowed.get(f) ?? state.allowed.set(f, new Set()).get(f)).add(v);
  // --no-nppes / --no-census win for this session; the boxes still change them (and save).
  for (const kind of ['nppes', 'census']) if (session[kind] === false) { state.sources[kind] = false; $(`use-${kind}`).checked = false; }
  // A host's own site: the title links back to it.
  if (session.home) {
    $('home').href = session.home;
    $('home').title = 'Back to the site';
    $('home').append($('title-text'));
    $('home').hidden = false;
  }
  // A host's sample rosters: cards to drag onto the drop zone (the host answers file?sample=… with each).
  if (session.samples?.length) {
    $('samples').hidden = false;
    $('sample-cards').innerHTML = session.samples.map((s) =>
      `<div class="sample-card" draggable="true" tabindex="0" data-sample="${esc(s.file)}" title="${esc((s.note ?? s.file).replace(/; /g, '\n'))}">` +
      `<span class="sample-ext">${esc(s.file.split('.').pop())}</span><b>${esc(s.title ?? s.file)}</b><small>${esc(s.file)}</small></div>`).join('');
  }
  if (session.mappingName) loadMapping(session.mappingName, await (await fetch(host('mapping'))).arrayBuffer());
  if (!session.name) return go('upload');
  // The CLI sends the roster already read and SSN-redacted (JSON), never the raw file. Another host
  // may send the file's bytes instead (xlsx, xls or csv): read here like an upload, SSNs removed as read.
  const revive = (_, v) => (v && typeof v === 'object' && '$date' in v ? new Date(v.$date) : v);
  const res = await fetch(host('file'));
  if (!res.ok) throw new Error(`the roster (${res.status})`);
  const sheets = /json/.test(res.headers.get('content-type') ?? '') ? JSON.parse(await res.text(), revive) : readWorkbook(await res.arrayBuffer());
  state.files = [{ name: session.name, read: async () => sheets, status: 'waiting' }];
  // One file from the command line: run it, then open it at the sheet and header row it was given.
  await runFiles({ open: true, sheet: session.sheet, headerRow: session.headerRow });
}
boot().catch((e) => { document.querySelector('.rm-main').insertAdjacentHTML('afterbegin', `<p class="rm-note">Could not start: ${esc(e.message)}. Is the CLI still running?</p>`); });

$('file').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
// A folder: its own files, not its subfolders' (as the CLI reads one).
$('folder').onchange = (e) => { addFiles([...e.target.files].filter((f) => f.webkitRelativePath.split('/').length === 2)); e.target.value = ''; };
const drop = $('drop');
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = async (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const sample = e.dataTransfer.getData(SAMPLE_TYPE);
  if (sample) addSample(sample);
  else addFiles(await droppedFiles(e.dataTransfer));
};

// Sample cards: dragged onto the drop zone, they run as if the file itself was dropped. Enter on a
// focused card does the same, for the keyboard.
const SAMPLE_TYPE = 'application/x-rostermapper-sample';
async function addSample(name) {
  $('drop-title').textContent = `Fetching ${name}…`;
  $('drop-hint').textContent = '';
  try {
    const res = await fetch(`file?sample=${encodeURIComponent(name)}`);
    if (!res.ok) throw new Error(`the host answered ${res.status}`);
    addFiles([new File([await res.blob()], name)]);
  } catch (e) {
    $('drop-title').textContent = `Couldn't fetch ${name}`;
    $('drop-hint').textContent = e.message;
  }
}
$('sample-cards').ondragstart = (e) => {
  const card = e.target.closest('[data-sample]');
  if (!card) return;
  e.dataTransfer.setData(SAMPLE_TYPE, card.dataset.sample);
  e.dataTransfer.effectAllowed = 'copy';
  card.classList.add('dragging');
  drop.classList.add('target');
};
$('sample-cards').ondragend = (e) => {
  e.target.closest('[data-sample]')?.classList.remove('dragging');
  drop.classList.remove('target', 'over');
};
$('sample-cards').onkeydown = (e) => {
  const card = e.target.closest('[data-sample]');
  if (card && e.key === 'Enter') addSample(card.dataset.sample);
};
$('mapping').onchange = async (e) => {
  const f = e.target.files[0];
  if (f) loadMapping(f.name, await f.arrayBuffer());
};
$('mapping-clear').onclick = () => { state.mapping = null; $('mapping').value = ''; run(); renderUpload(); };
$('action').onchange = (e) => { state.action = e.target.value; run(); };
$('hdr-reset').onclick = () => setHeaderRow(state.autoRow);

// readWorkbook removes SSNs as it reads, so they never reach the page's state or screen.
function loadSheets(name, sheets, sheet, headerRow) {
  state.name = name;
  state.sheets = sheets.filter((s) => s.rows.length);
  document.title = `${name} · Roster Mapper`;
  const first = state.sheets.find((s) => s.name === sheet) ?? state.sheets[0];
  if (!first) { state.result = null; state.rows = []; return go('upload'); }
  pickSheet(first.name, headerRow);
}

function loadMapping(name, bytes) {
  const rows = readWorkbook(bytes)[0]?.rows ?? [];
  state.mapping = { name, ...parseMapping(rows) };
  run();
}

// What was done on each sheet (suggestions used, values typed, the header row) and its result, so
// switching sheets keeps it and Download has every sheet as left: "file|sheet" → choices and result.
export const sheetMemo = new Map();
export function remember() {
  if (!state.result || !state.sheet) return;
  const { accepted, declined, fixes, checked, headerRow } = state;
  sheetMemo.set(`${state.name}|${state.sheet}`, { accepted, declined, fixes, checked, headerRow, result: { ...state.result, sheet: state.sheet } });
}

/** Open a sheet of the file open, as it was left. Call remember() first when leaving another sheet. */
export function pickSheet(name, headerRow) {
  const m = sheetMemo.get(`${state.name}|${name}`);
  state.sheet = name;
  state.accepted = m?.accepted ?? new Map(); // accepted suggestions belong to one sheet's rows
  state.declined = m?.declined ?? new Set();
  state.fixes = m?.fixes ?? new Map(); // and so do values fixed by hand
  state.checks = new Map();
  state.checked = m?.checked ?? false;
  state.rows = state.sheets.find((s) => s.name === name).rows;
  state.autoRow = detectHeaderRow(state.rows);
  state.selected = null;
  setHeaderRow(headerRow ?? m?.headerRow ?? state.autoRow);
}

export function setHeaderRow(r) {
  state.headerRow = Math.max(0, Math.min(r, state.rows.length - 1));
  run();
}

// Recalculate the open sheet from the current choices: every step, live.
export function run() {
  if (!state.rows.length) return go(state.step);
  const options = {
    headerRow: state.headerRow, fileName: state.name, sheetName: state.sheet,
    overrides: overrides(), unmapped: [...state.cleared], constants: { ...state.constants }, allowed: allowedOption(), ...(state.effectiveDate && { effectiveDate: state.effectiveDate }), ...(state.action && { action: state.action }), ...(state.category && { category: state.category }),
  };
  state.result = automap(state.rows, options); // always cleaned: these values move forward
  // The mapping before any change made on the Map step: its scores order each field's likely columns, so
  // picking one doesn't reshuffle them. Recomputed only when the sheet or the file's mapping changes.
  const baseKey = JSON.stringify([state.name, state.sheet, state.headerRow, state.action, state.category, state.mapping?.name ?? '']);
  if (state.baseKey !== baseKey) {
    state.baseline = Object.keys(state.edits).length || state.cleared.size ? automap(state.rows, { ...options, overrides: state.mapping?.overrides ?? {}, unmapped: [] }) : state.result;
    state.baseKey = baseKey;
  }
  state.raw = null; // as written, for an edit's "was": computed when asked (see rawRecords)
  state.options = options;
  applyFixes();
  applyValidation(); // accepted suggestions, and failures from Validate's checks, as issues
  state.byRow = new Map(state.result.records.map((r, i) => [r.row, { clean: r, get raw() { return rawRecords()[i]; } }]));
  // The pinned card, by its first row, so it stays pinned when its place in the list moves.
  const LIST = { provider: 'providers', practice: 'locations', billing: 'billing' };
  const pin = state.selected && { kind: state.selected.kind, row: state.kept?.[LIST[state.selected.kind]][state.selected.i]?.rows[0] };
  state.entities = groupEntities(state.result.records); // every row, so a dropped one can be fixed
  state.kept = groupEntities(state.result.records.filter((r) => !isDropped(r))); // Review: only rows that move forward
  const i = pin ? state.kept[LIST[pin.kind]].findIndex((e) => e.rows.includes(pin.row)) : -1;
  state.selected = i >= 0 ? { kind: pin.kind, i } : null;
  state.hovered = null;
  go(state.step);
}

// The records as written, uncleaned. Half the work of run(), so done only when the view asks.
function rawRecords() {
  state.raw ??= automap(state.rows, { ...state.options, clean: false });
  return state.raw.records;
}

// The mapping file's overrides with the changes made in Mapping on top.
export const overrides = () => ({ ...state.mapping?.overrides, ...state.edits });

export function render() {
  renderUpload();
  renderBanner();
  renderFiles();
  renderStatus();
  if (state.step === 'results') return renderResults();
  if (state.step === 'approved') return renderApproved();
  if (!state.result || state.step !== 'review') return;
  renderReview();
  if ($('map-dialog').open) renderMap();
  if ($('fields-dialog').open) renderFields();
}

// A one-line notice above the view when the sheet likely needs a transform (several addresses per
// row, …). Detection only: the Transform step isn't built yet.
function renderBanner() {
  const hints = (state.step === 'review' && state.result?.transforms) || [];
  const banner = $('transform-banner');
  banner.hidden = !hints.length;
  if (!hints.length) return;
  const { columns } = state.result;
  banner.innerHTML = hints.map((t) => `<b>Likely needs a transform.</b> ${esc(t.message)}`).join('<br>');
  banner.title = hints.map((t) => `Address blocks, by column: ${t.columns.map((i) => `${columns[i].letter} ${oneLine(columns[i].header)}`).join(', ')}`).join('\n');
}

// ─── Files and runs ─────────────────────────────────────────
const isRoster = (name) => /\.(xlsx|xls|csv)$/i.test(name) && !/^(~\$|\.|RM_)/.test(name) && name !== 'summary.xlsx';

export const checkedWith = () => ['nppes', 'census'].filter((k) => state.sources[k]).map((k) => (k === 'nppes' ? 'NPPES' : 'Census')).join(', ') || 'no lookups';
const two = (n) => String(n).padStart(2, '0');
export const timestamp = (d = new Date()) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;


// Files and folders dropped: a folder's own files, not its subfolders'. Entries must be taken before any await.
async function droppedFiles(dt) {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...dt.files];
  const file = (entry) => new Promise((done, fail) => entry.file(done, fail));
  const files = [];
  for (const entry of entries) {
    if (entry.isFile) files.push(await file(entry));
    else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (let batch; (batch = await new Promise((done, fail) => reader.readEntries(done, fail))).length; ) {
        for (const e of batch) if (e.isFile) files.push(await file(e));
      }
    }
  }
  return files;
}

// New files join the list (one dropped again replaces its old copy), and run; the rest keep their results.
function addFiles(list) {
  const files = list.filter((f) => isRoster(f.name)).sort((a, b) => a.name.localeCompare(b.name));
  if (!files.length) {
    if (list.length) { $('drop-title').textContent = 'No roster files there'; $('drop-hint').textContent = 'xlsx, xls or csv'; }
    return;
  }
  const names = new Set(files.map((f) => f.name));
  // A file dropped again starts over: its sheets' choices and approvals go.
  for (const key of [...sheetMemo.keys()]) if (names.has(key.split('|')[0])) sheetMemo.delete(key);
  for (const key of [...state.approved]) if (names.has(key.split('|')[0])) state.approved.delete(key);
  state.files = [...state.files.filter((f) => !names.has(f.name)),
    ...files.map((f) => ({ name: f.name, read: async () => readWorkbook(await f.arrayBuffer()), status: 'waiting' }))];
  runFiles({ open: true, only: names });
}

// Clear all: no files, nothing open, back to New run.
$('clear-files').onclick = () => {
  state.runToken = {}; // stops a run in progress
  state.files = [];
  state.ignored = new Set();
  state.approved = new Set();
  state.fileInputs = new Map();
  sheetMemo.clear();
  closeFile();
  go('upload');
};

/** × on a file (sidebar or Export): asks, then drops it. */
export function confirmDrop(name) {
  if (confirm(`Remove ${name}? Its sheets and anything in Export from it go; drop the file again to bring it back.`)) dropFile(name);
}

/** Drop one file from the run: its sheets, choices and contract ID go; the file open moves along. */
export function dropFile(name) {
  const i = state.files.findIndex((f) => f.name === name);
  if (i < 0) return;
  state.files.splice(i, 1);
  for (const set of [state.approved, state.ignored]) for (const key of [...set]) if (key.split('|')[0] === name) set.delete(key);
  for (const key of [...sheetMemo.keys()]) if (key.split('|')[0] === name) sheetMemo.delete(key);
  state.fileInputs.delete(name);
  if (state.current === i) closeFile();
  else if (state.current > i) state.current -= 1;
  if (!state.files.length) return go('upload');
  if (state.step !== 'review' || state.current >= 0) return go(state.step);
  // The open file went: open the next with a sheet to review, else Export.
  const pending = (f) => f.status === 'done' && f.results.some((r) => !state.approved.has(`${f.name}|${r.sheet}`) && !state.ignored.has(`${f.name}|${r.sheet}`));
  const k = state.files.findIndex(pending);
  if (k >= 0) return openFile(k);
  go(state.approved.size ? 'approved' : 'upload');
}

// No file open (Results shows them all; New run starts another).
function closeFile() {
  Object.assign(state, { result: null, rows: [], name: '', sheet: '', current: -1 });
  for (const d of ['map-dialog', 'raw-dialog', 'fields-dialog']) $(d).close();
  $('drop-title').textContent = 'Drop roster files or a folder';
  $('drop-hint').textContent = 'or click to browse · xlsx, xls, csv';
  document.title = 'Roster Mapper';
}

// Open one of the files at Review, at a sheet (default: its first), as it was left.
export async function openFile(i, sheet, headerRow) {
  remember();
  const f = state.files[i];
  let sheets;
  try { sheets = await f.read(); } catch (e) {
    Object.assign(f, { status: 'error', error: e.message });
    closeFile();
    $('drop-title').textContent = `Can't open ${f.name}`;
    $('drop-hint').textContent = e.message;
    return go('upload');
  }
  state.current = i;
  state.step = 'review';
  loadSheets(f.name, sheets, sheet, headerRow);
}

// Every step on every file, one file at a time, as the CLI's run does (runSheets: lookups 4 at a time,
// trusted fixes applied, NPPES's verdicts as issues). A newer run stops an older one.
// From a drop (`open`), the run waits on New run and the first file to finish opens at Review (at
// `sheet` and `headerRow` when given); the rest keep running behind it and wait in the rail. Once one
// has opened, or the user has moved on (opened a file, Results, New run), nothing else opens.
// Without `open` (Run again on Results) the run shows on Results.
// `only`: the names of the files to run (a drop); the others keep their results, but any a stopped run
// left unfinished run again. Without it every file runs afresh.
export async function runFiles({ open = false, sheet, headerRow, only } = {}) {
  const token = (state.runToken = {});
  for (const f of state.files) {
    if (only && !only.has(f.name) && f.status === 'done') continue;
    Object.assign(f, { status: 'waiting', results: undefined, error: undefined });
  }
  if (!only) { sheetMemo.clear(); state.approved = new Set(); } // a new run starts every sheet afresh
  closeFile();
  if (!open) {
    go('results');
    return runAll(token);
  }
  state.opening = token;
  go('upload');
  return runAll(token, sheet, headerRow);
}

// Waiting for this run's first file to open: still on New run, and the user hasn't left it since.
const waiting = (token) => state.opening === token && state.current === -1 && state.step === 'upload';

async function runAll(token, sheet, headerRow) {
  const todo = state.files.filter((f) => f.status === 'waiting');
  for (const [k, f] of todo.entries()) {
    const i = state.files.indexOf(f);
    if (state.runToken !== token) return;
    if (i < 0) continue; // removed from the sidebar while waiting
    f.status = 'running';
    if (waiting(token)) {
      const left = todo.length - k - 1;
      $('drop-title').textContent = `Reading ${f.name}…`;
      $('drop-hint').textContent = left ? `then ${left} more` : '';
    }
    render();
    try {
      const results = (await runSheets(f.name, await f.read(), {
        overrides: state.mapping?.overrides ?? {}, allowed: allowedOption(),
        ...(state.effectiveDate && { effectiveDate: state.effectiveDate }), ...(state.action && { action: state.action }), ...(state.category && { category: state.category }),
        sources: state.sources, lookup: LOOKUP, lookups: state.lookups,
        progress: (done, total) => state.runToken === token && status(`${f.name}: checking ${done} of ${total}…`),
      })).filter((r) => r.records.length);
      if (!results.length) throw new Error('No data in this file.');
      Object.assign(f, { status: 'done', results });
    } catch (e) {
      Object.assign(f, { status: 'error', error: e.message });
    }
    if (state.runToken !== token) return;
    state.progress = '';
    if (f.status === 'done' && waiting(token)) {
      state.opening = null;
      await openFile(i, sheet, headerRow);
    } else render();
  }
  // Every file failed: say so where the drop was.
  if (waiting(token) && state.files.every((f) => f.status === 'error')) {
    $('drop-title').textContent = state.files.length > 1 ? 'None of these files could be read' : `Can't read ${state.files[0].name}`;
    $('drop-hint').textContent = state.files.length > 1 ? 'Click one in the list for why' : state.files[0].error;
  }
}
