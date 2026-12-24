// PAN is optional on the upload forms; when something is typed it must be a real PAN
// (AAAAA9999A, 4th letter = holder type: P C H F A T B L J G).
export const PAN_RE = /^[A-Z]{3}[ABCFGHLJPT][A-Z][0-9]{4}[A-Z]$/;

export function checkPan(raw) {
  const v = String(raw || '').trim().toUpperCase();
  if (!v) return { ok: true, state: 'empty', message: '' };
  if (PAN_RE.test(v)) return { ok: true, state: 'valid', message: 'Valid PAN format' };
  if (v.length < 10) return { ok: false, state: 'incomplete', message: 'A valid 10-character PAN is required, e.g. ABCPE1234F' };
  return { ok: false, state: 'invalid', message: 'Invalid PAN. Use 5 letters, 4 digits, 1 letter; the 4th letter must be P, C, H, F, A, T, B, L, J or G' };
}

/** Typing rule for the PAN box: uppercase, no spaces, at most 10 characters. */
export const cleanPanInput = (v) => String(v || '').toUpperCase().replace(/\s/g, '').slice(0, 10);
