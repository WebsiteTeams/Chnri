// Words and small rules for the bank auction bulk import screens. The server
// checks every file and row again; these only answer before a request is made.
export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 500;

export function fileProblem(file) {
  if (!file) return 'Choose an Excel (.xlsx) or CSV file';
  if (!/\.(xlsx|csv)$/i.test(file.name)) return 'Only .xlsx (Excel) and .csv files can be imported.';
  if (!file.size) return 'This file is empty.';
  if (file.size > MAX_BYTES) return 'The file is larger than 5 MB. Split it and import it in parts.';
  return '';
}

export const SHEET_FILE = { title: 'Excel or CSV file', hint: '.xlsx or .csv · up to 5 MB · 500 rows', accept: '.xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', problem: fileProblem };

export const BATCH_STATUS = {
  uploaded: ['Columns to match', 'badge-outline'], validated: ['Checked, not imported', 'badge-outline'], processing: ['Importing', 'badge-blue'],
  completed: ['Completed', 'badge-green'], partial: ['Partly imported', 'badge-amber'], failed: ['Failed', 'badge-red'], cancelled: ['Discarded', 'badge-outline'],
};

export const ROW_STATUS = {
  valid: ['Valid', 'badge-green'], invalid: ['Invalid', 'badge-red'], duplicate: ['Duplicate', 'badge-amber'],
  importing: ['Importing', 'badge-blue'], imported: ['Imported', 'badge-green'], failed: ['Failed', 'badge-red'],
};

export const FILTERS = [['all', 'All rows'], ['valid', 'Valid'], ['invalid', 'Invalid'], ['duplicate', 'Duplicate']];

export const rupees = (v) => {
  const n = Number(String(v ?? '').replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? `₹${n.toLocaleString('en-IN')}` : (v || '—');
};
