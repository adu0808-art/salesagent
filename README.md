# Sales Agent — 소프트웨어 영업 지원 시스템

기획설계서 기반 풀스택 웹앱. **HTML / JavaScript / CSS / SQLite**.

## 실행

```bash
npm install
npm start
```

브라우저에서 http://localhost:3000 접속.

## 폴더 구조

```
M:\SalesAgent\
├── DB/                          # SQLite DB (자동 생성, sales_agent.db)
├── db/
│   ├── index.js                 # DB 초기화 + 시드 데이터
│   └── schema.sql               # 테이블 스키마
├── routes/                      # Express 라우트
│   ├── products.js              # 제품/에디션/가격
│   ├── customers.js             # 고객사/담당자/타임라인
│   ├── documents.js             # 자료/다운로드 링크/이력
│   ├── quotes.js                # 견적/항목/PDF 미리보기
│   ├── emails.js                # 메일 발송/템플릿/이력
│   └── dashboard.js             # 대시보드 KPI
├── public/
│   ├── index.html               # SPA 진입점
│   ├── css/style.css
│   ├── js/
│   │   ├── api.js               # fetch 래퍼 + 포맷터
│   │   ├── ui.js                # 모달/토스트
│   │   ├── app.js               # 해시 라우터
│   │   └── views/               # 화면별 모듈
│   └── uploads/                 # 자료 업로드 디렉터리
├── server.js                    # Express 진입점
└── package.json
```

## 구현된 기능 (기획서 §3 매핑)

### 제품 정보 관리 (Product Catalog)
- 제품 마스터 등록 (코드/카테고리/키워드/설명)
- 에디션·모듈 관리 (Standard/Pro/Enterprise…)
- 가격 정책: 라이선스 단위(USER/CPU/SITE) × 기간(월/년/영구) × 통화별 단가
- 키워드/카테고리 검색

### 자료 관리 (Document Library)
- 자료 업로드 (PDF/PPT/이미지 등, 1GB까지)
- 자료 분류·태깅·버전 관리
- **보안 토큰 기반 다운로드 링크 발급** (만료/횟수/비밀번호)
- 다운로드 이력 (IP/UA/시점) 기록
- 권한 제어 (공개/사내/NDA)

### 견적 관리 (Quotation)
- 견적서 생성: 고객 → 제품 → 수량/기간/할인 → 자동 합계
- 가격정책 자동 로딩 (제품 선택 시)
- 실시간 합계/VAT 계산
- 견적서 HTML 미리보기 → 브라우저 인쇄로 PDF 출력
- 상태 관리 (작성중/발송/승인/수주/실주/만료)

### 메일·커뮤니케이션
- 자료 전송 메일 작성 (다운로드 링크 자동 삽입)
- 메일 템플릿 (상황별 CRUD: 첫인사/자료전달/견적/리마인드)
- 개인화 변수: `{{회사}}`, `{{고객명}}`, `{{담당자}}`, `{{제품명}}`, `{{견적번호}}`, `{{유효기간}}`, `{{합계}}`, `{{다운로드링크}}`
- 발송 이력 기록 + 열람/클릭 추적 (시뮬레이션)

### 고객 및 공통
- 고객사·연락처 관리
- **활동 타임라인**: 메일/견적/다운로드 통합 시간순 조회
- 대시보드: KPI + 추이 차트 + 최근 활동

## 데이터 모델 (§6 매핑)

13개 엔티티: users, customers, contacts, products, editions, price_items,
documents, download_links, download_logs, quotes, quote_items,
email_templates, email_logs, audit_logs

DB 파일: `M:\SalesAgent\DB\sales_agent.db`

## 주요 엔드포인트 (§8 매핑)

| Method | Path | 설명 |
|--------|------|------|
| GET    | `/api/dashboard`                | KPI + 추이 |
| GET    | `/api/products`                 | 제품 목록/검색 |
| POST   | `/api/products`                 | 제품 등록 |
| GET    | `/api/products/:id`             | 제품 상세 (에디션/가격/자료 포함) |
| POST   | `/api/products/:id/editions`    | 에디션 추가 |
| POST   | `/api/products/editions/:eid/prices` | 가격 정책 추가 |
| POST   | `/api/documents`                | 자료 업로드 (multipart) |
| POST   | `/api/documents/:id/links`      | 다운로드 링크 발급 |
| GET    | `/d/:token`                     | (공개) 다운로드 링크 |
| POST   | `/api/quotes`                   | 견적 생성 |
| GET    | `/api/quotes/:id/print`         | 견적서 인쇄용 HTML (PDF) |
| POST   | `/api/emails/send`              | 메일 발송 (자료 첨부 시 링크 자동 발급) |
| GET    | `/api/customers/:id/timeline`   | 활동 타임라인 |

## 시드 데이터

서버 첫 실행 시 자동으로 다음을 시드:
- 사용자 3명 (관리자/김영업/이매니저)
- 제품 3종 (BizFlow ERP, SmartCRM, DataSecure DLP) — 에디션·가격 포함
- 고객사 3개 (미래제조, 한빛테크, 대한금융) — 담당자 4명
- 자료 7건
- 메일 템플릿 4종 (첫인사/자료전달/견적/리마인드)

## 향후 확장 (기획서 §11)

- SMTP/SendGrid 실제 연동 (현재는 DB 기록만)
- Puppeteer로 PDF 직접 생성
- JWT 인증·SSO
- CRM/ERP 마스터 동기화
