const express = require('express');
const db = require('../db');
const { genToken } = require('./auth-utils');
const router = express.Router();

function isSysadmin(req) { return req.user && req.user.role === 'sysadmin'; }
function isOrgAdmin(req, orgId) { return req.user && req.user.role === 'admin' && req.user.organization_id === orgId; }

// 기관 목록 — sysadmin만 전체 조회, 일반 사용자는 자기 기관만
router.get('/', (req, res) => {
  if (!req.user) return res.status(401).json({ message: '로그인 필요' });
  if (isSysadmin(req)) {
    const list = db.prepare(`SELECT o.*, u.name as owner_name, u.email as owner_email,
      (SELECT COUNT(*) FROM users WHERE organization_id = o.id) as member_count
      FROM organizations o LEFT JOIN users u ON u.id = o.owner_user_id
      ORDER BY o.id DESC`).all();
    return res.json({ data: list });
  }
  if (req.user.organization_id) {
    const o = db.prepare(`SELECT o.*, u.name as owner_name, u.email as owner_email,
      (SELECT COUNT(*) FROM users WHERE organization_id = o.id) as member_count
      FROM organizations o LEFT JOIN users u ON u.id = o.owner_user_id
      WHERE o.id = ?`).get(req.user.organization_id);
    return res.json({ data: o ? [o] : [] });
  }
  res.json({ data: [] });
});

// 본인 기관
router.get('/mine', (req, res) => {
  if (!req.user) return res.status(401).json({ message: '로그인 필요' });
  if (!req.user.organization_id) return res.json({ data: null });
  const o = db.prepare(`SELECT o.*, u.name as owner_name, u.email as owner_email,
    (SELECT COUNT(*) FROM users WHERE organization_id = o.id) as member_count
    FROM organizations o LEFT JOIN users u ON u.id = o.owner_user_id
    WHERE o.id = ?`).get(req.user.organization_id);
  res.json({ data: o });
});

// 기관 멤버 (관리자/소유자/sysadmin만)
router.get('/:id/members', (req, res) => {
  const id = parseInt(req.params.id);
  if (!req.user) return res.status(401).json({ message: '로그인 필요' });
  if (!isSysadmin(req) && !isOrgAdmin(req, id)) return res.status(403).json({ message: '권한 없음' });
  const list = db.prepare(`SELECT id,name,email,role,dept,status,created_at FROM users
    WHERE organization_id = ? ORDER BY id`).all(id);
  res.json({ data: list });
});

// 기관 생성 — 미소속 사용자가 자기 기관 생성 → 소유자(admin)
router.post('/', (req, res) => {
  if (!req.user) return res.status(401).json({ message: '로그인 필요' });
  if (req.user.organization_id) return res.status(400).json({ message: '이미 기관에 소속되어 있습니다.' });
  if (req.user.role === 'sysadmin') return res.status(400).json({ message: '시스템관리자는 기관에 소속될 수 없습니다.' });
  const { name, description } = req.body || {};
  if (!name) return res.status(400).json({ message: '기관명 필수' });
  const tx = db.transaction(() => {
    const r = db.prepare(`INSERT INTO organizations (name,description,owner_user_id) VALUES (?,?,?)`)
      .run(name, description || null, req.user.id);
    const orgId = r.lastInsertRowid;
    db.prepare(`UPDATE users SET organization_id = ?, role = 'admin' WHERE id = ?`).run(orgId, req.user.id);
    return orgId;
  });
  const id = tx();
  const org = db.prepare(`SELECT * FROM organizations WHERE id = ?`).get(id);
  res.json({ data: org });
});

// 기관 정보 수정 (소유자 admin / sysadmin)
router.patch('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  if (!req.user) return res.status(401).json({ message: '로그인 필요' });
  if (!isSysadmin(req) && !isOrgAdmin(req, id)) return res.status(403).json({ message: '권한 없음' });
  const fields = ['name','description'];
  const sets = [], values = [];
  for (const f of fields) {
    if (req.body[f] !== undefined) { sets.push(`${f}=?`); values.push(req.body[f]); }
  }
  if (!sets.length) return res.json({ data: { id } });
  values.push(id);
  db.prepare(`UPDATE organizations SET ${sets.join(',')} WHERE id=?`).run(...values);
  res.json({ data: { id } });
});

// 기관 삭제 (sysadmin 전용)
router.delete('/:id', (req, res) => {
  if (!isSysadmin(req)) return res.status(403).json({ message: '시스템관리자만 가능합니다.' });
  const id = parseInt(req.params.id);
  db.prepare(`UPDATE users SET organization_id = NULL WHERE organization_id = ?`).run(id);
  db.prepare(`DELETE FROM organizations WHERE id = ?`).run(id);
  res.json({ data: { ok: true } });
});

// 멤버 제거 (소유자 admin / sysadmin)
router.delete('/:id/members/:uid', (req, res) => {
  const id = parseInt(req.params.id);
  const uid = parseInt(req.params.uid);
  if (!isSysadmin(req) && !isOrgAdmin(req, id)) return res.status(403).json({ message: '권한 없음' });
  const org = db.prepare(`SELECT owner_user_id FROM organizations WHERE id=?`).get(id);
  if (org?.owner_user_id === uid) return res.status(400).json({ message: '소유자는 제거할 수 없습니다.' });
  db.prepare(`UPDATE users SET organization_id = NULL, role = 'sales' WHERE id = ? AND organization_id = ?`).run(uid, id);
  res.json({ data: { ok: true } });
});

// === 초대 링크 ===

// 기관의 초대 목록 (관리자/sysadmin)
router.get('/:id/invitations', (req, res) => {
  const id = parseInt(req.params.id);
  if (!isSysadmin(req) && !isOrgAdmin(req, id)) return res.status(403).json({ message: '권한 없음' });
  const list = db.prepare(`SELECT i.*, u.name as creator_name FROM invitations i
    LEFT JOIN users u ON u.id = i.created_by
    WHERE i.organization_id = ? ORDER BY i.id DESC`).all(id);
  res.json({ data: list });
});

// 초대 생성
router.post('/:id/invitations', (req, res) => {
  const id = parseInt(req.params.id);
  if (!isSysadmin(req) && !isOrgAdmin(req, id)) return res.status(403).json({ message: '권한 없음' });
  const { email, role = 'sales', expires_days = 14, max_uses = 1 } = req.body || {};
  const token = genToken();
  const expires_at = expires_days ? new Date(Date.now() + parseInt(expires_days) * 86400000).toISOString().replace('T',' ').slice(0,19) : null;
  const r = db.prepare(`INSERT INTO invitations (organization_id,token,email,role,expires_at,max_uses,created_by)
    VALUES (?,?,?,?,?,?,?)`).run(id, token, email || null, role, expires_at, max_uses || 0, req.user.id);
  res.json({ data: { id: r.lastInsertRowid, token, expires_at, max_uses, role } });
});

// 초대 삭제
router.delete('/invitations/:invId', (req, res) => {
  const invId = parseInt(req.params.invId);
  const inv = db.prepare(`SELECT * FROM invitations WHERE id=?`).get(invId);
  if (!inv) return res.status(404).json({ message: 'not found' });
  if (!isSysadmin(req) && !isOrgAdmin(req, inv.organization_id)) return res.status(403).json({ message: '권한 없음' });
  db.prepare(`DELETE FROM invitations WHERE id=?`).run(invId);
  res.json({ data: { ok: true } });
});

module.exports = router;
