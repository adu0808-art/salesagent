window.Views = window.Views || {};

Views.organizations = {
  async render(params) {
    const u = Auth.user;
    if (!u) return;

    // 시스템관리자: 전체 기관 목록
    if (u.role === 'sysadmin') return this.sysadminView();

    // 기관 미소속 사용자: 기관 만들기 안내
    if (!u.organization_id) return this.createOrgView();

    // 기관 소속 사용자: 자기 기관 정보 (관리자는 멤버/초대 관리 가능)
    return this.myOrgView();
  },

  // ============ 기관 미소속 사용자 ============
  async createOrgView() {
    UI.setTitle('기관', '');
    document.getElementById('view').innerHTML = `
      <div class="card card-pad" style="max-width:640px;margin:40px auto;text-align:center">
        <div style="font-size:48px">🏢</div>
        <h2 style="margin:12px 0">아직 기관에 소속되지 않으셨습니다</h2>
        <p class="muted">새로운 기관을 만들면 <b>소유자(관리자)</b>가 되어 멤버를 초대하고 관리할 수 있습니다.<br>또는 받은 초대 링크로 기존 기관에 합류할 수 있습니다.</p>
        <button class="btn btn-primary mt-4" onclick="Views.organizations._openCreateModal()">+ 새 기관 만들기</button>
      </div>
    `;
  },

  _openCreateModal() {
    UI.modal({
      title: '새 기관 만들기',
      body: `
        <div class="muted text-sm mb-3">기관을 만들면 당신이 <b>소유자(관리자)</b>가 되어 다른 멤버를 초대하고 관리할 수 있습니다.</div>
        <div class="field"><label>기관명 *</label><input id="org-name" class="input" placeholder="예: 미래정보기술(주)"></div>
        <div class="field"><label>설명 (선택)</label><textarea id="org-desc" class="textarea" placeholder="기관에 대한 간단한 소개"></textarea></div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.organizations._submitCreate()">만들기</button>`
    });
  },

  async _submitCreate() {
    const name = document.getElementById('org-name').value.trim();
    if (!name) return UI.toast('기관명 필수', 'error');
    try {
      const r = await API.post('/api/organizations', {
        name, description: document.getElementById('org-desc').value
      });
      // 사용자 정보 갱신
      const me = await API.get('/api/auth/me');
      Auth.user = me;
      UI.closeModal();
      UI.toast(`기관 "${r.name}" 생성됨 (소유자/관리자)`, 'success');
      // 사이드바 라벨 갱신
      if (window.bootApp) window.bootApp();
      this.myOrgView();
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  // ============ 기관 소속 사용자 ============
  async myOrgView() {
    const org = await API.get('/api/organizations/mine');
    if (!org) return this.createOrgView();
    const isOwnerAdmin = Auth.user.role === 'admin';
    const members = isOwnerAdmin ? await API.get(`/api/organizations/${org.id}/members`) : [];
    const invites = isOwnerAdmin ? await API.get(`/api/organizations/${org.id}/invitations`) : [];

    UI.setTitle('기관', isOwnerAdmin
      ? `<button class="btn btn-primary" onclick="Views.organizations._openInviteModal(${org.id})">+ 초대 링크 생성</button>`
      : '');

    document.getElementById('view').innerHTML = `
      <div class="grid cols-2 mb-4">
        <div class="card card-pad">
          <div class="muted text-sm">기관명</div>
          <div class="text-bold text-lg mb-3">${UI.esc(org.name)}</div>
          <div class="muted text-sm">소유자</div>
          <div class="mb-3">${UI.esc(org.owner_name || '-')} <span class="muted text-sm">(${UI.esc(org.owner_email || '')})</span></div>
          <div class="muted text-sm">멤버 수</div>
          <div class="mb-3">${org.member_count}명</div>
          <div class="muted text-sm">설명</div>
          <div style="white-space:pre-wrap">${UI.esc(org.description || '-')}</div>
          ${isOwnerAdmin ? `<button class="btn btn-sm mt-3" onclick="Views.organizations._openEditModal(${JSON.stringify(org).replace(/"/g, '&quot;')})">정보 수정</button>` : ''}
        </div>
        <div class="card card-pad">
          <h3 style="margin-top:0">내 권한</h3>
          <div class="badge ${Auth.user.role === 'admin' ? 'badge-purple' : 'badge-blue'}" style="font-size:13px;padding:6px 12px">
            ${Auth.user.role === 'admin' ? '👑 기관 관리자 (소유자)' : '👤 일반 사용자'}
          </div>
          <p class="muted text-sm mt-3">
            ${Auth.user.role === 'admin'
              ? '멤버 초대/관리, 기관 정보 수정, 발송된 견적 삭제가 가능합니다.'
              : '기관 자료에 접근할 수 있습니다. 멤버 관리 권한은 없습니다.'}
          </p>
        </div>
      </div>

      ${isOwnerAdmin ? `
        <div class="card mb-4">
          <div class="card-h">👥 멤버 (${members.length})</div>
          <table class="table">
            <thead><tr><th>이름</th><th>이메일</th><th>권한</th><th>부서</th><th>가입일</th><th></th></tr></thead>
            <tbody>
              ${members.map(m => {
                const isOwner = m.id === org.owner_user_id;
                return `<tr>
                  <td class="text-bold">${UI.esc(m.name)} ${isOwner ? '👑' : ''}</td>
                  <td class="text-sm">${UI.esc(m.email)}</td>
                  <td>${m.role === 'admin' ? '<span class="badge badge-purple">관리자</span>' : '<span class="badge badge-blue">일반</span>'}</td>
                  <td class="text-sm">${UI.esc(m.dept || '-')}</td>
                  <td class="text-sm muted">${fmt.date(m.created_at)}</td>
                  <td>${isOwner ? '<span class="muted text-sm">소유자</span>' :
                    `<button class="btn btn-sm btn-danger" onclick="Views.organizations._removeMember(${org.id}, ${m.id})">제거</button>`}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-h">🔗 초대 링크 (${invites.length})</div>
          ${invites.length === 0 ? UI.empty('생성된 초대 링크가 없습니다.', '🔗') : `
            <table class="table">
              <thead><tr><th>초대 링크</th><th>대상 이메일</th><th>권한</th><th class="c">사용</th><th>만료</th><th>생성</th><th></th></tr></thead>
              <tbody>
                ${invites.map(i => {
                  const url = `${location.origin}/?invite=${i.token}`;
                  const isUsed = i.max_uses > 0 && i.used_count >= i.max_uses;
                  const isExpired = i.expires_at && new Date(i.expires_at) < new Date();
                  return `<tr style="${(isUsed||isExpired) ? 'opacity:.5' : ''}">
                    <td><span class="codish" style="font-size:11px;display:inline-block;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${UI.esc(url)}">${UI.esc(url)}</span>
                      <button class="btn btn-sm btn-ghost" onclick="navigator.clipboard.writeText('${url}'); UI.toast('복사됨','success')">📋</button></td>
                    <td class="text-sm">${UI.esc(i.email || '-')}</td>
                    <td>${i.role === 'admin' ? '<span class="badge badge-purple">관리자</span>' : '<span class="badge badge-blue">일반</span>'}</td>
                    <td class="c">${i.used_count}${i.max_uses > 0 ? ' / ' + i.max_uses : ''}</td>
                    <td class="text-sm">${i.expires_at ? fmt.date(i.expires_at) : '무제한'}${isExpired ? ' <span class="badge badge-red">만료</span>' : ''}</td>
                    <td class="text-sm muted">${UI.esc(i.creator_name || '-')}<div class="text-sm muted">${fmt.dt(i.created_at)}</div></td>
                    <td><button class="btn btn-sm btn-danger" onclick="Views.organizations._delInvite(${i.id})">×</button></td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          `}
        </div>
      ` : ''}
    `;
  },

  _openEditModal(org) {
    UI.modal({
      title: `기관 정보 수정 — ${UI.esc(org.name)}`,
      body: `
        <div class="field"><label>기관명 *</label><input id="org-e-name" class="input" value="${UI.esc(org.name)}"></div>
        <div class="field"><label>설명</label><textarea id="org-e-desc" class="textarea">${UI.esc(org.description || '')}</textarea></div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.organizations._submitEdit(${org.id})">저장</button>`
    });
  },

  async _submitEdit(id) {
    const name = document.getElementById('org-e-name').value.trim();
    if (!name) return UI.toast('기관명 필수', 'error');
    await API.patch(`/api/organizations/${id}`, {
      name, description: document.getElementById('org-e-desc').value
    });
    UI.closeModal(); UI.toast('저장됨', 'success'); this.myOrgView();
  },

  _openInviteModal(orgId) {
    UI.modal({
      title: '초대 링크 생성',
      body: `
        <div class="muted text-sm mb-3">생성된 링크를 받은 사람이 가입하면 <b>일반 사용자</b>로 자동 합류합니다.</div>
        <div class="row-2">
          <div class="field"><label>대상 이메일 (선택)</label><input id="inv-email" class="input" type="email" placeholder="없으면 누구나 사용 가능"></div>
          <div class="field"><label>부여 권한</label>
            <select id="inv-role" class="select">
              <option value="sales">일반 사용자</option>
              <option value="admin">관리자 (공동 소유)</option>
            </select>
          </div>
        </div>
        <div class="row-2">
          <div class="field"><label>만료 (일)</label><input id="inv-exp" class="input" type="number" value="14" min="0"></div>
          <div class="field"><label>최대 사용 횟수 (0=무제한)</label><input id="inv-max" class="input" type="number" value="1" min="0"></div>
        </div>
        <div id="inv-result"></div>
      `,
      footer: `<button class="btn" data-close>닫기</button>
        <button class="btn btn-primary" onclick="Views.organizations._submitInvite(${orgId})">생성</button>`
    });
  },

  async _submitInvite(orgId) {
    const body = {
      email: document.getElementById('inv-email').value || null,
      role: document.getElementById('inv-role').value,
      expires_days: parseInt(document.getElementById('inv-exp').value || 14),
      max_uses: parseInt(document.getElementById('inv-max').value || 1),
    };
    try {
      const r = await API.post(`/api/organizations/${orgId}/invitations`, body);
      const url = `${location.origin}/?invite=${r.token}`;
      document.getElementById('inv-result').innerHTML = `
        <div class="card card-pad mt-3" style="background:#f0fdf4;border-color:#86efac">
          <div class="text-bold mb-2">✓ 초대 링크 생성됨</div>
          <div class="codish" style="word-break:break-all;display:block;padding:8px;background:#fff">${UI.esc(url)}</div>
          <div class="muted text-sm mt-2">만료: ${r.expires_at || '무제한'} · 권한: ${r.role}</div>
          <button class="btn btn-sm mt-3" onclick="navigator.clipboard.writeText('${url}'); UI.toast('복사됨','success')">📋 복사</button>
        </div>
      `;
      // 목록 갱신을 위해 화면 다시 그리기 (모달은 유지)
      setTimeout(() => this.myOrgView(), 100);
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  async _removeMember(orgId, uid) {
    if (!await UI.confirm('이 멤버를 기관에서 제거하시겠습니까? (계정 자체는 유지됩니다)')) return;
    await API.del(`/api/organizations/${orgId}/members/${uid}`);
    UI.toast('제거됨', 'success'); this.myOrgView();
  },

  async _delInvite(invId) {
    if (!await UI.confirm('초대 링크를 삭제하시겠습니까?')) return;
    await API.del(`/api/organizations/invitations/${invId}`);
    UI.toast('삭제됨', 'success'); this.myOrgView();
  },

  // ============ 시스템관리자 ============
  async sysadminView() {
    const list = await API.get('/api/organizations');
    UI.setTitle('기관 (시스템관리자)', '');
    document.getElementById('view').innerHTML = `
      <div class="card card-pad mb-4" style="background:#1e293b;color:#fff">
        <div class="text-bold text-lg">👑 시스템관리자</div>
        <div class="text-sm" style="color:#cbd5e1;margin-top:6px">전체 기관을 조회/관리할 수 있습니다.</div>
      </div>
      <div class="card">
        <div class="card-h">전체 기관 (${list.length})</div>
        ${list.length === 0 ? UI.empty('생성된 기관이 없습니다. 사용자가 가입 후 기관을 만들 수 있습니다.', '🏢') : `
          <table class="table">
            <thead><tr><th>기관명</th><th>소유자</th><th class="c">멤버</th><th>설명</th><th>생성일</th><th></th></tr></thead>
            <tbody>
              ${list.map(o => `<tr>
                <td class="text-bold">${UI.esc(o.name)}</td>
                <td>${UI.esc(o.owner_name || '-')} <span class="muted text-sm">(${UI.esc(o.owner_email || '')})</span></td>
                <td class="c">${o.member_count}</td>
                <td class="text-sm muted" style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.esc(o.description || '')}</td>
                <td class="text-sm muted">${fmt.date(o.created_at)}</td>
                <td><button class="btn btn-sm btn-danger" onclick="Views.organizations._sysadminDel(${o.id})">기관 삭제</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
        `}
      </div>
    `;
  },

  async _sysadminDel(id) {
    if (!await UI.confirm('이 기관을 삭제하시겠습니까? 소속 사용자는 미소속 상태가 됩니다.')) return;
    await API.del(`/api/organizations/${id}`);
    UI.toast('삭제됨', 'success'); this.sysadminView();
  },
};
