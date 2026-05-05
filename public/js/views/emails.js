window.Views = window.Views || {};

Views.emails = {
  async render(params) {
    if (params && params[0] === 'compose') return this.compose();

    UI.setTitle('메일 발송함', `<a href="#/emails/compose" class="btn btn-primary">+ 자료 발송</a>`);
    document.getElementById('view').innerHTML = `
      <div class="toolbar">
        <input id="e-q" class="input grow" placeholder="제목/수신자 검색">
        <button class="btn" onclick="Views.emails.load()">검색</button>
      </div>
      <div id="e-list" class="card"></div>
    `;
    document.getElementById('e-q').addEventListener('keydown', e => { if (e.key === 'Enter') this.load(); });
    await this.load();
  },

  async load() {
    const q = document.getElementById('e-q').value;
    const list = await API.get(`/api/emails/logs?q=${encodeURIComponent(q)}`);
    document.getElementById('e-list').innerHTML = list.length === 0 ? UI.empty('발송 이력이 없습니다.', '✉️') : `
      <table class="table">
        <thead><tr><th>제목</th><th>고객</th><th>수신자</th><th>상태</th><th>발송</th><th>열람</th><th></th></tr></thead>
        <tbody>
          ${list.map(e => `<tr class="clickable" onclick="Views.emails.detail(${e.id})">
            <td class="text-bold">${UI.esc(e.subject)}</td>
            <td>${UI.esc(e.company || '-')}</td>
            <td class="text-sm">${UI.esc(e.to_email)}</td>
            <td>${statusBadge(e.status)}</td>
            <td class="text-sm muted">${fmt.dt(e.sent_at)}</td>
            <td class="text-sm muted">${e.opened_at ? fmt.dt(e.opened_at) : '-'}</td>
            <td onclick="event.stopPropagation()">
              ${e.status === 'sent' ? `<button class="btn btn-sm" onclick="Views.emails._simulateOpen(${e.id})">열람 시뮬</button>` : ''}
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
    `;
  },

  async _simulateOpen(id) {
    await API.post(`/api/emails/logs/${id}/simulate-open`);
    UI.toast('열람 처리됨', 'success'); this.load();
  },

  async detail(id) {
    const log = await API.get(`/api/emails/logs/${id}`);
    const tokens = JSON.parse(log.attachment_links || '[]');
    const quoteBtn = log.quote_id
      ? `<button class="btn" onclick="UI.closeModal(); location.hash='#/quotes/${log.quote_id}'">📄 견적 보기</button>`
      : '';
    const customerBtn = log.customer_id
      ? `<button class="btn" onclick="UI.closeModal(); location.hash='#/customers/${log.customer_id}'">🏢 고객 보기</button>`
      : '';
    UI.modal({
      title: `메일 상세 — ${log.subject}`,
      wide: true,
      body: `
        <div class="row-2 mb-3">
          <div><div class="muted text-sm">수신자</div><div>${UI.esc(log.to_email)}</div></div>
          <div><div class="muted text-sm">고객</div><div>${UI.esc(log.company || '-')}</div></div>
        </div>
        <div class="row-3 mb-3">
          <div><div class="muted text-sm">상태</div>${statusBadge(log.status)}</div>
          <div><div class="muted text-sm">발송</div><div class="text-sm">${fmt.dt(log.sent_at)}</div></div>
          <div><div class="muted text-sm">열람/클릭</div><div class="text-sm">${log.opened_at ? '👁 ' + fmt.dt(log.opened_at) : '-'} ${log.clicked_at ? '· 🖱' : ''}</div></div>
        </div>
        <div class="muted text-sm">제목</div>
        <div class="text-bold mb-3">${UI.esc(log.subject)}</div>
        <div class="muted text-sm">본문</div>
        <div style="background:#f9fafb;padding:14px;border-radius:8px;white-space:pre-wrap;font-family:'Segoe UI',sans-serif;border:1px solid var(--gray-200)">${UI.esc(log.body)}</div>
        ${tokens.length ? `<div class="muted text-sm mt-3">첨부 다운로드 링크 (${tokens.length})</div>
          ${tokens.map(t => `<div class="codish" style="display:block;padding:6px;margin-top:4px"><a class="link" target="_blank" href="/d/${t}">/d/${t}</a></div>`).join('')}` : ''}
      `,
      footer: `
        <button class="btn btn-danger" onclick="Views.emails._del(${id})">삭제</button>
        <span class="spacer" style="flex:1"></span>
        ${customerBtn} ${quoteBtn}
        <button class="btn" data-close>닫기</button>`
    });
  },

  async _del(id) {
    if (!await UI.confirm('메일 이력을 삭제하시겠습니까?')) return;
    await API.del(`/api/emails/logs/${id}`);
    UI.closeModal(); UI.toast('삭제됨', 'success'); this.load();
  },

  async compose() {
    UI.setTitle('자료 발송 메일 작성', `<a href="#/emails" class="btn">← 발송함</a>`);
    const [customers, products, templates] = await Promise.all([
      API.get('/api/customers'),
      API.get('/api/products'),
      API.get('/api/emails/templates'),
    ]);

    document.getElementById('view').innerHTML = `
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:16px">
        <div class="card card-pad">
          <h3 style="margin-top:0">📥 수신자</h3>
          <div class="row-2">
            <div class="field"><label>고객사</label>
              <select id="ec-customer" class="select">
                <option value="">선택</option>
                ${customers.map(c => `<option value="${c.id}">${UI.esc(c.company)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>담당자</label>
              <select id="ec-contact" class="select"><option value="">선택</option></select>
            </div>
          </div>
          <div class="field"><label>받는 이메일 *</label><input id="ec-to" class="input" type="email"></div>

          <h3>📁 첨부 자료 (다운로드 링크 자동 생성)</h3>
          <div class="field"><label>제품 필터</label>
            <select id="ec-product" class="select">
              <option value="">전체</option>
              ${products.map(p => `<option value="${p.id}">${UI.esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div id="ec-docs" style="max-height:300px;overflow:auto;border:1px solid var(--gray-200);border-radius:8px;padding:8px"></div>
          <div class="row-3 mt-3">
            <div class="field"><label>만료(일)</label><input id="ec-exp" class="input" type="number" value="14"></div>
            <div class="field"><label>최대 횟수</label><input id="ec-cnt" class="input" type="number" value="0" placeholder="0=무제한"></div>
            <div class="field"><label>&nbsp;</label><button class="btn btn-sm" id="ec-pickall">전체 선택</button></div>
          </div>
        </div>

        <div class="card card-pad">
          <h3 style="margin-top:0">✉️ 메일 내용</h3>
          <div class="field"><label>템플릿</label>
            <select id="ec-tpl" class="select">
              <option value="">템플릿 사용 안함</option>
              ${templates.map(t => `<option value="${t.id}">${UI.esc(t.name)} (${t.scenario})</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>제목 *</label><input id="ec-subj" class="input"></div>
          <div class="field"><label>본문</label><textarea id="ec-body" class="textarea" style="min-height:280px"></textarea></div>
          <div class="muted text-sm">치환변수: {{회사}}, {{고객명}}, {{담당자}}, {{제품명}}, {{다운로드링크}}</div>
          <button class="btn btn-primary" style="width:100%;margin-top:16px" onclick="Views.emails._send()">📤 발송</button>
        </div>
      </div>
    `;

    this._compose = { customers, products, templates, selectedDocs: new Set(), customer: null };
    document.getElementById('ec-customer').addEventListener('change', () => this._loadCustomerInfo());
    document.getElementById('ec-contact').addEventListener('change', () => this._fillContact());
    document.getElementById('ec-product').addEventListener('change', () => this._loadDocs());
    document.getElementById('ec-tpl').addEventListener('change', () => this._applyTemplate());
    document.getElementById('ec-pickall').addEventListener('click', () => this._toggleAll());
    await this._loadDocs();
  },

  async _loadCustomerInfo() {
    const id = document.getElementById('ec-customer').value;
    const sel = document.getElementById('ec-contact');
    sel.innerHTML = '<option value="">선택</option>';
    this._compose.customer = null;
    if (!id) { document.getElementById('ec-to').value = ''; return; }
    const c = await API.get(`/api/customers/${id}`);
    this._compose.customer = c;
    c.contacts.forEach(ct => {
      const opt = document.createElement('option');
      opt.value = ct.id; opt.textContent = `${ct.name} (${ct.email})`;
      opt.dataset.email = ct.email; opt.dataset.name = ct.name;
      if (ct.is_primary) opt.selected = true;
      sel.appendChild(opt);
    });
    this._fillContact();
    this._applyTemplate();
  },

  _fillContact() {
    const sel = document.getElementById('ec-contact');
    const opt = sel.selectedOptions[0];
    if (opt && opt.dataset.email) {
      document.getElementById('ec-to').value = opt.dataset.email;
    }
    this._applyTemplate();
  },

  async _loadDocs() {
    const product_id = document.getElementById('ec-product').value;
    const docs = await API.get(`/api/documents?product_id=${product_id}`);
    document.getElementById('ec-docs').innerHTML = docs.length === 0 ? '<div class="muted text-sm" style="padding:16px;text-align:center">자료가 없습니다.</div>'
      : docs.map(d => `<label style="display:flex;gap:8px;padding:6px 8px;align-items:center;cursor:pointer;border-radius:4px" onmouseover="this.style.background='#f3f4f6'" onmouseout="this.style.background=''">
        <input type="checkbox" class="checkbox doc-pick" value="${d.id}" ${this._compose.selectedDocs.has(d.id) ? 'checked' : ''}>
        <span class="badge badge-blue">${DOC_TYPE[d.type] || d.type}</span>
        <span class="text-bold">${UI.esc(d.title)}</span>
        <span class="muted text-sm">v${UI.esc(d.version)}</span>
        <span class="muted text-sm">${UI.esc(d.product_name || '')}</span>
      </label>`).join('');
    document.getElementById('ec-docs').querySelectorAll('.doc-pick').forEach(cb => {
      cb.addEventListener('change', e => {
        const id = parseInt(e.target.value);
        if (e.target.checked) this._compose.selectedDocs.add(id);
        else this._compose.selectedDocs.delete(id);
      });
    });
  },

  _toggleAll() {
    const cbs = document.querySelectorAll('.doc-pick');
    const allChecked = [...cbs].every(c => c.checked);
    cbs.forEach(c => {
      c.checked = !allChecked;
      const id = parseInt(c.value);
      if (!allChecked) this._compose.selectedDocs.add(id);
      else this._compose.selectedDocs.delete(id);
    });
  },

  _applyTemplate() {
    const tplId = document.getElementById('ec-tpl').value;
    const tpl = this._compose.templates.find(t => t.id == tplId);
    if (!tpl) return;
    const c = this._compose.customer;
    const ctOpt = document.getElementById('ec-contact').selectedOptions[0];
    const repl = (s) => (s || '')
      .replace(/\{\{회사\}\}/g, c?.company || '')
      .replace(/\{\{고객명\}\}/g, ctOpt?.dataset.name || '담당자')
      .replace(/\{\{담당자\}\}/g, '김영업')
      .replace(/\{\{제품명\}\}/g, '');
    document.getElementById('ec-subj').value = repl(tpl.subject);
    document.getElementById('ec-body').value = repl(tpl.body);
  },

  async _send() {
    const body = {
      customer_id: parseInt(document.getElementById('ec-customer').value) || null,
      contact_id: parseInt(document.getElementById('ec-contact').value) || null,
      template_id: parseInt(document.getElementById('ec-tpl').value) || null,
      to_email: document.getElementById('ec-to').value.trim(),
      subject: document.getElementById('ec-subj').value,
      body: document.getElementById('ec-body').value,
      document_ids: [...this._compose.selectedDocs],
      link_options: {
        expires_days: parseInt(document.getElementById('ec-exp').value || 14),
        max_count: parseInt(document.getElementById('ec-cnt').value || 0),
      },
    };
    if (!body.to_email || !body.subject) return UI.toast('수신자/제목 필수', 'error');
    try {
      const r = await API.post('/api/emails/send', body);
      UI.toast(`발송 완료 (자료 ${r.attachments.length}건 첨부)`, 'success');
      location.hash = '#/emails';
    } catch (e) { UI.toast(e.message, 'error'); }
  },
};
