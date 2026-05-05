/* SPA 라우터 */
const Routes = {
  dashboard: { title: '대시보드',     render: (params, query) => Views.dashboard.render(params, query) },
  products:  { title: '제품',         render: (params, query) => Views.products.render(params, query) },
  documents: { title: '자료실',       render: (params, query) => Views.documents.render(params, query) },
  customers: { title: '고객',         render: (params, query) => Views.customers.render(params, query) },
  quotes:    { title: '견적',         render: (params, query) => Views.quotes.render(params, query) },
  quoteTemplates: { title: '견적템플릿', render: (params, query) => Views.quoteTemplates.render(params, query) },
  emails:    { title: '메일',         render: (params, query) => Views.emails.render(params, query) },
  templates: { title: '메일 템플릿',  render: (params, query) => Views.templates.render(params, query) },
  organizations: { title: '기관',     render: (params, query) => Views.organizations.render(params, query) },
};

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '') || 'dashboard';
  const [pathPart, queryPart] = raw.split('?');
  const [name, ...rest] = pathPart.split('/');
  const query = new URLSearchParams(queryPart || '');
  return { name, params: rest, query };
}

async function navigate() {
  const { name, params, query } = parseHash();
  const route = Routes[name] || Routes.dashboard;
  document.querySelectorAll('.nav a').forEach(a => {
    a.classList.toggle('active', a.dataset.route === (Routes[name] ? name : 'dashboard'));
  });
  UI.setTitle(route.title);
  document.getElementById('view').innerHTML = '<div class="muted" style="padding:24px">로딩 중...</div>';
  try {
    await route.render(params, query);
  } catch (e) {
    document.getElementById('view').innerHTML = `<div class="card card-pad" style="color:#dc2626">에러: ${UI.esc(e.message)}</div>`;
    console.error(e);
  }
}

window.addEventListener('hashchange', navigate);

function roleLabel(r) {
  return r === 'sysadmin' ? '시스템관리자' : r === 'admin' ? '기관관리자' : r === 'manager' ? '매니저' : '일반사용자';
}

window.bootApp = function() {
  document.body.classList.remove('not-authed');
  const u = Auth.user;
  if (u) {
    const avatar = document.querySelector('.avatar');
    if (avatar) avatar.textContent = (u.name || '?').slice(0, 1);
    const uname = document.querySelector('.u-name');
    if (uname) uname.textContent = u.name;
    const urole = document.querySelector('.u-role');
    if (urole) {
      const orgPart = u.organization?.name || (u.role === 'sysadmin' ? '전체' : '미소속');
      urole.textContent = `${roleLabel(u.role)} · ${orgPart}`;
    }
    // 사용자 칩 클릭 → 마이페이지
    const chip = document.querySelector('.user-chip');
    if (chip && !chip._bound) {
      chip.style.cursor = 'pointer';
      chip.title = '내 정보 수정';
      chip.addEventListener('click', () => MyPage.open());
      chip._bound = true;
    }
    const foot = document.querySelector('.sidebar-foot');
    if (foot && !document.getElementById('btn-logout')) {
      const btn = document.createElement('button');
      btn.id = 'btn-logout';
      btn.className = 'btn btn-sm';
      btn.style.cssText = 'width:100%;margin-top:10px';
      btn.textContent = '로그아웃';
      btn.onclick = () => Login.logout();
      foot.appendChild(btn);
    }

    // 기관 미소속 사용자 → 상단 안내 배너
    let banner = document.getElementById('no-org-banner');
    if (!u.organization_id && u.role !== 'sysadmin') {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'no-org-banner';
        banner.className = 'no-org-banner';
        banner.innerHTML = '🏢 아직 기관에 소속되지 않았습니다. <a href="#/organizations">기관을 만들거나 합류</a>해 주세요.';
        document.querySelector('.main')?.prepend(banner);
      }
    } else if (banner) {
      banner.remove();
    }
  }
  if (!location.hash) location.hash = '#/dashboard';
  navigate();
};

window.addEventListener('DOMContentLoaded', async () => {
  const params = new URLSearchParams(location.search);
  const inviteToken = params.get('invite');
  const stripInvite = () => {
    if (history.replaceState) {
      const u = new URL(location.href); u.searchParams.delete('invite');
      history.replaceState({}, '', u.toString());
    }
  };

  // 토큰 검증 (이미 로그인된 상태)
  if (Auth.token) {
    try {
      const me = await API.get('/api/auth/me');
      Auth.user = me;

      // 초대 토큰이 있으면 자동 처리
      if (inviteToken) {
        if (me.role === 'sysadmin') {
          window.bootApp();
          setTimeout(() => UI.toast('시스템관리자는 기관에 합류할 수 없습니다', 'error'), 500);
          stripInvite();
          return;
        }
        if (me.organization_id) {
          // 이미 다른 기관 소속 → 새로 가입할 건지 물어봄
          const confirmed = confirm('이미 다른 기관에 소속되어 있습니다.\n현재 계정에서 로그아웃하고 새 계정으로 초대 링크에 가입하시겠습니까?');
          if (confirmed) {
            await API.post('/api/auth/logout').catch(() => {});
            Auth.clear();
            document.body.classList.add('not-authed');
            Login.show('signup');
            return;
          } else {
            stripInvite();
            window.bootApp();
            return;
          }
        }
        // 기관 미소속 → 자동 합류
        try {
          const r = await API.post('/api/auth/accept-invite', { invite_token: inviteToken });
          Auth.user = r.user;
          window.bootApp();
          setTimeout(() => UI.toast(`"${r.user.organization?.name}"에 합류되었습니다`, 'success'), 300);
        } catch (e) {
          window.bootApp();
          setTimeout(() => UI.toast('초대 링크가 유효하지 않거나 만료되었습니다', 'error'), 300);
        }
        stripInvite();
        return;
      }

      window.bootApp();
      return;
    } catch {
      Auth.clear();
    }
  }
  // 로그인 안 된 상태 — 로그인 화면 (초대 토큰이 있으면 signup 모드 자동)
  document.body.classList.add('not-authed');
  Login.show();
});
