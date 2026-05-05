const { scryptSync, randomBytes, timingSafeEqual } = require('crypto');

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  let computed;
  try { computed = scryptSync(password, salt, 64).toString('hex'); }
  catch { return false; }
  if (computed.length !== hash.length) return false;
  return timingSafeEqual(Buffer.from(computed, 'hex'), Buffer.from(hash, 'hex'));
}

function genToken() {
  return randomBytes(32).toString('base64url');
}

// 대문자, 소문자, 숫자, 특수기호 + 8자 이상
const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]).{8,}$/;
function validatePassword(p) {
  return typeof p === 'string' && PASSWORD_RE.test(p);
}

module.exports = { hashPassword, verifyPassword, genToken, validatePassword };
