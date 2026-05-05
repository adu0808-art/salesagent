/* 공용 API 클라이언트 */
const Auth = {
  get token() { return localStorage.getItem('sa_token') || ''; },
  set token(v) { v ? localStorage.setItem('sa_token', v) : localStorage.removeItem('sa_token'); },
  get user() { try { return JSON.parse(localStorage.getItem('sa_user') || 'null'); } catch { return null; } },
  set user(v) { v ? localStorage.setItem('sa_user', JSON.stringify(v)) : localStorage.removeItem('sa_user'); },
  isAdmin() { return this.user && this.user.role === 'admin'; },
  clear() { this.token = ''; this.user = null; },
};

const API = {
  async req(method, url, body) {
    const opts = { method, headers: {} };
    if (Auth.token) opts.headers['Authorization'] = 'Bearer ' + Auth.token;
    if (body !== undefined) {
      if (body instanceof FormData) {
        opts.body = body;
      } else {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(body);
      }
    }
    const res = await fetch(url, opts);
    const txt = await res.text();
    let data;
    try { data = txt ? JSON.parse(txt) : {}; } catch { data = { message: txt }; }
    if (res.status === 401) {
      Auth.clear();
      if (window.Login && !document.getElementById('login-overlay')) Login.show();
      throw new Error(data.message || '로그인이 필요합니다');
    }
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return data.data !== undefined ? data.data : data;
  },
  get:    (u)    => API.req('GET', u),
  post:   (u, b) => API.req('POST', u, b),
  patch:  (u, b) => API.req('PATCH', u, b),
  del:    (u)    => API.req('DELETE', u),
};

/* 헬퍼 */
const fmt = {
  krw(n) { return '₩' + Math.round(n || 0).toLocaleString(); },
  num(n) { return Math.round(n || 0).toLocaleString(); },
  date(s) { return s ? s.slice(0, 10) : ''; },
  dt(s)   { return s ? s.slice(0, 16).replace('T', ' ') : ''; },
};

const STATUS_BADGES = {
  draft:    ['badge-gray',   '작성중'],
  sent:     ['badge-blue',   '발송'],
  approved: ['badge-purple', '승인'],
  expired:  ['badge-red',    '만료'],
  won:      ['badge-green',  '수주'],
  lost:     ['badge-red',    '실주'],
  opened:   ['badge-blue',   '열람'],
  clicked:  ['badge-purple', '클릭'],
  failed:   ['badge-red',    '실패'],
  active:   ['badge-green',  '활성'],
  inactive: ['badge-gray',   '비활성'],
};
function statusBadge(s) {
  const [cls, label] = STATUS_BADGES[s] || ['badge-gray', s || '-'];
  return `<span class="badge ${cls}">${label}</span>`;
}

const VISIBILITY = { public: '공개', internal: '사내', nda: 'NDA' };
const DOC_TYPE   = { intro: '소개서', tech: '기술자료', case: '사례', manual: '매뉴얼', pricelist: '가격표' };
const PERIOD     = { MONTH: '월', YEAR: '년', PERPETUAL: '영구' };
const LICENSE    = { USER: '사용자', CPU: 'CPU', SITE: '사이트' };
