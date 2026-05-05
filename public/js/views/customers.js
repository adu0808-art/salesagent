window.Views = window.Views || {};

Views.customers = {
  async render(params) {
    if (params && params[0]) return this.detail(parseInt(params[0]));

    UI.setTitle('고객', `<button class="btn btn-primary" onclick="Views.customers.openCreate()">+ 고객사 등록</button>`);
    document.getElementById('view').innerHTML = `
      <div class="toolbar">
        <input id="c-q" class="input grow" placeholder="회사명/업종 검색">
        <button class="btn" onclick="Views.customers.load()">검색</button>
      </div>
      <div id="c-list" class="card"></div>
    `;
    document.getElementById('c-q').addEventListener('keydown', e => { if (e.key === 'Enter') this.load(); });
    await this.load();
  },

  async load() {
    const q = document.getElementById('c-q').value;
    const list = await API.get(`/api/customers?q=${encodeURIComponent(q)}`);
    document.getElementById('c-list').innerHTML = list.length === 0 ? UI.empty('고객사가 없습니다.', '🏢') : `
      <table class="table">
        <thead><tr><th>회사명</th><th>업종</th><th>주소</th><th>담당</th><th class="c">연락처 수</th><th>등록일</th><th></th></tr></thead>
        <tbody>
          ${list.map(c => `<tr class="clickable" onclick="location.hash='#/customers/${c.id}'">
            <td class="text-bold">${UI.esc(c.company)}</td>
            <td>${UI.esc(c.industry || '-')}</td>
            <td class="muted text-sm">${UI.esc(c.address || '-')}</td>
            <td>${UI.esc(c.owner_name || '-')}</td>
            <td class="c">${c.contact_count}</td>
            <td class="muted text-sm">${fmt.date(c.created_at)}</td>
            <td onclick="event.stopPropagation()">
              <button class="btn btn-sm btn-danger" onclick="Views.customers.del(${c.id})">×</button>
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
    `;
  },

  openCreate() { this._openForm({}); },
  async _openForm(c) {
    const isEdit = !!c.id;
    UI.modal({
      title: isEdit ? `고객 수정 — ${UI.esc(c.company)}` : '고객사 등록',
      body: `
        <div class="row-2">
          <div class="field"><label>회사명 *</label><input id="c-company" class="input" value="${UI.esc(c.company || '')}"></div>
          <div class="field"><label>업종</label><input id="c-ind" class="input" value="${UI.esc(c.industry || '')}"></div>
        </div>
        <div class="field"><label>주소</label><input id="c-addr" class="input" value="${UI.esc(c.address || '')}"></div>
        <div class="field"><label>메모</label><textarea id="c-memo" class="textarea">${UI.esc(c.memo || '')}</textarea></div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.customers._save(${c.id || 'null'})">${isEdit ? '저장' : '등록'}</button>`
    });
  },
  async _save(id) {
    const body = {
      company: document.getElementById('c-company').value.trim(),
      industry: document.getElementById('c-ind').value,
      address: document.getElementById('c-addr').value,
      memo: document.getElementById('c-memo').value,
    };
    if (!body.company) return UI.toast('회사명 필수', 'error');
    if (id) await API.patch(`/api/customers/${id}`, body);
    else    await API.post(`/api/customers`, body);
    UI.closeModal(); UI.toast('저장됨', 'success');
    if (id) this.detail(id); else this.load();
  },
  async del(id) {
    if (!await UI.confirm('고객사를 삭제하시겠습니까? 관련 견적/이력은 유지됩니다.')) return;
    await API.del(`/api/customers/${id}`); UI.toast('삭제됨', 'success'); this.load();
  },

  async detail(id) {
    const c = await API.get(`/api/customers/${id}`);
    const timeline = await API.get(`/api/customers/${id}/timeline`);
    UI.setTitle(`고객: ${c.company}`, `
      <a href="#/customers" class="btn">← 목록</a>
      <button class="btn" onclick="Views.customers._openForm(${JSON.stringify(c).replace(/"/g, '&quot;')})">수정</button>
      <a href="#/quotes/new?customer=${c.id}" class="btn btn-primary">+ 견적 작성</a>
    `);
    document.getElementById('view').innerHTML = `
      <div class="grid cols-2 mb-4">
        <div class="card card-pad">
          <div class="muted text-sm">회사명</div>
          <div class="text-bold text-lg mb-3">${UI.esc(c.company)}</div>
          <div class="row-2">
            <div><div class="muted text-sm">업종</div><div>${UI.esc(c.industry || '-')}</div></div>
            <div><div class="muted text-sm">담당 영업</div><div>${UI.esc(c.owner_name || '-')}</div></div>
          </div>
          <div class="muted text-sm mt-3">주소</div>
          <div>${UI.esc(c.address || '-')}</div>
          <div class="muted text-sm mt-3">메모</div>
          <div style="white-space:pre-wrap">${UI.esc(c.memo || '-')}</div>
        </div>
        <div class="card">
          <div class="card-h">👤 담당자
            <button class="btn btn-sm" onclick="Views.customers._addContact(${c.id})">+ 추가</button>
          </div>
          ${c.contacts.length === 0 ? UI.empty('담당자가 없습니다.', '👤') : `
            <table class="table">
              <thead><tr><th>이름</th><th>이메일</th><th>전화</th><th>직책</th><th></th></tr></thead>
              <tbody>
                ${c.contacts.map(ct => `<tr>
                  <td>${ct.is_primary ? '⭐ ' : ''}<b>${UI.esc(ct.name)}</b></td>
                  <td class="text-sm">${UI.esc(ct.email)}</td>
                  <td class="text-sm">${UI.esc(ct.phone || '-')}</td>
                  <td class="text-sm">${UI.esc(ct.position || '-')}</td>
                  <td><button class="btn btn-sm btn-danger" onclick="Views.customers._delContact(${ct.id}, ${c.id})">×</button></td>
                </tr>`).join('')}
              </tbody>
            </table>
          `}
        </div>
      </div>

      <div class="card">
        <div class="card-h">⏱ 활동 타임라인 (${timeline.length})</div>
        <div class="card-pad">
          ${timeline.length === 0 ? UI.empty('활동 이력이 없습니다.', '⏱') : `
            <div class="timeline">
              ${timeline.map(t => {
                const target = t.type === 'quote' ? `#/quotes/${t.ref_id}` :
                               t.type === 'download' ? `#/documents/${t.ref_id}` : '';
                const click = target ? `style="cursor:pointer" onclick="location.hash='${target}'"` :
                               t.type === 'email' ? `style="cursor:pointer" onclick="Views.emails.detail(${t.ref_id})"` : '';
                return `<div class="tl-item ${t.type}" ${click}>
                  <div class="tl-title">${UI.esc(t.title)}</div>
                  <div class="tl-sub">${UI.esc(t.subtitle || '')}</div>
                  <div class="tl-time">${fmt.dt(t.ts)}</div>
                </div>`;
              }).join('')}
            </div>
          `}
        </div>
      </div>
    `;
  },

  _addContact(customerId) {
    UI.modal({
      title: '담당자 추가',
      body: `
        <div class="row-2">
          <div class="field"><label>이름 *</label><input id="ct-name" class="input"></div>
          <div class="field"><label>이메일 *</label><input id="ct-email" class="input" type="email"></div>
        </div>
        <div class="row-2">
          <div class="field"><label>전화</label><input id="ct-phone" class="input"></div>
          <div class="field"><label>직책</label><input id="ct-pos" class="input"></div>
        </div>
        <div class="field"><label><input id="ct-prim" type="checkbox" class="checkbox"> 대표 담당자로 설정</label></div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.customers._submitContact(${customerId})">추가</button>`
    });
  },
  async _submitContact(customerId) {
    const body = {
      name: document.getElementById('ct-name').value.trim(),
      email: document.getElementById('ct-email').value.trim(),
      phone: document.getElementById('ct-phone').value,
      position: document.getElementById('ct-pos').value,
      is_primary: document.getElementById('ct-prim').checked ? 1 : 0,
    };
    if (!body.name || !body.email) return UI.toast('이름/이메일 필수', 'error');
    await API.post(`/api/customers/${customerId}/contacts`, body);
    UI.closeModal(); UI.toast('추가됨', 'success'); this.detail(customerId);
  },
  async _delContact(id, customerId) {
    if (!await UI.confirm('담당자를 삭제하시겠습니까?')) return;
    await API.del(`/api/customers/contacts/${id}`); this.detail(customerId);
  },
};
