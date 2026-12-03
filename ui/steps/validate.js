// Checks: look up NPIs and addresses, draw each entity's checks as a card (Review's graph and table),
// accept or undo suggestions. A run does the same in one go (validateRecords), applying only trusted fixes.
import { NUCC, RANK, applyDropRules, checkIssues, lookupAll, lookupTargets, recordChecks } from '../rostermapper.js';
import { $, LOOKUP, esc, plural } from '../lib.js';
import { SOURCE_NAME, state } from '../state.js';
import { render, run, setSource, status } from '../app.js';
import { srcOf } from './entities.js';
// Only outside sources: NPPES and Census lookups, through the CLI's server (checks a value can fail
// on its own, like the NPI check digit, are Standardize's). A suggestion can be accepted per cell ("Use"); accepted
// values replace the cleaned ones for that entity's rows and move forward.
// Every check for one record's values: field → its checks, worst first (see checks.ts).
const checksFor = (values) => recordChecks(values, state.lookups, state.sources);

// Apply accepted suggestions and replace "invalid" and "warning" issues with the current checks'.
// A check that drops the row (wrong NPI) drops it from the export too.
// Checks run on the values before acceptance, so the lookups they used stay the same.
export function applyValidation() {
  state.checks = new Map();
  state.before = new Map();
  for (const r of state.result.records) {
    const before = { ...r.values };
    state.before.set(r.row, before);
    for (const [f, acc] of state.accepted.get(r.row) ?? []) r.values[f] = acc.value;
    const checks = checksFor(before);
    for (const f of (state.accepted.get(r.row) ?? new Map()).keys()) checks.delete(f);
    state.checks.set(r.row, checks);
    r.issues = r.issues.filter((i) => i.kind !== 'invalid' && i.kind !== 'warning' && !(i.kind === 'missing' && r.values[i.field]) && !(i.kind === 'format' && state.accepted.get(r.row)?.has(i.field)));
    r.issues.push(...checkIssues(checks));
    applyDropRules(r, state.result.file.category);
  }
}

// Cards: one per provider, location and billing entity, in its colour, showing only the values that
// get checked. Each checked value is highlighted with its result (hover for the source). One mark per
// card (its worst check; hover for all of them). Problems are listed in the card, each with "Use"
// when the source suggests a value.
const ACRONYMS = { npi: 'NPI', tax_id: 'Tax ID', zip: 'ZIP', address_1: 'Address', address_2: 'Address line 2', taxonomy_1: 'Taxonomy', taxonomy_2: 'Taxonomy 2', legal_name: 'Legal name', license_number: 'License', first_name: 'First name', middle_name: 'Middle name', last_name: 'Last name' };
const LABEL = (f) => { const n = f.split('.')[1]; return ACRONYMS[n] ?? n[0].toUpperCase() + n.slice(1).replace(/_/g, ' '); };
export const MARK = { ok: '✓', suggest: '⚠', warn: '⚠', fail: '✕', skip: '·' };
// The NPPES NPI Registry's page for an NPI, linked from every NPI on a card.
export const npiUrl = (npi) => `https://npiregistry.cms.hhs.gov/provider-view/${encodeURIComponent(npi)}`;
// A card reads like an address label: no field labels where the value says what it is, a tiny tag
// where it doesn't (NPI, TIN, LIC), blanks left out. A rule splits who or where it is from the rest.
// Each value shows its state in how it's written:
//   confirmed   green with ✓ (a source agreed, or a value accepted or filled in from one; ↺ on hover)
//   suggestion  amber, followed by the source's value as a chip: click it to use it
//   problem     red (a value that can't be cleaned, or a source that disagrees with no fix)
//   not checked plain: no source looks at this value, or the lookups haven't run
//   missing     a dashed "+ ZIP" chip where the value goes: click to add it
// A part is a field, with the text before it (default " · ") and an optional tag.
const P = (f, sep = ' · ', tag = '') => ({ f, sep, tag });
const NAME = [P('provider.first_name', ''), P('provider.middle_name', ' '), P('provider.last_name', ' '), P('provider.degree', ', ')];
const ADDRESS_LINES = (k) => [[P(`${k}.address_1`, '')], [P(`${k}.address_2`, '')], [P(`${k}.city`, ''), P(`${k}.state`, ', '), P(`${k}.zip`, ' ')]];
// A taxonomy line: the code (checked like any value; its format says what it is) and the specialty it stands for in
// words: the sender's specialty for the first code, else NUCC's name for it.
const taxonomy = (n) => (values, ctx) => {
  const f = `provider.taxonomy_${n}`;
  const code = lineHtml('provider', [P(f, '')], ctx);
  if (!code) return '';
  const name = (n === 1 && values['provider.specialty_1']) || NUCC[values[f]];
  return `<span class="tax${n > 1 ? ' tax2' : ''}">${code}${name ? ` <span class="spec" title="${esc(name)}">${esc(name)}</span>` : ''}</span>`;
};
const CARD = {
  provider: {
    fields: ['provider.npi', 'provider.first_name', 'provider.middle_name', 'provider.last_name', 'provider.degree', 'provider.gender', 'provider.taxonomy_1', 'provider.taxonomy_2', 'provider.license_number', 'provider.dea_number', 'provider.specialty_1'],
    title: NAME,
    // NPI, then each taxonomy code with its specialty in words.
    blocks: [[[P('provider.npi', '', 'NPI')], taxonomy(1), taxonomy(2)], [[P('provider.gender', ''), P('provider.license_number', ' · ', 'LIC'), P('provider.dea_number', ' · ', 'DEA')]]],
  },
  practice: {
    fields: ['practice.address_1', 'practice.address_2', 'practice.city', 'practice.state', 'practice.zip'],
    title: (v) => v['practice.location_name'] || v['practice.dba'] || '', // none: N/A
    blocks: [ADDRESS_LINES('practice')],
  },
  billing: {
    fields: ['billing.legal_name', 'billing.tax_id', 'billing.npi', 'billing.address_1', 'billing.address_2', 'billing.city', 'billing.state', 'billing.zip'],
    title: [P('billing.legal_name', '')],
    blocks: [[[P('billing.tax_id', '', 'TIN'), P('billing.npi', ' ', 'NPI TYPE II')]], ADDRESS_LINES('billing')],
  },
};
const CARD_KINDS = [
  ['provider', 'Providers', () => state.entities.providers],
  ['practice', 'Practice locations', () => state.entities.locations],
  ['billing', 'Billing', () => state.entities.billing],
];
const problem = (s) => s === 'fail' || s === 'suggest' || s === 'warn';
const npiLink = (value, html) => `<a class="npi" href="${npiUrl(value)}" target="_blank" rel="noopener" title="Open in the NPPES NPI Registry">${html}</a>`;
const SHORT = { address_1: 'street', address_2: 'line 2', zip: 'ZIP', npi: 'NPI', tax_id: 'TIN', taxonomy_1: 'taxonomy', legal_name: 'legal name', license_number: 'license', last_name: 'last name', first_name: 'first name' };
const shortLabel = (f) => { const n = f.split('.')[1]; return SHORT[n] ?? n.replace(/_/g, ' '); };
const ADDRESS_PART = /\.(address_1|address_2|city|state|zip)$/;
const useChip = (f, rows, c, label) => `<button class="sugg" data-use="${f}" data-rows="${rows.join(',')}" data-value="${esc(c.suggestion)}" data-also="${esc(JSON.stringify(c.also ?? {}))}" data-source="${esc(c.source)}" title="${esc(`${c.source}: ${c.detail}\nClick to use it`)}">${label}</button>`;

// One value as the card shows it, with its state; `item` is its check or accepted suggestion.
function fieldHtml(kind, f, value, item, mark, rows, missing) {
  const key = rows.join(',');
  const c = item?.check;
  const offer = c && !item.acc && c.suggestion !== undefined && (c.status === 'suggest' || c.status === 'fail' || c.status === 'warn');
  const theirs = offer ? esc([c.suggestion, ...Object.values(c.also ?? {})].join(' / ')) : '';
  if (!value) {
    if (offer) return useChip(f, rows, c, `+ ${theirs}`); // a blank a source can fill
    if (!missing) return '';
    // An address part opens the whole address to edit; anything else, its own input.
    if (ADDRESS_PART.test(f)) return `<button class="add" data-edit-address="${kind}|${key}" title="Missing: add the address">+ ${esc(shortLabel(f))}</button>`;
    if (state.editing === `${f}|${key}`) return editControl(f, rows, '');
    return `<button class="add" data-edit="${esc(`${f}|${key}`)}" title="Missing: type it for ${plural(rows.length, 'row')}">+ ${esc(shortLabel(f))}</button>`;
  }
  const npi = f.endsWith('.npi') && /^\d{10}$/.test(value);
  const wrap = (cls, tip) => { const span = `<span class="v ${cls}" title="${esc(tip)}">${esc(value)}</span>`; return npi ? npiLink(value, span) : span; };
  if (item?.acc) {
    const was = state.before.get(item.row)?.[f];
    const tip = item.acc.auto ? (was ? `Changed by ${item.acc.source}: ${changeText(item)}` : `Filled in from ${item.acc.source}`) : `Accepted from ${item.acc.source}`;
    return wrap('ok', tip) + `<button class="undo" data-undo="${f}" data-rows="${key}" title="${esc(`Undo: put back ${was || 'the blank'}`)}">↺</button>`;
  }
  if (offer) return wrap(c.status === 'fail' ? 'fail' : 'suggest', `${c.source}: ${c.detail}`) + useChip(f, rows, c, `→ ${theirs}`);
  if (mark?.status === 'fail' && !c) { // not cleaned: fix it by typing
    if (state.editing === `${f}|${key}`) return editControl(f, rows, value);
    return `<button class="v fail fixable" data-edit="${esc(`${f}|${key}`)}" title="${esc(`${mark.tip}\nClick to fix`)}">${esc(value)}</button>`;
  }
  if (c?.status === 'ok') return wrap('ok', `${c.source}: ${c.detail}`);
  if (c && problem(c.status)) return wrap(c.status === 'fail' ? 'fail' : 'suggest', `${c.source}: ${c.detail}`);
  return wrap('unchecked', c?.status === 'skip' ? `${c.source}: ${c.detail}` : 'Not checked against a source');
}

// A line's parts, blanks left out with their separator; '' when nothing in it shows. When every value
// in it is confirmed, the line gets one ✓ at its end rather than one per value.
function lineHtml(kind, parts, ctx) {
  let out = '';
  let n = 0, ok = 0;
  for (const p of parts) {
    const html = fieldHtml(kind, p.f, ctx.values[p.f], ctx.byField.get(p.f), ctx.marks.get(p.f), ctx.rows, ctx.blanks.has(p.f));
    if (!html) continue;
    n++;
    if (/^(<a [^>]*>)?<span class="v ok"/.test(html)) ok++;
    out += (out ? p.sep : '') + (p.tag ? `<span class="tag">${p.tag}</span>` : '') + html;
  }
  return n > 1 && ok === n ? `<span class="all-ok">${out}<span class="tick">✓</span></span>` : out;
}

// One entity's checks: its values (first non-empty per field, as elsewhere), each checked field's
// check or accepted suggestion, its worst status, and a highlight per value. Values Standardize
// couldn't clean are highlighted too, so one card shows both steps.
function entityChecks(kind, entity) {
  const card = CARD[kind];
  const values = {};
  const items = [];
  for (const f of [...card.fields, `${kind}.address_2`, `${kind}.location_name`, `${kind}.dba`]) {
    const r = srcOf(entity, f)?.clean;
    values[f] = r?.values[f] ?? '';
    if (!card.fields.includes(f) || !r) continue;
    const acc = state.accepted.get(r.row)?.get(f);
    const check = state.checks.get(r.row)?.get(f)?.[0];
    if (acc || check) items.push({ f, row: r.row, value: values[f], acc, check });
  }
  const status = items.reduce((worst, i) => (i.acc ? worst : !worst || RANK[i.check.status] < RANK[worst] ? i.check.status : worst), null);
  // A value filled in or changed on its own (a taxonomy or legal name from NPPES, a Census city) is
  // green, so it can be reviewed; a suggestion still waiting for "Use" stays orange.
  const autoTip = (i) => state.before.get(i.row)?.[i.f] ? `Auto-changed from ${i.acc.source}: ${changeText(i)}` : `Auto-filled from ${i.acc.source} (the roster had none)`;
  const marks = new Map(items.map((i) => [i.f, i.acc
    ? i.acc.auto ? { status: 'filled', tip: autoTip(i) } : { status: 'ok', tip: `Accepted from ${i.acc.source}` }
    : { status: i.check.status, tip: `${i.check.source}: ${i.check.detail}` }]));
  for (const [f, a] of state.accepted.get(entity.rows[0]) ?? []) if (a.with) marks.set(f, a.auto ? { status: 'filled', tip: `Auto-filled from ${a.source}` } : { status: 'ok', tip: `Accepted from ${a.source}` });
  const formats = [];
  for (const f of card.fields) {
    const issue = srcOf(entity, f)?.clean.issues.find((i) => i.field === f && i.kind === 'format');
    if (issue && !marks.get(f)) { marks.set(f, { status: 'fail', tip: issue.message }); formats.push({ f, issue }); }
  }
  return { values, items, status: formats.length ? 'fail' : status, marks, formats };
}

// What the entity's rows ask of the network: ADD (the default, not shown), UPDATE or TERM, when, as
// what type of provider, and whether it's listed in the directory. Across its rows: each distinct value.
const distinct = (rows, f) => [...new Set(rows.map((r) => state.byRow.get(r)?.clean.values[f]).filter(Boolean))];
export function networkOf(rows) {
  const actions = rows.map((r) => state.byRow.get(r)?.clean.values['network.action_type'] || 'ADD');
  const term = actions.filter((a) => a === 'TERM').length;
  const update = actions.filter((a) => a === 'UPDATE').length;
  return { list: rows, rows: rows.length, term, update, dates: distinct(rows, 'network.effective_date'), types: distinct(rows, 'network.provider_type'), dir: distinct(rows, 'network.show_in_dir') };
}
/** The action as a badge: nothing for ADD; TERM (or UPDATE) when every row asks it, "part TERM" when some do. */
export function actionBadge(n) {
  if (n.term) return `<span class="badge term" title="${esc(n.term === n.rows ? 'Every row terminates' : `${n.term} of ${n.rows} rows terminate`)}">${n.term === n.rows ? 'TERM' : 'part TERM'}</span>`;
  if (n.update) return `<span class="badge update" title="${esc(`${n.update} of ${n.rows} rows update`)}">${n.update === n.rows ? 'UPDATE' : 'part UPDATE'}</span>`;
  return '';
}
const DIR = { 1: true, Y: true, YES: true, TRUE: true, 0: false, N: false, NO: false, FALSE: false };
/**
 * What the network gets, for a card's top-right corner: the action (TERM or UPDATE; ADD isn't shown),
 * the provider type and directory listing as tags, and under them the effective (or term) date.
 */
export function networkMeta(n, { action = true, details = true } = {}) {
  const dir = n.dir.map((d) => DIR[String(d).toUpperCase()]);
  const tags = [action && actionBadge(n),
    details && n.types.map((t) => `<span class="tag ptype" title="Provider type">${esc(t)}</span>`).join(''),
    details && dir.length ? (dir.every((d) => d === false) ? '<span class="tag dir off" title="Not shown in the directory">no dir</span>'
      : `<span class="tag dir" title="${esc(dir.some((d) => d === false) ? 'Shown in the directory for some rows' : 'Shown in the directory')}">dir</span>`) : ''].filter(Boolean).join('');
  // The date is typed over in place (every row of the card): a date box while editing.
  const key = `network.effective_date|${n.list.join(',')}`;
  const label = n.term === n.rows ? 'Term date' : 'Effective date';
  const date = !details ? '' : state.editing === key
    ? `<input type="date" class="fix date" data-editing="${esc(key)}" value="${esc(n.dates[0] ?? '')}" aria-label="${label}">`
    : n.dates.length
      ? `<button class="date" data-edit="${esc(key)}" title="${esc(`${label}: ${n.dates.join(', ')}\nClick to change`)}">${n.term === n.rows ? 'term ' : ''}${esc(n.dates[0])}${n.dates.length > 1 ? ` +${n.dates.length - 1}` : ''}</button>`
      : `<button class="add" data-edit="${esc(key)}" title="No ${label.toLowerCase()}: click to add one">+ ${n.term === n.rows ? 'term' : 'eff'} date</button>`;
  return tags || date ? `<span class="meta"><span class="meta-tags">${tags}</span>${date}</span>` : '';
}

// An address is one lookup with one answer, so it gets one verdict, not one per part:
//   ok        the geocoder found it: the address in green, one ✓; when its spelling was applied
//             (city, ZIP, a suite moved to line 2), one ↺ puts the whole address back (hover: what changed)
//   suggest   found, with differences not applied (undone before): one chip with the geocoder's
//             address; click to use all of it
//   unknown   not in the geocoder's street ranges: "not found" (common for new buildings)
//   none      not looked up (lookups off, a PO box, nothing to look up): plain
// Parts the sender left blank keep their "+ ZIP" chips; a part that couldn't be cleaned stays red.
function addressVerdict(kind, entity, values, byField) {
  const parts = ['address_1', 'address_2', 'city', 'state', 'zip'].map((a) => `${kind}.${a}`);
  const items = parts.map((f) => byField.get(f)).filter(Boolean);
  const key = entity.rows.join(',');
  const census = items.filter((i) => (i.acc ?? i.check)?.source === 'Census');
  // Values shown plain: the block carries the state. Only a value that couldn't be cleaned keeps its own.
  const ctx = (c) => ({ ...c, byField: new Map(), marks: new Map([...c.marks].filter(([f, m]) => parts.includes(f) && m.status === 'fail' && !byField.has(f))) });
  const line1 = byField.get(`${kind}.address_1`)?.check;
  const changed = census.filter((i) => i.acc);
  const pending = census.filter((i) => !i.acc && i.check?.suggestion !== undefined && i.check.status === 'suggest');
  if (!census.length && !line1) return { cls: '', tip: '', after: '', ctx };
  if (line1?.status === 'skip') return { cls: '', tip: line1.detail, after: '', ctx };
  if (line1?.status === 'warn' && !pending.length) return { cls: 'unknown', tip: line1.detail, after: ' <span class="addr-flag">not found</span>', ctx };
  if (pending.length) {
    // The geocoder's address: its value for each part it would change, ours for the rest.
    const theirs = { ...values };
    for (const i of pending) { theirs[i.f] = i.check.suggestion; Object.assign(theirs, i.check.also ?? {}); }
    const cityLine = [theirs[`${kind}.city`], [theirs[`${kind}.state`], theirs[`${kind}.zip`]].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    const text = [theirs[`${kind}.address_1`], theirs[`${kind}.address_2`], cityLine].filter(Boolean).join(', ');
    const many = pending.map((i) => ({ f: i.f, value: i.check.suggestion, also: i.check.also ?? {}, source: 'Census' }));
    return { cls: 'suggest', tip: pending.map((i) => i.check.detail).join('\n'), ctx,
      after: `<button class="sugg block-sugg" data-use-many="${esc(JSON.stringify(many))}" data-rows="${key}" title="Use the Census geocoder's address">→ ${esc(text)}</button>` };
  }
  const was = changed.map((i) => `${i.f.split('.')[1].replace('_', ' ')}: ${changeText(i)}`);
  const undo = changed.length ? `<button class="undo" data-undo="${changed.map((i) => i.f).join(',')}" data-rows="${key}" title="${esc(`Put back the address as sent\n${was.join('\n')}`)}">↺</button>` : '';
  const found = line1?.detail ?? 'Found by the Census geocoder';
  return { cls: 'ok', tip: changed.length ? `${found}\nStandardized by Census:\n${was.join('\n')}` : found, after: `<span class="tick">✓</span>${undo}`, ctx };
}

// A name is one lookup too: NPPES compares first and last name with the NPI's. One verdict for the
// whole name: ✓ when NPPES agrees; amber (hover for why) when it doesn't, with NPPES's name as one
// chip when it has one ("Smith (2)" → Smith); ↺ puts back the name as sent. Each part is typed over
// in place: click it. The degree keeps its own chip: the roster's is kept unless that one is used.
const NAME_PARTS = new Set(['provider.first_name', 'provider.middle_name', 'provider.last_name']);
function nameHtml(parts, ctx) {
  const key = ctx.rows.join(',');
  const items = parts.filter((p) => NAME_PARTS.has(p.f)).map((p) => ctx.byField.get(p.f)).filter((i) => i && (i.acc ?? i.check)?.source === 'NPPES');
  const part = (p) => {
    const v = ctx.values[p.f];
    if (!NAME_PARTS.has(p.f)) {
      // The degree: plain unless NPPES's credential is offered or was used.
      const i = ctx.byField.get(p.f);
      const own = i && (i.acc || (i.check.suggestion !== undefined && problem(i.check.status)));
      return own ? fieldHtml('provider', p.f, v, i, null, ctx.rows, false) : esc(v);
    }
    if (state.editing === `${p.f}|${key}`) return editControl(p.f, ctx.rows, v);
    return v ? `<button class="name-part" data-edit="${esc(`${p.f}|${key}`)}" title="${esc(`${LABEL(p.f)}: click to change`)}">${esc(v)}</button>` : '';
  };
  let name = '', degree = '';
  for (const p of parts) {
    const h = part(p);
    if (!h) continue;
    if (NAME_PARTS.has(p.f)) name += (name ? p.sep : '') + h;
    else degree += (name || degree ? p.sep : '') + h;
  }
  if (!name) return degree;
  const pending = items.filter((i) => !i.acc && i.check.suggestion !== undefined && problem(i.check.status));
  const off = items.filter((i) => !i.acc && problem(i.check.status));
  if (pending.length) {
    const theirs = { ...ctx.values };
    for (const i of pending) theirs[i.f] = i.check.suggestion;
    const text = parts.filter((p) => NAME_PARTS.has(p.f)).map((p) => theirs[p.f]).filter(Boolean).join(' ');
    const many = pending.map((i) => ({ f: i.f, value: i.check.suggestion, also: {}, source: 'NPPES' }));
    return `<span class="v suggest" title="${esc(off.map((i) => i.check.detail).join('\n'))}">${name}</span>` +
      ` <button class="sugg" data-use-many="${esc(JSON.stringify(many))}" data-rows="${key}" title="${esc(`Use NPPES's name\n${pending.map((i) => i.check.detail).join('\n')}`)}">→ ${esc(text)}</button>${degree}`;
  }
  if (off.length) return `<span class="v suggest" title="${esc(off.map((i) => i.check.detail).join('\n'))}">${name}</span>${degree}`;
  if (!items.length) return name + degree;
  const changed = items.filter((i) => i.acc);
  const undo = changed.length ? `<button class="undo" data-undo="${changed.map((i) => i.f).join(',')}" data-rows="${key}" title="${esc(`Put back the name as sent\n${changed.map((i) => `${LABEL(i.f)}: ${changeText(i)}`).join('\n')}`)}">↺</button>` : '';
  const tip = changed.length ? `Accepted from NPPES:\n${changed.map((i) => `${LABEL(i.f)}: ${changeText(i)}`).join('\n')}` : (items[0].check?.detail ?? '');
  return `<span title="${esc(tip)}">${name}${degree}</span><span class="tick">✓</span>${undo}`;
}

/**
 * One entity as a card: { head, badge, rows, net, fixes, status }, all HTML. `rows` is the card's body:
 * blocks of lines split by a rule. `fixes` holds what doesn't fit in a line: why a value fails (an NPI
 * that's someone else's) and the address editor.
 */
export function entityCard(kind, entity) {
  const card = CARD[kind];
  const { values, items, status: checked, marks } = entityChecks(kind, entity);
  const byField = new Map(items.map((i) => [i.f, i]));
  // Values the entity's rows are missing (a ZIP, a billing NPI), each added in place.
  const blanks = new Map();
  for (const row of entity.rows) {
    for (const i of state.byRow.get(row)?.clean.issues ?? []) if (i.kind === 'missing' && i.field.startsWith(`${kind}.`) && !blanks.has(i.field)) blanks.set(i.field, i);
  }
  const status = blanks.size && (!checked || checked === 'ok' || checked === 'skip') ? 'warn' : checked;
  const ctx = { values, byField, marks, rows: entity.rows, blanks };
  const editing = state.editingAddress === `${kind}|${entity.rows.join(',')}`;
  const addr = addressVerdict(kind, entity, values, byField);
  const rows = card.blocks.map((lines) => {
    const isAddress = lines.some((l) => Array.isArray(l) && l.some((p) => ADDRESS_PART.test(p.f)));
    if (isAddress && editing) return '';
    const html = lines
      .map((l) => (typeof l === 'function' ? l(values, ctx) : lineHtml(kind, l, isAddress ? addr.ctx(ctx) : ctx))).filter(Boolean).map((l) => `<div>${l}</div>`).join('');
    if (!html) return '';
    // An address can always be opened to edit, every part at once (pencil on hover).
    const pen = isAddress ? `<button class="pen" data-edit-address="${kind}|${entity.rows.join(',')}" title="Edit the address">✎</button>` : '';
    // The verdict (✓, "not found", the geocoder's address) ends the address's last line.
    const body = isAddress && addr.after ? (html ? html.replace(/<\/div>$/, `${addr.after}</div>`) : `<div>${addr.after}</div>`) : html;
    return isAddress ? `<div class="block addr ${addr.cls}" title="${esc(addr.tip)}">${body}${pen}</div>` : `<div class="block">${body}${pen}</div>`;
  }).filter(Boolean).join('');
  const fixes = items.filter((i) => !i.acc && i.check.status === 'fail' && i.check.suggestion !== undefined).map((i) => `<li class="fail">${esc(i.check.detail)}</li>`).join('') +
    (editing ? addressFix(kind, entity, values, marks, blanks) : '');
  // Only the provider says what the network is asked (TERM, UPDATE, dates): a location's rows are its providers'.
  const net = kind === 'provider' ? networkOf(entity.rows) : null;
  const title = kind === 'provider' ? nameHtml(card.title, ctx) : Array.isArray(card.title) ? lineHtml(kind, card.title, ctx) : esc(card.title(values));
  const head = title || (kind === 'practice' ? '<span class="na" title="No location name in the roster">N/A</span>' : `<span class="none">${kind === 'provider' ? 'No name' : 'No legal name'}</span>`);
  // Top right: the provider's whole network line.
  const meta = net ? networkMeta(net) : '';
  return { head, meta, rows, fixes, status };
}

// A practice or billing address with a problem in any part (missing, not cleaned, flagged by Census):
// "edit address" opens every part of it on the card, to fix together (see Review's saveAddress).
const ADDRESS = ['address_1', 'address_2', 'city', 'state', 'zip'];
const ADDRESS_LABEL = { address_1: 'Line 1', address_2: 'Line 2', city: 'City', state: 'State', zip: 'ZIP' };
function addressFix(kind, entity, values, marks, blanks) {
  if (kind !== 'practice' && kind !== 'billing') return '';
  const fields = ADDRESS.map((a) => `${kind}.${a}`);
  const wrong = fields.filter((f) => blanks.has(f) && f !== `${kind}.address_2` || ['fail', 'warn', 'suggest'].includes(marks.get(f)?.status));
  const key = `${kind}|${entity.rows.join(',')}`;
  if (!wrong.length && state.editingAddress !== key) return '';
  if (state.editingAddress !== key) {
    // Missing parts are named here; a flagged one is already explained above, by its check.
    const missing = wrong.filter((f) => blanks.has(f)).map((f) => ADDRESS_LABEL[f.split('.')[1]]);
    return `<li class="warn">${missing.length ? `<span class="muted">Address:</span> ${esc(missing.join(', '))} missing ` : ''}<button class="textlink small" data-edit-address="${key}">edit address</button></li>`;
  }
  return `<li class="addr-form" data-address-form="${key}"><div class="addr-grid">` +
    fields.map((f) => `<label class="${f.split('.')[1]}"><span>${ADDRESS_LABEL[f.split('.')[1]]}</span><input data-addr="${f}" value="${esc(values[f])}" data-was="${esc(values[f])}" spellcheck="false"${wrong.includes(f) ? ' class="wrong"' : ''}></label>`).join('') +
    `</div><button class="use" data-save-address>Save</button> <button class="textlink small" data-cancel-address>Cancel</button></li>`;
}

/** "edit" (or "add") for a value of some rows, or its input while it's being typed (see Review's saveEdit). */
export function editControl(f, rows, value, label = 'edit') {
  const key = `${f}|${rows.join(',')}`;
  return state.editing === key
    ? `<input class="fix" data-editing="${esc(key)}" value="${esc(value)}" spellcheck="false" aria-label="${esc(LABEL(f))}">`
    : `<button class="textlink small" data-edit="${esc(key)}" title="${esc(`Type the ${LABEL(f).toLowerCase()} for ${plural(rows.length, 'row')}`)}">${label}</button>`;
}

// One problem a source found, with "Use" when it suggests a value. Also used by Review's issues.
export function problemItem(f, value, c, rows) {
  if (c.suggestion !== undefined && (c.status === 'suggest' || c.status === 'fail')) {
    const also = Object.entries(c.also ?? {});
    const theirs = also.length ? [c.suggestion, ...also.map(([, v]) => v)].join(' / ') : c.suggestion;
    // A failure (the NPI belongs to someone else) says why before offering the fix.
    const why = c.status === 'fail' ? `${esc(c.detail)}<br>` : '';
    return `<li class="${c.status}" title="${esc(`${c.source}: ${c.detail}`)}">${why}<span class="muted">${LABEL(f)}:</span> ${esc(value) || '<span class="muted">blank</span>'} → <b>${esc(theirs)}</b> ` +
      `<button class="use" data-use="${f}" data-rows="${rows.join(',')}" data-value="${esc(c.suggestion)}" data-also="${esc(JSON.stringify(c.also ?? {}))}" data-source="${esc(c.source)}">Use</button></li>`;
  }
  return `<li class="${c.status}" title="${esc(`${c.source}: ${c.detail}`)}"><span class="muted">${LABEL(f)}:</span> ${esc(c.detail)}</li>`;
}

/** Clicks on a card's buttons (Use, undo, changes), wherever the card is drawn. True when handled. */
export function onCardClick(e, rerender) {
  const b = e.target.closest('[data-use], [data-use-many], [data-undo], [data-changes]');
  if (!b) return false;
  e.stopPropagation();
  if (b.dataset.changes) {
    const k = b.dataset.changes;
    if (!state.showChanges.delete(k)) state.showChanges.add(k);
    rerender();
    return true;
  }
  if (b.dataset.use) {
    accept(b.dataset.rows.split(',').map(Number), b.dataset.use, b.dataset.value, JSON.parse(b.dataset.also || '{}'), b.dataset.source);
    run();
    return true;
  }
  // A whole address at once: every part the source would change.
  if (b.dataset.useMany) {
    for (const s of JSON.parse(b.dataset.useMany)) accept(b.dataset.rows.split(',').map(Number), s.f, s.value, s.also, s.source);
    run();
    return true;
  }
  // "f" or "f1,f2,…": one value or a whole address put back.
  for (const row of b.dataset.rows.split(',').map(Number)) {
    const acc = state.accepted.get(row);
    for (const undo of b.dataset.undo.split(',')) {
      if (acc?.get(undo)?.auto) state.declined.add(`${row}|${undo}`);
      acc?.delete(undo);
      for (const [f, a] of acc ?? []) if (a.with === undo) acc.delete(f);
    }
  }
  run();
  return true;
}

// The checks bar on Review: Re-run checks, sources turned off, and "Use all N from NPPES" for the
// suggestions not yet accepted (one-at-a-time ones, like taxonomies, excepted).
export function renderChecksBar() {
  const pending = new Map(); // source → suggestions not yet accepted
  for (const [kind, , list] of CARD_KINDS) {
    for (const entity of list()) {
      for (const { f, acc, check } of entityChecks(kind, entity).items) {
        if (!acc && check.status === 'suggest' && !check.keep) pending.set(check.source, [...(pending.get(check.source) ?? []), { f, rows: entity.rows, value: check.suggestion, also: check.also ?? {} }]);
      }
    }
  }
  const accepted = [...state.accepted.values()].reduce((n, m) => n + [...m.values()].filter((a) => !a.with).length, 0);
  $('bulk').innerHTML = [...pending].map(([source, list]) => `<button class="use" data-all="${esc(source)}">Use all ${list.length} from ${esc(source)}</button>`).join(' ') +
    (accepted ? ` <button class="textlink small" id="undo-all">undo all ${accepted}</button>` : '');
  $('bulk').querySelectorAll('[data-all]').forEach((b) => (b.onclick = () => {
    for (const s of pending.get(b.dataset.all)) accept(s.rows, s.f, s.value, s.also, b.dataset.all);
    run();
  }));
  const undoAll = $('undo-all');
  if (undoAll) undoAll.onclick = () => {
    for (const [row, m] of state.accepted) for (const [f, a] of m) if (a.auto && !a.with) state.declined.add(`${row}|${f}`);
    state.accepted = new Map();
    run();
  };
  const anyOn = state.sources.nppes || state.sources.census;
  $('run-checks').textContent = state.checking ? 'Checking…' : 'Re-run checks';
  $('run-checks').disabled = state.checking || !anyOn;
  // "NPPES: off · Turn on", per source that's off.
  $('sources-off').innerHTML = ['nppes', 'census'].filter((k) => !state.sources[k]).map((k) =>
    `<span class="muted">${SOURCE_NAME[k]}: off</span> <button class="textlink small" data-on="${k}">Turn on</button>`).join(' · ');
}

// Accept a suggestion for an entity's rows. An address split sets line 2 too (`also`); undoing
// line 1 undoes both (see data-undo).
function accept(rows, field, value, also, source, auto = false) {
  for (const row of rows) {
    if (!state.accepted.has(row)) state.accepted.set(row, new Map());
    state.accepted.get(row).set(field, { value, source, auto });
    for (const [f, v] of Object.entries(also)) state.accepted.get(row).set(f, { value: v, source, with: field, auto });
  }
}

// "old → new" for a value changed by an accepted suggestion; an address split shows both lines.
function changeText({ f, row, acc }) {
  const was = state.before.get(row)?.[f] || 'blank';
  const extra = [...(state.accepted.get(row) ?? [])].filter(([, a]) => a.with === f).map(([, a]) => a.value);
  return `${was} → ${[acc.value, ...extra].join(' / ')}`;
}

// Some suggestions are trusted by default and applied as soon as the lookups answer: the Census
// geocoder's city, state, ZIP and suite on line 2, and NPPES's legal name. Changes the user undid stay undone.
function applyAuto() {
  for (const [row, checks] of state.checks) {
    for (const list of checks.values()) {
      for (const c of list) {
        if (!c.auto || c.status !== 'suggest' || state.declined.has(`${row}|${c.field}`)) continue;
        accept([row], c.field, c.suggestion, c.also ?? {}, c.source, true);
      }
    }
  }
}

// Look up every NPI in NPPES and every address with the Census geocoder, 4 at a time; only the
// sources turned on under Upload's Checks, or just `kinds` when given.
export async function runChecks(kinds = ['nppes', 'census'].filter((k) => state.sources[k])) {
  if (!kinds.length) return void ($('check-note').textContent = 'Lookups are off; only checks that need no lookup ran.');
  const values = [...state.before.values()]; // values before accepted suggestions: what the checks use
  const { npis, lines } = lookupTargets(values);
  const on = { nppes: kinds.includes('nppes'), census: kinds.includes('census') };
  if (!(on.nppes && npis.size) && !(on.census && lines.size)) return void ($('check-note').textContent = 'No NPIs or addresses to look up.');
  state.checking = true;
  render();
  // The same lookups as a run's (lookupAll), through the CLI's server: browsers can't call NPPES or the Census geocoder.
  await lookupAll(values, on, LOOKUP, { lookups: state.lookups, progress: (done, total) => status(`Checking ${done} of ${total}…`) });
  state.checking = false;
  status('');
  $('check-note').textContent = 'Checked ' + [
    on.nppes && `${plural(npis.size, 'NPI')} with NPPES`,
    on.census && `${plural(lines.size, 'address', 'addresses')} with the US Census geocoder`,
  ].filter(Boolean).join(' and ') + '.';
  run();
  applyAuto();
  run();
}
$('run-checks').onclick = () => runChecks();
$('sources-off').onclick = (e) => { const kind = e.target.dataset?.on; if (kind) setSource(kind, true); };
