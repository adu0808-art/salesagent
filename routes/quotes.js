const express = require('express');
const db = require('../db');
const router = express.Router();

router.get('/', (req, res) => {
  const { q = '', status = '' } = req.query;
  let sql = `SELECT q.*, c.company, u.name as owner_name
    FROM quotes q
    LEFT JOIN customers c ON c.id = q.customer_id
    LEFT JOIN users u ON u.id = q.owner_user_id
    WHERE 1=1`;
  const params = [];
  if (q) { sql += ` AND (q.quote_no LIKE ? OR c.company LIKE ?)`; params.push(`%${q}%`, `%${q}%`); }
  if (status) { sql += ` AND q.status = ?`; params.push(status); }
  sql += ` ORDER BY q.id DESC`;
  res.json({ data: db.prepare(sql).all(...params) });
});

router.get('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const quote = db.prepare(`SELECT q.*, c.company, c.address, ct.name as contact_name, ct.email as contact_email, u.name as owner_name
    FROM quotes q
    LEFT JOIN customers c ON c.id = q.customer_id
    LEFT JOIN contacts ct ON ct.id = q.contact_id
    LEFT JOIN users u ON u.id = q.owner_user_id
    WHERE q.id = ?`).get(id);
  if (!quote) return res.status(404).json({ message: 'not found' });

  const groups = db.prepare(`SELECT * FROM quote_groups WHERE quote_id=? ORDER BY sort_order, id`).all(id);
  const items = db.prepare(`SELECT qi.*, p.name as product_name, e.name as edition_name, pi.license_unit, pi.period
    FROM quote_items qi
    LEFT JOIN products p ON p.id = qi.product_id
    LEFT JOIN editions e ON e.id = qi.edition_id
    LEFT JOIN price_items pi ON pi.id = qi.price_item_id
    WHERE qi.quote_id = ? ORDER BY qi.sort_order, qi.id`).all(id);

  // custom_fields_json 파싱
  items.forEach(it => {
    it.custom_fields = it.custom_fields_json ? (() => { try { return JSON.parse(it.custom_fields_json); } catch { return {}; } })() : {};
  });

  const grouped = groups.map(g => ({
    ...g,
    columns: g.columns_json ? JSON.parse(g.columns_json) : null,
    total_merge: g.total_merge_json ? (() => { try { return JSON.parse(g.total_merge_json); } catch { return null; } })() : null,
    items: g.block_type === 'rich' ? [] : items.filter(it => it.group_id === g.id),
  }));
  const ungrouped = items.filter(it => !it.group_id);
  if (ungrouped.length) grouped.unshift({ id: null, name: '기본 구성', block_type: 'quote', columns: null, sort_order: -1, items: ungrouped });

  quote.groups = grouped;
  quote.items = items;
  quote.locked = isLocked(quote.status);
  res.json({ data: quote });
});

// 단가 모델: list_price(소비자단가) × (1 − discount_rate/100) = unit_price(공급단가)
// amount = unit_price × qty × period_value (할인은 unit_price 산정에 이미 반영)
function calcItemAmount(it) {
  // 클라이언트가 unit_price를 보냈더라도 list_price+discount가 있으면 일관성 위해 재계산
  if (it.list_price != null) {
    it.unit_price = (it.list_price || 0) * (1 - ((it.discount_rate || 0) / 100));
  }
  const base = (it.list_price || it.unit_price || 0) * (it.qty || 0) * (it.period_value || 1);
  const supply = (it.unit_price || 0) * (it.qty || 0) * (it.period_value || 1);
  it.amount = supply;
  return { base, disc: base - supply };
}

// 견적블럭 항목만 합계에 반영, 정보블럭은 제외
function calcTotalsFromGroups(groups) {
  let subtotal = 0, discount_total = 0;
  (groups || []).forEach(g => {
    (g.items || []).forEach(calcItemAmount);
    if ((g.block_type || 'quote') !== 'quote') return; // 정보블럭 제외
    g.items.forEach(it => {
      const base = (it.list_price || it.unit_price || 0) * (it.qty || 0) * (it.period_value || 1);
      const supply = (it.unit_price || 0) * (it.qty || 0) * (it.period_value || 1);
      subtotal += base;
      discount_total += (base - supply);
    });
  });
  const net = subtotal - discount_total;
  const vat = Math.round(net * 0.1);
  const total = net + vat;
  return { subtotal, discount_total, vat, total };
}

// 호환용 (단순 항목 배열에서)
function calcTotals(items) {
  return calcTotalsFromGroups([{ block_type: 'quote', items }]);
}

// 발송 후에는 항목/메타 수정 불가 (상태 변경만 가능)
function isLocked(status) {
  return status && status !== 'draft';
}

function genQuoteNo() {
  const d = new Date();
  const ym = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}`;
  const cnt = db.prepare(`SELECT COUNT(*) as c FROM quotes WHERE quote_no LIKE ?`).get(`Q${ym}%`).c + 1;
  return `Q${ym}-${String(cnt).padStart(4,'0')}`;
}

// 견적은 'draft' 상태에서만 수정/삭제 가능 (확정 후 잠김)
function isLockedQuote(q) {
  return q && q.status && q.status !== 'draft';
}

const ITEM_COLS = `quote_id,group_id,product_id,edition_id,price_item_id,category,description,qty,period_value,list_price,unit_price,discount_rate,amount,note,custom_fields_json,sort_order`;
function bindItem(it, qid, gid, sort) {
  const cf = it.custom_fields && Object.keys(it.custom_fields).length ? JSON.stringify(it.custom_fields) : null;
  return [
    qid, gid || null,
    it.product_id || null, it.edition_id || null, it.price_item_id || null,
    it.category || null, it.description || null,
    it.qty || 1, it.period_value || 1,
    it.list_price || 0, it.unit_price || 0,
    it.discount_rate || 0, it.amount || 0,
    it.note || null, cf, sort,
  ];
}

// 구성+항목 일괄 저장: groups 우선, 없으면 items 단일 그룹화
function persistGroupsAndItems(qid, body) {
  db.prepare(`DELETE FROM quote_items WHERE quote_id=?`).run(qid);
  db.prepare(`DELETE FROM quote_groups WHERE quote_id=?`).run(qid);

  const groupIns = db.prepare(`INSERT INTO quote_groups (quote_id,name,block_type,columns_json,template_id,assignee,content_html,sort_order,total_merge_json,title_color) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  const itemIns  = db.prepare(`INSERT INTO quote_items (${ITEM_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  let groups = body.groups;
  if (!Array.isArray(groups) || groups.length === 0) {
    groups = [{ name: '기본 구성', block_type: 'quote', columns: null, items: body.items || [] }];
  }

  const allItems = [];
  groups.forEach((g, gi) => {
    const gid = groupIns.run(
      qid, g.name || `구성 ${gi+1}`,
      g.block_type || 'quote',
      g.columns ? JSON.stringify(g.columns) : null,
      g.template_id || null,
      g.assignee || null,
      g.content_html || null,
      gi,
      (g.total_merge && Object.keys(g.total_merge).length) ? JSON.stringify(g.total_merge) : null,
      g.title_color || null
    ).lastInsertRowid;
    (g.items || []).forEach((it, ii) => {
      const itItem = { ...it };
      itemIns.run(...bindItem(itItem, qid, gid, ii));
      allItems.push(itItem);
    });
  });
  return allItems;
}

// 견적 생성 — 항상 draft 상태로 생성, quote_no는 확정 시 발급
router.post('/', (req, res) => {
  const { customer_id, contact_id, currency = 'KRW',
          valid_until, memo, vat_inclusive = 0 } = req.body;
  if (!customer_id) return res.status(400).json({ message: '고객 필수' });

  const groupsForCalc = Array.isArray(req.body.groups) && req.body.groups.length
    ? req.body.groups
    : [{ block_type: 'quote', items: req.body.items || [] }];
  const totals = calcTotalsFromGroups(groupsForCalc);

  const tx = db.transaction(() => {
    const r = db.prepare(`INSERT INTO quotes
      (quote_no,customer_id,contact_id,owner_user_id,status,currency,subtotal,discount_total,vat,total,valid_until,memo,vat_inclusive,version)
      VALUES (NULL,?,?,?,'draft',?,?,?,?,?,?,?,?,1)`).run(
      customer_id, contact_id || null, req.user?.id || null, currency,
      totals.subtotal, totals.discount_total, totals.vat, totals.total, valid_until || null, memo || null,
      vat_inclusive ? 1 : 0
    );
    const qid = r.lastInsertRowid;
    // 그룹 리더로 자기 자신을 가리키게 설정
    db.prepare(`UPDATE quotes SET quote_group_id = ? WHERE id = ?`).run(qid, qid);
    persistGroupsAndItems(qid, req.body);
    return qid;
  });
  const id = tx();
  res.json({ data: { id, quote_no: null } });
});

// 견적 확정 — quote_no 발급, status='confirmed'
router.post('/:id/confirm', (req, res) => {
  const id = parseInt(req.params.id);
  const q = db.prepare(`SELECT * FROM quotes WHERE id=?`).get(id);
  if (!q) return res.status(404).json({ message: 'not found' });
  if (q.status !== 'draft') return res.status(400).json({ message: '이미 확정되었거나 확정 가능한 상태가 아닙니다.' });
  const quote_no = genQuoteNo();
  db.prepare(`UPDATE quotes SET status='confirmed', quote_no=?, confirmed_at=datetime('now') WHERE id=?`).run(quote_no, id);
  res.json({ data: { id, quote_no, status: 'confirmed' } });
});

// 견적 확정 취소 — quote_no/confirmed_at 제거, draft 복원
router.post('/:id/unconfirm', (req, res) => {
  const id = parseInt(req.params.id);
  const q = db.prepare(`SELECT * FROM quotes WHERE id=?`).get(id);
  if (!q) return res.status(404).json({ message: 'not found' });
  if (q.status === 'draft') return res.status(400).json({ message: '이미 작성중 상태입니다.' });
  db.prepare(`UPDATE quotes SET status='draft', quote_no=NULL, confirmed_at=NULL WHERE id=?`).run(id);
  res.json({ data: { id, status: 'draft' } });
});

// 견적 복사 헬퍼 — overrides에 quote_group_id, version 지정
function copyQuoteRecord(orig, overrides = {}) {
  const tx = db.transaction(() => {
    const r = db.prepare(`INSERT INTO quotes
      (quote_no,customer_id,contact_id,owner_user_id,status,currency,subtotal,discount_total,vat,total,valid_until,memo,vat_inclusive,quote_group_id,version)
      VALUES (NULL,?,?,?,'draft',?,?,?,?,?,?,?,?,?,?)`).run(
      orig.customer_id, orig.contact_id, orig.owner_user_id,
      orig.currency,
      orig.subtotal || 0, orig.discount_total || 0, orig.vat || 0, orig.total || 0,
      orig.valid_until, orig.memo, orig.vat_inclusive ? 1 : 0,
      overrides.quote_group_id ?? null, overrides.version ?? 1
    );
    const newId = r.lastInsertRowid;
    // 그룹 리더로 자기 자신 (새 그룹) 또는 지정된 group_id (같은 그룹)
    if (overrides.quote_group_id == null) {
      db.prepare(`UPDATE quotes SET quote_group_id = ? WHERE id = ?`).run(newId, newId);
    }
    // 그룹/아이템 복사
    const groups = db.prepare(`SELECT * FROM quote_groups WHERE quote_id=? ORDER BY sort_order, id`).all(orig.id);
    for (const g of groups) {
      const gr = db.prepare(`INSERT INTO quote_groups
        (quote_id,name,block_type,columns_json,template_id,assignee,content_html,sort_order,total_merge_json,title_color)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
        newId, g.name, g.block_type, g.columns_json, g.template_id, g.assignee, g.content_html, g.sort_order, g.total_merge_json, g.title_color
      );
      const newGroupId = gr.lastInsertRowid;
      const items = db.prepare(`SELECT * FROM quote_items WHERE group_id=? ORDER BY sort_order, id`).all(g.id);
      for (const it of items) {
        db.prepare(`INSERT INTO quote_items (${ITEM_COLS})
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
          newId, newGroupId, it.product_id, it.edition_id, it.price_item_id,
          it.category, it.description, it.qty, it.period_value,
          it.list_price, it.unit_price, it.discount_rate, it.amount, it.note,
          it.custom_fields_json, it.sort_order
        );
      }
    }
    return newId;
  });
  return tx();
}

// 같은 그룹의 새 버전 생성 (확정된 견적에 대한 변경/연관 견적)
router.post('/:id/version', (req, res) => {
  const id = parseInt(req.params.id);
  const orig = db.prepare(`SELECT * FROM quotes WHERE id=?`).get(id);
  if (!orig) return res.status(404).json({ message: 'not found' });
  const groupId = orig.quote_group_id || orig.id;
  const maxV = db.prepare(`SELECT COALESCE(MAX(version), 1) as v FROM quotes WHERE quote_group_id=?`).get(groupId).v;
  const newId = copyQuoteRecord(orig, { quote_group_id: groupId, version: maxV + 1 });
  res.json({ data: { id: newId, version: maxV + 1, quote_group_id: groupId } });
});

// 새 그룹의 복사본 생성
router.post('/:id/duplicate', (req, res) => {
  const id = parseInt(req.params.id);
  const orig = db.prepare(`SELECT * FROM quotes WHERE id=?`).get(id);
  if (!orig) return res.status(404).json({ message: 'not found' });
  const newId = copyQuoteRecord(orig, { quote_group_id: null, version: 1 });
  res.json({ data: { id: newId } });
});

// 공유 링크 토큰 발급 (없으면 생성)
router.post('/:id/share-token', (req, res) => {
  const id = parseInt(req.params.id);
  const q = db.prepare(`SELECT id, share_token FROM quotes WHERE id=?`).get(id);
  if (!q) return res.status(404).json({ message: 'not found' });
  let token = q.share_token;
  if (!token) {
    token = require('crypto').randomBytes(16).toString('hex');
    db.prepare(`UPDATE quotes SET share_token = ? WHERE id = ?`).run(token, id);
  }
  res.json({ data: { token, url: `/q/${token}` } });
});

// 수정 — 발송된 견적은 상태 변경만 허용
router.patch('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const existing = db.prepare(`SELECT * FROM quotes WHERE id=?`).get(id);
  if (!existing) return res.status(404).json({ message: 'not found' });

  const { customer_id, contact_id, status, currency, valid_until, memo, items, groups, vat_inclusive } = req.body;
  const locked = isLocked(existing.status);

  if (locked) {
    const onlyStatusChange = Object.keys(req.body).every(k => k === 'status');
    if (!onlyStatusChange) {
      return res.status(403).json({ message: '발송된 견적은 항목/내용 수정이 불가합니다. 상태 변경만 가능합니다.' });
    }
  }

  const tx = db.transaction(() => {
    if (!locked && (Array.isArray(items) || Array.isArray(groups))) {
      const groupsForCalc = Array.isArray(groups) && groups.length
        ? groups
        : [{ block_type: 'quote', items: items || [] }];
      const totals = calcTotalsFromGroups(groupsForCalc);
      persistGroupsAndItems(id, req.body);
      db.prepare(`UPDATE quotes SET subtotal=?,discount_total=?,vat=?,total=? WHERE id=?`)
        .run(totals.subtotal, totals.discount_total, totals.vat, totals.total, id);
    }
    const fields = { customer_id, contact_id, status, currency, valid_until, memo };
    const sets = [], values = [];
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined) { sets.push(`${k}=?`); values.push(v); }
    }
    if (vat_inclusive !== undefined) { sets.push('vat_inclusive=?'); values.push(vat_inclusive ? 1 : 0); }
    if (sets.length) {
      values.push(id);
      db.prepare(`UPDATE quotes SET ${sets.join(',')} WHERE id=?`).run(...values);
    }
  });
  tx();
  res.json({ data: { id } });
});

// 삭제 — 작성중(draft)은 누구나, 발송 후는 관리자만
router.delete('/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const q = db.prepare(`SELECT status FROM quotes WHERE id=?`).get(id);
  if (!q) return res.status(404).json({ message: 'not found' });
  if (isLocked(q.status)) {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: '발송된 견적은 관리자만 삭제할 수 있습니다.' });
    }
  }
  db.prepare(`DELETE FROM quotes WHERE id=?`).run(id);
  res.json({ data: { ok: true } });
});

// 견적서 HTML 렌더러 (저장된 견적/미리보기 공용)
function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// 컬럼 카탈로그 (서버측, 인쇄 렌더링용) — 합 ≤ ~696px (A4 콘텐츠 ~703px 안에 여유)
const COLUMN_CATALOG = {
  category:      { label: '구 분',         width: 70,  align: 'left',   type: 'text' },
  description:   { label: '내 역',         width: 180, align: 'left',   type: 'text' },
  qty:           { label: '수량',          width: 42,  align: 'center', type: 'number' },
  list_price:    { label: '소비자단가',    width: 88,  align: 'right',  type: 'currency' },
  unit_price:    { label: '공급단가',      width: 88,  align: 'right',  type: 'currency' },
  discount_rate: { label: '할인율',        width: 48,  align: 'center', type: 'percent' },
  amount:        { label: '공급 합계',     width: 100, align: 'right',  type: 'currency' },
  note:          { label: '비 고',         width: 80,  align: 'left',   type: 'text' },
};
// 절대 컬럼 너비 — 저장된 c.width가 있으면 그 값 그대로(스케일 없음).
// 없으면 카탈로그 기본값. (사용자가 절대값으로 설정한 그대로 인쇄)
function fitColumnWidths(cols) {
  return cols.map(c => {
    const def = COLUMN_CATALOG[c.id] || {};
    return Math.max(36, c.width || def.width || 100);
  });
}
const DEFAULT_QUOTE_COLUMNS = [
  { id:'category', label:'구 분' }, { id:'description', label:'내 역' },
  { id:'qty', label:'수량' }, { id:'list_price', label:'소비자단가' },
  { id:'discount_rate', label:'할인율' }, { id:'unit_price', label:'공급단가' },
  { id:'amount', label:'공급 합계' }, { id:'note', label:'비 고' },
];

function cellValue(it, col) {
  const fmt = n => '₩' + Math.round(n||0).toLocaleString();
  const colId = (typeof col === 'string') ? col : col.id;
  const colMeta = (typeof col === 'object') ? col : null;
  switch (colId) {
    case 'category':      return escHtml(it.category || '');
    case 'description': {
      const product = [it.product_name, it.edition_name].filter(Boolean).map(escHtml).join(' ');
      const desc = escHtml(it.description || '');
      if (product && desc) return `${product}<br><span style="color:#6b7280;font-size:9pt">${desc}</span>`;
      return product || desc;
    }
    case 'qty':           return it.qty != null ? String(it.qty) : '';
    case 'list_price':    return it.list_price ? fmt(it.list_price) : '';
    case 'unit_price':    return it.unit_price ? fmt(it.unit_price) : '';
    case 'discount_rate': return (it.discount_rate || 0) + '%';
    case 'amount':        return fmt(it.amount || 0);
    case 'note':          return escHtml(it.note || '');
    default: {
      // 커스텀 컬럼: type=currency면 통화 포맷, number면 숫자, 그외 텍스트
      const cf = it.custom_fields || (it.custom_fields_json ? (() => { try { return JSON.parse(it.custom_fields_json); } catch { return {}; } })() : {});
      const v = cf[colId];
      if (v == null || v === '') return '';
      if (colMeta && colMeta.type === 'currency') {
        const n = parseFloat(v) || 0;
        return fmt(n);
      }
      if (colMeta && colMeta.type === 'number') {
        return escHtml(String(v));
      }
      return escHtml(String(v));
    }
  }
}

function renderQuoteHtml(q, groups, options = {}) {
  const fmt = n => '₩' + Math.round(n||0).toLocaleString();
  const isPreview = !!options.preview;
  const vatInclusive = !!q.vat_inclusive;
  const vatLabel = vatInclusive ? '(부가세포함)' : '(부가세별도)';

  // 안전한 색상값(헤더에 인라인으로 들어가도록 #뒤에 hex 만)
  const safeColor = (c) => {
    if (!c) return null;
    const s = String(c).trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
    if (/^[0-9a-fA-F]{3,8}$/.test(s)) return '#' + s;
    return null;
  };
  // 색상이 어두운지 판정 (글자색 화이트 처리용)
  const isDark = (hex) => {
    if (!hex || hex.length < 7) return true;
    const r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
    if ([r,g,b].some(n => Number.isNaN(n))) return true;
    return (r*299 + g*587 + b*114) / 1000 < 140;
  };

  const groupSection = (g) => {
    const blockType = g.block_type || 'quote';
    const titleColor = safeColor(g.title_color);
    // 자유글 블럭 — 담당자 미표시
    if (blockType === 'rich') {
      const style = titleColor ? `style="background:${titleColor};color:${isDark(titleColor)?'#fff':'#1f2937'}"` : '';
      return `
        <div class="group-name rich" ${style}>${escHtml(g.name || '자유글')}</div>
        <div class="rich-content">${g.content_html || '<p class="muted">(내용 없음)</p>'}</div>`;
    }
    // 총 합계 블럭 — 모든 견적블럭의 amount 합계 표시
    if (blockType === 'total') {
      const grand = (groups || []).reduce((s, gg) => {
        if ((gg.block_type || 'quote') !== 'quote') return s;
        return s + (gg.items || []).reduce((ss, it) => ss + (it.amount || 0), 0);
      }, 0);
      const style = titleColor ? `style="background:${titleColor};color:${isDark(titleColor)?'#fff':'#1f2937'}"` : '';
      return `
        <div class="group-name total" ${style}>${escHtml(g.name || '총 합계')}</div>
        <div class="total-box">
          <span>${escHtml(g.name || '총 합계')} <span style="font-size:11pt;font-weight:400">${vatLabel}</span></span>
          <span class="amt">${fmt(grand)}</span>
        </div>`;
    }
    const cols = (Array.isArray(g.columns) && g.columns.length) ? g.columns : DEFAULT_QUOTE_COLUMNS;
    const isInfo = blockType === 'info';
    const sum = (g.items || []).reduce((s, it) => s + (it.amount || 0), 0);
    const amountIdx = cols.findIndex(c => c.id === 'amount');
    // 사용자 정의 합계 행 병합 정보
    // total_merge: { groups: [[startIdx,endIdx], ...] } — 인덱스는 cols 기준 (amount 셀 포함 가능)
    const mergeMap = {}; // 시작 인덱스 → span 길이; 시작이 아닌 셀은 -1로 마킹 (스킵)
    if (g.total_merge && Array.isArray(g.total_merge.groups)) {
      g.total_merge.groups.forEach(([s, e]) => {
        if (s == null || e == null || s >= e) return;
        const len = e - s + 1;
        mergeMap[s] = (mergeMap[s] || 0) > len ? mergeMap[s] : len;
        for (let k = s+1; k <= e; k++) mergeMap[k] = -1;
      });
    }
    const footer = isInfo ? '' : (() => {
      if (amountIdx === -1) return '';
      // 셀별로 독립 렌더링 (자동 병합 없음). 사용자가 정의한 total_merge.groups만 colspan 적용.
      const cells = [];
      for (let i = 0; i < cols.length; i++) {
        if (mergeMap[i] === -1) continue;
        const span = mergeMap[i] && mergeMap[i] > 0 ? mergeMap[i] : 1;
        const colspanAttr = span > 1 ? `colspan="${span}"` : '';
        const inRange = i <= amountIdx && (i + span - 1) >= amountIdx;
        if (inRange) {
          // 병합 범위 안에 amount → "공급가 합계 ₩..." 표시 (병합인 경우만 라벨 prefix 포함)
          if (span > 1 && i < amountIdx) {
            cells.push(`<td class="r" ${colspanAttr}><b>공급가 합계</b> <b>${fmt(sum)}</b></td>`);
          } else {
            cells.push(`<td class="r" ${colspanAttr}><b>${fmt(sum)}</b></td>`);
          }
        } else if (i + span - 1 === amountIdx - 1) {
          // amount 셀 바로 왼쪽까지 (단일/병합 셀) → 라벨
          cells.push(`<td class="r" ${colspanAttr}><b>공급가 합계</b></td>`);
        } else {
          cells.push(`<td ${colspanAttr}></td>`);
        }
      }
      return `<tfoot><tr>${cells.join('')}</tr></tfoot>`;
    })();
    const titleStyle = titleColor ? `style="background:${titleColor};color:${isDark(titleColor)?'#fff':'#1f2937'}"` : '';
    // 컬럼 비율로 폭 결정 — 테이블은 페이지 콘텐츠 영역 100%, 컬럼은 design 비율(%)로 분배
    const designWidths = fitColumnWidths(cols);
    const designTotal = designWidths.reduce((s, w) => s + w, 0) || 1;
    return `
      <div class="group-name ${isInfo ? 'info' : ''}" ${titleStyle}>${escHtml(g.name || '구성')} ${isInfo ? '<span class="badge-info">정보블럭</span>' : ''} ${g.assignee ? `<span class="badge-assignee">담당: ${escHtml(g.assignee)}</span>` : ''}</div>
      <table style="width:100%;table-layout:fixed">
        <colgroup>${designWidths.map(w => `<col style="width:${(w / designTotal * 100).toFixed(4)}%">`).join('')}</colgroup>
        <thead><tr>${cols.map(c => {
          const def = COLUMN_CATALOG[c.id] || {};
          const align = def.align || 'left';
          const a = align==='right'?'r':align==='center'?'c':'';
          return `<th class="${a} col-${c.id}">${escHtml(c.label || def.label || c.id)}</th>`;
        }).join('')}</tr></thead>
        <tbody>${(g.items || []).map(it => `<tr>${cols.map(c => {
          const def = COLUMN_CATALOG[c.id] || {};
          const align = def.align || 'left';
          const a = align==='right'?'r':align==='center'?'c':'';
          return `<td class="${a} col-${c.id}">${cellValue(it, c)}</td>`;
        }).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted c">항목 없음</td></tr>`}</tbody>
        ${footer}
      </table>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><title>견적서 ${escHtml(q.quote_no || '미리보기')}</title>
<style>
@page { size: A4 portrait; margin: 15mm; }
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{font-family:'Malgun Gothic','Segoe UI',sans-serif;color:#222;background:#fff;font-size:11pt}
.page{width:210mm;min-height:297mm;padding:14mm 12mm;background:#fff;margin:12px auto;box-shadow:0 2px 12px rgba(0,0,0,.08);overflow:hidden;max-width:210mm;display:flex;flex-direction:column}
.page > *{max-width:100%}
.contact-foot{margin-top:auto}
h1{font-size:26pt;letter-spacing:8px;text-align:center;margin:0 0 20px;border-bottom:3px double #333;padding-bottom:12px}
.meta{display:flex;justify-content:space-between;margin-bottom:18px;gap:8px}
.meta .box{flex:1;padding:10px;border:1px solid #d1d5db;border-radius:6px}
.meta .box h3{margin:0 0 6px;font-size:10pt;color:#6b7280}
.group-name{font-weight:700;font-size:11pt;background:#dbeafe;color:#1f2937;padding:6px 12px;margin-top:14px;border-radius:6px 6px 0 0;border:1px solid #cbd5e1;border-bottom:none}
.group-name.info{background:#f3f4f6}
.group-name.rich{background:#f5f3ff}
.group-name.total{background:#fef3c7}
.total-box{display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border:1px solid #cbd5e1;border-top:none;border-radius:0 0 6px 6px;font-size:10pt;font-weight:700;margin-bottom:14px}
.total-box .amt{font-size:12pt;font-weight:800}
.badge-info{background:#fbbf24;color:#1f2937;font-size:9pt;padding:2px 8px;border-radius:4px;margin-left:8px}
.badge-assignee{background:rgba(0,0,0,.08);color:#1f2937;font-size:9pt;padding:2px 8px;border-radius:4px;margin-left:8px}
.rich-content{padding:4px 14px;border:1px solid #e5e7eb;border-radius:0 0 6px 6px;font-size:11pt;line-height:1.45;margin-bottom:14px}
.rich-content > *:first-child{margin-top:0 !important}
.rich-content > *:last-child{margin-bottom:0 !important}
.rich-content p{margin:2px 0}
.rich-content p:empty{display:none}
.rich-content h1,.rich-content h2,.rich-content h3{margin:4px 0}
.rich-content ul,.rich-content ol{padding-left:22px;margin:2px 0}
.rich-content blockquote{border-left:4px solid #cbd5e1;padding-left:12px;color:#475569;margin:4px 0}
.rich-content table{margin:4px 0}
.rich-content img{max-width:100%}
.rich-content .callout{background:#1e293b;color:#fff;padding:14px 18px;border-radius:8px;margin:8px 0}
.rich-content .callout .callout-tag{color:#fbbf24;font-size:9pt;letter-spacing:1px;font-weight:700;margin-bottom:6px;display:block}
.rich-content .callout strong{color:#fbbf24}
table{width:100%;max-width:100%;border-collapse:collapse;margin:0 0 12px;table-layout:fixed}
th,td{border:1px solid #d1d5db;padding:5px 6px;font-size:9.5pt;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;overflow:hidden}
th{background:#f3f4f6;text-align:center;font-size:9pt}
th.col-category,th.col-qty,th.col-discount_rate{white-space:nowrap}
/* 구분: 한 줄 강제, 폰트 작게 */
td.col-category{white-space:nowrap;font-size:9pt}
/* 내역: 줄바꿈 가능 */
td.col-description{white-space:normal;width:auto}
/* 수량/할인율 — 짧은 값, nowrap */
td.col-qty,td.col-discount_rate{white-space:nowrap}
/* 통화 — 큰 숫자가 들어가므로 폰트 작게 */
td.col-list_price,td.col-unit_price,td.col-amount{font-size:9pt;white-space:nowrap;letter-spacing:-0.2px}
td.col-note{font-size:9pt}
td.r{text-align:right} td.c{text-align:center}
.muted{color:#9ca3af}
.totals{margin-left:auto;width:280px}
.totals tr td{border:none;padding:5px 8px}
.totals .grand{border-top:2px solid #333;font-size:13pt;font-weight:bold}
.foot{margin-top:32px;font-size:9pt;color:#6b7280;text-align:center}
@media print{
  body{background:#fff}
  .page{margin:0;box-shadow:none;width:auto;min-height:0;padding:0}
  .noprint{display:none!important}
}
</style></head><body><div class="page">
<h1>견 적 서</h1>
<div class="meta">
  <div class="box">
    <h3>수신</h3>
    <div><b>${escHtml(q.company || '')}</b> 귀중</div>
    <div>${escHtml(q.contact_name || '')} ${q.contact_email ? '('+escHtml(q.contact_email)+')' : ''}</div>
    <div>${escHtml(q.address || '')}</div>
  </div>
  <div class="box">
    <h3>견적 정보</h3>
    <div>견적번호: <b>${escHtml(q.quote_no || '(미리보기)')}</b></div>
    <div>작성일: ${(q.created_at || new Date().toISOString())?.slice(0,10) || ''}</div>
    <div>유효기간: ${escHtml(q.valid_until || '-')}</div>
    <div>담당자: ${escHtml(q.owner_name || '')}</div>
  </div>
</div>

${groups.map(groupSection).join('')}

${q.memo ? `<div style="margin-top:24px;padding:12px;background:#f9fafb;border-radius:6px;font-size:13px"><b>비고:</b> ${escHtml(q.memo)}</div>` : ''}

<div class="contact-foot">
  <table style="width:100%;border-collapse:collapse;margin-top:24px">
    <tr>
      <td style="background:#f3f4f6;padding:10px 12px;border:1px solid #d1d5db;width:120px;text-align:center;font-weight:700">영업 대표</td>
      <td style="padding:10px 12px;border:1px solid #d1d5db">
        ${q.org_name ? `<b>${escHtml(q.org_name)}</b> · ` : ''}${escHtml(q.owner_name || '')}${q.owner_dept ? ` <span style="color:#6b7280">(${escHtml(q.owner_dept)})</span>` : ''}
      </td>
    </tr>
    <tr>
      <td style="background:#f3f4f6;padding:10px 12px;border:1px solid #d1d5db;text-align:center;font-weight:700">연 락 처</td>
      <td style="padding:10px 12px;border:1px solid #d1d5db">
        ${q.owner_phone ? `<b>H.</b> ${escHtml(q.owner_phone)}` : ''}${q.owner_phone && q.owner_email ? '  /  ' : ''}${q.owner_email ? `<b>e-mail:</b> ${escHtml(q.owner_email)}` : ''}
      </td>
    </tr>
  </table>
</div>

</div></body></html>`;
}

// 견적서 HTML (저장된 견적)
router.get('/:id/print', (req, res) => {
  const id = parseInt(req.params.id);
  const q = db.prepare(`SELECT q.*, c.company, c.address,
    ct.name as contact_name, ct.email as contact_email,
    u.name as owner_name, u.email as owner_email, u.dept as owner_dept, u.phone as owner_phone,
    o.name as org_name
    FROM quotes q LEFT JOIN customers c ON c.id=q.customer_id
    LEFT JOIN contacts ct ON ct.id=q.contact_id
    LEFT JOIN users u ON u.id=q.owner_user_id
    LEFT JOIN organizations o ON o.id = u.organization_id
    WHERE q.id=?`).get(id);
  if (!q) return res.status(404).send('not found');

  const dbGroups = db.prepare(`SELECT * FROM quote_groups WHERE quote_id=? ORDER BY sort_order, id`).all(id);
  const items = db.prepare(`SELECT qi.*, p.name as product_name, e.name as edition_name
    FROM quote_items qi
    LEFT JOIN products p ON p.id=qi.product_id
    LEFT JOIN editions e ON e.id=qi.edition_id
    WHERE qi.quote_id=? ORDER BY qi.sort_order, qi.id`).all(id);
  items.forEach(it => {
    it.custom_fields = it.custom_fields_json ? (() => { try { return JSON.parse(it.custom_fields_json); } catch { return {}; } })() : {};
  });
  const groups = dbGroups.map(g => ({
    ...g,
    columns: g.columns_json ? (() => { try { return JSON.parse(g.columns_json); } catch { return null; } })() : null,
    total_merge: g.total_merge_json ? (() => { try { return JSON.parse(g.total_merge_json); } catch { return null; } })() : null,
    items: items.filter(it => it.group_id === g.id),
  }));
  const ungrouped = items.filter(it => !it.group_id);
  if (ungrouped.length) groups.unshift({ id: null, name: '기본 구성', items: ungrouped });

  res.set('Content-Type','text/html; charset=utf-8');
  res.send(renderQuoteHtml(q, groups));
});

// 미리보기 (저장 없이 POST 데이터로 렌더링)
router.post('/preview', (req, res) => {
  const body = req.body || {};
  const customer = body.customer_id ? db.prepare(`SELECT company, address FROM customers WHERE id=?`).get(body.customer_id) : null;
  const contact = body.contact_id ? db.prepare(`SELECT name, email FROM contacts WHERE id=?`).get(body.contact_id) : null;
  // 담당자: 명시적 owner_user_id > 현재 로그인 사용자 > 기본
  const ownerId = body.owner_user_id || req.user?.id;
  const owner = ownerId
    ? db.prepare(`SELECT u.name, u.email, u.dept, u.phone, o.name as org_name FROM users u LEFT JOIN organizations o ON o.id = u.organization_id WHERE u.id=?`).get(ownerId)
    : { name: '담당자', email: '', dept: '', phone: '', org_name: '' };

  // 항목별 amount 자동 계산 (입력값에 amount가 없을 수 있음)
  const groupsIn = Array.isArray(body.groups) && body.groups.length
    ? body.groups
    : [{ name: '기본 구성', block_type: 'quote', columns: null, items: body.items || [] }];
  const groups = groupsIn.map(g => ({
    name: g.name,
    block_type: g.block_type || 'quote',
    columns: g.columns || null,
    total_merge: g.total_merge || null,
    title_color: g.title_color || null,
    assignee: g.assignee || null,
    content_html: g.content_html || null,
    items: (g.items || []).map(it => {
      const base = (it.unit_price || 0) * (it.qty || 0) * (it.period_value || 1);
      const disc = base * ((it.discount_rate || 0) / 100);
      return { ...it, amount: base - disc };
    })
  }));
  const totals = calcTotalsFromGroups(groups);

  const q = {
    quote_no: '(미리보기)',
    company: customer?.company || '',
    address: customer?.address || '',
    contact_name: contact?.name || '',
    contact_email: contact?.email || '',
    owner_name: owner?.name || '',
    owner_email: owner?.email || '',
    owner_dept: owner?.dept || '',
    owner_phone: owner?.phone || '',
    org_name: owner?.org_name || '',
    valid_until: body.valid_until || '',
    memo: body.memo || '',
    vat_inclusive: body.vat_inclusive ? 1 : 0,
    subtotal: totals.subtotal,
    discount_total: totals.discount_total,
    vat: totals.vat,
    total: totals.total,
  };
  res.set('Content-Type','text/html; charset=utf-8');
  res.send(renderQuoteHtml(q, groups, { preview: true }));
});

module.exports = router;
// 공유 링크용 — 외부에서 사용 (server.js 의 /q/:token)
module.exports._renderQuoteHtmlForShare = renderQuoteHtml;
