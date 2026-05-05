const express = require('express');
const db = require('../db');
const { hashPassword, verifyPassword, genToken, validatePassword } = require('./auth-utils');
const router = express.Router();

const PASSWORD_HINT = '비밀번호는 대문자/소문자/숫자/특수기호를 포함해 8자 이상이어야 합니다.';

function publicUser(u) {
  if (!u) return null;
  const out = { id: u.id, name: u.name, email: u.email, role: u.role, dept: u.dept, organization_id: u.organization_id || null };
  if (u.organization_id) {
    const org = db.prepare(`SELECT id, name, owner_user_id FROM organizations WHERE id = ?`).get(u.organization_id);
    if (org) out.organization = org;
  }
  return out;
}

// 초대 토큰 검증 헬퍼
function consumeInvite(token) {
  if (!token) return null;
  const inv = db.prepare(`SELECT * FROM invitations WHERE token = ?`).get(token);
  if (!inv) return null;
  if (inv.expires_at && new Date(inv.expires_at) < new Date()) return null;
  if (inv.max_uses > 0 && inv.used_count >= inv.max_uses) return null;
  return inv;
}

// 회원가입
router.post('/signup', (req, res) => {
  const { name, email, password, dept, invite_token } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ message: '이름/이메일/비밀번호 필수' });
  if (!validatePassword(password)) return res.status(400).json({ message: PASSWORD_HINT });
  const exists = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
  if (exists) return res.status(409).json({ message: '이미 사용 중인 이메일입니다.' });

  // 초대링크 가입: 해당 기관 가입
  let organization_id = null, role = 'sales';
  if (invite_token) {
    const inv = consumeInvite(invite_token);
    if (!inv) return res.status(400).json({ message: '유효하지 않거나 만료된 초대 링크입니다.' });
    organization_id = inv.organization_id;
    role = inv.role || 'sales';
  } else {
    // 일반 가입: 모두 기관 미소속 일반 사용자 (가입 후 "+ 새 기관 만들기"로 관리자 권한 획득)
    role = 'sales';
  }

  const token = genToken();
  const r = db.prepare(`INSERT INTO users (name,email,role,dept,password_hash,session_token,organization_id) VALUES (?,?,?,?,?,?,?)`)
    .run(name, email, role, dept || null, hashPassword(password), token, organization_id);

  // 초대 사용 카운트 증가
  if (invite_token) {
    db.prepare(`UPDATE invitations SET used_count = used_count + 1 WHERE token = ?`).run(invite_token);
  }

  const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(r.lastInsertRowid);
  res.json({ data: { token, user: publicUser(user) } });
});

// 초대 토큰 유효성 확인 (공개 — 게시 화면에서 사용)
router.get('/invite/:token', (req, res) => {
  const inv = consumeInvite(req.params.token);
  if (!inv) return res.status(404).json({ message: '유효하지 않거나 만료된 초대입니다.' });
  const org = db.prepare(`SELECT id, name FROM organizations WHERE id = ?`).get(inv.organization_id);
  res.json({ data: {
    valid: true,
    organization: org,
    email: inv.email,
    role: inv.role,
    expires_at: inv.expires_at,
  }});
});

// 로그인 상태에서 초대 수락 (이미 가입된 사용자가 기관에 합류)
router.post('/accept-invite', (req, res) => {
  if (!req.user) return res.status(401).json({ message: '로그인 필요' });
  if (req.user.organization_id) return res.status(400).json({ message: '이미 다른 기관에 소속되어 있습니다.' });
  const { invite_token } = req.body || {};
  const inv = consumeInvite(invite_token);
  if (!inv) return res.status(400).json({ message: '유효하지 않거나 만료된 초대 링크입니다.' });
  db.prepare(`UPDATE users SET organization_id = ?, role = ? WHERE id = ?`).run(inv.organization_id, inv.role || 'sales', req.user.id);
  db.prepare(`UPDATE invitations SET used_count = used_count + 1 WHERE token = ?`).run(invite_token);
  const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.user.id);
  res.json({ data: { user: publicUser(user) } });
});

// 로그인
router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ message: '이메일/비밀번호 필수' });
  const user = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email);
  if (!user) return res.status(401).json({ message: '이메일 또는 비밀번호가 올바르지 않습니다.' });
  if (user.status !== 'active') return res.status(403).json({ message: '비활성 계정입니다.' });
  if (!verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ message: '이메일 또는 비밀번호가 올바르지 않습니다.' });
  }
  const token = genToken();
  db.prepare(`UPDATE users SET session_token = ? WHERE id = ?`).run(token, user.id);
  res.json({ data: { token, user: publicUser(user) } });
});

// 로그아웃
router.post('/logout', (req, res) => {
  if (req.user) {
    db.prepare(`UPDATE users SET session_token = NULL WHERE id = ?`).run(req.user.id);
  }
  res.json({ data: { ok: true } });
});

// 본인 정보
router.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ message: '로그인이 필요합니다.' });
  res.json({ data: publicUser(req.user) });
});

// 본인 정보 수정 (이름/부서/전화)
router.patch('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ message: '로그인 필요' });
  const { name, dept, phone } = req.body || {};
  const sets = [], values = [];
  if (name !== undefined)  { sets.push('name=?');  values.push(String(name).trim() || req.user.name); }
  if (dept !== undefined)  { sets.push('dept=?');  values.push(dept || null); }
  if (phone !== undefined) { sets.push('phone=?'); values.push(phone || null); }
  if (!sets.length) return res.json({ data: publicUser(req.user) });
  values.push(req.user.id);
  db.prepare(`UPDATE users SET ${sets.join(',')} WHERE id=?`).run(...values);
  const updated = db.prepare(`SELECT * FROM users WHERE id=?`).get(req.user.id);
  res.json({ data: publicUser(updated) });
});

// 비밀번호 변경
router.post('/change-password', (req, res) => {
  if (!req.user) return res.status(401).json({ message: '로그인 필요' });
  const { current, next } = req.body || {};
  const u = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.user.id);
  if (!verifyPassword(current, u.password_hash)) return res.status(400).json({ message: '현재 비밀번호가 다릅니다.' });
  if (!validatePassword(next)) return res.status(400).json({ message: PASSWORD_HINT });
  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(next), u.id);
  res.json({ data: { ok: true } });
});

// 인증 미들웨어 (Authorization: Bearer <token>)
function authMiddleware(req, res, next) {
  const auth = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(auth);
  if (m) {
    const user = db.prepare(`SELECT * FROM users WHERE session_token = ?`).get(m[1]);
    if (user) req.user = user;
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ message: '로그인이 필요합니다.' });
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: '로그인 필요' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ message: '권한이 없습니다.' });
    next();
  };
}

module.exports = router;
module.exports.authMiddleware = authMiddleware;
module.exports.requireAuth = requireAuth;
module.exports.requireRole = requireRole;
