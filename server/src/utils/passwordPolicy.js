// The password rules for every account that signs up or changes its password.
// Staff accounts have extra rules on top (utils/passwords.js).
//
// Existing passwords are never checked against this: signing in only compares
// the password with its stored hash, so nobody is locked out by a stricter rule.
const MIN_LENGTH = 12;
const MAX_BYTES = 72; // bcrypt ignores everything after 72 bytes

// Passwords that appear at the top of every breach list, plus words people build
// them from. Compared after lower-casing and stripping digits and symbols.
const COMMON = new Set(`password passw0rd p4ssword letmein welcome admin administrator login qwerty qwertyuiop asdfgh asdfghjkl zxcvbn zxcvbnm
iloveyou monkey dragon master sunshine princess football baseball superman batman trustno1 shadow michael jennifer hunter whatever freedom
starwars hello hello123 abc123 secret changeme default test testing demo guest user root toor temp temporary india indian india123 chennai
coimbatore bangalore bengaluru mumbai delhi kolkata hyderabad tamilnadu tamil krishna ganesh murugan shiva lakshmi sai saibaba ramesh suresh
rajesh kumar sharma property realestate realty rni rnirealestate rnirealestates house home flat plot owner agent builder buyer broker telecaller
staff employee`.split(/\s+/));

const COMMON_EXACT = new Set(['123456789012', '1234567890123', '000000000000', '111111111111', '123123123123', '123456123456', 'qwertyuiop12',
  '1q2w3e4r5t6y', '1qaz2wsx3edc', 'password1234', 'password12345', 'password123!', 'passw0rd1234', 'welcome12345', 'iloveyou1234', 'administrator1']);

const SEQUENCES = ['abcdefghijklmnopqrstuvwxyz', '0123456789', 'qwertyuiopasdfghjklzxcvbnm', '9876543210', 'zyxwvutsrqponmlkjihgfedcba'];

function isSequenceOrRepeat(password) {
  const lower = password.toLowerCase();
  if (/^(.{1,4})\1+$/.test(lower)) return true; // "abababababab", "aaaaaaaaaaaa", "123412341234"
  return SEQUENCES.some((seq) => {
    for (let i = 0; i + 8 <= seq.length; i += 1) if (lower.includes(seq.slice(i, i + 8))) return true;
    return false;
  });
}

/**
 * Why `password` is not acceptable for a new password, or null if it is fine.
 * `user` (email, phone, name) lets the rule refuse a password built from them.
 * The messages describe the rule, never how the check works.
 */
function passwordProblem(password, user = {}) {
  if (typeof password !== 'string') return 'Enter a password';
  if (password.length < MIN_LENGTH) return `Password must be at least ${MIN_LENGTH} characters`;
  if (Buffer.byteLength(password, 'utf8') > MAX_BYTES) return 'That password is too long (72 bytes at most)';
  const lower = password.toLowerCase();
  const letters = lower.replace(/[^a-z]/g, '');
  const stripped = lower.replace(/[^a-z0-9]/g, '');
  if (COMMON_EXACT.has(lower) || COMMON_EXACT.has(stripped)) return 'That password is too common. Choose something harder to guess';
  if (new Set(lower).size < 5) return 'Use a wider mix of characters';
  if (isSequenceOrRepeat(password)) return 'Avoid repeated or sequential characters';
  // a password that is only a common word, with digits or symbols around it
  if (letters.length >= 4 && COMMON.has(letters)) return 'That password is too common. Choose something harder to guess';
  // or a common word with a few extra letters ("Welcome@RNI2026", "Password#India")
  for (const word of COMMON) {
    if (word.length >= 5 && letters.startsWith(word) && letters.length <= word.length + 4) return 'That password is too common. Choose something harder to guess';
  }
  const personal = [String(user.email || '').split('@')[0], user.phone, ...String(user.name || '').split(/\s+/)]
    .map((v) => String(v || '').toLowerCase())
    .filter((v) => v.length >= 4);
  if (personal.some((v) => lower.includes(v))) return 'Do not include your name, email or phone number in the password';
  return null;
}

/**
 * Sign-up rule: at least 8 characters with an upper-case letter, a lower-case
 * letter, a number and a special character. Nothing else (no common-word or
 * personal-detail checks).
 */
const REGISTER_MIN_LENGTH = 8;
function registrationPasswordProblem(password) {
  if (typeof password !== 'string') return 'Enter a password';
  if (password.length < REGISTER_MIN_LENGTH) return `Password must be at least ${REGISTER_MIN_LENGTH} characters`;
  if (Buffer.byteLength(password, 'utf8') > MAX_BYTES) return 'That password is too long (72 bytes at most)';
  if (!/[A-Z]/.test(password)) return 'Password needs an upper-case letter';
  if (!/[a-z]/.test(password)) return 'Password needs a lower-case letter';
  if (!/[0-9]/.test(password)) return 'Password needs a number';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password needs a special character';
  return null;
}

module.exports = { MIN_LENGTH, REGISTER_MIN_LENGTH, passwordProblem, registrationPasswordProblem };
