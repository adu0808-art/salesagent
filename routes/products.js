const express = require('express');
const db = require('../db');
const router = express.Router();

// 목록 (검색/필터)
router.get('/', (req, res) => {
  const { q = '', category = '' } = req.query;
  const params = [];
  let where = "WHERE 1=1";
  if (q) {
    where += " AND (name LIKE ? OR code LIKE ? OR keywords LIKE ?)";
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  if (category) {
    where += " AND category = ?";
    params.push(category);
  }
  const rows = db.prepare(`SELECT * FROM products ${where} ORDER BY id DESC`).all(...params);
  res.json({ data: rows });
});

// 상세 (에디션 + 가격 + 자료 포함)
router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const product = db.prepare(`SELECT * FROM products WHERE id = ?`).get(id);
  if (!product) return res.status(404).json({ message: '제품을 찾을 수 없습니다.' });

  const editions = db.prepare(`SELECT * FROM editions WHERE product_id = ? ORDER BY sort_order, id`).all(id);
  const editionIds = editions.map(e => e.id);
  const prices = editionIds.length
    ? db.prepare(`SELECT * FROM price_items WHERE edition_id IN (${editionIds.map(() => '?').join(',')})`).all(...editionIds)
    : [];
  for (const e of editions) {
    e.prices = prices.filter(p => p.edition_id === e.id);
  }

  const documents = db.prepare(`SELECT * FROM documents WHERE product_id = ? ORDER BY id DESC`).all(id);

  res.json({ data: { ...product, editions, documents } });
});

// 등록
router.post('/', (req, res) => {
  const { code, name, category, description, keywords, status = 'active' } = req.body;
  if (!code || !name) return res.status(400).json({ message: '코드와 이름은 필수입니다.' });
  try {
    const r = db.prepare(`INSERT INTO products (code,name,category,description,keywords,status) VALUES (?,?,?,?,?,?)`)
      .run(code, name, category || null, description || null, keywords || null, status);
    res.json({ data: { id: r.lastInsertRowid } });
  } catch (e) {
    res.status(400).json({ message: e.message });
  }
});

// 수정
router.patch('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const fields = ['code','name','category','description','keywords','status'];
  const sets = [];
  const values = [];
  for (const f of fields) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); values.push(req.body[f]); }
  }
  if (!sets.length) return res.json({ data: { id } });
  values.push(id);
  db.prepare(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`).run(...values);
  res.json({ data: { id } });
});

// 삭제
router.delete('/:id', (req, res) => {
  db.prepare(`DELETE FROM products WHERE id = ?`).run(parseInt(req.params.id));
  res.json({ data: { ok: true } });
});

// 에디션 추가
router.post('/:id/editions', (req, res) => {
  const product_id = parseInt(req.params.id);
  const { name, features, sort_order = 0 } = req.body;
  if (!name) return res.status(400).json({ message: '에디션명은 필수입니다.' });
  const r = db.prepare(`INSERT INTO editions (product_id,name,features,sort_order) VALUES (?,?,?,?)`)
    .run(product_id, name, features || null, sort_order);
  res.json({ data: { id: r.lastInsertRowid } });
});

router.delete('/editions/:eid', (req, res) => {
  db.prepare(`DELETE FROM editions WHERE id = ?`).run(parseInt(req.params.eid));
  res.json({ data: { ok: true } });
});

// 가격 정책 추가
router.post('/editions/:eid/prices', (req, res) => {
  const edition_id = parseInt(req.params.eid);
  const { license_unit, period, currency = 'KRW', unit_price } = req.body;
  if (!license_unit || !period || unit_price === undefined) {
    return res.status(400).json({ message: 'license_unit/period/unit_price 필수' });
  }
  const r = db.prepare(`INSERT INTO price_items (edition_id,license_unit,period,currency,unit_price) VALUES (?,?,?,?,?)`)
    .run(edition_id, license_unit, period, currency, parseFloat(unit_price));
  res.json({ data: { id: r.lastInsertRowid } });
});

router.delete('/prices/:pid', (req, res) => {
  db.prepare(`DELETE FROM price_items WHERE id = ?`).run(parseInt(req.params.pid));
  res.json({ data: { ok: true } });
});

module.exports = router;
