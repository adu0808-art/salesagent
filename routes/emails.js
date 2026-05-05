const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const router = express.Router();

// 템플릿 목록
router.get('/templates', (req, res) => {
  res.json({ data: db.prepare(`SELECT * FROM email_templates ORDER BY id`).all() });
});

router.post('/templates', (req, res) => {
  const { name, scenario = 'intro', subject, body } = req.body;
  if (!name || !subject || !body) return res.status(400).json({ message: 'name/subject/body 필수' });
  const r = db.prepare(`INSERT INTO email_templates (name,scenario,subject,body) VALUES (?,?,?,?)`)
    .run(name, scenario, subject, body);
  res.json({ data: { id: r.lastInsertRowid } });
});

router.patch('/templates/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const fields = ['name','scenario','subject','body'];
  const sets = [], values = [];
  for (const f of fields) {
    if (req.body[f] !== undefined) { sets.push(`${f}=?`); values.push(req.body[f]); }
  }
  if (!sets.length) return res.json({ data: { id } });
  values.push(id);
  db.prepare(`UPDATE email_templates SET ${sets.join(',')} WHERE id=?`).run(...values);
  res.json({ data: { id } });
});

router.delete('/templates/:id', (req, res) => {
  db.prepare(`DELETE FROM email_templates WHERE id=?`).run(parseInt(req.params.id));
  res.json({ data: { ok: true } });
});

// 발송 이력
router.get('/logs', (req, res) => {
  const { customer_id, q } = req.query;
  let sql = `SELECT el.*, c.company, ct.name as contact_name
    FROM email_logs el
    LEFT JOIN customers c ON c.id = el.customer_id
    LEFT JOIN contacts ct ON ct.id = el.contact_id
    WHERE 1=1`;
  const params = [];
  if (customer_id) { sql += ` AND el.customer_id = ?`; params.push(customer_id); }
  if (q) { sql += ` AND (el.subject LIKE ? OR el.to_email LIKE ?)`; params.push(`%${q}%`, `%${q}%`); }
  sql += ` ORDER BY el.sent_at DESC LIMIT 200`;
  res.json({ data: db.prepare(sql).all(...params) });
});

router.get('/logs/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const log = db.prepare(`SELECT el.*, c.company FROM email_logs el
    LEFT JOIN customers c ON c.id=el.customer_id WHERE el.id=?`).get(id);
  if (!log) return res.status(404).json({ message: 'not found' });
  res.json({ data: log });
});

// 메일 발송 (시뮬레이션 - DB에 기록)
// body: { customer_id, contact_id, template_id, to_email, subject, body, document_ids: [...], quote_id, link_options }
router.post('/send', (req, res) => {
  const {
    customer_id, contact_id, template_id, to_email, subject, body,
    document_ids = [], quote_id = null,
    link_options = { expires_days: 14, max_count: 0 }
  } = req.body;

  if (!to_email || !subject) return res.status(400).json({ message: '수신자/제목 필수' });

  const tokens = [];
  let finalBody = body || '';

  // 자료 첨부 → 다운로드 링크 자동 발급
  for (const docId of document_ids) {
    const doc = db.prepare(`SELECT * FROM documents WHERE id=?`).get(docId);
    if (!doc) continue;
    const token = crypto.randomBytes(20).toString('base64url');
    const expires_at = new Date(Date.now() + (link_options.expires_days || 14) * 86400000)
      .toISOString().replace('T',' ').slice(0,19);
    db.prepare(`INSERT INTO download_links (document_id,token,expires_at,max_count,created_by) VALUES (?,?,?,?,?)`)
      .run(docId, token, expires_at, link_options.max_count || 0, req.user?.id || null);
    tokens.push({ token, title: doc.title, url: `/d/${token}` });
  }

  // 본문 내 {{다운로드링크}} 자동 치환
  if (tokens.length && finalBody.includes('{{다운로드링크}}')) {
    const block = tokens.map(t => `• ${t.title}: ${t.url}`).join('\n');
    finalBody = finalBody.replace(/\{\{다운로드링크\}\}/g, block);
  } else if (tokens.length) {
    finalBody += `\n\n[첨부 자료]\n` + tokens.map(t => `• ${t.title}: ${t.url}`).join('\n');
  }

  const r = db.prepare(`INSERT INTO email_logs
    (customer_id,contact_id,template_id,quote_id,to_email,subject,body,attachment_links,status)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(
    customer_id || null, contact_id || null, template_id || null, quote_id,
    to_email, subject, finalBody,
    JSON.stringify(tokens.map(t => t.token)),
    'sent'
  );

  // 견적 메일이면 견적 상태 변경
  if (quote_id) {
    db.prepare(`UPDATE quotes SET status='sent' WHERE id=? AND status='draft'`).run(quote_id);
  }

  res.json({ data: { id: r.lastInsertRowid, attachments: tokens } });
});

// 메일 로그 삭제
router.delete('/logs/:id', (req, res) => {
  db.prepare(`DELETE FROM email_logs WHERE id=?`).run(parseInt(req.params.id));
  res.json({ data: { ok: true } });
});

// 시뮬레이션: 열람/클릭 토글 (테스트용)
router.post('/logs/:id/simulate-open', (req, res) => {
  db.prepare(`UPDATE email_logs SET opened_at = COALESCE(opened_at, datetime('now','localtime')),
    status = CASE WHEN status='sent' THEN 'opened' ELSE status END WHERE id=?`).run(parseInt(req.params.id));
  res.json({ data: { ok: true } });
});

module.exports = router;
