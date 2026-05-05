const express = require('express');
const path = require('path');
const fs = require('fs');

const db = require('./db');

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true }));

// UTF-8 강제 (Windows 환경에서 일부 미들웨어가 charset 누락하는 경우 방어)
app.use((req, res, next) => {
  res.charset = 'utf-8';
  next();
});

// CORS 헤더 (모든 오리진 허용 - 개발/내부망용)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// 정적 파일 (HTML/CSS/JS는 UTF-8로 명시 + 캐시 비활성)
app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  lastModified: false,
  setHeaders: (res, filePath) => {
    res.setHeader('Cache-Control', 'no-store');
    if (filePath.endsWith('.html')) res.setHeader('Content-Type', 'text/html; charset=utf-8');
    else if (filePath.endsWith('.css')) res.setHeader('Content-Type', 'text/css; charset=utf-8');
    else if (filePath.endsWith('.js')) res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  }
}));

// 인증 미들웨어 (모든 요청에 req.user 설정)
const authRoutes = require('./routes/auth');
app.use(authRoutes.authMiddleware);
app.use('/api/auth', authRoutes);

// 보호 라우트 (로그인 필요)
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/')) return next();
  return authRoutes.requireAuth(req, res, next);
});

// 라우트
app.use('/api/organizations', require('./routes/organizations'));
app.use('/api/products', require('./routes/products'));
app.use('/api/customers', require('./routes/customers'));
app.use('/api/documents', require('./routes/documents'));
app.use('/api/quotes', require('./routes/quotes'));
app.use('/api/quote-templates', require('./routes/quote-templates'));
app.use('/api/emails', require('./routes/emails'));
app.use('/api/dashboard', require('./routes/dashboard'));

// 견적서 공유 링크 (공개) — 견적 발급 토큰으로 접근, 인증 불필요
app.get('/q/:token', (req, res) => {
  const token = req.params.token;
  const q = db.prepare(`SELECT q.*, c.company, c.address,
    ct.name as contact_name, ct.email as contact_email,
    u.name as owner_name, u.email as owner_email, u.dept as owner_dept, u.phone as owner_phone,
    o.name as org_name
    FROM quotes q LEFT JOIN customers c ON c.id=q.customer_id
    LEFT JOIN contacts ct ON ct.id=q.contact_id
    LEFT JOIN users u ON u.id=q.owner_user_id
    LEFT JOIN organizations o ON o.id = u.organization_id
    WHERE q.share_token=?`).get(token);
  if (!q) return res.status(404).send('링크를 찾을 수 없습니다.');

  const dbGroups = db.prepare(`SELECT * FROM quote_groups WHERE quote_id=? ORDER BY sort_order, id`).all(q.id);
  const items = db.prepare(`SELECT qi.*, p.name as product_name, e.name as edition_name
    FROM quote_items qi
    LEFT JOIN products p ON p.id=qi.product_id
    LEFT JOIN editions e ON e.id=qi.edition_id
    WHERE qi.quote_id=? ORDER BY qi.sort_order, qi.id`).all(q.id);
  items.forEach(it => {
    it.custom_fields = it.custom_fields_json ? (() => { try { return JSON.parse(it.custom_fields_json); } catch { return {}; } })() : {};
  });
  const groups = dbGroups.map(g => ({
    ...g,
    columns: g.columns_json ? (() => { try { return JSON.parse(g.columns_json); } catch { return null; } })() : null,
    total_merge: g.total_merge_json ? (() => { try { return JSON.parse(g.total_merge_json); } catch { return null; } })() : null,
    items: items.filter(it => it.group_id === g.id),
  }));

  const renderQuoteHtmlForShare = require('./routes/quotes')._renderQuoteHtmlForShare;
  res.set('Content-Type','text/html; charset=utf-8');
  res.set('Cache-Control','no-store');
  res.send(renderQuoteHtmlForShare(q, groups));
});

// 다운로드 링크 공개 엔드포인트
app.get('/d/:token', (req, res) => {
  const token = req.params.token;
  const link = db.prepare(`SELECT * FROM download_links WHERE token = ?`).get(token);
  if (!link) return res.status(404).send('링크를 찾을 수 없습니다.');
  if (link.expires_at && new Date(link.expires_at) < new Date()) {
    return res.status(410).send('만료된 링크입니다.');
  }
  if (link.max_count > 0 && link.download_count >= link.max_count) {
    return res.status(429).send('다운로드 횟수가 초과되었습니다.');
  }

  const doc = db.prepare(`SELECT * FROM documents WHERE id = ?`).get(link.document_id);
  if (!doc) return res.status(404).send('자료를 찾을 수 없습니다.');

  // 카운트 증가 + 로그
  db.prepare(`UPDATE download_links SET download_count = download_count + 1 WHERE id = ?`).run(link.id);
  db.prepare(`INSERT INTO download_logs (link_id,ip,ua,recipient_email) VALUES (?,?,?,?)`).run(
    link.id,
    req.ip,
    req.get('User-Agent') || '',
    req.query.email || null
  );

  if (doc.file_path && fs.existsSync(doc.file_path)) {
    return res.download(doc.file_path, doc.file_name || doc.title);
  }

  // 데모: 실제 파일 없으면 텍스트 응답
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html><html><head><meta charset="utf-8"><title>${doc.title}</title>
    <style>body{font-family:'Segoe UI',sans-serif;max-width:640px;margin:80px auto;padding:24px;color:#222}
    .card{border:1px solid #e5e7eb;border-radius:12px;padding:32px;background:#fff;box-shadow:0 4px 16px rgba(0,0,0,.05)}
    h1{font-size:20px;margin:0 0 12px} .meta{color:#6b7280;font-size:14px;margin-bottom:16px}
    .ok{display:inline-block;padding:8px 16px;background:#10b981;color:#fff;border-radius:8px;font-size:14px}
    </style></head><body><div class="card">
    <h1>${doc.title}</h1>
    <div class="meta">버전 ${doc.version} · ${doc.type}</div>
    <p>이 자료는 현재 데모 환경입니다. 실제 파일이 업로드되지 않아 다운로드 시뮬레이션만 기록됩니다.</p>
    <p>다운로드 카운트: <b>${link.download_count + 1}</b></p>
    <span class="ok">✓ 다운로드 이력이 기록되었습니다</span>
    </div></body></html>`);
});

// 메일 픽셀 추적
app.get('/p/:logId.gif', (req, res) => {
  const id = parseInt(req.params.logId);
  if (id) {
    db.prepare(`UPDATE email_logs SET opened_at = COALESCE(opened_at, datetime('now','localtime')), status = CASE WHEN status='sent' THEN 'opened' ELSE status END WHERE id = ?`).run(id);
  }
  // 1x1 transparent gif
  const gif = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');
  res.set('Content-Type', 'image/gif');
  res.send(gif);
});

// 클릭 추적 리다이렉트
app.get('/c/:logId', (req, res) => {
  const id = parseInt(req.params.logId);
  const target = req.query.u;
  if (id) {
    db.prepare(`UPDATE email_logs SET clicked_at = COALESCE(clicked_at, datetime('now','localtime')), status='clicked' WHERE id = ?`).run(id);
  }
  res.redirect(target || '/');
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✓ Sales Agent 실행 중: http://localhost:${PORT}`);
  console.log(`  DB: ${path.join(__dirname, 'DB', 'sales_agent.db')}`);
});
