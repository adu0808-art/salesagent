-- 소프트웨어 영업 지원 시스템 (Sales Agent) DB 스키마
-- SQLite

PRAGMA foreign_keys = ON;

-- 기관(테넌트)
CREATE TABLE IF NOT EXISTS organizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  owner_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 사용자 (시스템관리자/기관관리자/일반사용자)
-- role: sysadmin(시스템 전체) / admin(기관 소유자/관리자) / sales(기관 일반사용자) / manager(영업매니저)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'sales',
  dept TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 초대 링크
CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  email TEXT,                             -- 사전 지정 이메일(선택)
  role TEXT NOT NULL DEFAULT 'sales',     -- 가입 시 부여될 역할
  expires_at TEXT,
  max_uses INTEGER NOT NULL DEFAULT 1,    -- 0 = 무제한
  used_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 고객사
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company TEXT NOT NULL,
  industry TEXT,
  owner_user_id INTEGER REFERENCES users(id),
  address TEXT,
  memo TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 고객 담당자
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  position TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 제품 마스터
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT,
  description TEXT,
  keywords TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active/inactive
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 에디션 (Standard/Pro/Enterprise 등)
CREATE TABLE IF NOT EXISTS editions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  features TEXT,
  sort_order INTEGER DEFAULT 0
);

-- 가격 정책 (라이선스 단위 × 기간 × 통화)
CREATE TABLE IF NOT EXISTS price_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
  license_unit TEXT NOT NULL, -- USER / CPU / SITE
  period TEXT NOT NULL,       -- MONTH / YEAR / PERPETUAL
  currency TEXT NOT NULL DEFAULT 'KRW',
  unit_price REAL NOT NULL
);

-- 자료
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  type TEXT NOT NULL, -- intro/tech/case/manual/pricelist
  title TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0',
  file_name TEXT,
  file_path TEXT,
  file_size INTEGER,
  visibility TEXT NOT NULL DEFAULT 'public', -- public/internal/nda
  tags TEXT,
  uploaded_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 다운로드 링크 (보안 토큰)
CREATE TABLE IF NOT EXISTS download_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  expires_at TEXT,
  max_count INTEGER DEFAULT 0,           -- 0 = 무제한
  download_count INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 다운로드 이력
CREATE TABLE IF NOT EXISTS download_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id INTEGER NOT NULL REFERENCES download_links(id) ON DELETE CASCADE,
  ip TEXT,
  ua TEXT,
  recipient_email TEXT,
  downloaded_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 견적
CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_no TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  contact_id INTEGER REFERENCES contacts(id),
  owner_user_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'draft', -- draft/sent/approved/expired/won/lost
  currency TEXT NOT NULL DEFAULT 'KRW',
  subtotal REAL NOT NULL DEFAULT 0,
  discount_total REAL NOT NULL DEFAULT 0,
  vat REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  valid_until TEXT,
  memo TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 구성 / 블럭 (견적 안의 섹션: 예 "개발 내역", "서버 업그레이드")
CREATE TABLE IF NOT EXISTS quote_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  block_type TEXT NOT NULL DEFAULT 'quote',  -- 'quote'(견적블럭, 합계반영) / 'info'(정보블럭)
  columns_json TEXT,                         -- 컬럼 정의 JSON [{id,label}...]
  sort_order INTEGER DEFAULT 0
);

-- 블럭 템플릿 (블럭 추가 시 불러오는 프리셋)
CREATE TABLE IF NOT EXISTS block_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  block_type TEXT NOT NULL DEFAULT 'quote',
  description TEXT,
  columns_json TEXT,                -- [{id,label}, ...]
  default_items_json TEXT,          -- 기본 항목 (선택)
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 견적 항목 (이미지 양식: 구분/내역/수량/소비자단가/공급단가/공급합계/비고)
CREATE TABLE IF NOT EXISTS quote_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  group_id INTEGER REFERENCES quote_groups(id) ON DELETE SET NULL,
  product_id INTEGER REFERENCES products(id),
  edition_id INTEGER REFERENCES editions(id),
  price_item_id INTEGER REFERENCES price_items(id),
  category TEXT,            -- 구분 (예: 표준 내역 설계, 통합 모델 개발)
  description TEXT,         -- 내역 (제품 미선택 시 자유 텍스트)
  qty REAL NOT NULL DEFAULT 1,
  period_value INTEGER DEFAULT 1,
  list_price REAL DEFAULT 0,            -- 소비자단가
  unit_price REAL NOT NULL DEFAULT 0,   -- 공급단가
  discount_rate REAL NOT NULL DEFAULT 0,
  amount REAL NOT NULL DEFAULT 0,       -- 공급합계
  note TEXT,                -- 비고
  sort_order INTEGER DEFAULT 0
);

-- 견적구성 (제품+에디션+가격정책+기본값을 묶은 재사용 프리셋)
CREATE TABLE IF NOT EXISTS quote_configurations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                   -- 구성명 (예: "BizFlow Pro 연 라이선스 (사용자)")
  category TEXT,                        -- 기본 구분
  description TEXT,                     -- 기본 내역
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  edition_id INTEGER REFERENCES editions(id) ON DELETE SET NULL,
  price_item_id INTEGER REFERENCES price_items(id) ON DELETE SET NULL,
  default_qty REAL DEFAULT 1,
  default_period INTEGER DEFAULT 1,
  list_price REAL DEFAULT 0,
  supply_price REAL DEFAULT 0,
  default_discount REAL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 견적 템플릿 (여러 구성/항목을 묶은 견적서 양식)
CREATE TABLE IF NOT EXISTS quote_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS quote_template_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id INTEGER NOT NULL REFERENCES quote_templates(id) ON DELETE CASCADE,
  configuration_id INTEGER REFERENCES quote_configurations(id) ON DELETE SET NULL,
  category TEXT,
  description TEXT,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  edition_id INTEGER REFERENCES editions(id) ON DELETE SET NULL,
  price_item_id INTEGER REFERENCES price_items(id) ON DELETE SET NULL,
  qty REAL DEFAULT 1,
  period_value INTEGER DEFAULT 1,
  list_price REAL DEFAULT 0,
  unit_price REAL DEFAULT 0,
  discount_rate REAL DEFAULT 0,
  note TEXT,
  sort_order INTEGER DEFAULT 0
);

-- 메일 템플릿
CREATE TABLE IF NOT EXISTS email_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  scenario TEXT NOT NULL, -- intro/document/quote/remind
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 메일 발송 이력
CREATE TABLE IF NOT EXISTS email_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER REFERENCES customers(id),
  contact_id INTEGER REFERENCES contacts(id),
  template_id INTEGER REFERENCES email_templates(id),
  quote_id INTEGER REFERENCES quotes(id),
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  attachment_links TEXT, -- JSON array of download link tokens
  sent_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  opened_at TEXT,
  clicked_at TEXT,
  status TEXT NOT NULL DEFAULT 'sent' -- sent/opened/clicked/failed
);

-- 감사 로그
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- 인덱스
CREATE INDEX IF NOT EXISTS idx_contacts_customer ON contacts(customer_id);
CREATE INDEX IF NOT EXISTS idx_editions_product ON editions(product_id);
CREATE INDEX IF NOT EXISTS idx_price_items_edition ON price_items(edition_id);
CREATE INDEX IF NOT EXISTS idx_documents_product ON documents(product_id);
CREATE INDEX IF NOT EXISTS idx_dl_links_doc ON download_links(document_id);
CREATE INDEX IF NOT EXISTS idx_dl_logs_link ON download_logs(link_id);
CREATE INDEX IF NOT EXISTS idx_quotes_customer ON quotes(customer_id);
CREATE INDEX IF NOT EXISTS idx_quote_items_quote ON quote_items(quote_id);
CREATE INDEX IF NOT EXISTS idx_email_logs_customer ON email_logs(customer_id);
