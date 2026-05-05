window.Views = window.Views || {};

Views.documents = {
  async render(params) {
    if (params && params[0]) return this.detail(parseInt(params[0]));

    UI.setTitle('자료실', `<button class="btn btn-primary" onclick="Views.documents.openCreate()">+ 자료 등록</button>`);
    const products = await API.get('/api/products');
    document.getElementById('view').innerHTML = `
      <div class="toolbar">
        <input id="d-q" class="input grow" placeholder="제목/태그 검색" />
        <select id="d-prod" class="select">
          <option value="">전체 제품</option>
          ${products.map(p => `<option value="${p.id}">${UI.esc(p.name)}</option>`).join('')}
        </select>
        <select id="d-type" class="select">
          <option value="">전체 유형</option>
          ${Object.entries(DOC_TYPE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
        </select>
        <button class="btn" onclick="Views.documents.load()">검색</button>
      </div>
      <div id="d-list" class="card"></div>
    `;
    document.getElementById('d-q').addEventListener('keydown', e => { if (e.key === 'Enter') this.load(); });
    await this.load();
  },

  async load() {
    const q = document.getElementById('d-q').value;
    const product_id = document.getElementById('d-prod').value;
    const type = document.getElementById('d-type').value;
    const list = await API.get(`/api/documents?q=${encodeURIComponent(q)}&product_id=${product_id}&type=${type}`);
    document.getElementById('d-list').innerHTML = list.length === 0 ? UI.empty('자료가 없습니다.', '📁') : `
      <table class="table">
        <thead><tr><th>유형</th><th>제목</th><th>제품</th><th>버전</th><th>공개</th><th>등록일</th><th></th></tr></thead>
        <tbody>
          ${list.map(d => `<tr class="clickable" onclick="location.hash='#/documents/${d.id}'">
            <td><span class="badge badge-blue">${DOC_TYPE[d.type] || d.type}</span></td>
            <td class="text-bold">${UI.esc(d.title)}</td>
            <td>${UI.esc(d.product_name || '-')}</td>
            <td>${UI.esc(d.version)}</td>
            <td>${UI.esc(VISIBILITY[d.visibility] || d.visibility)}</td>
            <td class="muted text-sm">${fmt.date(d.created_at)}</td>
            <td onclick="event.stopPropagation()">
              <button class="btn btn-sm" onclick="Views.documents.createLink(${d.id})">🔗 링크</button>
              <button class="btn btn-sm btn-danger" onclick="Views.documents.del(${d.id})">×</button>
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
    `;
  },

  async openCreate() {
    const products = await API.get('/api/products');
    UI.modal({
      title: '자료 등록',
      body: `
        <div class="row-2">
          <div class="field"><label>제품</label>
            <select id="d-product" class="select">
              <option value="">선택안함</option>
              ${products.map(p => `<option value="${p.id}">${UI.esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>유형</label>
            <select id="d-form-type" class="select">
              ${Object.entries(DOC_TYPE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field"><label>제목 *</label><input id="d-title" class="input"></div>
        <div class="row-2">
          <div class="field"><label>버전</label><input id="d-ver" class="input" value="1.0"></div>
          <div class="field"><label>공개 범위</label>
            <select id="d-vis" class="select">
              ${Object.entries(VISIBILITY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field"><label>태그 (쉼표 구분)</label><input id="d-tags" class="input"></div>
        <div class="field"><label>파일 (선택)</label><input id="d-file" class="input" type="file"></div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.documents._submit()">등록</button>`
    });
  },

  async _submit() {
    const title = document.getElementById('d-title').value.trim();
    if (!title) return UI.toast('제목 필수', 'error');
    const fd = new FormData();
    fd.append('title', title);
    fd.append('product_id', document.getElementById('d-product').value);
    fd.append('type', document.getElementById('d-form-type').value);
    fd.append('version', document.getElementById('d-ver').value);
    fd.append('visibility', document.getElementById('d-vis').value);
    fd.append('tags', document.getElementById('d-tags').value);
    const f = document.getElementById('d-file').files[0];
    if (f) fd.append('file', f);
    try {
      await API.req('POST', '/api/documents', fd);
      UI.closeModal(); UI.toast('등록됨', 'success'); this.load();
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  async del(id) {
    if (!await UI.confirm('자료를 삭제하시겠습니까?')) return;
    await API.del(`/api/documents/${id}`);
    UI.toast('삭제됨', 'success'); this.load();
  },

  async createLink(docId) {
    UI.modal({
      title: '🔗 다운로드 링크 발급',
      body: `
        <div class="row-3">
          <div class="field"><label>만료(일)</label><input id="lk-exp" class="input" type="number" value="14"></div>
          <div class="field"><label>최대 횟수 (0=무제한)</label><input id="lk-cnt" class="input" type="number" value="0"></div>
          <div class="field"><label>비밀번호 (선택)</label><input id="lk-pw" class="input"></div>
        </div>
        <div id="lk-result"></div>
      `,
      footer: `<button class="btn" data-close>닫기</button>
        <button class="btn btn-primary" onclick="Views.documents._submitLink(${docId})">발급</button>`
    });
  },

  async _submitLink(docId) {
    const body = {
      expires_days: parseInt(document.getElementById('lk-exp').value || 14),
      max_count: parseInt(document.getElementById('lk-cnt').value || 0),
      password: document.getElementById('lk-pw').value || undefined,
    };
    const res = await API.post(`/api/documents/${docId}/links`, body);
    const url = location.origin + res.url;
    document.getElementById('lk-result').innerHTML = `
      <div class="card card-pad" style="background:#f0fdf4;border-color:#86efac">
        <div class="text-bold mb-2">✓ 링크 발급 완료</div>
        <div class="codish" style="word-break:break-all;display:block;padding:8px">${url}</div>
        <div class="muted text-sm mt-3">만료: ${res.expires_at}</div>
        <button class="btn btn-sm mt-3" onclick="navigator.clipboard.writeText('${url}'); UI.toast('복사됨','success')">복사</button>
      </div>
    `;
  },

  async detail(id) {
    const d = await API.get(`/api/documents/${id}`);
    UI.setTitle(`자료: ${d.title}`, `
      <a href="#/documents" class="btn">← 목록</a>
      <button class="btn btn-primary" onclick="Views.documents.createLink(${d.id})">🔗 링크 발급</button>
    `);
    document.getElementById('view').innerHTML = `
      <div class="grid cols-2 mb-4">
        <div class="card card-pad">
          <div class="muted text-sm">제목</div>
          <div class="text-bold text-lg mb-3">${UI.esc(d.title)}</div>
          <div class="row-2">
            <div><div class="muted text-sm">제품</div><div>${UI.esc(d.product_name || '-')}</div></div>
            <div><div class="muted text-sm">유형</div><div><span class="badge badge-blue">${DOC_TYPE[d.type] || d.type}</span></div></div>
          </div>
          <div class="row-2 mt-3">
            <div><div class="muted text-sm">버전</div><div>${UI.esc(d.version)}</div></div>
            <div><div class="muted text-sm">공개</div><div>${VISIBILITY[d.visibility] || d.visibility}</div></div>
          </div>
          <div class="muted text-sm mt-3">태그</div>
          <div>${(d.tags || '').split(',').filter(Boolean).map(t => `<span class="badge badge-purple" style="margin-right:4px">${UI.esc(t.trim())}</span>`).join('') || '-'}</div>
        </div>
        <div class="card">
          <div class="card-h">📊 다운로드 통계</div>
          <div class="card-pad">
            <div class="grid cols-3" style="text-align:center">
              <div><div class="muted text-sm">총 발급 링크</div><div class="text-lg text-bold">${d.links.length}</div></div>
              <div><div class="muted text-sm">총 다운로드</div><div class="text-lg text-bold">${d.links.reduce((s,l) => s + l.download_count, 0)}</div></div>
              <div><div class="muted text-sm">고유 IP</div><div class="text-lg text-bold">${new Set(d.logs.map(l => l.ip)).size}</div></div>
            </div>
          </div>
        </div>
      </div>

      <div class="card mb-4">
        <div class="card-h">🔗 발급된 링크 (${d.links.length})</div>
        ${d.links.length === 0 ? UI.empty('발급된 링크가 없습니다.', '🔗') : `
          <table class="table">
            <thead><tr><th>토큰</th><th>만료</th><th class="c">다운로드</th><th class="c">최대</th><th>발급일</th><th></th></tr></thead>
            <tbody>
              ${d.links.map(l => `<tr>
                <td><a class="link" target="_blank" href="/d/${l.token}"><span class="codish">${l.token.slice(0,16)}...</span></a></td>
                <td class="text-sm">${fmt.dt(l.expires_at)}</td>
                <td class="c text-bold">${l.download_count}</td>
                <td class="c muted">${l.max_count || '∞'}</td>
                <td class="text-sm muted">${fmt.dt(l.created_at)}</td>
                <td><button class="btn btn-sm btn-danger" onclick="Views.documents._delLink(${l.id}, ${d.id})">×</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
        `}
      </div>

      <div class="card">
        <div class="card-h">📥 다운로드 이력</div>
        ${d.logs.length === 0 ? UI.empty('다운로드 이력이 없습니다.', '📥') : `
          <table class="table">
            <thead><tr><th>일시</th><th>IP</th><th>수신자</th><th>UA</th></tr></thead>
            <tbody>
              ${d.logs.map(l => `<tr>
                <td class="text-sm">${fmt.dt(l.downloaded_at)}</td>
                <td class="codish">${UI.esc(l.ip || '-')}</td>
                <td class="text-sm">${UI.esc(l.recipient_email || '-')}</td>
                <td class="text-sm muted" style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.esc(l.ua || '-')}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        `}
      </div>
    `;
  },

  async _delLink(linkId, docId) {
    await API.del(`/api/documents/links/${linkId}`);
    UI.toast('삭제됨', 'success'); this.detail(docId);
  },
};
