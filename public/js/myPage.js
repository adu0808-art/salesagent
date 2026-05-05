/* 내 정보 / 비밀번호 변경 모달 */
window.MyPage = {
  open() {
    const u = Auth.user || {};
    UI.modal({
      title: '👤 내 정보',
      body: `
        <div class="row-2">
          <div class="field"><label>이름 *</label><input id="mp-name" class="input" value="${UI.esc(u.name || '')}"></div>
          <div class="field"><label>이메일 (변경 불가)</label><input class="input" value="${UI.esc(u.email || '')}" disabled></div>
        </div>
        <div class="row-2">
          <div class="field"><label>부서</label><input id="mp-dept" class="input" value="${UI.esc(u.dept || '')}"></div>
          <div class="field"><label>전화번호</label><input id="mp-phone" class="input" value="${UI.esc(u.phone || '')}" placeholder="010-1234-5678"></div>
        </div>
        <div class="muted text-sm">
          <span class="codish">${UI.esc({sysadmin:'시스템관리자',admin:'기관관리자',manager:'매니저',sales:'일반사용자'}[u.role] || u.role)}</span>
          ${u.organization?.name ? ` · 소속: <b>${UI.esc(u.organization.name)}</b>` : ''}
        </div>

        <hr style="border:none;border-top:1px solid var(--gray-200);margin:18px 0">
        <div class="text-bold mb-2">🔒 비밀번호 변경</div>
        <div class="field"><label>현재 비밀번호</label><input id="mp-cur" class="input" type="password" autocomplete="current-password"></div>
        <div class="row-2">
          <div class="field"><label>새 비밀번호</label><input id="mp-new" class="input" type="password" autocomplete="new-password" oninput="MyPage._checkMatch()"></div>
          <div class="field"><label>새 비밀번호 확인</label><input id="mp-new2" class="input" type="password" autocomplete="new-password" oninput="MyPage._checkMatch()"></div>
        </div>
        <div id="mp-pw-hint" class="muted text-sm">새 비밀번호는 대문자/소문자/숫자/특수기호 포함 8자 이상이어야 합니다.</div>
      `,
      footer: `
        <button class="btn" onclick="MyPage._changePw()">비밀번호 변경</button>
        <span class="spacer" style="flex:1"></span>
        <button class="btn" data-close>닫기</button>
        <button class="btn btn-primary" onclick="MyPage._save()">정보 저장</button>
      `
    });
  },

  async _save() {
    const name  = document.getElementById('mp-name').value.trim();
    const dept  = document.getElementById('mp-dept').value.trim();
    const phone = document.getElementById('mp-phone').value.trim();
    if (!name) return UI.toast('이름은 필수입니다', 'error');
    try {
      const updated = await API.patch('/api/auth/me', { name, dept, phone });
      Auth.user = { ...Auth.user, ...updated };
      // 사이드바 즉시 갱신
      const av = document.querySelector('.avatar'); if (av) av.textContent = (name || '?').slice(0,1);
      const un = document.querySelector('.u-name'); if (un) un.textContent = name;
      UI.toast('저장됨', 'success');
      UI.closeModal();
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  _checkMatch() {
    const a = document.getElementById('mp-new').value;
    const b = document.getElementById('mp-new2').value;
    const hint = document.getElementById('mp-pw-hint');
    if (!a && !b) {
      hint.textContent = '새 비밀번호는 대문자/소문자/숫자/특수기호 포함 8자 이상이어야 합니다.';
      hint.style.color = '';
      return;
    }
    const re = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]).{8,}$/;
    const ruleOk = re.test(a);
    const matchOk = a && b && a === b;
    if (!ruleOk) {
      hint.textContent = '✗ 대문자/소문자/숫자/특수기호 포함 8자 이상이 아닙니다';
      hint.style.color = '#dc2626';
    } else if (!matchOk) {
      hint.textContent = '✗ 비밀번호 확인이 일치하지 않습니다';
      hint.style.color = '#dc2626';
    } else {
      hint.textContent = '✓ 사용 가능';
      hint.style.color = '#059669';
    }
  },

  async _changePw() {
    const current = document.getElementById('mp-cur').value;
    const next    = document.getElementById('mp-new').value;
    const next2   = document.getElementById('mp-new2').value;
    if (!current || !next || !next2) return UI.toast('현재 비밀번호와 새 비밀번호(2회) 모두 입력', 'error');
    if (next !== next2) return UI.toast('새 비밀번호 확인이 일치하지 않습니다', 'error');
    try {
      await API.post('/api/auth/change-password', { current, next });
      document.getElementById('mp-cur').value = '';
      document.getElementById('mp-new').value = '';
      document.getElementById('mp-new2').value = '';
      UI.toast('비밀번호 변경됨', 'success');
    } catch (e) { UI.toast(e.message, 'error'); }
  },
};
