/* 로그인 / 회원가입 게이트 */
window.Login = {
  PASSWORD_RE: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]).{8,}$/,
  PASSWORD_HINT: '대문자, 소문자, 숫자, 특수기호 포함 8자 이상',
  inviteInfo: null,
  inviteToken: null,

  async show(mode) {
    // URL 쿼리에서 초대 토큰 감지
    const params = new URLSearchParams(location.search);
    const token = params.get('invite');
    if (token && !this.inviteToken) {
      this.inviteToken = token;
      try {
        const r = await fetch(`/api/auth/invite/${token}`);
        const data = await r.json();
        if (r.ok) this.inviteInfo = data.data;
        else this.inviteToken = null;
      } catch { this.inviteToken = null; }
    }
    if (!mode) mode = this.inviteToken ? 'signup' : 'login';

    let el = document.getElementById('login-overlay');
    if (!el) {
      el = document.createElement('div');
      el.id = 'login-overlay';
      document.body.appendChild(el);
    }
    el.innerHTML = this.template(mode);
    this.bind(mode);
  },

  hide() {
    const el = document.getElementById('login-overlay');
    if (el) el.remove();
  },

  template(mode) {
    const isLogin = mode === 'login';
    const inv = this.inviteInfo;
    return `
      <div class="login-bg"></div>
      <div class="login-card">
        <div class="login-brand">
          <div class="logo-icon">SA</div>
          <div>
            <div class="logo-title">Sales Agent</div>
            <div class="logo-sub">소프트웨어 영업 지원 시스템</div>
          </div>
        </div>
        ${inv ? `
          <div class="invite-banner">
            🎉 <b>${inv.organization?.name || '기관'}</b>의 초대를 받았습니다.<br>
            <span class="text-sm">아래에서 회원가입하면 이 기관에 자동 합류됩니다.</span>
          </div>
        ` : ''}
        <div class="login-tabs">
          <button class="login-tab ${isLogin ? 'active' : ''}" data-mode="login">로그인</button>
          <button class="login-tab ${!isLogin ? 'active' : ''}" data-mode="signup">회원가입</button>
        </div>
        ${isLogin ? `
          <div class="field"><label>이메일</label><input id="lg-email" class="input" type="email" autocomplete="username" placeholder="you@company.com"></div>
          <div class="field"><label>비밀번호</label><input id="lg-pw" class="input" type="password" autocomplete="current-password"></div>
          <button class="btn btn-primary" style="width:100%;margin-top:8px" onclick="Login.submitLogin()">로그인</button>
          <div class="muted text-sm mt-3" style="text-align:center">
            테스트 계정: <span class="codish">admin@salesagent.local</span> / <span class="codish">Sales123!@</span>
          </div>
        ` : `
          <div class="field"><label>이름 *</label><input id="su-name" class="input" placeholder="홍길동"></div>
          <div class="field"><label>이메일 *</label><input id="su-email" class="input" type="email" autocomplete="username" placeholder="you@company.com" value="${this.inviteInfo?.email || ''}"></div>
          <div class="field"><label>부서 (선택)</label><input id="su-dept" class="input" placeholder="영업1팀"></div>
          <div class="field"><label>비밀번호 *</label>
            <input id="su-pw" class="input" type="password" autocomplete="new-password" oninput="Login.checkPw()">
            <div id="su-pw-hint" class="muted text-sm mt-2">${this.PASSWORD_HINT}</div>
          </div>
          <div class="field"><label>비밀번호 확인 *</label><input id="su-pw2" class="input" type="password" autocomplete="new-password"></div>
          <button class="btn btn-primary" style="width:100%;margin-top:8px" onclick="Login.submitSignup()">회원가입</button>
        `}
        <div id="lg-msg" class="login-msg"></div>
      </div>
    `;
  },

  bind() {
    document.querySelectorAll('.login-tab').forEach(b => {
      b.addEventListener('click', e => this.show(e.currentTarget.dataset.mode));
    });
    document.querySelectorAll('#login-overlay input').forEach(inp => {
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          if (document.getElementById('lg-email')) this.submitLogin();
          else this.submitSignup();
        }
      });
    });
  },

  checkPw() {
    const v = document.getElementById('su-pw').value;
    const ok = this.PASSWORD_RE.test(v);
    const hint = document.getElementById('su-pw-hint');
    hint.textContent = (v ? (ok ? '✓ 사용 가능' : '✗ ') : '') + (v && !ok ? this.PASSWORD_HINT : (ok ? '' : v ? '' : this.PASSWORD_HINT));
    hint.style.color = v ? (ok ? '#059669' : '#dc2626') : 'var(--gray-500)';
  },

  setMsg(text, isError = true) {
    const el = document.getElementById('lg-msg');
    if (!el) return;
    el.textContent = text;
    el.className = 'login-msg ' + (isError ? 'err' : 'ok');
  },

  async submitLogin() {
    const email = document.getElementById('lg-email').value.trim();
    const password = document.getElementById('lg-pw').value;
    if (!email || !password) return this.setMsg('이메일/비밀번호를 입력하세요');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || '로그인 실패');
      Auth.token = data.data.token;
      Auth.user = data.data.user;
      // 초대 토큰 보유 + 사용자가 기관 미소속 → 자동 합류
      if (this.inviteToken && !data.data.user.organization_id && data.data.user.role !== 'sysadmin') {
        try {
          const r2 = await API.post('/api/auth/accept-invite', { invite_token: this.inviteToken });
          Auth.user = r2.user;
          UI.toast(`"${r2.user.organization?.name}"에 합류되었습니다`, 'success');
        } catch (e) { console.warn('accept-invite:', e.message); }
      }
      if (this.inviteToken && window.history.replaceState) {
        const u = new URL(location.href); u.searchParams.delete('invite');
        window.history.replaceState({}, '', u.toString());
      }
      this.inviteToken = null; this.inviteInfo = null;
      this.hide();
      if (window.bootApp) window.bootApp();
    } catch (e) { this.setMsg(e.message); }
  },

  async submitSignup() {
    const name = document.getElementById('su-name').value.trim();
    const email = document.getElementById('su-email').value.trim();
    const dept = document.getElementById('su-dept').value.trim();
    const pw = document.getElementById('su-pw').value;
    const pw2 = document.getElementById('su-pw2').value;
    if (!name || !email || !pw) return this.setMsg('필수 항목을 입력하세요');
    if (!this.PASSWORD_RE.test(pw)) return this.setMsg(this.PASSWORD_HINT);
    if (pw !== pw2) return this.setMsg('비밀번호 확인이 일치하지 않습니다');
    try {
      const body = { name, email, password: pw, dept };
      if (this.inviteToken) body.invite_token = this.inviteToken;
      const res = await fetch('/api/auth/signup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || '회원가입 실패');
      Auth.token = data.data.token;
      Auth.user = data.data.user;
      // 초대 토큰 사용 후 URL에서 제거
      if (this.inviteToken && window.history.replaceState) {
        const u = new URL(location.href); u.searchParams.delete('invite');
        window.history.replaceState({}, '', u.toString());
      }
      this.inviteToken = null; this.inviteInfo = null;
      this.hide();
      if (window.bootApp) window.bootApp();
    } catch (e) { this.setMsg(e.message); }
  },

  async logout() {
    try { await API.post('/api/auth/logout'); } catch {}
    Auth.clear();
    location.reload();
  },
};
