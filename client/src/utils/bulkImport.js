// Small rules shared by the import and unit screens. The server checks
// everything again; these only give an answer before a request is made.
export const MAX_WORKBOOK_BYTES = 5 * 1024 * 1024;

export function workbookProblem(file) {
  if (!file) return 'Choose an Excel file';
  if (!/\.xlsx$/i.test(file.name)) return 'Only .xlsx workbooks can be imported. In Excel use Save As → Excel Workbook (.xlsx).';
  if (!file.size) return 'This file is empty';
  if (file.size > MAX_WORKBOOK_BYTES) return 'The file is larger than 5 MB. Split it and import it in parts.';
  return '';
}

export const MAX_ZIP_BYTES = 100 * 1024 * 1024;

export function zipProblem(file) {
  if (!file) return 'Choose a ZIP file';
  if (!/\.zip$/i.test(file.name)) return 'The pictures and documents must be in a .zip file.';
  if (!file.size) return 'This file is empty';
  if (file.size > MAX_ZIP_BYTES) return 'The ZIP is larger than 100 MB. Split the import into parts.';
  return '';
}

export const fileSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Pairs chosen files with the files the workbook named, by file name. One
 *  chosen file serves every place that names it. */
export function matchFiles(items, files) {
  const pairs = [];
  const used = new Set();
  for (const item of items) {
    if (item.status !== 'awaiting') continue;
    const file = files.find((f) => same(f.name, item.file_name));
    if (file) { pairs.push({ item, file }); used.add(file); }
  }
  return { pairs, unmatched: files.filter((f) => !used.has(f)) };
}

export const UNIT_STATES = [
  ['available', 'Available', 'badge-green'], ['reserved', 'Reserved', 'badge-amber'], ['booked', 'Booked', 'badge-blue'],
  ['sold', 'Sold', 'badge-navy'], ['unavailable', 'Unavailable', 'badge-outline'],
];

export const unitAmount = (unit, purpose) => (purpose === 'sale' ? unit.price : unit.rent);

const within = (value, min, max) => (min === '' || min === undefined || value >= Number(min))
  && (max === '' || max === undefined || value <= Number(max));

export function filterUnits(units, f, purpose) {
  return units.filter((u) => (!f.bhk || u.bhk === Number(f.bhk))
    && (!f.floor || String(u.floor_no) === f.floor)
    && (!f.availability || u.availability === f.availability)
    && within(unitAmount(u, purpose), f.minPrice, f.maxPrice)
    && within(u.built_up_area, f.minArea, f.maxArea));
}

export const bhkMixText = (mix = []) => mix.map((m) => `${m.count} × ${m.bhk} BHK`).join(', ');

export const IMPORT_STATUS = {
  validated: ['Checked, not imported', 'badge-outline'], processing: ['Importing', 'badge-blue'], completed: ['Completed', 'badge-green'],
  partial: ['Partly imported', 'badge-amber'], failed: ['Failed', 'badge-red'], cancelled: ['Discarded', 'badge-outline'],
};

/** Saves a file the API sends to a signed-in request. */
export async function download(api, url, fallbackName) {
  const res = await api.get(url, { responseType: 'blob' });
  const name = /filename="([^"]+)"/.exec(res.headers['content-disposition'] || '')?.[1] || fallbackName;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(res.data);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
