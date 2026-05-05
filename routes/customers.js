const express = require('express');
const db = require('../db');
const router = express.Router();

router.get('/', (req, res) => {
  const { q = '' } = req.query;
  let sql = `SELECT c.*, u.name as owner_name,
    (SELECT COUNT(*) FROM contacts WHERE customer_id = c.id) as contact_count
    FROM customers c LEFT JOIN users u ON u.id = c.owner_user_id`;
  const params = [];
  if (q) {
    sql += ` WHERE c.company LIKE ? OR c.industry LIKE ?`;
    params.push(`%${q}%`, `%${q}%`);
  }
  sql += ` ORDER BY c.id DESC`;
  res.json({ data: db.prepare(sql).all(...params) });
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const customer = db.prepare(`SELECT c.*, u.name as owner_name FROM customers c
    LEFT JOIN users u ON u.id = c.owner_user_id WHERE c.id = ?`).get(id);
  if (!customer) return res.status(404).json({ message: 'not found' });
  customer.contacts = db.prepare(`SELECT * FROM contacts WHERE customer_id = ? ORDER BY is_primary DESC, id`).all(id);
  res.json({ data: customer });
});

// 활동 타임라인 (메일/견적/다운로드 통합)
router.get('/:id/timeline', (req, res) => {
  const id = parseInt(req.params.id);
  const items = [];

  const emails = db.prepare(`SELECT id, sent_at as ts, subject, to_email, status, opened_at, clicked_at
    FROM email_logs WHERE customer_id = ? ORDER BY sent_at DESC`).all(id);
  emails.forEach(e => items.push({
    type: 'email', ts: e.ts,
    title: `메일 발송: ${e.subject}`,
    subtitle: `→ ${e.to_email} · 상태: ${e.status}${e.opened_at ? ' · 열람' : ''}${e.clicked_at ? ' · 클릭' : ''}`,
    ref_id: e.id
  }));

  const quotes = db.prepare(`SELECT id, created_at as ts, quote_no, total, status FROM quotes WHERE customer_id = ?`).all(id);
  quotes.forEach(q => items.push({
    type: 'quote', ts: q.ts,
    title: `견적 ${q.quote_no} (${q.status})`,
    subtitle: `합계 ${formatKRW(q.total)}`,
    ref_id: q.id
  }));

  // 다운로드 (이메일 첨부 링크 토큰을 통한 다운로드)
  const downloads = db.prepare(`
    SELECT dl.id, dl.downloaded_at as ts, d.title, d.id as doc_id, dl.recipient_email
    FROM download_logs dl
    JOIN download_links dlk ON dlk.id = dl.link_id
    JOIN documents d ON d.id = dlk.document_id
    JOIN email_logs el ON el.attachment_links LIKE '%' || dlk.token || '%'
    WHERE el.customer_id = ?
    GROUP BY dl.id
  `).all(id);
  downloads.forEach(dn => items.push({
    type: 'download', ts: dn.ts,
    title: `자료 다운로드: ${dn.title}`,
    subtitle: dn.recipient_email || '',
    ref_id: dn.doc_id
  }));

  items.sort((a, b) => (b.ts || '').localeCompare(a.ts || ''));
  res.json({ data: items });
});

router.post('/', (req, res) => {
  const { company, industry, address, owner_user_id, memo } = req.body;
  if (!company) return res.status(400).json({ message: '회사명 필수' });
  const r = db.prepare(`INSERT INTO customers (company,industry,address,owner_user_id,memo) VALUES (?,?,?,?,?)`)
    .run(company, industry || null, address || null, owner_user_id || null, memo || null);
  res.json({ data: { id: r.lastInsertRowid } });
});

router.patch('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const fields = ['company','industry','address','owner_user_id','memo'];
  const sets = [], values = [];
  for (const f of fields) {
    if (req.body[f] !== undefined) { sets.push(`${f}=?`); values.push(req.body[f]); }
  }
  if (!sets.length) return res.json({ data: { id } });
  values.push(id);
  db.prepare(`UPDATE customers SET ${sets.join(',')} WHERE id=?`).run(...values);
  res.json({ data: { id } });
});

router.delete('/:id', (req, res) => {
  db.prepare(`DELETE FROM customers WHERE id=?`).run(parseInt(req.params.id));
  res.json({ data: { ok: true } });
});

// 담당자 추가
router.post('/:id/contacts', (req, res) => {
  const customer_id = parseInt(req.params.id);
  const { name, email, phone, position, is_primary = 0 } = req.body;
  if (!name || !email) return res.status(400).json({ message: '이름/이메일 필수' });
  const r = db.prepare(`INSERT INTO contacts (customer_id,name,email,phone,position,is_primary) VALUES (?,?,?,?,?,?)`)
    .run(customer_id, name, email, phone || null, position || null, is_primary ? 1 : 0);
  res.json({ data: { id: r.lastInsertRowid } });
});

router.delete('/contacts/:cid', (req, res) => {
  db.prepare(`DELETE FROM contacts WHERE id=?`).run(parseInt(req.params.cid));
  res.json({ data: { ok: true } });
});

function formatKRW(n) {
  return '₩' + Math.round(n || 0).toLocaleString();
}

module.exports = router;
