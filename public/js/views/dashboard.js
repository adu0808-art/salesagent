window.Views = window.Views || {};

Views.dashboard = {
  async render() {
    const d = await API.get('/api/dashboard');
    const { counts, emailTrend, recentEmails, recentQuotes, quoteByStatus } = d;

    // 이메일 트렌드 7일 정규화
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(); dt.setDate(dt.getDate() - i);
      const key = dt.toISOString().slice(0, 10);
      const item = emailTrend.find(x => x.d === key);
      days.push({ d: key.slice(5), c: item ? item.c : 0 });
    }
    const maxBar = Math.max(1, ...days.map(x => x.c));

    document.getElementById('view').innerHTML = `
      <div class="grid cols-4 mb-4">
        <div class="kpi k-blue">
          <div class="label">활성 제품</div>
          <div class="value">${counts.products}</div>
          <div class="delta">전체 카탈로그</div>
          <div class="icon">📦</div>
        </div>
        <div class="kpi k-green">
          <div class="label">고객사</div>
          <div class="value">${counts.customers}</div>
          <div class="delta">등록된 거래처</div>
          <div class="icon">🏢</div>
        </div>
        <div class="kpi k-amber">
          <div class="label">견적 (총 ${counts.quotes})</div>
          <div class="value">${fmt.krw(counts.quotes_amount)}</div>
          <div class="delta">발송/승인 ${counts.quotes_sent}건</div>
          <div class="icon">💰</div>
        </div>
        <div class="kpi k-purple">
          <div class="label">최근 30일 활동</div>
          <div class="value">${counts.emails_30d} <span style="font-size:14px;color:#9ca3af">메일</span></div>
          <div class="delta">📥 다운로드 ${counts.downloads_30d}건</div>
          <div class="icon">📊</div>
        </div>
      </div>

      <div class="grid cols-2 mb-4">
        <div class="card">
          <div class="card-h">📧 메일 발송 추이 (최근 7일)</div>
          <div class="card-pad">
            <div class="bars" style="margin-top:8px;margin-bottom:32px">
              ${days.map(x => `
                <div class="bar" style="height:${(x.c / maxBar) * 100}%">
                  ${x.c > 0 ? `<span class="v">${x.c}</span>` : ''}
                  <span class="x">${x.d}</span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-h">📈 견적 상태 분포</div>
          <div class="card-pad">
            ${quoteByStatus.length === 0 ? UI.empty('견적이 없습니다.', '💰') :
              quoteByStatus.map(q => {
                const tot = quoteByStatus.reduce((a, b) => a + b.c, 0);
                const pct = ((q.c / tot) * 100).toFixed(0);
                return `<div style="margin-bottom:12px">
                  <div class="flex-between text-sm mb-2">
                    <span>${statusBadge(q.status)} <span class="muted">${q.c}건</span></span>
                    <span class="text-bold">${fmt.krw(q.s)}</span>
                  </div>
                  <div style="background:#f3f4f6;height:6px;border-radius:3px;overflow:hidden">
                    <div style="background:linear-gradient(90deg,#60a5fa,#2563eb);height:100%;width:${pct}%"></div>
                  </div>
                </div>`;
              }).join('')
            }
          </div>
        </div>
      </div>

      <div class="grid cols-2">
        <div class="card">
          <div class="card-h">
            ✉️ 최근 메일
            <a href="#/emails" class="btn btn-sm btn-ghost">전체보기 →</a>
          </div>
          ${recentEmails.length === 0 ? UI.empty('메일 발송 이력이 없습니다.', '✉️') : `
          <table class="table">
            <thead><tr><th>제목</th><th>수신</th><th>상태</th><th>일시</th></tr></thead>
            <tbody>
              ${recentEmails.map(e => `<tr>
                <td><div class="text-bold">${UI.esc(e.subject)}</div><div class="muted text-sm">${UI.esc(e.company || '')}</div></td>
                <td class="text-sm">${UI.esc(e.to_email)}</td>
                <td>${statusBadge(e.status)}</td>
                <td class="text-sm muted">${fmt.dt(e.sent_at)}</td>
              </tr>`).join('')}
            </tbody>
          </table>`}
        </div>
        <div class="card">
          <div class="card-h">
            💰 최근 견적
            <a href="#/quotes" class="btn btn-sm btn-ghost">전체보기 →</a>
          </div>
          ${recentQuotes.length === 0 ? UI.empty('견적이 없습니다.', '💰') : `
          <table class="table">
            <thead><tr><th>견적번호</th><th>고객</th><th class="r">금액</th><th>상태</th></tr></thead>
            <tbody>
              ${recentQuotes.map(q => `<tr class="clickable" onclick="location.hash='#/quotes/${q.id}'">
                <td><span class="codish">${UI.esc(q.quote_no)}</span></td>
                <td>${UI.esc(q.company || '-')}</td>
                <td class="r text-bold">${fmt.krw(q.total)}</td>
                <td>${statusBadge(q.status)}</td>
              </tr>`).join('')}
            </tbody>
          </table>`}
        </div>
      </div>
    `;
  }
};
