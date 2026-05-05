const express = require('express');
const db = require('../db');
const router = express.Router();

const ITEM_COLS = `template_id,configuration_id,category,description,product_id,edition_id,price_item_id,qty,period_value,list_price,unit_price,discount_rate,note,sort_order`;
function bindItem(it, tplId, sort) {
  return [
    tplId, it.configuration_id || null,
    it.category || null, it.description || null,
    it.product_id || null, it.edition_id || null, it.price_item_id || null,
    it.qty || 1, it.period_value || 1,
    it.list_price || 0, it.unit_price || 0, it.discount_rate || 0,
    it.note || null, sort,
  ];
}

router.get('/', (req, res) => {
  const list = db.prepare(`SELECT t.*,
    (SELECT COUNT(*) FROM quote_template_items WHERE template_id = t.id) as item_count
    FROM quote_templates t ORDER BY t.id DESC`).all();
  res.json({ data: list });
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const tpl = db.prepare(`SELECT * FROM quote_templates WHERE id=?`).get(id);
  if (!tpl) return res.status(404).json({ message: 'not found' });
  tpl.items = db.prepare(`SELECT ti.*, p.name as product_name, e.name as edition_name, qc.name as configuration_name
    FROM quote_template_items ti
    LEFT JOIN products p ON p.id = ti.product_id
    LEFT JOIN editions e ON e.id = ti.edition_id
    LEFT JOIN quote_configurations qc ON qc.id = ti.configuration_id
    WHERE ti.template_id = ? ORDER BY ti.sort_order, ti.id`).all(id);
  res.json({ data: tpl });
});

router.post('/', (req, res) => {
  const { name, description, items = [] } = req.body;
  if (!name) return res.status(400).json({ message: '템플릿명 필수' });
  const tx = db.transaction(() => {
    const r = db.prepare(`INSERT INTO quote_templates (name,description) VALUES (?,?)`)
      .run(name, description || null);
    const tplId = r.lastInsertRowid;
    const ins = db.prepare(`INSERT INTO quote_template_items (${ITEM_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    items.forEach((it, i) => ins.run(...bindItem(it, tplId, i)));
    return tplId;
  });
  res.json({ data: { id: tx() } });
});

router.patch('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const exists = db.prepare(`SELECT id FROM quote_templates WHERE id=?`).get(id);
  if (!exists) return res.status(404).json({ message: 'not found' });
  const { name, description, items } = req.body;

  const tx = db.transaction(() => {
    const fields = { name, description };
    const sets = [], values = [];
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) { sets.push(`${k}=?`); values.push(v); }
    }
    if (sets.length) {
      values.push(id);
      db.prepare(`UPDATE quote_templates SET ${sets.join(',')} WHERE id=?`).run(...values);
    }
    if (Array.isArray(items)) {
      db.prepare(`DELETE FROM quote_template_items WHERE template_id=?`).run(id);
      const ins = db.prepare(`INSERT INTO quote_template_items (${ITEM_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      items.forEach((it, i) => ins.run(...bindItem(it, id, i)));
    }
  });
  tx();
  res.json({ data: { id } });
});

router.delete('/:id', (req, res) => {
  db.prepare(`DELETE FROM quote_templates WHERE id=?`).run(parseInt(req.params.id));
  res.json({ data: { ok: true } });
});

module.exports = router;
