window.Views = window.Views || {};

Views.products = {
  async render(params) {
    if (params && params[0]) return this.detail(parseInt(params[0]));

    UI.setTitle('제품', `<button class="btn btn-primary" onclick="Views.products.openCreate()">+ 제품 등록</button>`);
    const view = document.getElementById('view');
    view.innerHTML = `
      <div class="toolbar">
        <input id="p-q" class="input grow" placeholder="제품명/코드/키워드 검색" />
        <select id="p-cat" class="select">
          <option value="">전체 카테고리</option>
          <option>ERP</option><option>CRM</option><option>보안</option><option>HR</option><option>기타</option>
        </select>
        <button class="btn" onclick="Views.products.load()">검색</button>
      </div>
      <div id="p-list" class="card"></div>
    `;
    document.getElementById('p-q').addEventListener('keydown', e => { if (e.key === 'Enter') this.load(); });
    await this.load();
  },

  async load() {
    const q = document.getElementById('p-q').value;
    const category = document.getElementById('p-cat').value;
    const list = await API.get(`/api/products?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}`);
    const html = list.length === 0 ? UI.empty('제품이 없습니다.', '📦') : `
      <table class="table">
        <thead><tr><th>코드</th><th>제품명</th><th>카테고리</th><th>설명</th><th>상태</th><th></th></tr></thead>
        <tbody>
          ${list.map(p => `<tr class="clickable" onclick="location.hash='#/products/${p.id}'">
            <td><span class="codish">${UI.esc(p.code)}</span></td>
            <td class="text-bold">${UI.esc(p.name)}</td>
            <td>${UI.esc(p.category || '-')}</td>
            <td class="muted text-sm" style="max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.esc(p.description || '')}</td>
            <td>${statusBadge(p.status)}</td>
            <td onclick="event.stopPropagation()">
              <button class="btn btn-sm" onclick="Views.products.openEdit(${p.id})">수정</button>
              <button class="btn btn-sm btn-danger" onclick="Views.products.del(${p.id})">삭제</button>
            </td>
          </tr>`).join('')}
        </tbody>
      </table>`;
    document.getElementById('p-list').innerHTML = html;
  },

  openCreate() { this._openForm({}); },
  async openEdit(id) {
    const p = await API.get(`/api/products/${id}`);
    this._openForm(p);
  },

  _openForm(p) {
    const isEdit = !!p.id;
    // 신규 등록 시 에디션/가격을 메모리에 누적했다가 저장 시 한번에 생성
    this._newEditions = isEdit ? [] : [];
    UI.modal({
      title: isEdit ? `제품 수정 — ${UI.esc(p.name)}` : '제품 등록',
      wide: true,
      body: `
        <div class="row-2">
          <div class="field"><label>제품 코드 *</label><input id="f-code" class="input" value="${UI.esc(p.code || '')}"></div>
          <div class="field"><label>제품명 *</label><input id="f-name" class="input" value="${UI.esc(p.name || '')}"></div>
        </div>
        <div class="row-2">
          <div class="field"><label>카테고리</label><input id="f-cat" class="input" value="${UI.esc(p.category || '')}" placeholder="ERP / CRM / 보안 등"></div>
          <div class="field"><label>상태</label>
            <select id="f-status" class="select">
              <option value="active" ${p.status === 'active' ? 'selected' : ''}>활성</option>
              <option value="inactive" ${p.status === 'inactive' ? 'selected' : ''}>비활성</option>
            </select>
          </div>
        </div>
        <div class="field"><label>설명</label><textarea id="f-desc" class="textarea">${UI.esc(p.description || '')}</textarea></div>
        <div class="field"><label>키워드 (쉼표로 구분)</label><input id="f-kw" class="input" value="${UI.esc(p.keywords || '')}"></div>

        ${isEdit ? `
          <hr style="border:none;border-top:1px solid var(--gray-200);margin:16px 0">
          <div class="muted text-sm">에디션 및 가격은 <a href="#/products/${p.id}" onclick="UI.closeModal()" style="color:var(--primary)">상세 화면</a>에서 편집할 수 있습니다.</div>
        ` : `
          <hr style="border:none;border-top:1px solid var(--gray-200);margin:16px 0">
          <div class="flex-between" style="margin-bottom:8px">
            <h3 style="margin:0;font-size:14px">🎫 에디션 & 가격 <span class="muted text-sm" style="font-weight:normal">(선택)</span></h3>
            <button class="btn btn-sm btn-primary" onclick="Views.products._addEditionRow()">+ 에디션 추가</button>
          </div>
          <div class="muted text-sm mb-2">제품 등록 시 함께 입력됩니다. 나중에 상세 화면에서 추가/수정도 가능합니다.</div>
          <div id="ed-rows">${this._renderEditionRows()}</div>
        `}
      `,
      footer: `
        <button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.products._save(${p.id || 'null'})">${isEdit ? '저장' : '등록'}</button>
      `
    });
  },

  // ───── 신규 등록용: 에디션/가격 메모리 관리 ─────
  _renderEditionRows() {
    if (!this._newEditions.length) {
      return '<div class="muted text-sm" style="text-align:center;padding:14px;border:1px dashed var(--gray-300);border-radius:8px">에디션 없이 등록할 수 있습니다. 추가하려면 위 <b>+ 에디션 추가</b>를 누르세요.</div>';
    }
    return this._newEditions.map((e, ei) => `
      <div style="border:1px solid var(--gray-200);border-radius:8px;padding:10px;margin-bottom:10px;background:#fafbfc">
        <div class="row-2 mb-2">
          <div class="field" style="margin-bottom:0"><label>에디션명 *</label>
            <input class="input" value="${UI.esc(e.name)}" placeholder="Standard / Pro / Enterprise"
                   oninput="Views.products._setEdition(${ei}, 'name', this.value)">
          </div>
          <div class="field" style="margin-bottom:0"><label>특장점</label>
            <input class="input" value="${UI.esc(e.features)}" placeholder="주요 기능 / 차별점"
                   oninput="Views.products._setEdition(${ei}, 'features', this.value)">
          </div>
        </div>
        <div class="flex-between" style="margin-top:6px;margin-bottom:6px">
          <span class="text-sm muted">💰 가격 정책 (${e.prices.length}건)</span>
          <div>
            <button class="btn btn-sm" onclick="Views.products._addPriceRow(${ei})">+ 가격</button>
            <button class="btn btn-sm btn-danger" onclick="Views.products._delEditionRow(${ei})">에디션 삭제</button>
          </div>
        </div>
        ${e.prices.length === 0 ? '<div class="muted text-sm" style="text-align:center;padding:8px;background:#fff;border-radius:4px">가격이 없습니다. <b>+ 가격</b>으로 추가하세요.</div>' : `
          <table class="table" style="margin:0;background:#fff;border-radius:4px;overflow:hidden">
            <thead>
              <tr><th style="width:90px">라이선스</th><th style="width:90px">기간</th><th style="width:80px">통화</th><th class="r">단가</th><th style="width:40px"></th></tr>
            </thead>
            <tbody>
              ${e.prices.map((pi, pii) => `<tr>
                <td>
                  <select class="select" onchange="Views.products._setPrice(${ei}, ${pii}, 'license_unit', this.value)">
                    <option value="USER" ${pi.license_unit==='USER'?'selected':''}>USER</option>
                    <option value="CPU" ${pi.license_unit==='CPU'?'selected':''}>CPU</option>
                    <option value="SITE" ${pi.license_unit==='SITE'?'selected':''}>SITE</option>
                  </select>
                </td>
                <td>
                  <select class="select" onchange="Views.products._setPrice(${ei}, ${pii}, 'period', this.value)">
                    <option value="YEAR" ${pi.period==='YEAR'?'selected':''}>YEAR</option>
                    <option value="MONTH" ${pi.period==='MONTH'?'selected':''}>MONTH</option>
                    <option value="PERPETUAL" ${pi.period==='PERPETUAL'?'selected':''}>PERPETUAL</option>
                  </select>
                </td>
                <td>
                  <select class="select" onchange="Views.products._setPrice(${ei}, ${pii}, 'currency', this.value)">
                    <option value="KRW" ${pi.currency==='KRW'?'selected':''}>KRW</option>
                    <option value="USD" ${pi.currency==='USD'?'selected':''}>USD</option>
                    <option value="JPY" ${pi.currency==='JPY'?'selected':''}>JPY</option>
                  </select>
                </td>
                <td><input type="number" class="input" value="${pi.unit_price || 0}" min="0" style="text-align:right"
                          oninput="Views.products._setPrice(${ei}, ${pii}, 'unit_price', this.value)"></td>
                <td><button class="btn btn-sm btn-danger" onclick="Views.products._delPriceRow(${ei}, ${pii})">×</button></td>
              </tr>`).join('')}
            </tbody>
          </table>
        `}
      </div>
    `).join('');
  },

  _refreshEdRows() {
    const wrap = document.getElementById('ed-rows');
    if (wrap) wrap.innerHTML = this._renderEditionRows();
  },

  _addEditionRow() {
    this._newEditions.push({ name: '', features: '', prices: [] });
    this._refreshEdRows();
  },
  _delEditionRow(ei) {
    this._newEditions.splice(ei, 1);
    this._refreshEdRows();
  },
  _setEdition(ei, field, value) {
    if (this._newEditions[ei]) this._newEditions[ei][field] = value;
  },
  _addPriceRow(ei) {
    if (!this._newEditions[ei]) return;
    this._newEditions[ei].prices.push({ license_unit: 'USER', period: 'YEAR', currency: 'KRW', unit_price: 0 });
    this._refreshEdRows();
  },
  _delPriceRow(ei, pii) {
    if (!this._newEditions[ei]) return;
    this._newEditions[ei].prices.splice(pii, 1);
    this._refreshEdRows();
  },
  _setPrice(ei, pii, field, value) {
    if (!this._newEditions[ei] || !this._newEditions[ei].prices[pii]) return;
    if (field === 'unit_price') value = parseFloat(value || 0);
    this._newEditions[ei].prices[pii][field] = value;
  },

  async _save(id) {
    const body = {
      code: document.getElementById('f-code').value.trim(),
      name: document.getElementById('f-name').value.trim(),
      category: document.getElementById('f-cat').value.trim(),
      description: document.getElementById('f-desc').value,
      keywords: document.getElementById('f-kw').value,
      status: document.getElementById('f-status').value,
    };
    if (!body.code || !body.name) return UI.toast('코드와 이름은 필수', 'error');

    // 신규 등록: 입력된 에디션/가격 검증
    const eds = (this._newEditions || []).filter(e => (e.name || '').trim());
    const invalid = eds.find(e => !e.name.trim());
    if (!id && invalid) return UI.toast('에디션명을 입력하세요', 'error');

    try {
      let productId = id;
      if (id) {
        await API.patch(`/api/products/${id}`, body);
      } else {
        const r = await API.post(`/api/products`, body);
        productId = r.id;
        // 에디션과 가격을 순차적으로 생성
        for (const e of eds) {
          const er = await API.post(`/api/products/${productId}/editions`, {
            name: e.name.trim(),
            features: (e.features || '').trim(),
          });
          const editionId = er.id;
          for (const pi of e.prices || []) {
            if (pi.unit_price <= 0) continue; // 단가가 0 이하인 가격은 무시
            await API.post(`/api/products/editions/${editionId}/prices`, {
              license_unit: pi.license_unit,
              period: pi.period,
              currency: pi.currency,
              unit_price: pi.unit_price,
            });
          }
        }
      }
      UI.closeModal();
      const summary = !id && eds.length
        ? `등록됨 — 에디션 ${eds.length}개, 가격 ${eds.reduce((s,e)=>s+(e.prices?.filter(p=>p.unit_price>0).length||0),0)}개`
        : '저장됨';
      UI.toast(summary, 'success');
      this._newEditions = [];
      this.load();
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  async del(id) {
    if (!await UI.confirm('정말 삭제하시겠습니까?')) return;
    try { await API.del(`/api/products/${id}`); UI.toast('삭제됨', 'success'); this.load(); }
    catch (e) { UI.toast(e.message, 'error'); }
  },

  async detail(id) {
    const p = await API.get(`/api/products/${id}`);
    UI.setTitle(`제품: ${p.name}`, `
      <a href="#/products" class="btn">← 목록</a>
      <button class="btn" onclick="Views.products.openEdit(${p.id})">수정</button>
    `);
    document.getElementById('view').innerHTML = `
      <div class="grid cols-2 mb-4">
        <div class="card card-pad">
          <div class="muted text-sm">제품 코드</div>
          <div class="text-bold text-lg mb-3"><span class="codish">${UI.esc(p.code)}</span> · ${UI.esc(p.name)}</div>
          <div class="muted text-sm">카테고리</div>
          <div class="mb-3">${UI.esc(p.category || '-')} · ${statusBadge(p.status)}</div>
          <div class="muted text-sm">설명</div>
          <div class="mb-3">${UI.esc(p.description || '-')}</div>
          <div class="muted text-sm">키워드</div>
          <div>${(p.keywords || '').split(',').filter(Boolean).map(k => `<span class="badge badge-blue" style="margin-right:4px">${UI.esc(k.trim())}</span>`).join('') || '-'}</div>
        </div>
        <div class="card">
          <div class="card-h">에디션 & 가격
            <button class="btn btn-sm" onclick="Views.products._addEdition(${p.id})">+ 에디션</button>
          </div>
          <div class="card-pad">
            ${p.editions.length === 0 ? UI.empty('에디션이 없습니다.', '🎫') : p.editions.map(e => `
              <div style="border:1px solid var(--gray-200);border-radius:8px;padding:12px;margin-bottom:10px">
                <div class="flex-between mb-2">
                  <div><span class="badge badge-purple">${UI.esc(e.name)}</span> <span class="muted text-sm">${UI.esc(e.features || '')}</span></div>
                  <div>
                    <button class="btn btn-sm" onclick="Views.products._addPrice(${e.id})">+ 가격</button>
                    <button class="btn btn-sm btn-danger" onclick="Views.products._delEdition(${e.id})">삭제</button>
                  </div>
                </div>
                ${e.prices.length === 0 ? '<div class="muted text-sm">가격 정책 없음</div>' : `
                  <table class="table" style="margin:6px 0">
                    <thead><tr><th>단위</th><th>기간</th><th class="r">단가</th><th></th></tr></thead>
                    <tbody>
                      ${e.prices.map(pi => `<tr>
                        <td>${LICENSE[pi.license_unit] || pi.license_unit}</td>
                        <td>${PERIOD[pi.period] || pi.period}</td>
                        <td class="r text-bold">${fmt.krw(pi.unit_price)}</td>
                        <td><button class="btn btn-sm btn-danger" onclick="Views.products._delPrice(${pi.id})">×</button></td>
                      </tr>`).join('')}
                    </tbody>
                  </table>
                `}
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-h">📁 등록 자료 (${p.documents.length}건)
          <a href="#/documents" class="btn btn-sm">자료실 →</a>
        </div>
        ${p.documents.length === 0 ? UI.empty('등록된 자료가 없습니다.', '📁') : `
          <table class="table">
            <thead><tr><th>유형</th><th>제목</th><th>버전</th><th>공개</th></tr></thead>
            <tbody>
              ${p.documents.map(d => `<tr>
                <td><span class="badge badge-blue">${DOC_TYPE[d.type] || d.type}</span></td>
                <td>${UI.esc(d.title)}</td>
                <td>${UI.esc(d.version)}</td>
                <td>${UI.esc(VISIBILITY[d.visibility] || d.visibility)}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        `}
      </div>
    `;
  },

  _addEdition(productId) {
    UI.modal({
      title: '에디션 추가',
      body: `
        <div class="field"><label>에디션명 *</label><input id="e-name" class="input" placeholder="Standard / Pro / Enterprise"></div>
        <div class="field"><label>특장점</label><input id="e-feat" class="input"></div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.products._submitEdition(${productId})">추가</button>`
    });
  },
  async _submitEdition(productId) {
    const name = document.getElementById('e-name').value.trim();
    if (!name) return UI.toast('에디션명 필수', 'error');
    await API.post(`/api/products/${productId}/editions`, { name, features: document.getElementById('e-feat').value });
    UI.closeModal(); UI.toast('추가됨', 'success'); this.detail(productId);
  },
  async _delEdition(eid) {
    if (!await UI.confirm('에디션을 삭제하시겠습니까?')) return;
    await API.del(`/api/products/editions/${eid}`); UI.toast('삭제됨', 'success');
    const id = parseInt(parseHash().params[0]); this.detail(id);
  },

  _addPrice(editionId) {
    UI.modal({
      title: '가격 정책 추가',
      body: `
        <div class="row-3">
          <div class="field"><label>라이선스 단위</label>
            <select id="pi-lic" class="select"><option>USER</option><option>CPU</option><option>SITE</option></select>
          </div>
          <div class="field"><label>기간</label>
            <select id="pi-per" class="select"><option>YEAR</option><option>MONTH</option><option>PERPETUAL</option></select>
          </div>
          <div class="field"><label>통화</label>
            <select id="pi-cur" class="select"><option>KRW</option><option>USD</option><option>JPY</option></select>
          </div>
        </div>
        <div class="field"><label>단가 *</label><input id="pi-price" class="input" type="number" placeholder="0"></div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.products._submitPrice(${editionId})">추가</button>`
    });
  },
  async _submitPrice(editionId) {
    const body = {
      license_unit: document.getElementById('pi-lic').value,
      period: document.getElementById('pi-per').value,
      currency: document.getElementById('pi-cur').value,
      unit_price: parseFloat(document.getElementById('pi-price').value || 0),
    };
    await API.post(`/api/products/editions/${editionId}/prices`, body);
    UI.closeModal(); UI.toast('추가됨', 'success');
    const id = parseInt(parseHash().params[0]); this.detail(id);
  },
  async _delPrice(pid) {
    await API.del(`/api/products/prices/${pid}`); UI.toast('삭제됨', 'success');
    const id = parseInt(parseHash().params[0]); this.detail(id);
  },
};
