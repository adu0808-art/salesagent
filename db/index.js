const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

// DB 디렉토리: 환경변수 DB_DIR 우선 (Railway Volume 등 영구 저장소).
// 미설정 시 프로젝트 루트의 ./DB (로컬 개발 기본).
const DB_DIR = process.env.DB_DIR || path.join(__dirname, '..', 'DB');
if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });

const DB_PATH = path.join(DB_DIR, 'sales_agent.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8');
db.exec(schema);

// 기존 DB에 신규 컬럼이 없는 경우 마이그레이션
function ensureColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.find(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    console.log(`✓ migrated ${table}.${column}`);
  }
}
ensureColumn('quote_items', 'category',   'TEXT');
ensureColumn('quote_items', 'list_price', 'REAL DEFAULT 0');
ensureColumn('quote_items', 'note',       'TEXT');
ensureColumn('quote_items', 'group_id',   'INTEGER REFERENCES quote_groups(id) ON DELETE SET NULL');
ensureColumn('quote_items', 'custom_fields_json', 'TEXT');
ensureColumn('quote_template_items', 'custom_fields_json', 'TEXT');
ensureColumn('quote_configurations', 'custom_fields_json', 'TEXT');
ensureColumn('quote_configurations', 'default_html', 'TEXT');
ensureColumn('quote_groups', 'block_type', "TEXT NOT NULL DEFAULT 'quote'");
ensureColumn('quote_groups', 'columns_json', 'TEXT');
ensureColumn('quote_groups', 'template_id', 'INTEGER REFERENCES block_templates(id) ON DELETE SET NULL');
ensureColumn('quote_groups', 'assignee', 'TEXT');
ensureColumn('quote_groups', 'content_html', 'TEXT');
ensureColumn('users', 'phone', 'TEXT');
ensureColumn('block_templates', 'default_html', 'TEXT');
ensureColumn('quotes', 'vat_inclusive', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('quote_groups', 'total_merge_json', 'TEXT');
ensureColumn('quote_groups', 'title_color', 'TEXT');
ensureColumn('quotes', 'quote_group_id', 'INTEGER');
ensureColumn('quotes', 'version', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('quotes', 'confirmed_at', 'DATETIME');
ensureColumn('quotes', 'share_token', 'TEXT');
// 기존 견적의 quote_group_id가 비어있으면 자기 자신으로 설정 (그룹 리더)
db.exec(`UPDATE quotes SET quote_group_id = id WHERE quote_group_id IS NULL`);
// 견적번호 컬럼: NOT NULL 제약 제거 (확정 시에만 부여)
(function relaxQuoteNoNullable() {
  try {
    const cols = db.prepare(`PRAGMA table_info(quotes)`).all();
    const qn = cols.find(c => c.name === 'quote_no');
    if (!qn || qn.notnull !== 1) return; // 이미 nullable
    const colNames = cols.map(c => c.name).join(',');

    db.pragma('foreign_keys = OFF');
    const tx = db.transaction(() => {
      // 알려진 quotes 스키마 + ensureColumn으로 추가된 모든 컬럼을 그대로 복사
      // CREATE TABLE 정의는 schema.sql과 동일하되 quote_no를 nullable로
      db.exec(`
        CREATE TABLE quotes_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          quote_no TEXT,
          customer_id INTEGER NOT NULL REFERENCES customers(id),
          contact_id INTEGER REFERENCES contacts(id),
          owner_user_id INTEGER REFERENCES users(id),
          status TEXT NOT NULL DEFAULT 'draft',
          currency TEXT NOT NULL DEFAULT 'KRW',
          subtotal REAL NOT NULL DEFAULT 0,
          discount_total REAL NOT NULL DEFAULT 0,
          vat REAL NOT NULL DEFAULT 0,
          total REAL NOT NULL DEFAULT 0,
          valid_until TEXT,
          memo TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
          vat_inclusive INTEGER NOT NULL DEFAULT 0,
          quote_group_id INTEGER,
          version INTEGER NOT NULL DEFAULT 1,
          confirmed_at DATETIME,
          share_token TEXT
        )
      `);
      // 새 테이블 컬럼명과 기존 컬럼명을 교집합으로 맞춰 INSERT
      const newCols = db.prepare(`PRAGMA table_info(quotes_new)`).all().map(c => c.name);
      const oldCols = cols.map(c => c.name);
      const common = newCols.filter(n => oldCols.includes(n)).join(',');
      db.exec(`INSERT INTO quotes_new (${common}) SELECT ${common} FROM quotes`);
      db.exec(`DROP TABLE quotes`);
      db.exec(`ALTER TABLE quotes_new RENAME TO quotes`);
      // quote_no는 NULL이 아닐 때만 UNIQUE이도록 부분 인덱스 재생성
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_quotes_quote_no ON quotes(quote_no) WHERE quote_no IS NOT NULL`);
    });
    tx();
    db.pragma('foreign_keys = ON');
    console.log('✓ migrated quotes.quote_no → nullable');
  } catch (e) {
    console.error('quote_no nullable migration failed:', e.message);
  }
})();
// 확정 전(draft) 견적은 quote_no가 없어야 함 — 기존 draft 데이터 정리
try { db.exec(`UPDATE quotes SET quote_no = NULL WHERE status = 'draft' AND quote_no IS NOT NULL`); } catch {}
ensureColumn('users', 'password_hash', 'TEXT');
ensureColumn('users', 'session_token', 'TEXT');
ensureColumn('users', 'organization_id', 'INTEGER REFERENCES organizations(id) ON DELETE SET NULL');

// 시스템 관리자 지정 (기존 admin@salesagent.local → sysadmin)
function upgradeSystemAdmin() {
  const sysadminCount = db.prepare(`SELECT COUNT(*) c FROM users WHERE role = 'sysadmin'`).get().c;
  if (sysadminCount > 0) return;
  const seed = db.prepare(`SELECT id FROM users WHERE email = 'admin@salesagent.local'`).get();
  if (seed) {
    db.prepare(`UPDATE users SET role = 'sysadmin', organization_id = NULL WHERE id = ?`).run(seed.id);
    console.log('✓ admin@salesagent.local upgraded to sysadmin');
  }
}

// 기존 사용자에게 기본 비밀번호 백필
function backfillDefaultPasswords() {
  const need = db.prepare(`SELECT COUNT(*) c FROM users WHERE password_hash IS NULL OR password_hash = ''`).get().c;
  if (!need) return;
  const { hashPassword } = require('../routes/auth-utils');
  const hash = hashPassword('Sales123!@');
  db.prepare(`UPDATE users SET password_hash = ? WHERE password_hash IS NULL OR password_hash = ''`).run(hash);
  console.log(`✓ Backfilled default passwords for ${need} user(s) (default: Sales123!@)`);
}
ensureColumn('quote_configurations', 'block_template_id', 'INTEGER REFERENCES block_templates(id) ON DELETE SET NULL');

function isEmpty() {
  const row = db.prepare('SELECT COUNT(*) as c FROM products').get();
  return row.c === 0;
}

function configsEmpty() {
  return db.prepare('SELECT COUNT(*) c FROM quote_configurations').get().c === 0;
}
function templatesEmpty() {
  return db.prepare('SELECT COUNT(*) c FROM quote_templates').get().c === 0;
}

function seed() {
  if (!isEmpty()) return;

  const { hashPassword } = require('../routes/auth-utils');
  const defaultPwHash = hashPassword('Sales123!@');
  const insertUser = db.prepare(`INSERT INTO users (name,email,role,dept,password_hash) VALUES (?,?,?,?,?)`);
  insertUser.run('관리자', 'admin@salesagent.local',  'admin',   '경영지원', defaultPwHash);
  insertUser.run('김영업', 'sales1@salesagent.local', 'sales',   '영업1팀', defaultPwHash);
  insertUser.run('이매니저', 'manager@salesagent.local','manager', '영업1팀', defaultPwHash);

  // 제품 1: BizFlow ERP
  const productInsert = db.prepare(`INSERT INTO products (code,name,category,description,keywords) VALUES (?,?,?,?,?)`);
  const editionInsert = db.prepare(`INSERT INTO editions (product_id,name,features,sort_order) VALUES (?,?,?,?)`);
  const priceInsert = db.prepare(`INSERT INTO price_items (edition_id,license_unit,period,currency,unit_price) VALUES (?,?,?,?,?)`);

  const p1 = productInsert.run(
    'BIZFLOW',
    'BizFlow ERP',
    'ERP',
    '중견기업용 통합 ERP 솔루션. 회계/구매/생산/영업/HR 모듈 통합 제공.',
    'ERP,회계,구매,생산,영업'
  );
  const p1e1 = editionInsert.run(p1.lastInsertRowid, 'Standard', '회계+구매 기본 기능', 1);
  const p1e2 = editionInsert.run(p1.lastInsertRowid, 'Pro', 'Standard + 생산/영업', 2);
  const p1e3 = editionInsert.run(p1.lastInsertRowid, 'Enterprise', 'Pro + HR + 다국어/다법인', 3);
  priceInsert.run(p1e1.lastInsertRowid, 'USER', 'YEAR', 'KRW', 360000);
  priceInsert.run(p1e1.lastInsertRowid, 'USER', 'MONTH', 'KRW', 35000);
  priceInsert.run(p1e2.lastInsertRowid, 'USER', 'YEAR', 'KRW', 600000);
  priceInsert.run(p1e2.lastInsertRowid, 'USER', 'MONTH', 'KRW', 58000);
  priceInsert.run(p1e3.lastInsertRowid, 'USER', 'YEAR', 'KRW', 960000);
  priceInsert.run(p1e3.lastInsertRowid, 'SITE', 'PERPETUAL', 'KRW', 80000000);

  // 제품 2: SmartCRM
  const p2 = productInsert.run(
    'SMARTCRM',
    'SmartCRM',
    'CRM',
    'B2B 영업팀을 위한 SaaS CRM. 리드/딜/활동 관리, 분석 대시보드 제공.',
    'CRM,리드,딜,영업관리'
  );
  const p2e1 = editionInsert.run(p2.lastInsertRowid, 'Starter', '리드/연락처 기본', 1);
  const p2e2 = editionInsert.run(p2.lastInsertRowid, 'Business', 'Starter + 딜/파이프라인', 2);
  priceInsert.run(p2e1.lastInsertRowid, 'USER', 'MONTH', 'KRW', 18000);
  priceInsert.run(p2e2.lastInsertRowid, 'USER', 'MONTH', 'KRW', 39000);
  priceInsert.run(p2e2.lastInsertRowid, 'USER', 'YEAR', 'KRW', 420000);

  // 제품 3: DataSecure
  const p3 = productInsert.run(
    'DATASECURE',
    'DataSecure DLP',
    '보안',
    '문서 유출 방지 및 접근 통제 솔루션. 온프레미스/클라우드 모두 지원.',
    '보안,DLP,유출방지,문서보안'
  );
  const p3e1 = editionInsert.run(p3.lastInsertRowid, 'Enterprise', '엔드포인트 + 네트워크 통합', 1);
  priceInsert.run(p3e1.lastInsertRowid, 'USER', 'YEAR', 'KRW', 240000);
  priceInsert.run(p3e1.lastInsertRowid, 'CPU', 'PERPETUAL', 'KRW', 5000000);

  // 고객사
  const customerInsert = db.prepare(`INSERT INTO customers (company,industry,owner_user_id,address,memo) VALUES (?,?,?,?,?)`);
  const contactInsert = db.prepare(`INSERT INTO contacts (customer_id,name,email,phone,position,is_primary) VALUES (?,?,?,?,?,?)`);

  const c1 = customerInsert.run('미래제조(주)', '제조', 2, '경기도 화성시 동탄대로 123', 'ERP 도입 검토 중');
  contactInsert.run(c1.lastInsertRowid, '박과장', 'park@miraemfg.example.com', '010-1234-5678', '경영지원팀 과장', 1);
  contactInsert.run(c1.lastInsertRowid, '최부장', 'choi@miraemfg.example.com', '010-2222-3333', '재무팀 부장', 0);

  const c2 = customerInsert.run('한빛테크', 'IT서비스', 2, '서울 강남구 테헤란로 456', 'CRM 신규 도입');
  contactInsert.run(c2.lastInsertRowid, '이대표', 'lee.ceo@hanbittech.example.com', '010-9876-5432', '대표이사', 1);

  const c3 = customerInsert.run('대한금융', '금융', 2, '서울 영등포구 여의대로 789', 'DLP 솔루션 RFP 진행');
  contactInsert.run(c3.lastInsertRowid, '정팀장', 'jung@daehanfin.example.com', '02-555-1234', '정보보호팀장', 1);

  // 자료
  const docInsert = db.prepare(`INSERT INTO documents (product_id,type,title,version,file_name,file_path,file_size,visibility,tags,uploaded_by) VALUES (?,?,?,?,?,?,?,?,?,?)`);
  docInsert.run(p1.lastInsertRowid, 'intro', 'BizFlow ERP 제품소개서', '2.1', null, null, 0, 'public', '소개서,제품개요', 1);
  docInsert.run(p1.lastInsertRowid, 'tech',  'BizFlow ERP 기술백서',   '1.4', null, null, 0, 'internal', '기술,아키텍처', 1);
  docInsert.run(p1.lastInsertRowid, 'pricelist', 'BizFlow 가격표 2026', '2026.05', null, null, 0, 'internal', '가격', 1);
  docInsert.run(p2.lastInsertRowid, 'intro', 'SmartCRM 제품소개서', '1.0', null, null, 0, 'public', '소개서,CRM', 1);
  docInsert.run(p2.lastInsertRowid, 'case',  'SmartCRM 도입 사례집', '1.2', null, null, 0, 'public', '사례,고객', 1);
  docInsert.run(p3.lastInsertRowid, 'intro', 'DataSecure DLP 소개', '3.0', null, null, 0, 'public', '소개서,보안', 1);
  docInsert.run(p3.lastInsertRowid, 'tech',  'DataSecure 기술백서', '2.5', null, null, 0, 'nda', '기술,보안', 1);

  // 메일 템플릿
  const tplInsert = db.prepare(`INSERT INTO email_templates (name,scenario,subject,body) VALUES (?,?,?,?)`);
  tplInsert.run('첫 인사', 'intro',
    '안녕하세요, {{회사}} {{고객명}}님',
`안녕하세요 {{회사}} {{고객명}}님,

{{담당자}}입니다. 만나뵙게 되어 반갑습니다.
요청 주신 정보를 정리해 보내드리오니 검토 부탁드립니다.

추가 문의사항이 있으시면 회신 부탁드립니다.

감사합니다.
{{담당자}} 드림`);

  tplInsert.run('자료 전달', 'document',
    '[{{회사}}] 요청하신 {{제품명}} 자료 전달드립니다',
`{{회사}} {{고객명}}님,

요청해 주신 {{제품명}} 관련 자료를 보내드립니다.
아래 링크를 통해 다운로드 부탁드립니다.

{{다운로드링크}}

자료 검토 후 추가 미팅 또는 데모 일정이 필요하시면 회신 부탁드립니다.

감사합니다.
{{담당자}} 드림`);

  tplInsert.run('견적 발송', 'quote',
    '[{{회사}}] {{제품명}} 견적서 ({{견적번호}})',
`{{회사}} {{고객명}}님,

요청하신 {{제품명}} 견적서를 보내드립니다.
- 견적번호: {{견적번호}}
- 유효기간: {{유효기간}}
- 합계: {{합계}}

상세 내용은 첨부 PDF를 확인해 주시기 바랍니다.
조건 협의가 필요하시면 언제든 연락 부탁드립니다.

감사합니다.
{{담당자}} 드림`);

  tplInsert.run('리마인드', 'remind',
    '[{{회사}}] {{제품명}} 견적 검토 진행 관련 문의',
`{{회사}} {{고객명}}님,

지난번 보내드린 {{제품명}} 견적 ({{견적번호}})에 대한 검토 진행 상황을 여쭙고자 메일드립니다.
추가 자료나 조건 조정이 필요하시면 알려 주시면 빠르게 대응드리겠습니다.

감사합니다.
{{담당자}} 드림`);

  console.log('✓ Seed data inserted');
}

// 시드 비활성화 — 빈 DB로 시작
// seed();
// seedConfigs();
// seedTemplates();
// seedBlockTemplates();
backfillDefaultPasswords();
upgradeSystemAdmin();

// 견적구성 시드
function seedConfigs() {
  if (!configsEmpty()) return;
  const ins = db.prepare(`INSERT INTO quote_configurations
    (name,category,description,product_id,edition_id,price_item_id,default_qty,default_period,list_price,supply_price,default_discount,note)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  // 가격 ID 조회
  const findPrice = (code, edName, unit, period) => db.prepare(`
    SELECT pi.id, pi.unit_price, p.id pid, e.id eid FROM price_items pi
    JOIN editions e ON e.id = pi.edition_id
    JOIN products p ON p.id = e.product_id
    WHERE p.code=? AND e.name=? AND pi.license_unit=? AND pi.period=?`).get(code, edName, unit, period);

  const p1 = findPrice('BIZFLOW', 'Pro', 'USER', 'YEAR');
  if (p1) ins.run('BizFlow Pro 연 라이선스 (사용자)', '소프트웨어 라이선스', 'BizFlow ERP Pro 에디션 사용자 연간 구독',
    p1.pid, p1.eid, p1.id, 50, 1, p1.unit_price, p1.unit_price, 0, '연간 라이선스 / 표준 SLA');

  const p2 = findPrice('SMARTCRM', 'Business', 'USER', 'MONTH');
  if (p2) ins.run('SmartCRM Business 월 구독 (사용자)', '소프트웨어 라이선스', 'SmartCRM Business 에디션 사용자 월간 구독',
    p2.pid, p2.eid, p2.id, 20, 12, p2.unit_price, p2.unit_price, 0, '월 구독 / 12개월 약정');

  const p3 = findPrice('DATASECURE', 'Enterprise', 'USER', 'YEAR');
  if (p3) ins.run('DataSecure 엔터프라이즈 연 라이선스', '보안 라이선스', 'DataSecure DLP 엔터프라이즈 연간 사용자 라이선스',
    p3.pid, p3.eid, p3.id, 100, 1, p3.unit_price, p3.unit_price, 0, '연간 라이선스');

  // 자유 입력형 (서비스/컨설팅)
  ins.run('도입 컨설팅 (M/M)', '서비스', '시스템 도입 및 분석 컨설팅', null, null, null, 1, 1, 12000000, 10000000, 0, '월 단위 (M/M)');
  ins.run('교육 (1일)', '서비스', '관리자/사용자 교육 (1일)', null, null, null, 1, 1, 1500000, 1200000, 0, '8시간 / 최대 20명');
  ins.run('운영 유지보수 (연)', '서비스', '운영 단계 유지보수 서비스 1년', null, null, null, 1, 1, 0, 0, 0, '라이선스의 18~22%');

  console.log('✓ Configurations seeded');
}
// seedConfigs(); // 시드 비활성화

// 블럭 템플릿 시드
function blockTemplatesEmpty() {
  return db.prepare('SELECT COUNT(*) c FROM block_templates').get().c === 0;
}

function seedBlockTemplates() {
  if (!blockTemplatesEmpty()) return;
  const ins = db.prepare(`INSERT INTO block_templates (name,block_type,description,columns_json,default_items_json) VALUES (?,?,?,?,?)`);

  // 1) 표준 견적블럭 (이미지의 "개발 내역" 형태)
  ins.run('표준 견적블럭', 'quote', '구분/내역/수량/소비자단가/공급단가/공급합계/비고',
    JSON.stringify([
      { id: 'category',     label: '구 분' },
      { id: 'description',  label: '내 역' },
      { id: 'qty',          label: '수량' },
      { id: 'list_price',   label: '소비자단가' },
      { id: 'unit_price',   label: '공급단가' },
      { id: 'amount',       label: '공급 합계' },
      { id: 'note',         label: '비 고' },
    ]),
    null);

  // 2) 단가차액 견적블럭 (이미지의 "서버 업그레이드" 형태)
  ins.run('단가차액 견적블럭', 'quote', '구분/공급단가차액/할인율/공급합계/비고',
    JSON.stringify([
      { id: 'category',      label: '구 분' },
      { id: 'price_diff',    label: '공급단가 차액' },
      { id: 'discount_rate', label: '할인율' },
      { id: 'amount',        label: '공급 합계' },
      { id: 'note',          label: '비 고' },
    ]),
    null);

  // 3) 간단 견적블럭
  ins.run('간단 견적블럭', 'quote', '내역/수량/공급단가/공급합계',
    JSON.stringify([
      { id: 'description', label: '내 역' },
      { id: 'qty',         label: '수량' },
      { id: 'unit_price',  label: '공급단가' },
      { id: 'amount',      label: '공급 합계' },
    ]),
    null);

  // 4) 정보블럭 (합계 미반영)
  ins.run('정보블럭', 'info', '구분/내역/비고 — 합계에 반영되지 않음',
    JSON.stringify([
      { id: 'category',    label: '구 분' },
      { id: 'description', label: '내 역' },
      { id: 'note',        label: '비 고' },
    ]),
    null);

  console.log('✓ Block templates seeded');
}
// seedBlockTemplates(); // 시드 비활성화

function seedTemplates() {
  if (!templatesEmpty()) return;
  const tplIns = db.prepare(`INSERT INTO quote_templates (name,description) VALUES (?,?)`);
  const itemIns = db.prepare(`INSERT INTO quote_template_items
    (template_id,configuration_id,category,description,product_id,edition_id,price_item_id,qty,period_value,list_price,unit_price,discount_rate,note,sort_order)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  const cfgs = db.prepare(`SELECT * FROM quote_configurations`).all();
  const findCfg = name => cfgs.find(c => c.name === name);

  // 템플릿 1: ERP 표준 도입 패키지
  const t1 = tplIns.run('ERP 표준 도입 패키지', 'BizFlow ERP Pro + 컨설팅 + 교육 표준 패키지').lastInsertRowid;
  const c1 = findCfg('BizFlow Pro 연 라이선스 (사용자)');
  const c2 = findCfg('도입 컨설팅 (M/M)');
  const c3 = findCfg('교육 (1일)');
  if (c1) itemIns.run(t1, c1.id, c1.category, c1.description, c1.product_id, c1.edition_id, c1.price_item_id, c1.default_qty, c1.default_period, c1.list_price, c1.supply_price, 0, c1.note, 0);
  if (c2) itemIns.run(t1, c2.id, c2.category, c2.description, null, null, null, 3, 1, c2.list_price, c2.supply_price, 0, c2.note, 1);
  if (c3) itemIns.run(t1, c3.id, c3.category, c3.description, null, null, null, 2, 1, c3.list_price, c3.supply_price, 0, c3.note, 2);

  // 템플릿 2: CRM 신규 고객 패키지
  const t2 = tplIns.run('CRM 신규 고객 패키지', 'SmartCRM Business 월 구독 + 교육').lastInsertRowid;
  const c4 = findCfg('SmartCRM Business 월 구독 (사용자)');
  if (c4) itemIns.run(t2, c4.id, c4.category, c4.description, c4.product_id, c4.edition_id, c4.price_item_id, c4.default_qty, c4.default_period, c4.list_price, c4.supply_price, 5, c4.note, 0);
  if (c3) itemIns.run(t2, c3.id, c3.category, c3.description, null, null, null, 1, 1, c3.list_price, c3.supply_price, 0, c3.note, 1);

  console.log('✓ Templates seeded');
}
// seedTemplates(); // 시드 비활성화

module.exports = db;
