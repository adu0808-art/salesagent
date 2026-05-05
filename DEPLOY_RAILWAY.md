# Railway 배포 가이드

> 계정: `adu0808@gmail.com`

본 프로젝트는 Railway 플랫폼에 배포 가능한 상태로 준비되어 있습니다. 직접 배포는 사용자가 본인 계정으로 진행해야 합니다 (인증/결제/도메인 권한 때문). 아래 단계대로 따라가면 5~10분 내에 라이브로 띄울 수 있습니다.

## 사전 준비
- Git 저장소 (GitHub 등) — Railway는 GitHub 연동이 가장 편리합니다.
- Railway 계정: https://railway.app (Google 로그인 가능)

## 1. 코드를 Git에 푸시

```bash
cd M:/SalesAgent
git init
git add .
git commit -m "Initial Sales Agent setup"
# GitHub 등에 새 repo 만들고
git remote add origin https://github.com/<USER>/sales-agent.git
git branch -M main
git push -u origin main
```

> `.gitignore`에 `DB/`와 `*.db`가 포함되어 로컬 DB는 푸시되지 않습니다 (의도된 동작).

## 2. Railway에서 새 프로젝트 생성

1. https://railway.app 로그인 (`adu0808@gmail.com`)
2. **New Project** → **Deploy from GitHub repo**
3. GitHub 권한 부여 후 `sales-agent` 저장소 선택
4. Railway가 Nixpacks로 자동 감지 → Node.js 빌드 시작

## 3. 영구 디스크 (Volume) 마운트 — 필수!

SQLite 파일이 컨테이너 재시작 시에도 보존되도록:

1. Railway 대시보드 → 서비스 클릭 → **Settings** 탭
2. 좌측 **Volumes** 섹션 → **+ New Volume**
3. **Mount Path**: `/data`
4. **Size**: 1 GB (충분, 필요시 증가)
5. **Add**

## 4. 환경변수 설정

서비스 → **Variables** 탭 → 다음 추가:

| 변수 | 값 | 비고 |
|---|---|---|
| `DB_DIR` | `/data` | 마운트한 볼륨 경로와 일치 |
| `NODE_ENV` | `production` | (선택) |

> `PORT`는 Railway가 자동 주입하므로 따로 설정하지 않습니다.

## 5. 배포 트리거

환경변수 저장 시 자동으로 재배포됩니다. **Deployments** 탭에서 빌드 로그 확인.

성공 시 로그에:
```
✓ migrated quotes.quote_no → nullable
✓ Sales Agent 실행 중: http://localhost:8080
  DB: /data/sales_agent.db
```

## 6. 도메인 노출

서비스 → **Settings** → **Networking** → **Generate Domain** 클릭
→ `https://<random-name>.up.railway.app` 형식의 URL 발급

(선택) **Custom Domain** 으로 본인 도메인 연결 가능.

## 7. 첫 사용

배포된 URL 접속 → 회원가입 또는 시드 계정 로그인:
- 시스템관리자: 처음 사용자 회원가입 후 DB에서 `users.role = 'sysadmin'` 으로 직접 변경하거나
- 코드 내 `upgradeSystemAdmin()`이 자동으로 첫 admin 계정을 sysadmin으로 격상

## 트러블슈팅

| 증상 | 원인 | 해결 |
|---|---|---|
| 500 에러 + DB 관련 메시지 | Volume 미마운트 | Step 3 다시 확인 |
| 재배포 후 데이터 사라짐 | Volume 미마운트 (컨테이너 임시 디스크 사용) | Step 3 다시 확인 |
| `better-sqlite3` 빌드 실패 | Node 버전 불일치 | `package.json` engines 확인 (Node ≥ 20) |
| 한글 깨짐 | UTF-8 미들웨어 | `server.js`의 charset 미들웨어 정상 동작 확인 |

## 변경 파일 (배포용 추가)

이번 배포 준비를 위해 새로 생성/수정된 파일:

- `package.json` → `engines.node` 추가
- `db/index.js` → `DB_DIR` 환경변수 사용
- `Procfile` → `web: node server.js`
- `railway.toml` → 빌드/시작/헬스체크 설정
- `.gitignore` → DB 파일 + 환경변수 제외
- `.env.example` → 환경변수 템플릿
- `DEPLOY_RAILWAY.md` → 본 문서

## Railway CLI (선택)

CLI를 선호한다면:

```bash
npm i -g @railway/cli
railway login              # 브라우저로 로그인 (adu0808@gmail.com)
railway link               # 기존 프로젝트 연결 또는 새로 생성
railway up                 # 현재 디렉토리 배포
railway variables set DB_DIR=/data
railway open               # 배포된 URL 열기
```

> CLI에서도 Volume 생성은 대시보드에서 해야 하는 경우가 많습니다.

## 백업

볼륨의 SQLite 파일은 Railway 대시보드에서 직접 다운로드 받기 어렵습니다. 정기 백업이 필요하면:

```bash
# 로컬에서 Railway shell 접속 후
railway run cat /data/sales_agent.db > backup-$(date +%Y%m%d).db
```

또는 cron으로 S3 업로드 스크립트 작성.
