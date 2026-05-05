const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, '..', 'public', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const safe = Date.now() + '_' + crypto.randomBytes(6).toString('hex') + ext;
    cb(null, safe);
  }
});
const upload = multer({ storage, limits: { fileSize: 1024 * 1024 * 1024 } }); // 1GB

router.get('/', (req, res) => {
  const { product_id = '', q = '', type = '' } = req.query;
  let sql = `SELECT d.*, p.name as product_name FROM documents d
    LEFT JOIN products p ON p.id = d.product_id WHERE 1=1`;
  const params = [];
  if (product_id) { sql += ` AND d.product_id = ?`; params.push(product_id); }
  if (q)          { sql += ` AND (d.title LIKE ? OR d.tags LIKE ?)`; params.push(`%${q}%`, `%${q}%`); }
  if (type)       { sql += ` AND d.type = ?`; params.push(type); }
  sql += ` ORDER BY d.id DESC`;
  res.json({ data: db.prepare(sql).all(...params) });
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const doc = db.prepare(`SELECT d.*, p.name as product_name FROM documents d
    LEFT JOIN products p ON p.id = d.product_id WHERE d.id = ?`).get(id);
  if (!doc) return res.status(404).json({ message: 'not found' });
  doc.links = db.prepare(`SELECT * FROM download_links WHERE document_id = ? ORDER BY id DESC`).all(id);
  doc.logs = db.prepare(`SELECT dl.*, dlk.token FROM download_logs dl
    JOIN download_links dlk ON dlk.id = dl.link_id
    WHERE dlk.document_id = ? ORDER BY dl.downloaded_at DESC LIMIT 50`).all(id);
  res.json({ data: doc });
});

// 자료 등록 (파일 첨부 옵션)
router.post('/', upload.single('file'), (req, res) => {
  const { product_id, type = 'intro', title, version = '1.0', visibility = 'public', tags } = req.body;
  if (!title) return res.status(400).json({ message: '제목 필수' });
  const file = req.file;
  const r = db.prepare(`INSERT INTO documents (product_id,type,title,version,file_name,file_path,file_size,visibility,tags,uploaded_by)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    product_id || null, type, title, version,
    file ? file.originalname : null,
    file ? file.path : null,
    file ? file.size : 0,
    visibility, tags || null, req.user?.id || null
  );
  res.json({ data: { id: r.lastInsertRowid } });
});

router.patch('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const fields = ['product_id','type','title','version','visibility','tags'];
  const sets = [], values = [];
  for (const f of fields) {
    if (req.body[f] !== undefined) { sets.push(`${f}=?`); values.push(req.body[f]); }
  }
  if (!sets.length) return res.json({ data: { id } });
  values.push(id);
  db.prepare(`UPDATE documents SET ${sets.join(',')} WHERE id=?`).run(...values);
  res.json({ data: { id } });
});

router.delete('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const doc = db.prepare(`SELECT * FROM documents WHERE id=?`).get(id);
  if (doc && doc.file_path && fs.existsSync(doc.file_path)) {
    try { fs.unlinkSync(doc.file_path); } catch {}
  }
  db.prepare(`DELETE FROM documents WHERE id=?`).run(id);
  res.json({ data: { ok: true } });
});

// 다운로드 링크 생성
router.post('/:id/links', (req, res) => {
  const document_id = parseInt(req.params.id);
  const { expires_days = 14, max_count = 0, password } = req.body;
  const token = crypto.randomBytes(24).toString('base64url');
  const expires_at = new Date(Date.now() + parseInt(expires_days) * 86400000)
    .toISOString().replace('T', ' ').slice(0, 19);
  const password_hash = password ? crypto.createHash('sha256').update(password).digest('hex') : null;

  const r = db.prepare(`INSERT INTO download_links (document_id,token,expires_at,max_count,password_hash,created_by)
    VALUES (?,?,?,?,?,?)`).run(document_id, token, expires_at, max_count, password_hash, req.user?.id || null);
  res.json({ data: { id: r.lastInsertRowid, token, url: `/d/${token}`, expires_at } });
});

router.get('/:id/links', (req, res) => {
  const document_id = parseInt(req.params.id);
  const links = db.prepare(`SELECT * FROM download_links WHERE document_id=? ORDER BY id DESC`).all(document_id);
  res.json({ data: links });
});

router.delete('/links/:lid', (req, res) => {
  db.prepare(`DELETE FROM download_links WHERE id=?`).run(parseInt(req.params.lid));
  res.json({ data: { ok: true } });
});

module.exports = router;
