import { fieldList } from '../schema/fields';
import { FILE_FIELDS } from '../map/file';
import { isDropped, type RosterRecord } from '../standardize/records';
import { schema } from '../schema/schema.generated';

/**
 * Records as CSV (RFC 4180): the `file.*` fields (name, sheet, action, category), `row` (the line in
 * the sheet, so each record traces back to the roster as sent), one column per
 * field id with the network fields (action, effective date, …) first, then `issues` joined with
 * "; ". Records from several sheets can be passed together; `file.sheet` tells them apart. Pass
 * `fields` to fix the columns; defaults to outputFields(records).
 */
export const toCsv = (records: readonly RosterRecord[], fields?: readonly string[]): string => csvText(recordRows(records, fields));

/** The rows toCsv writes, header first. */
export function recordRows(records: readonly RosterRecord[], fields?: readonly string[]): string[][] {
	const columns = fields ?? outputFields(records);
	const file = columns.filter(isFileField);
	const rest = columns.filter((c) => !isFileField(c));
	const lines = [[...file, 'row', ...rest, 'issues']];
	for (const r of records) lines.push([...file.map((c) => r.values[c] ?? ''), String(r.row), ...rest.map((c) => r.values[c] ?? ''), r.issues.map((i) => `${i.field}: ${i.message}`).join('; ')]);
	return lines;
}

/**
 * The issues file: every row left out of the export (see isDropped) and why, as CSV. Columns:
 * the `file.*` fields, `row` (in the sheet), `reason` (what dropped it), `other_issues`, then the
 * row's values as cleaned, so it can be fixed and sent again. Header only when nothing was dropped.
 */
export const toIssuesCsv = (records: readonly RosterRecord[]): string => csvText(leftOutRows(records));

/** The rows toIssuesCsv writes, header first. */
export function leftOutRows(records: readonly RosterRecord[]): string[][] {
	const dropped = records.filter(isDropped);
	const all = outputFields(dropped.length ? dropped : records);
	const file = all.filter(isFileField);
	const fields = all.filter((f) => !isFileField(f));
	const text = (issues: RosterRecord['issues']) => issues.map((i) => `${i.field}: ${i.message.replace(/; row dropped$/, '')}`).join('; ');
	const lines = [[...file, 'row', 'reason', 'other_issues', ...fields]];
	for (const r of dropped) {
		lines.push([
			...file.map((f) => r.values[f] ?? ''), String(r.row),
			text(r.issues.filter((i) => i.drop)), text(r.issues.filter((i) => !i.drop && i.kind !== 'default')),
			...fields.map((f) => r.values[f] ?? ''),
		]);
	}
	return lines;
}

const csvText = (lines: readonly string[][]) => lines.map((line) => line.map(quote).join(',')).join('\r\n') + '\r\n';

// Fields marked hidden in the schema (CAQH ID, email, website, …): left out of the output when no
// record has a value for them. Every other field is always a column, empty or not.
const HIDDEN = new Set(fieldList(schema).filter(({ spec }) => spec.hidden).map(({ id }) => id));

/**
 * The output's field columns, in output order: every record's fields (the built-in schema's when there
 * are none), minus hidden fields no record fills. Every record's, not the first's: records from several
 * files can differ (a contract ID typed for one file only).
 */
export function outputFields(records: readonly RosterRecord[]): string[] {
	const all = records.length ? [...new Set(records.flatMap((r) => Object.keys(r.values)))] : [...FILE_FIELDS.map((f) => f.id), ...fieldList(schema).map((f) => f.id)];
	return outputOrder(all).filter((f) => !HIDDEN.has(f) || records.some((r) => r.values[f]));
}

const quote = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
const isFileField = (f: string) => f.startsWith('file.');

/** Field ids in output order: the `file.*` fields, then the network fields, then the rest in the order given. */
export const outputOrder = (fields: readonly string[]): string[] => [
	...fields.filter(isFileField),
	...fields.filter((f) => f.startsWith('network.')),
	...fields.filter((f) => !isFileField(f) && !f.startsWith('network.')),
];
