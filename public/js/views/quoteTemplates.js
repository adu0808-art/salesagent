window.Views = window.Views || {};

Views.quoteTemplates = {
  async render(params) {
    if (params && params[0]) return this.detail(parseInt(params[0]));

    UI.setTitle('견적 템플릿', `<button class="btn btn-primary" onclick="Views.quoteTemplates.openCreate()">+ 템플릿 등록</button>`);
    await this.load();
  },

  async load() {
    const list = await API.get('/api/quote-templates');
    document.getElementById('view').innerHTML = list.length === 0 ? UI.empty('템플릿이 없습니다.', '📋') : `
      <div class="grid cols-2">
        ${list.map(t => `<div class="card">
          <div class="card-h">
            <div>
              <div class="text-bold text-lg">${UI.esc(t.name)}</div>
              <div class="muted text-sm">${UI.esc(t.description || '')}</div>
            </div>
            <span class="badge badge-blue">${t.item_count}항목</span>
          </div>
          <div class="card-pad">
            <div class="muted text-sm">생성: ${fmt.dt(t.created_at)}</div>
            <div class="flex mt-3" style="gap:6px;flex-wrap:wrap">
              <a href="#/quoteTemplates/${t.id}" class="btn btn-sm">상세</a>
              <a href="#/quotes/new" class="btn btn-sm btn-primary" onclick="sessionStorage.setItem('preTpl','${t.id}')">이 템플릿으로 견적</a>
              <button class="btn btn-sm btn-danger" onclick="Views.quoteTemplates.del(${t.id})">삭제</button>
            </div>
          </div>
        </div>`).join('')}
      </div>
    `;
  },

  async detail(id) {
    const t = await API.get(`/api/quote-templates/${id}`);
    UI.setTitle(`템플릿: ${t.name}`, `<a href="#/quoteTemplates" class="btn">← 목록</a>
      <button class="btn" onclick="Views.quoteTemplates.openEdit(${id})">수정</button>`);
    document.getElementById('view').innerHTML = `
      <div class="card card-pad mb-4">
        <div class="muted text-sm">템플릿명</div>
        <div class="text-bold text-lg mb-3">${UI.esc(t.name)}</div>
        <div class="muted text-sm">설명</div>
        <div>${UI.esc(t.description || '-')}</div>
      </div>
      <div class="card">
        <div class="card-h">📋 포함 항목 (${t.items.length})</div>
        ${t.items.length === 0 ? UI.empty('항목이 없습니다.', '📋') : `
          <table class="table">
            <thead><tr><th>구분</th><th>내역</th><th class="c">수량</th><th class="r">소비자단가</th><th class="r">공급단가</th><th class="c">할인%</th><th>비고</th></tr></thead>
            <tbody>
              ${t.items.map(it => `<tr>
                <td>${UI.esc(it.category || '-')}</td>
                <td>
                  ${it.product_name ? `<b>${UI.esc(it.product_name)}</b>${it.edition_name ? ` <span class="badge badge-purple">${UI.esc(it.edition_name)}</span>` : ''}` : ''}
                  ${it.description ? `<div class="text-sm muted">${UI.esc(it.description)}</div>` : ''}
                  ${it.configuration_name ? `<div class="text-sm" style="color:#7c3aed">🧩 ${UI.esc(it.configuration_name)}</div>` : ''}
                </td>
                <td class="c">${it.qty}</td>
                <td class="r">${it.list_price ? fmt.krw(it.list_price) : '-'}</td>
                <td class="r text-bold">${fmt.krw(it.unit_price)}</td>
                <td class="c">${it.discount_rate}%</td>
                <td class="text-sm muted">${UI.esc(it.note || '')}</td>
              </tr>`).join('')}
            </tbody>
          </table>`}
      </div>
    `;
  },

  openCreate() { this._form({ items: [] }); },
  async openEdit(id) {
    const t = await API.get(`/api/quote-templates/${id}`);
    this._form(t);
  },

  async _form(t) {
    const isEdit = !!t.id;
    const configs = await API.get('/api/quote-configurations');

    this._tplState = {
      id: t.id,
      name: t.name || '',
      description: t.description || '',
      items: (t.items || []).map(it => ({
        configuration_id: it.configuration_id || '',
        category: it.category || '',
        description: it.description || it.product_name || '',
        product_id: it.product_id || '',
        edition_id: it.edition_id || '',
        price_item_id: it.price_item_id || '',
        qty: it.qty || 1,
        period_value: it.period_value || 1,
        list_price: it.list_price || 0,
        unit_price: it.unit_price || 0,
        discount_rate: it.discount_rate || 0,
        note: it.note || '',
      })),
      configs,
    };

    UI.modal({
      title: isEdit ? `템플릿 수정 — ${UI.esc(t.name)}` : '견적 템플릿 등록',
      wide: true,
      body: `
        <div class="row-2">
          <div class="field"><label>템플릿명 *</label><input id="qt-name" class="input" value="${UI.esc(t.name || '')}"></div>
          <div class="field"><label>설명</label><input id="qt-desc" class="input" value="${UI.esc(t.description || '')}"></div>
        </div>
        <div class="flex-between mb-2 mt-3">
          <h4 style="margin:0">포함 항목</h4>
          <div class="flex" style="gap:6px">
            <button class="btn btn-sm" onclick="Views.quoteTemplates._addFromCfg()">+ 저장된 내역</button>
            <button class="btn btn-sm" onclick="Views.quoteTemplates._addBlank()">+ 직접 입력</button>
          </div>
        </div>
        <div id="qt-items" style="max-height:380px;overflow:auto;border:1px solid var(--gray-200);border-radius:8px;padding:8px"></div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.quoteTemplates._save()">${isEdit ? '저장' : '등록'}</button>`
    });

    this._renderTplItems();
  },

  _renderTplItems() {
    const c = document.getElementById('qt-items');
    const items = this._tplState.items;
    if (!items.length) {
      c.innerHTML = '<div class="muted text-sm" style="padding:24px;text-align:center">항목을 추가하세요</div>';
      return;
    }
    c.innerHTML = items.map((it, idx) => `
      <div style="display:grid;grid-template-columns:90px 1fr 60px 100px 100px 60px 110px 24px;gap:6px;align-items:center;padding:6px 4px;border-bottom:1px solid var(--gray-200)">
        <input data-i="${idx}" data-f="category" value="${UI.esc(it.category)}" placeholder="구분" class="input" style="padding:5px 8px;font-size:12px">
        <input data-i="${idx}" data-f="description" value="${UI.esc(it.description)}" placeholder="내역" class="input" style="padding:5px 8px;font-size:12px">
        <input data-i="${idx}" data-f="qty" type="number" value="${it.qty}" class="input" style="padding:5px 6px;font-size:12px">
        <input data-i="${idx}" data-f="list_price" type="number" value="${it.list_price}" class="input" style="padding:5px 6px;font-size:12px" placeholder="소비자가">
        <input data-i="${idx}" data-f="unit_price" type="number" value="${it.unit_price}" class="input" style="padding:5px 6px;font-size:12px" placeholder="공급가">
        <input data-i="${idx}" data-f="discount_rate" type="number" value="${it.discount_rate}" class="input" style="padding:5px 6px;font-size:12px" placeholder="할인%">
        <input data-i="${idx}" data-f="note" value="${UI.esc(it.note)}" placeholder="비고" class="input" style="padding:5px 8px;font-size:12px">
        <button class="btn btn-sm btn-danger" onclick="Views.quoteTemplates._removeItem(${idx})" style="padding:2px 6px">×</button>
      </div>
    `).join('');
    c.querySelectorAll('input').forEach(el => {
      el.addEventListener('input', e => {
        const idx = parseInt(e.target.dataset.i), f = e.target.dataset.f;
        const v = e.target.type === 'number' ? parseFloat(e.target.value) || 0 : e.target.value;
        this._tplState.items[idx][f] = v;
      });
    });
  },

  _addBlank() {
    this._tplState.items.push({
      configuration_id: '', category: '', description: '',
      product_id: '', edition_id: '', price_item_id: '',
      qty: 1, period_value: 1, list_price: 0, unit_price: 0, discount_rate: 0, note: '',
    });
    this._renderTplItems();
  },

  _addFromCfg() {
    const cfgs = this._tplState.configs;
    if (!cfgs.length) return UI.toast('저장된 견적내역이 없습니다', 'error');
    const sub = document.createElement('div');
    sub.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:200;display:flex;align-items:center;justify-content:center';
    sub.innerHTML = `<div style="background:#fff;width:520px;max-height:70vh;overflow:auto;border-radius:12px;padding:16px">
      <h3 style="margin:0 0 12px">저장된 견적내역 선택</h3>
      <div>${cfgs.map(c => `<div style="padding:8px;border-bottom:1px solid #eee;display:flex;justify-content:space-between;align-items:center">
        <div><b>${UI.esc(c.name)}</b><div class="muted text-sm">${UI.esc(c.category||'-')} · ${fmt.krw(c.supply_price)}</div></div>
        <button class="btn btn-sm btn-primary" data-cfg="${c.id}">추가</button>
      </div>`).join('')}</div>
      <div style="text-align:right;margin-top:12px"><button class="btn" data-cancel>닫기</button></div>
    </div>`;
    document.body.appendChild(sub);
    sub.addEventListener('click', e => {
      if (e.target.dataset.cancel !== undefined || e.target === sub) {
        sub.remove(); return;
      }
      const cid = parseInt(e.target.dataset.cfg);
      if (!cid) return;
      const c = cfgs.find(x => x.id === cid);
      this._tplState.items.push({
        configuration_id: c.id,
        category: c.category || '',
        description: c.description || c.name,
        product_id: c.product_id || '', edition_id: c.edition_id || '', price_item_id: c.price_item_id || '',
        qty: c.default_qty || 1, period_value: c.default_period || 1,
        list_price: c.list_price || 0, unit_price: c.supply_price || 0,
        discount_rate: c.default_discount || 0, note: c.note || '',
      });
      sub.remove();
      this._renderTplItems();
    });
  },

  _removeItem(idx) {
    this._tplState.items.splice(idx, 1);
    this._renderTplItems();
  },

  async _save() {
    const body = {
      name: document.getElementById('qt-name').value.trim(),
      description: document.getElementById('qt-desc').value,
      items: this._tplState.items,
    };
    if (!body.name) return UI.toast('템플릿명 필수', 'error');
    try {
      if (this._tplState.id) await API.patch(`/api/quote-templates/${this._tplState.id}`, body);
      else                   await API.post(`/api/quote-templates`, body);
      UI.closeModal(); UI.toast('저장됨', 'success');
      if (this._tplState.id) this.detail(this._tplState.id);
      else this.load();
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  async del(id) {
    if (!await UI.confirm('템플릿을 삭제하시겠습니까?')) return;
    await API.del(`/api/quote-templates/${id}`);
    UI.toast('삭제됨', 'success'); this.load();
  },
};
