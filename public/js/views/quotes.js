window.Views = window.Views || {};

// 블럭 타이틀 기본 배경색 (인쇄용 견적서 .group-name과 동일)
const TITLE_DEFAULT_BG = {
  quote: '#dbeafe', // 연한 파랑
  info:  '#f3f4f6', // 연한 회색
  rich:  '#f5f3ff', // 연한 보라
  total: '#fef3c7', // 연한 노랑
};
// 추천 색상 7종 (옅은 톤)
const TITLE_RECOMMENDED = ['#dbeafe', '#dcfce7', '#fef3c7', '#fce7f3', '#ede9fe', '#ccfbf1', '#f3f4f6'];

// 컬럼 카탈로그 (프론트)
const COLUMN_CATALOG = {
  category:      { label: '구 분',         width: 120, type: 'text' },
  description:   { label: '내 역',         width: null, type: 'text-or-product' },
  qty:           { label: '수량',          width: 60,  type: 'number' },
  list_price:    { label: '소비자단가',    width: 120, type: 'number' },
  unit_price:    { label: '공급단가',      width: 120, type: 'number' },
  discount_rate: { label: '할인율',        width: 70,  type: 'percent' },
  amount:        { label: '공급 합계',     width: 130, type: 'amount' },
  note:          { label: '비 고',         width: 130, type: 'text' },
};
const DEFAULT_QUOTE_COLUMNS = [
  { id:'category', label:'구 분' }, { id:'description', label:'내 역' },
  { id:'qty', label:'수량' }, { id:'list_price', label:'소비자단가' },
  { id:'discount_rate', label:'할인율' }, { id:'unit_price', label:'공급단가' },
  { id:'amount', label:'공급 합계' }, { id:'note', label:'비 고' },
];
const DEFAULT_INFO_COLUMNS = [
  { id:'category', label:'구 분' }, { id:'description', label:'내 역' }, { id:'note', label:'비 고' },
];

Views.quotes = {
  async render(params, query) {
    if (params && params[0] === 'new')           return this.editor(null, query);
    if (params && params[1] === 'edit')          return this.editor(parseInt(params[0]), query);
    if (params && params[0])                     return this.detail(parseInt(params[0]));

    UI.setTitle('견적', `<a href="#/quotes/new" class="btn btn-primary">+ 견적 작성</a>`);
    document.getElementById('view').innerHTML = `
      <div class="toolbar">
        <input id="q-q" class="input grow" placeholder="견적번호/고객사 검색">
        <select id="q-status" class="select">
          <option value="">전체 상태</option>
          <option value="draft">작성중</option>
          <option value="sent">발송</option>
          <option value="approved">승인</option>
          <option value="won">수주</option>
          <option value="lost">실주</option>
          <option value="expired">만료</option>
        </select>
        <button class="btn" onclick="Views.quotes.load()">검색</button>
      </div>
      <div id="q-list" class="card"></div>
    `;
    document.getElementById('q-q').addEventListener('keydown', e => { if (e.key === 'Enter') this.load(); });
    await this.load();
  },

  async load() {
    const q = document.getElementById('q-q').value;
    const status = document.getElementById('q-status').value;
    const list = await API.get(`/api/quotes?q=${encodeURIComponent(q)}&status=${status}`);
    document.getElementById('q-list').innerHTML = list.length === 0 ? UI.empty('견적이 없습니다.', '💰') : `
      <table class="table">
        <thead><tr><th>견적번호</th><th>그룹/버전</th><th>고객사</th><th>담당</th><th class="r">공급가 합계</th><th>상태</th><th>유효기간</th><th>작성일</th><th></th></tr></thead>
        <tbody>
          ${list.map(q => {
            const isDraft = q.status === 'draft';
            const verBadge = (q.version && q.version > 1)
              ? `<span class="badge badge-blue">v${q.version}</span>`
              : `<span class="badge">v1</span>`;
            const groupLabel = q.quote_group_id ? `<span class="muted text-sm">G#${q.quote_group_id}</span>` : '';
            return `<tr class="clickable" onclick="location.hash='#/quotes/${q.id}'">
              <td><span class="codish">${q.quote_no ? UI.esc(q.quote_no) : '<span class="muted">미발급</span>'}</span></td>
              <td>${groupLabel} ${verBadge}</td>
              <td class="text-bold">${UI.esc(q.company || '-')}</td>
              <td>${UI.esc(q.owner_name || '-')}</td>
              <td class="r text-bold">${fmt.krw(q.total)}</td>
              <td>${statusBadge(q.status)}${isDraft ? '' : ' <span class="text-sm muted">🔒</span>'}</td>
              <td class="text-sm">${fmt.date(q.valid_until) || '-'}</td>
              <td class="text-sm muted">${fmt.date(q.created_at)}</td>
              <td onclick="event.stopPropagation()">
                <button class="btn btn-sm" onclick="QuotePreview.fromQuoteId(${q.id})" title="미리보기">👁</button>
                <button class="btn btn-sm" onclick="Views.quotes._copyShareLink(${q.id})" title="공유 링크 복사">🔗</button>
                ${isDraft ? `<button class="btn btn-sm" onclick="location.hash='#/quotes/${q.id}/edit'">수정</button>
                  <button class="btn btn-sm btn-danger" onclick="Views.quotes.del(${q.id})">×</button>` :
                  (Auth.isAdmin() ? `<button class="btn btn-sm btn-danger" onclick="Views.quotes.del(${q.id})" title="관리자 권한">×</button>` :
                  '<span class="muted text-sm">확정됨</span>')}
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    `;
  },

  async del(id) {
    if (!await UI.confirm('견적을 삭제하시겠습니까?')) return;
    try {
      await API.del(`/api/quotes/${id}`);
      UI.toast('삭제됨', 'success'); this.load();
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  async detail(id) {
    const q = await API.get(`/api/quotes/${id}`);
    this._currentQuoteNet = (q.subtotal || 0) - (q.discount_total || 0);
    this._currentVatInclusive = !!q.vat_inclusive;
    const isDraft = q.status === 'draft';
    const isConfirmed = !isDraft;

    const editBtn = isDraft ? `<a href="#/quotes/${id}/edit" class="btn">✎ 수정</a>` : '';
    const delBtn  = isDraft ? `<button class="btn btn-danger" onclick="Views.quotes.del(${id}).then(()=>{if(!document.querySelector('#q-list')) location.hash='#/quotes'})">삭제</button>` : '';
    const confirmBtn = isDraft ? `<button class="btn btn-primary" onclick="Views.quotes._confirm(${id})">✓ 확정</button>` : '';
    const unconfirmBtn = isConfirmed ? `<button class="btn" onclick="Views.quotes._unconfirm(${id})">↶ 확정 취소</button>` : '';
    const versionBtn = isConfirmed ? `<button class="btn" onclick="Views.quotes._addVersion(${id})">+ 버전 추가</button>` : '';
    const dupBtn = `<button class="btn" onclick="Views.quotes._duplicate(${id})">⧉ 복사</button>`;
    const mailBtn = isConfirmed ? `<button class="btn btn-primary" onclick="Views.quotes._sendMail(${id})">✉️ 메일 발송</button>` : '';

    const lockNotice = isConfirmed ? `<div class="card card-pad mb-4" style="background:#fef3c7;border-color:#fcd34d;color:#92400e">
      🔒 <b>확정된 견적</b>입니다 (견적번호 발급됨). 수정·삭제 불가. <b>확정 취소</b>로 다시 작성 상태로 되돌리거나, <b>버전 추가</b>로 같은 그룹의 새 버전을 만들 수 있습니다.</div>` : '';

    const titleNo = q.quote_no ? `${UI.esc(q.quote_no)}` : '(미발급)';
    const versionLabel = (q.version && q.version > 1) ? `<span class="badge badge-blue" style="margin-left:6px">v${q.version}</span>` : '';

    UI.setTitle(`견적: ${titleNo}`, `
      <a href="#/quotes" class="btn">← 목록</a>
      <button class="btn" onclick="QuotePreview.fromQuoteId(${id})">👁 미리보기</button>
      ${editBtn}
      ${confirmBtn}
      ${unconfirmBtn}
      ${versionBtn}
      ${dupBtn}
      ${mailBtn}
      ${delBtn}
    `);
    document.getElementById('view').innerHTML = `
      ${lockNotice}
      <div class="grid cols-2 mb-4">
        <div class="card card-pad">
          <div class="muted text-sm">견적번호</div>
          <div class="text-bold text-lg mb-3">
            <span class="codish">${q.quote_no ? UI.esc(q.quote_no) : '<span class="muted">미발급 (확정 시 부여)</span>'}</span>
            ${statusBadge(q.status)}${versionLabel}
            ${q.quote_group_id ? `<span class="muted text-sm" style="margin-left:8px">그룹 #${q.quote_group_id}</span>` : ''}
          </div>
          <div class="row-2">
            <div><div class="muted text-sm">고객사</div><div class="text-bold">${UI.esc(q.company || '-')}</div></div>
            <div><div class="muted text-sm">담당자</div><div>${UI.esc(q.contact_name || '-')}<div class="muted text-sm">${UI.esc(q.contact_email || '')}</div></div></div>
          </div>
          <div class="row-2 mt-3">
            <div><div class="muted text-sm">유효기간</div><div>${fmt.date(q.valid_until) || '-'}</div></div>
            <div><div class="muted text-sm">담당 영업</div><div>${UI.esc(q.owner_name || '-')}</div></div>
          </div>
          ${q.confirmed_at ? `<div class="muted text-sm mt-3">확정일시</div><div>${UI.esc(q.confirmed_at)}</div>` : ''}
          ${q.memo ? `<div class="muted text-sm mt-3">비고</div><div style="white-space:pre-wrap">${UI.esc(q.memo)}</div>` : ''}
        </div>
        <div class="card card-pad totals-panel">
          <div class="totals-row grand"><span>총 합계</span><span>${fmt.krw(q.total)}</span></div>
          ${isConfirmed ? `<div class="mt-4 flex" style="gap:6px;flex-wrap:wrap">
            <button class="btn btn-sm" onclick="Views.quotes._setStatus(${id},'sent')">발송 처리</button>
            <button class="btn btn-sm" onclick="Views.quotes._setStatus(${id},'approved')">승인</button>
            <button class="btn btn-sm" onclick="Views.quotes._setStatus(${id},'won')">수주</button>
            <button class="btn btn-sm" onclick="Views.quotes._setStatus(${id},'lost')">실주</button>
          </div>` : '<div class="muted text-sm mt-3">확정 후 발송/승인/수주/실주 처리가 가능합니다.</div>'}
        </div>
      </div>

      ${(q.groups || []).map((g, gi) => this._renderDetailGroup(g, gi)).join('') || UI.empty('항목이 없습니다.', '📋')}
    `;
  },

  // 견적 확정
  async _confirm(id) {
    if (!await UI.confirm('이 견적을 확정하시겠습니까? 확정 시 견적번호가 발급되고 수정이 잠깁니다.')) return;
    try {
      const r = await API.post(`/api/quotes/${id}/confirm`);
      UI.toast(`확정됨 — 견적번호 ${r.quote_no}`, 'success');
      this.detail(id);
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  // 확정 취소
  async _unconfirm(id) {
    if (!await UI.confirm('확정을 취소하시겠습니까? 견적번호가 지워지고 다시 작성 상태가 됩니다.')) return;
    try {
      await API.post(`/api/quotes/${id}/unconfirm`);
      UI.toast('확정 취소됨', 'success');
      this.detail(id);
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  // 같은 그룹의 새 버전 생성
  async _addVersion(id) {
    if (!await UI.confirm('새 버전을 추가하시겠습니까? 같은 그룹의 새 버전이 작성중 상태로 만들어집니다.')) return;
    try {
      const r = await API.post(`/api/quotes/${id}/version`);
      UI.toast(`v${r.version} 생성됨`, 'success');
      location.hash = `#/quotes/${r.id}/edit`;
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  // 새 그룹의 복사본
  async _duplicate(id) {
    if (!await UI.confirm('이 견적을 복사하시겠습니까? 새 그룹의 견적이 작성중 상태로 만들어집니다.')) return;
    try {
      const r = await API.post(`/api/quotes/${id}/duplicate`);
      UI.toast('복사됨', 'success');
      location.hash = `#/quotes/${r.id}/edit`;
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  // 공유 미리보기 링크 복사 (외부 공개 — 인증 불필요)
  async _copyShareLink(id) {
    try {
      const r = await API.post(`/api/quotes/${id}/share-token`);
      const url = `${location.origin}${r.url}`;
      try {
        await navigator.clipboard.writeText(url);
        UI.toast(`링크 복사됨: ${url}`, 'success');
      } catch {
        // 클립보드 API 실패 시 대안 — 프롬프트로 보여줌
        prompt('아래 링크를 복사하세요 (Ctrl+C):', url);
      }
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  _renderDetailGroup(g, gi) {
    const blockType = g.block_type || 'quote';
    // 자유글(rich) 블럭 — 에디터와 동일하게 연한 보라 헤더
    if (blockType === 'rich') {
      const headerStyle = this._titleHeaderStyle(g, TITLE_DEFAULT_BG.rich, '#1f2937');
      return `<div class="card mb-4">
        <div class="card-h" style="${headerStyle}">
          <div class="flex" style="gap:8px;align-items:center;flex:1">
            <span class="badge badge-purple">${gi+1}</span>
            <b style="flex:1">${UI.esc(g.name)}</b>
            <span class="badge badge-purple">📝 자유글</span>
          </div>
        </div>
        <div class="rich-content" style="background:#fff;padding:4px 14px;min-height:0">
          ${g.content_html || '<div class="muted text-sm" style="text-align:center;padding:8px 0">(내용 없음)</div>'}
        </div>
      </div>`;
    }
    // 총 합계 블럭 — 에디터와 동일하게 연한 노랑 헤더
    if (blockType === 'total') {
      const grandSum = this._currentQuoteNet || 0;
      const vatLabel = this._currentVatInclusive ? '(부가세포함)' : '(부가세별도)';
      const headerStyle = this._titleHeaderStyle(g, TITLE_DEFAULT_BG.total, '#1f2937');
      return `<div class="card mb-4">
        <div class="card-h" style="${headerStyle}">
          <div class="flex" style="gap:8px;align-items:center;flex:1">
            <span class="badge badge-amber">${gi+1}</span>
            <b style="flex:1">${UI.esc(g.name)}</b>
            <span class="badge badge-amber">📊 총 합계</span>
          </div>
        </div>
        <div style="padding:8px 12px;border:1px solid var(--gray-200);border-top:none">
          <div class="flex-between" style="font-size:13px">
            <span style="font-weight:700">${UI.esc(g.name) || '총 합계'} <span class="muted text-sm" style="font-size:11px">${vatLabel}</span></span>
            <span style="font-weight:800;font-size:15px">${fmt.krw(grandSum)}</span>
          </div>
        </div>
      </div>`;
    }
    const cols = (Array.isArray(g.columns) && g.columns.length) ? g.columns : DEFAULT_QUOTE_COLUMNS;
    const isInfo = blockType === 'info';
    const sum = g.items.reduce((s, it) => s + (it.amount || 0), 0);
    const headerStyle = this._titleHeaderStyle(g, isInfo ? TITLE_DEFAULT_BG.info : TITLE_DEFAULT_BG.quote, '#1f2937');
    // 컬럼 너비를 에디터와 동일한 비율로 분배 (테이블은 카드 폭 100% 채움)
    const total = this._tableWidth(cols);
    return `<div class="card mb-4">
      <div class="card-h" style="${headerStyle}">
        <div class="flex" style="gap:8px;align-items:center;flex:1">
          <span class="badge ${isInfo ? 'badge-amber' : 'badge-blue'}">${gi+1}</span>
          <b style="flex:1">${UI.esc(g.name)}</b>
          ${isInfo ? '<span class="badge badge-amber">정보블럭</span>' : ''}
        </div>
        <span class="text-sm">${g.items.length}항목${isInfo ? '' : ' · 공급가 합계 ' + fmt.krw(sum)}</span>
      </div>
      <table class="quote-grid" style="width:100%;table-layout:fixed">
        <colgroup>${cols.map(c => {
          const w = this._effectiveColumnWidth(c);
          const pct = (w / total * 100).toFixed(4);
          return `<col style="width:${pct}%">`;
        }).join('')}</colgroup>
        <thead><tr>${cols.map(c => {
          return `<th>${UI.esc(c.label || (COLUMN_CATALOG[c.id]?.label) || c.id)}</th>`;
        }).join('')}</tr></thead>
        <tbody>${g.items.map(it => `<tr>${cols.map(c => `<td class="${this._cellAlign(c)}">${this._cellDisplay(it, c)}</td>`).join('')}</tr>`).join('')}</tbody>
        ${!isInfo ? this._renderDetailFooter(cols, sum, g) : ''}
      </table>
    </div>`;
  },

  _renderDetailFooter(cols, sum, g) {
    const amountIdx = cols.findIndex(c => c.id === 'amount');
    if (amountIdx === -1) return '';
    const merge = (g && g.total_merge && Array.isArray(g.total_merge.groups)) ? g.total_merge.groups : [];
    const mergeMap = {};
    merge.forEach(([s, e]) => {
      if (s == null || e == null || s >= e) return;
      mergeMap[s] = e - s + 1;
      for (let k = s+1; k <= e; k++) mergeMap[k] = -1;
    });
    const cells = [];
    for (let i = 0; i < cols.length; i++) {
      if (mergeMap[i] === -1) continue;
      const span = mergeMap[i] && mergeMap[i] > 0 ? mergeMap[i] : 1;
      const colspanAttr = span > 1 ? `colspan="${span}"` : '';
      const inRange = i <= amountIdx && (i + span - 1) >= amountIdx;
      if (inRange) {
        const labelPrefix = (i < amountIdx) ? '<b>공급가 합계</b> ' : '';
        cells.push(`<td class="r text-bold" ${colspanAttr}>${labelPrefix}${fmt.krw(sum)}</td>`);
      } else if (i + span - 1 === amountIdx - 1 && i <= amountIdx - 1) {
        cells.push(`<td class="r text-bold" ${colspanAttr}>공급가 합계</td>`);
      } else if (i === amountIdx - 1 && span === 1) {
        cells.push(`<td class="r text-bold">공급가 합계</td>`);
      } else {
        cells.push(`<td ${colspanAttr}></td>`);
      }
    }
    return `<tfoot><tr style="background:#fff8e1">${cells.join('')}</tr></tfoot>`;
  },

  _cellAlign(c) {
    // 인쇄 견적서와 동일: 가격/금액은 우측, 수량/할인율은 가운데, 텍스트는 좌측
    if (c.id === 'list_price' || c.id === 'unit_price' || c.id === 'amount') return 'r';
    if (c.id === 'qty' || c.id === 'discount_rate') return 'c';
    return '';
  },

  _cellDisplay(it, c) {
    switch (c.id) {
      case 'category':      return UI.esc(it.category || '');
      case 'description': {
        const prod = it.product_name ? `<b>${UI.esc(it.product_name)}</b>${it.edition_name ? ' '+UI.esc(it.edition_name) : ''}` : '';
        const desc = it.description ? `<div class="text-sm muted">${UI.esc(it.description)}</div>` : '';
        return prod + desc || '-';
      }
      case 'qty':           return it.qty ?? '';
      case 'list_price':    return it.list_price ? fmt.krw(it.list_price) : '';
      case 'unit_price':    return it.unit_price ? fmt.krw(it.unit_price) : '';
      case 'discount_rate': return (it.discount_rate || 0) + '%';
      case 'amount':        return `<b>${fmt.krw(it.amount || 0)}</b>`;
      case 'note':          return UI.esc(it.note || '');
      default: {
        // 커스텀 컬럼 (it.custom_fields에서 조회)
        const cf = it.custom_fields || {};
        return UI.esc(cf[c.id] != null ? String(cf[c.id]) : '');
      }
    }
  },

  async _setStatus(id, status) {
    try {
      await API.patch(`/api/quotes/${id}`, { status });
      UI.toast('상태 변경됨', 'success'); this.detail(id);
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  async editor(quoteId, query) {
    const isEdit = !!quoteId;
    UI.setTitle(isEdit ? '견적 수정' : '견적 작성', `
      <a href="#/quotes${isEdit ? '/' + quoteId : ''}" class="btn">← ${isEdit ? '상세' : '목록'}</a>
      <button class="btn btn-primary" onclick="Views.quotes._save()">💾 저장</button>
      ${!isEdit ? `<button class="btn" onclick="Views.quotes._saveAsTemplate()">📋 템플릿으로 저장</button>` : ''}
    `);
    const [customers, products, templates] = await Promise.all([
      API.get('/api/customers'),
      API.get('/api/products'),
      API.get('/api/quote-templates'),
    ]);
    const configs = []; const blockTemplates = [];

    let preCustomer = '', preContact = '', validUntil = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    let memo = '', currency = 'KRW', vatInclusive = false;
    let groups = [{ name: '기본 견적블럭', block_type: 'quote', columns: DEFAULT_QUOTE_COLUMNS.map(c => ({ ...c })), items: [] }];

    if (isEdit) {
      const q = await API.get(`/api/quotes/${quoteId}`);
      if (q.locked) { UI.toast('발송된 견적은 수정 불가', 'error'); location.hash = `#/quotes/${quoteId}`; return; }
      preCustomer = q.customer_id; preContact = q.contact_id;
      validUntil = q.valid_until || validUntil;
      memo = q.memo || ''; currency = q.currency || 'KRW';
      vatInclusive = !!q.vat_inclusive;
      if (q.groups && q.groups.length) {
        groups = q.groups.map(g => ({
          name: g.name,
          block_type: g.block_type || 'quote',
          columns: (g.block_type === 'rich' || g.block_type === 'total') ? null : ((Array.isArray(g.columns) && g.columns.length) ? g.columns.map(c => ({ ...c })) : DEFAULT_QUOTE_COLUMNS.map(c => ({ ...c }))),
          template_id: g.template_id || null,
          assignee: g.assignee || null,
          content_html: g.content_html || null,
          total_merge: g.total_merge || null,
          title_color: g.title_color || null,
          items: (g.items || []).map(it => {
            let cf = {};
            if (it.custom_fields) cf = it.custom_fields;
            else if (it.custom_fields_json) { try { cf = JSON.parse(it.custom_fields_json); } catch {} }
            return {
              product_id: it.product_id || '', edition_id: it.edition_id || '', price_item_id: it.price_item_id || '',
              category: it.category || '', description: it.description || '',
              qty: it.qty, period_value: it.period_value || 1,
              list_price: it.list_price || 0, unit_price: it.unit_price || 0,
              discount_rate: it.discount_rate || 0, note: it.note || '',
              custom_fields: cf,
              _mode: it.product_id ? 'product' : 'text',
            };
          })
        }));
      }
    } else if (query) {
      preCustomer = query.get('customer') || '';
    }

    this._state = { customer_id: preCustomer, contact_id: preContact,
      valid_until: validUntil, memo, currency, groups, products, configs, templates, blockTemplates,
      productEditions: {}, isEdit, quoteId };

    document.getElementById('view').innerHTML = `
      <div class="editor-split">
        <div class="editor-main">
          <div class="card card-pad mb-4">
            <div class="row-4">
              <div class="field"><label>고객사 *</label>
                <select id="qe-customer" class="select">
                  <option value="">선택</option>
                  ${customers.map(c => `<option value="${c.id}" ${preCustomer == c.id ? 'selected' : ''}>${UI.esc(c.company)}</option>`).join('')}
                </select>
              </div>
              <div class="field"><label>담당자</label>
                <select id="qe-contact" class="select"><option value="">선택</option></select>
              </div>
              <div class="field"><label>유효기간</label><input id="qe-valid" class="input" type="date" value="${validUntil}"></div>
              <div class="field"><label>통화 / 부가세</label>
                <div class="flex" style="gap:8px;align-items:center">
                  <select id="qe-cur" class="select" style="flex:1">
                    <option value="KRW" ${currency === 'KRW' ? 'selected' : ''}>KRW</option>
                    <option value="USD" ${currency === 'USD' ? 'selected' : ''}>USD</option>
                  </select>
                  <label style="display:flex;align-items:center;gap:4px;font-size:12px;white-space:nowrap;cursor:pointer">
                    <input id="qe-vat" type="checkbox" class="checkbox" ${vatInclusive ? 'checked' : ''}> 부가세포함
                  </label>
                </div>
              </div>
            </div>
            <div class="field" style="margin-bottom:0"><label>비고</label>
              <textarea id="qe-memo" class="textarea qe-memo-auto" rows="1" style="resize:none;overflow:hidden;min-height:36px">${UI.esc(memo)}</textarea>
            </div>
          </div>

          <div class="card card-pad mb-4">
            <div class="flex-between" style="flex-wrap:wrap;gap:6px">
              <h3 style="margin:0">📦 블럭</h3>
              <div class="flex" style="gap:6px;flex-wrap:wrap">
                <select id="qe-tpl" class="select btn-sm" style="width:auto">
                  <option value="">📋 견적 템플릿 불러오기...</option>
                  ${templates.map(t => `<option value="${t.id}">${UI.esc(t.name)} (${t.item_count}항목)</option>`).join('')}
                </select>
                <button class="btn btn-sm btn-primary" onclick="Views.quotes._openAddBlockModal()">+ 블럭 추가</button>
              </div>
            </div>
            <div class="muted text-sm mt-2"><b>견적블럭</b>(항목 표) · <b>자유글 블럭</b>(HTML 콘텐츠) · <b>총 합계 블럭</b>(자동 계산) 중 선택해 추가할 수 있습니다.</div>
          </div>

          <div id="qe-groups"></div>
        </div>
        <div class="editor-resizer" id="qe-resizer" title="드래그하여 패널 크기 조절"></div>
        <div class="editor-side">
          <div class="card card-pad totals-panel" style="position:sticky;top:80px">
            <div class="totals-row grand"><span>총 합계</span><span id="qe-total">₩0</span></div>
            <div class="flex-between mb-2 mt-3">
              <h3 style="margin:0">미리보기</h3>
              <div class="flex" style="gap:6px">
                <button class="btn btn-sm" onclick="Views.quotes._saveAsPDF()" title="새창에서 인쇄 다이얼로그를 열어 PDF로 저장">🖨 PDF로 저장</button>
                <button class="btn btn-sm" onclick="Views.quotes._previewWindow()" title="새창에서 풀사이즈로 보기">↗ 새창으로 보기</button>
              </div>
            </div>
            <div class="qe-preview-wrap" style="border:1px solid var(--gray-300);border-radius:6px;background:#e5e7eb;overflow:hidden">
              <iframe id="qe-preview-frame" style="width:100%;border:none;display:block"></iframe>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('qe-customer').addEventListener('change', () => this._loadContacts(preContact));
    document.getElementById('qe-tpl').addEventListener('change', e => this._loadTemplate(parseInt(e.target.value)));

    if (preCustomer) await this._loadContacts(preContact);
    this._renderGroups();
    // 견적 메타 필드 변경 시 라이브 미리보기 갱신
    ['qe-customer', 'qe-contact', 'qe-valid', 'qe-cur', 'qe-memo', 'qe-vat'].forEach(id => {
      const el = document.getElementById(id);
      if (el) ['change', 'input'].forEach(ev => el.addEventListener(ev, () => { this._updateTotals(); }));
    });
    // 비고 textarea 자동 높이
    const memoEl = document.getElementById('qe-memo');
    if (memoEl) {
      const fit = () => { memoEl.style.height = 'auto'; memoEl.style.height = memoEl.scrollHeight + 'px'; };
      memoEl.addEventListener('input', fit);
      setTimeout(fit, 50);
    }
    // 패널 리사이저 + 윈도우 리사이즈 시 iframe fit
    this._bindResizer();
    window.addEventListener('resize', () => this._fitPreview());
    // 초기 1회 미리보기 렌더
    this._schedulePreview();
  },

  // 좌/우 패널 드래그 리사이저
  _bindResizer() {
    const resizer = document.getElementById('qe-resizer');
    const side = document.querySelector('.editor-side');
    if (!resizer || !side) return;
    resizer.addEventListener('mousedown', e => {
      e.preventDefault();
      resizer.classList.add('active');
      const startX = e.clientX;
      const startW = side.offsetWidth;
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
      const onMove = ev => {
        const dx = startX - ev.clientX; // 왼쪽으로 끌수록 사이드 커짐
        const newW = Math.max(280, Math.min(window.innerWidth * 0.8, startW + dx));
        side.style.width = newW + 'px';
        this._fitPreview();
      };
      const onUp = () => {
        resizer.classList.remove('active');
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  },

  // 블럭 드래그 이동 (HTML5 native drag-drop)
  _bindDragDrop(container) {
    const cards = container.querySelectorAll('[data-gi]');
    cards.forEach(card => {
      // 카드 헤더만 드래그 핸들로 사용 (input 등은 드래그 안 됨)
      const header = card.querySelector('.card-h');
      if (!header) return;
      header.style.cursor = 'grab';
      // 헤더 자체는 draggable, 카드 전체는 drop 영역
      card.setAttribute('draggable', 'true');
      // 단, 헤더 안의 input/select/button에서는 드래그 시작 X
      card.addEventListener('dragstart', e => {
        const t = e.target;
        if (t.matches && (t.matches('input, select, button, textarea, [contenteditable="true"]'))) {
          e.preventDefault(); return;
        }
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', card.dataset.gi);
        this._dragSourceGi = parseInt(card.dataset.gi);
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        container.querySelectorAll('.drag-over-top, .drag-over-bottom').forEach(el => el.classList.remove('drag-over-top', 'drag-over-bottom'));
      });
      card.addEventListener('dragover', e => {
        if (this._dragSourceGi == null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = card.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        // 가이드 선
        container.querySelectorAll('.drag-over-top, .drag-over-bottom').forEach(el => el.classList.remove('drag-over-top', 'drag-over-bottom'));
        if (e.clientY < mid) card.classList.add('drag-over-top');
        else card.classList.add('drag-over-bottom');
      });
      card.addEventListener('drop', e => {
        e.preventDefault();
        const fromGi = this._dragSourceGi;
        const toGi = parseInt(card.dataset.gi);
        this._dragSourceGi = null;
        if (fromGi == null || fromGi === toGi) return;
        const rect = card.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height / 2;
        const groups = this._state.groups;
        const moving = groups.splice(fromGi, 1)[0];
        let insertAt = toGi;
        if (fromGi < toGi) insertAt -= 1;
        if (!before) insertAt += 1;
        insertAt = Math.max(0, Math.min(groups.length, insertAt));
        groups.splice(insertAt, 0, moving);
        this._renderGroups();
        UI.toast('블럭 순서 변경됨', 'success');
      });
    });
  },

  // iframe 콘텐츠를 패널 가로 폭에 맞춰 fit (가로 스크롤 제거)
  _fitPreview() {
    const iframe = document.getElementById('qe-preview-frame');
    if (!iframe) return;
    const doc = iframe.contentDocument;
    if (!doc || !doc.body) return;
    const page = doc.querySelector('.page') || doc.documentElement;
    const naturalW = page.scrollWidth || 793;
    const naturalH = page.scrollHeight || 1100;
    const wrapW = iframe.parentElement?.clientWidth || iframe.clientWidth;
    const scale = Math.max(0.2, Math.min(1, wrapW / naturalW));
    doc.body.style.transformOrigin = 'top left';
    doc.body.style.transform = `scale(${scale})`;
    doc.body.style.width = naturalW + 'px';
    doc.documentElement.style.overflow = 'hidden';
    doc.body.style.overflow = 'hidden';
    iframe.style.height = (naturalH * scale + 8) + 'px';
  },

  async _loadContacts(preselectId) {
    const cid = document.getElementById('qe-customer').value;
    const sel = document.getElementById('qe-contact');
    sel.innerHTML = '<option value="">선택</option>';
    if (!cid) return;
    const c = await API.get(`/api/customers/${cid}`);
    c.contacts.forEach(ct => {
      const opt = document.createElement('option');
      opt.value = ct.id;
      opt.textContent = `${ct.name} (${ct.email})`;
      if (preselectId && preselectId == ct.id) opt.selected = true;
      else if (!preselectId && ct.is_primary) opt.selected = true;
      sel.appendChild(opt);
    });
  },

  async _loadTemplate(tplId) {
    if (!tplId) return;
    const totalItems = this._state.groups.reduce((s, g) => s + g.items.length, 0);
    if (totalItems > 0 && !await UI.confirm('현재 블럭/항목을 모두 비우고 견적 템플릿으로 교체할까요?')) {
      document.getElementById('qe-tpl').value = ''; return;
    }
    const tpl = await API.get(`/api/quote-templates/${tplId}`);
    this._state.groups = [{
      name: tpl.name,
      block_type: 'quote',
      columns: DEFAULT_QUOTE_COLUMNS,
      items: tpl.items.map(it => ({
        product_id: it.product_id || '', edition_id: it.edition_id || '', price_item_id: it.price_item_id || '',
        category: it.category || '', description: it.description || it.product_name || '',
        qty: it.qty, period_value: it.period_value || 1,
        list_price: it.list_price || 0, unit_price: it.unit_price || 0,
        discount_rate: it.discount_rate || 0, note: it.note || '',
        _mode: it.product_id ? 'product' : 'text',
      }))
    }];
    document.getElementById('qe-tpl').value = '';
    this._renderGroups();
    UI.toast(`견적 템플릿 "${tpl.name}" 적용됨 (${tpl.items.length}항목)`, 'success');
  },

  _openAddBlockModal() {
    this._openBlockModal({ editGi: null });
  },

  _editBlockConfig(gi) {
    this._openBlockModal({ editGi: gi });
  },

  _openBlockModal({ editGi }) {
    const isEdit = (editGi != null);
    const existing = isEdit ? this._state.groups[editGi] : null;
    const initType = existing ? (existing.block_type || 'quote') : 'quote';
    const initName = existing ? (existing.name || '') : '';
    const initCols = (existing && Array.isArray(existing.columns) && existing.columns.length) ? existing.columns : DEFAULT_QUOTE_COLUMNS;
    this._abEditGi = editGi;

    UI.modal({
      title: isEdit ? `블럭 설정 수정 — ${UI.esc(initName)}` : '블럭 추가',
      wide: true,
      body: `
        <div class="row-2">
          <div class="field"><label>블럭 이름 *</label><input id="ab-name" class="input" value="${UI.esc(initName)}" placeholder="예: 개발 내역, 서버 업그레이드"></div>
          <div class="field"><label>블럭 타입${isEdit ? ' (수정 시 변경 불가)' : ''}</label>
            <select id="ab-type" class="select" ${isEdit ? 'disabled' : ''}>
              <option value="quote" ${initType==='quote'?'selected':''}>📦 견적블럭 (공급가 합계 반영)</option>
              <option value="rich" ${initType==='rich'?'selected':''}>📝 자유글 블럭 (HTML 에디터)</option>
              <option value="total" ${initType==='total'?'selected':''}>📊 총 합계 블럭 (자동 계산)</option>
              ${initType==='info' ? '<option value="info" selected>📘 정보블럭 (레거시)</option>' : ''}
            </select>
          </div>
        </div>
        <div id="ab-cols-section">
          <hr style="border:none;border-top:1px solid var(--gray-200);margin:16px 0">
          <div class="flex-between">
            <label style="font-size:12px;font-weight:600;color:var(--gray-600)">표시할 컬럼 + 라벨 (드래그로 순서 변경, 체크/이름 변경 가능)</label>
            <button class="btn btn-sm" onclick="Views.quotes._addCustomColumn()">+ 커스텀 컬럼</button>
          </div>
          <div id="ab-cols" style="border:1px solid var(--gray-200);border-radius:8px;padding:8px;max-height:280px;overflow:auto;margin-top:6px"></div>
          <div class="muted text-sm mt-2">⋮⋮ 좌측 핸들을 잡고 끌어 컬럼 순서를 변경할 수 있습니다.${isEdit ? ' 수정 시 기존 항목의 데이터는 보존됩니다.' : ''}</div>
        </div>
        <div id="ab-rich-info" class="card card-pad" style="background:#f5f3ff;border-color:#c4b5fd;display:none">
          <div class="text-bold mb-2" style="color:#5b21b6">📝 자유입력 블럭</div>
          <div class="text-sm muted">HTML 에디터로 자유로운 글, 인사말, 설명, 표 등을 작성할 수 있습니다. ${isEdit ? '본문 내용은 <b>편집</b> 버튼에서 수정합니다.' : ''}</div>
        </div>
        <div id="ab-total-info" class="card card-pad" style="background:#fffbeb;border-color:#fcd34d;display:none">
          <div class="text-bold mb-2" style="color:#92400e">📊 총 합계 블럭</div>
          <div class="text-sm muted">이 블럭은 견적의 모든 <b>견적블럭</b> 합계를 자동 계산해 표시합니다.</div>
        </div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.quotes._submitNewBlock()">${isEdit ? '저장' : '추가'}</button>`
    });

    // 컬럼 리스트 초기화 — 수정 모드면 기존 컬럼, 신규는 기본값
    this._abColumns = this._buildEditableCatalog(initCols);
    this._renderAbColumns();

    const refreshTypeUI = () => {
      const t = document.getElementById('ab-type').value;
      const isRich = t === 'rich';
      const isTotal = t === 'total';
      document.getElementById('ab-cols-section').style.display = (isRich || isTotal) ? 'none' : '';
      document.getElementById('ab-rich-info').style.display = isRich ? '' : 'none';
      document.getElementById('ab-total-info').style.display = isTotal ? '' : 'none';

      if (isTotal && !isEdit) {
        const nameInp = document.getElementById('ab-name');
        if (!nameInp.value.trim() || nameInp.dataset.autoFilled === '1') {
          nameInp.value = '총 합계';
          nameInp.dataset.autoFilled = '1';
        }
      } else if (!isRich && !isEdit) {
        this._abColumns = this._buildEditableCatalog(DEFAULT_QUOTE_COLUMNS);
        this._renderAbColumns();
      }
    };
    document.getElementById('ab-type').addEventListener('change', refreshTypeUI);
    document.getElementById('ab-name').addEventListener('input', e => {
      delete e.target.dataset.autoFilled;
    });
    this._abRichHtml = '';
    refreshTypeUI();
  },

  // 카탈로그 + 활성 목록(외부에서 들어온 컬럼)을 합쳐 편집 가능 리스트 생성
  _buildEditableCatalog(activeCols) {
    const out = [];
    // 카탈로그 기본 컬럼 (활성/비활성 표시)
    Object.keys(COLUMN_CATALOG).forEach(id => {
      const found = activeCols.find(c => c.id === id);
      out.push({ id, label: found?.label || COLUMN_CATALOG[id].label, enabled: !!found, custom: false });
    });
    // 활성 목록에만 있는 커스텀 컬럼 추가
    activeCols.forEach(c => {
      if (!COLUMN_CATALOG[c.id]) {
        out.push({ id: c.id, label: c.label || c.id, enabled: true, custom: true, type: c.type || 'text' });
      }
    });
    // 활성 목록 순서 우선
    out.sort((a, b) => {
      const ia = activeCols.findIndex(c => c.id === a.id);
      const ib = activeCols.findIndex(c => c.id === b.id);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
    return out;
  },

  async _addCustomColumn() {
    const r = await UIDialog.askCustomColumn();
    if (!r) return;
    const baseId = 'cf_' + r.label.replace(/[^a-zA-Z0-9가-힣]/g, '').toLowerCase().slice(0, 16) + '_' + Math.random().toString(36).slice(2, 6);
    this._abColumns.push({ id: baseId, label: r.label, type: r.type, enabled: true, custom: true });
    this._renderAbColumns();
    UI.toast(`커스텀 컬럼 "${r.label}" 추가됨`, 'success');
  },

  _renderAbColumns() {
    const c = document.getElementById('ab-cols');
    c.innerHTML = this._abColumns.map((col, i) => {
      const def = COLUMN_CATALOG[col.id];
      const typeLabel = col.custom ? `<span class="badge badge-purple" style="font-size:10px">커스텀(${col.type||'text'})</span>` : `<span class="text-sm muted">${UI.esc(def?.label || col.id)}</span>`;
      const delBtn = col.custom ? `<button class="btn btn-sm btn-danger" data-i="${i}" data-act="del" style="padding:2px 6px">×</button>` : '';
      return `<div class="ab-col-row" draggable="true" data-row-idx="${i}"
        style="display:grid;grid-template-columns:18px 24px 130px 1fr 40px;gap:8px;align-items:center;padding:5px 4px;border-bottom:1px solid var(--gray-100);cursor:grab;background:#fff">
        <div class="ab-drag-handle" style="color:#94a3b8;text-align:center;user-select:none;cursor:grab;font-weight:700">⋮⋮</div>
        <input type="checkbox" data-i="${i}" ${col.enabled ? 'checked' : ''} class="checkbox col-en">
        <div>${typeLabel}</div>
        <input data-i="${i}" class="input col-label" value="${UI.esc(col.label)}" placeholder="${UI.esc(def?.label || col.id)}" style="padding:4px 8px;font-size:12px">
        <div style="display:flex;gap:2px;justify-content:flex-end">${delBtn}</div>
      </div>`;
    }).join('');

    c.querySelectorAll('.col-en').forEach(el => el.addEventListener('change', e => {
      this._abColumns[parseInt(e.target.dataset.i)].enabled = e.target.checked;
    }));
    c.querySelectorAll('.col-label').forEach(el => el.addEventListener('input', e => {
      this._abColumns[parseInt(e.target.dataset.i)].label = e.target.value;
    }));
    c.querySelectorAll('button[data-act]').forEach(el => el.addEventListener('click', e => {
      const i = parseInt(e.currentTarget.dataset.i);
      const act = e.currentTarget.dataset.act;
      if (act === 'del') this._abColumns.splice(i, 1);
      this._renderAbColumns();
    }));

    // 드래그로 순서 변경
    let dragFrom = null;
    c.querySelectorAll('.ab-col-row').forEach(row => {
      // input이나 checkbox 안에서는 드래그 시작 차단
      row.addEventListener('dragstart', e => {
        const t = e.target;
        if (t.matches && t.matches('input, select, button')) { e.preventDefault(); return; }
        dragFrom = parseInt(row.dataset.rowIdx);
        row.style.opacity = '0.4';
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', String(dragFrom)); } catch {}
      });
      row.addEventListener('dragend', () => {
        row.style.opacity = '';
        c.querySelectorAll('.ab-col-row').forEach(r => {
          r.style.borderTop = '';
          r.style.borderBottom = '1px solid var(--gray-100)';
        });
      });
      row.addEventListener('dragover', e => {
        if (dragFrom == null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = row.getBoundingClientRect();
        const above = e.clientY < rect.top + rect.height / 2;
        // 가이드 라인 표시 (위 또는 아래)
        c.querySelectorAll('.ab-col-row').forEach(r => {
          r.style.borderTop = '1px solid var(--gray-100)';
          r.style.borderBottom = '1px solid var(--gray-100)';
        });
        if (above) row.style.borderTop = '2px solid #2563eb';
        else row.style.borderBottom = '2px solid #2563eb';
      });
      row.addEventListener('drop', e => {
        e.preventDefault();
        const fromIdx = dragFrom;
        const toIdx = parseInt(row.dataset.rowIdx);
        dragFrom = null;
        if (fromIdx == null || fromIdx === toIdx) return;
        const rect = row.getBoundingClientRect();
        const above = e.clientY < rect.top + rect.height / 2;
        // 위에 드롭 → toIdx 자리에 삽입; 아래 드롭 → toIdx+1 자리에 삽입
        const moving = this._abColumns.splice(fromIdx, 1)[0];
        let insertAt = toIdx;
        if (fromIdx < toIdx) insertAt -= 1;
        if (!above) insertAt += 1;
        insertAt = Math.max(0, Math.min(this._abColumns.length, insertAt));
        this._abColumns.splice(insertAt, 0, moving);
        this._renderAbColumns();
      });
    });
  },

  _submitNewBlock() {
    const name = document.getElementById('ab-name').value.trim();
    if (!name) return UI.toast('블럭 이름 필수', 'error');
    const block_type = document.getElementById('ab-type').value;
    const editGi = this._abEditGi;
    const isEdit = (editGi != null);

    // 자유글
    if (block_type === 'rich') {
      if (isEdit) {
        const g = this._state.groups[editGi];
        g.name = name;
        // block_type은 수정 모드에서 변경 불가 (UI에서 disabled)
        UI.closeModal();
        this._abEditGi = null;
        this._renderGroups();
        UI.toast(`자유글 블럭 "${name}" 저장됨`, 'success');
      } else {
        const initialHtml = this._abRichHtml || '';
        this._state.groups.push({ name, block_type, assignee: null, template_id: null, content_html: initialHtml, items: [] });
        UI.closeModal();
        this._renderGroups();
        UI.toast(`자유입력 블럭 "${name}" 추가됨 — 편집 버튼으로 작성하세요`, 'success');
      }
      return;
    }

    // 총합계
    if (block_type === 'total') {
      if (isEdit) {
        const g = this._state.groups[editGi];
        g.name = name;
        UI.closeModal();
        this._abEditGi = null;
        this._renderGroups();
        UI.toast(`총 합계 블럭 "${name}" 저장됨`, 'success');
      } else {
        this._state.groups.push({ name, block_type, assignee: null, template_id: null, columns: null, content_html: null, items: [] });
        UI.closeModal();
        this._renderGroups();
        UI.toast(`총 합계 블럭 "${name}" 추가됨`, 'success');
      }
      return;
    }

    // 견적블럭/정보블럭 — 컬럼 구성 적용
    const columns = this._abColumns.filter(c => c.enabled).map(c => {
      const out = { id: c.id, label: c.label || (COLUMN_CATALOG[c.id]?.label) || c.id };
      if (c.custom) { out.custom = true; out.type = c.type || 'text'; }
      return out;
    });
    if (!columns.length) return UI.toast('컬럼을 1개 이상 선택', 'error');

    if (isEdit) {
      const g = this._state.groups[editGi];
      // 기존 width 보존 — 같은 id의 컬럼이 새 컬럼 리스트에도 있으면 width 이전
      const oldWidthMap = {};
      (g.columns || []).forEach(c => { if (c.width) oldWidthMap[c.id] = c.width; });
      columns.forEach(c => { if (oldWidthMap[c.id]) c.width = oldWidthMap[c.id]; });
      g.name = name;
      g.columns = columns;
      // 합계 행 병합은 컬럼 변경 시 무효화될 수 있으므로 초기화
      g.total_merge = null;
      UI.closeModal();
      this._abEditGi = null;
      this._renderGroups();
      this._schedulePreview();
      UI.toast(`블럭 "${name}" 설정 저장됨`, 'success');
    } else {
      this._state.groups.push({ name, block_type, columns, assignee: null, template_id: null, items: [] });
      UI.closeModal();
      this._renderGroups();
      UI.toast(`블럭 "${name}" 추가됨`, 'success');
    }
  },

  async _removeGroup(gi) {
    const g = this._state.groups[gi];
    if (g.items.length > 0 && !await UI.confirm(`"${g.name}" 블럭과 ${g.items.length}개 항목을 모두 삭제할까요?`)) return;
    if (this._state.groups.length === 1) {
      UI.toast('최소 1개 블럭은 유지해야 합니다', 'error');
      return;
    }
    this._state.groups.splice(gi, 1);
    this._renderGroups();
  },

  _renameGroup(gi, name) {
    this._state.groups[gi].name = name;
    this._schedulePreview();
  },

  _renderGroups() {
    const c = document.getElementById('qe-groups');
    c.innerHTML = this._state.groups.map((g, gi) => {
      const blockType = g.block_type || 'quote';
      const titleColorPick = this._renderTitleColorPick(gi, g);
      // 자유글 블럭
      if (blockType === 'rich') {
        const headerStyle = this._titleHeaderStyle(g, TITLE_DEFAULT_BG.rich, '#1f2937');
        return `<div class="card mb-4" data-gi="${gi}">
          <div class="card-h" style="${headerStyle}">
            <div class="flex" style="gap:8px;align-items:center;flex:1">
              <span class="badge badge-purple">${gi+1}</span>
              <input class="input" data-grp-name="${gi}" value="${UI.esc(g.name)}" style="flex:1;max-width:280px;font-weight:600;background:#fff" placeholder="블럭 이름">
              ${titleColorPick}
              <span class="badge badge-purple">📝 자유글</span>
            </div>
            <div class="flex" style="gap:6px">
              <button class="btn btn-sm btn-primary" onclick="Views.quotes._editRichBlock(${gi})">✎ 편집</button>
              <button class="btn btn-sm btn-danger" onclick="Views.quotes._removeGroup(${gi})">× 삭제</button>
            </div>
          </div>
          <div class="rich-content" style="background:#fff;padding:2px 14px;min-height:0">
            ${g.content_html || '<div class="muted text-sm" style="text-align:center;padding:8px 0">아직 작성된 내용이 없습니다. <b>편집</b> 버튼을 눌러 작성하세요.</div>'}
          </div>
        </div>`;
      }
      // 총 합계 블럭 — 모든 quote 블럭의 합계를 계산해 표시
      if (blockType === 'total') {
        const grandSum = this._state.groups.reduce((s, gg) => {
          if ((gg.block_type || 'quote') !== 'quote') return s;
          return s + (gg.items || []).reduce((ss, it) => ss + this._calcAmount(it), 0);
        }, 0);
        const headerStyle = this._titleHeaderStyle(g, TITLE_DEFAULT_BG.total, '#1f2937');
        return `<div class="card mb-4" data-gi="${gi}">
          <div class="card-h" style="${headerStyle}">
            <div class="flex" style="gap:8px;align-items:center;flex:1">
              <span class="badge badge-amber">${gi+1}</span>
              <input class="input" data-grp-name="${gi}" value="${UI.esc(g.name)}" style="flex:1;max-width:280px;font-weight:600;background:#fff" placeholder="블럭 이름">
              ${titleColorPick}
              <span class="badge badge-amber">📊 총 합계</span>
            </div>
            <div class="flex" style="gap:6px">
              <button class="btn btn-sm btn-danger" onclick="Views.quotes._removeGroup(${gi})">× 삭제</button>
            </div>
          </div>
          <div style="padding:8px 12px;border:1px solid var(--gray-200);border-top:none">
            <div class="flex-between" style="font-size:13px">
              <span style="font-weight:700">${UI.esc(g.name) || '총 합계'} <span class="muted text-sm" data-grp-vatlabel="${gi}">${this._vatLabel()}</span></span>
              <span style="font-weight:800;font-size:15px" data-grp-grandsum="${gi}">${fmt.krw(grandSum)}</span>
            </div>
          </div>
        </div>`;
      }
      const cols = (Array.isArray(g.columns) && g.columns.length) ? g.columns : DEFAULT_QUOTE_COLUMNS;
      const isInfo = blockType === 'info';
      const sum = g.items.reduce((s, it) => s + this._calcAmount(it), 0);
      const totalRow = !isInfo ? this._renderTotalRow(gi, g, cols, sum) : '';
      const headerStyle = this._titleHeaderStyle(g, isInfo ? TITLE_DEFAULT_BG.info : TITLE_DEFAULT_BG.quote, '#1f2937');
      return `
        <div class="card mb-4" data-gi="${gi}">
          <div class="card-h" style="${headerStyle}">
            <div class="flex" style="gap:8px;align-items:center;flex:1">
              <span class="badge ${isInfo ? 'badge-amber' : 'badge-blue'}">${gi+1}</span>
              <input class="input" data-grp-name="${gi}" value="${UI.esc(g.name)}" style="flex:1;max-width:280px;font-weight:600;background:#fff" placeholder="블럭 이름">
              ${titleColorPick}
              ${isInfo ? '<span class="badge badge-amber">정보블럭</span>' : ''}
            </div>
            <div class="flex" style="gap:6px;flex-wrap:wrap">
              <button class="btn btn-sm" onclick="Views.quotes._editBlockConfig(${gi})" title="컬럼/이름/타입 수정">⚙ 블럭 설정</button>
              <button class="btn btn-sm" onclick="Views.quotes._addItem(${gi}, 'product')">+ 제품 항목</button>
              <button class="btn btn-sm" onclick="Views.quotes._addItem(${gi}, 'text')">+ 직접 입력</button>
              <button class="btn btn-sm btn-danger" onclick="Views.quotes._removeGroup(${gi})">× 삭제</button>
            </div>
          </div>
          <div>
            <table class="quote-grid" data-gi-table="${gi}" data-design-total="${this._tableWidth(cols)}" style="width:100%;table-layout:fixed">
              <colgroup>${(() => {
                const total = this._tableWidth(cols);
                return cols.map((col, ci) => {
                  const w = this._effectiveColumnWidth(col);
                  const pct = (w / total * 100).toFixed(4);
                  return `<col style="width:${pct}%" data-ci="${ci}">`;
                }).join('') + '<col style="width:30px">';
              })()}</colgroup>
              <thead><tr>
                ${cols.map((col, ci) => {
                  // 마지막 컬럼은 핸들 미표시 (보정할 다음 컬럼이 없음)
                  const handle = (ci < cols.length - 1) ? `<div class="col-resize-handle" data-gi="${gi}" data-ci="${ci}" title="드래그하여 컬럼 너비 조절 (다음 컬럼 자동 보정)"></div>` : '';
                  return `<th data-gi="${gi}" data-ci="${ci}">${UI.esc(col.label || (COLUMN_CATALOG[col.id]?.label) || col.id)}${handle}</th>`;
                }).join('')}
                <th></th>
              </tr></thead>
              <tbody data-gi-body="${gi}">
                ${g.items.map((it, ii) => this._renderItemRow(gi, ii, it, cols)).join('') ||
                  `<tr><td colspan="${cols.length+1}" class="muted c" style="padding:20px;text-align:center">항목이 없습니다. 위 버튼으로 추가하세요.</td></tr>`}
                ${totalRow}
              </tbody>
            </table>
            ${!isInfo ? '<div class="muted text-sm" style="margin:4px 0 0;padding:0 4px">💡 <b>합계 행</b>: 셀을 클릭해 시작점 지정 후 다른 셀을 <b>Shift+클릭</b>하면 병합됩니다. 병합된 셀을 클릭하면 해제됩니다. <b>컬럼 헤더 우측</b>을 드래그하여 너비 조절.</div>' : ''}
          </div>
        </div>`;
    }).join('');

    c.querySelectorAll('[data-grp-name]').forEach(el => {
      el.addEventListener('input', e => this._renameGroup(parseInt(e.target.dataset.grpName), e.target.value));
    });
    // 드래그 핸들러 부착
    this._bindDragDrop(c);
    // 컬럼 리사이즈
    this._bindColumnResize(c);
    // 합계 행 셀 병합 클릭
    this._bindTotalRowMerge(c);
    // 타이틀 색상 선택기
    this._bindTitleColorPick(c);
    c.querySelectorAll('select[data-i], input[data-i], input[data-cf]').forEach(el => {
      el.addEventListener('change', e => this._onItemChange(e));
      if (el.tagName === 'INPUT') el.addEventListener('input', e => this._onItemChange(e));
    });
    this._state.groups.forEach((g, gi) => {
      g.items.forEach((it, ii) => {
        if ((it._mode === 'product' || it.product_id) && it.product_id) this._loadEditions(gi, ii, it);
      });
    });
    this._updateTotals();
  },

  // 블럭 타입의 기본 배경색 (저장된 title_color가 없을 때 사용)
  _defaultTitleBg(g) {
    return TITLE_DEFAULT_BG[g.block_type || 'quote'] || TITLE_DEFAULT_BG.quote;
  },

  // 현재 효과적인 타이틀 색상 (저장값 우선, 없으면 타입 기본값)
  _effectiveTitleColor(g) {
    return g.title_color || this._defaultTitleBg(g);
  },

  // 카드 헤더 스타일 (타이틀 색상 우선, 아니면 기본 색상)
  _titleHeaderStyle(g, defaultBg, defaultFg) {
    const c = (g.title_color || defaultBg || '').trim();
    const isHex = /^#[0-9a-fA-F]{3,8}$/.test(c);
    if (!isHex) return `background:${defaultBg};color:${defaultFg}`;
    let r=0,gn=0,b=0;
    if (c.length === 7) { r=parseInt(c.slice(1,3),16); gn=parseInt(c.slice(3,5),16); b=parseInt(c.slice(5,7),16); }
    else if (c.length === 4) { r=parseInt(c[1]+c[1],16); gn=parseInt(c[2]+c[2],16); b=parseInt(c[3]+c[3],16); }
    const dark = (r*299 + gn*587 + b*114) / 1000 < 140;
    return `background:${c};color:${dark ? '#fff' : '#1f2937'}`;
  },

  _renderTitleColorPick(gi, g) {
    const current = this._effectiveTitleColor(g);
    return `<div class="qe-color-wrap" style="position:relative;display:inline-block">
      <button type="button" class="qe-color-trigger" data-grp-color-toggle="${gi}"
              style="background:${current};border:1px solid #94a3b8;border-radius:4px;width:24px;height:22px;cursor:pointer;padding:0;vertical-align:middle"
              title="타이틀 배경색 (현재: ${current})"></button>
    </div>`;
  },

  _renderColorPopover(gi, g) {
    const current = this._effectiveTitleColor(g);
    const isCustom = !!g.title_color;
    const swatches = TITLE_RECOMMENDED.map(c => {
      const sel = (current.toLowerCase() === c.toLowerCase());
      return `<button type="button" class="qe-color-swatch" data-grp-swatch="${gi}" data-color="${c}"
              style="background:${c};border:${sel ? '2px solid #1f2937' : '1px solid #cbd5e1'};border-radius:4px;width:26px;height:26px;cursor:pointer;padding:0"
              title="${c}"></button>`;
    }).join('');
    return `<div class="qe-color-popover" data-grp-color-pop="${gi}"
        style="position:absolute;top:28px;left:0;background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:10px;box-shadow:0 6px 18px rgba(0,0,0,0.12);z-index:100;white-space:nowrap">
      <div style="font-size:11px;color:#6b7280;margin-bottom:6px">추천 색상</div>
      <div style="display:flex;gap:4px;margin-bottom:10px">${swatches}</div>
      <div style="display:flex;gap:6px;align-items:center;border-top:1px solid #e5e7eb;padding-top:8px">
        <input type="color" data-grp-color="${gi}" value="${current}"
               style="width:34px;height:26px;padding:0;border:1px solid #cbd5e1;border-radius:4px;cursor:pointer">
        <span style="font-size:11px;color:#6b7280">사용자 지정</span>
        <span style="flex:1"></span>
        ${isCustom ? `<button type="button" class="btn btn-sm" data-grp-color-clear="${gi}" title="기본색으로 되돌리기" style="padding:2px 8px;font-size:11px">기본</button>` : ''}
      </div>
    </div>`;
  },

  _bindTitleColorPick(container) {
    // 트리거 버튼 클릭 → 팝오버 토글
    container.querySelectorAll('[data-grp-color-toggle]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const gi = parseInt(btn.dataset.grpColorToggle);
        const wrap = btn.parentElement;
        // 이미 열려있으면 닫기
        const existing = wrap.querySelector('[data-grp-color-pop]');
        // 모든 팝오버 닫기
        document.querySelectorAll('[data-grp-color-pop]').forEach(p => p.remove());
        if (existing) return;
        wrap.insertAdjacentHTML('beforeend', this._renderColorPopover(gi, this._state.groups[gi]));
        const pop = wrap.querySelector('[data-grp-color-pop]');
        // 팝오버 안 클릭은 닫지 않음
        pop.addEventListener('click', ev => ev.stopPropagation());
        // 추천 스와치
        pop.querySelectorAll('[data-grp-swatch]').forEach(sw => {
          sw.addEventListener('click', () => {
            this._setTitleColor(gi, sw.dataset.color);
            pop.remove();
          });
        });
        // 사용자 지정 색상 입력
        const colorInput = pop.querySelector('[data-grp-color]');
        if (colorInput) {
          colorInput.addEventListener('input', e => this._setTitleColor(gi, e.target.value, /*livePreviewOnly*/true));
          colorInput.addEventListener('change', e => this._setTitleColor(gi, e.target.value));
        }
        // 기본색 버튼
        const clearBtn = pop.querySelector('[data-grp-color-clear]');
        if (clearBtn) {
          clearBtn.addEventListener('click', () => {
            this._state.groups[gi].title_color = null;
            this._renderGroups();
            this._schedulePreview();
          });
        }
      });
    });
    // 외부 클릭 시 모든 팝오버 닫기
    if (!this._colorPopoverGlobalBound) {
      document.addEventListener('click', () => {
        document.querySelectorAll('[data-grp-color-pop]').forEach(p => p.remove());
      });
      this._colorPopoverGlobalBound = true;
    }
  },

  _setTitleColor(gi, color, livePreviewOnly) {
    const g = this._state.groups[gi];
    if (!g) return;
    g.title_color = color;
    // 헤더 즉시 반영
    const card = document.querySelector(`#qe-groups [data-gi="${gi}"]`);
    const head = card?.querySelector('.card-h');
    if (head) {
      const style = this._titleHeaderStyle(g, this._defaultTitleBg(g), '#1f2937');
      head.setAttribute('style', style);
    }
    // 트리거 버튼 색상 즉시 반영
    const trigger = card?.querySelector('[data-grp-color-toggle]');
    if (trigger) trigger.style.background = color;
    this._schedulePreview();
    if (!livePreviewOnly) {
      // 풀 리렌더는 팝오버가 닫힌 뒤 — 여기서는 부분 갱신만
    }
  },

  // 합계 행 렌더 (병합 정보 반영)
  _renderTotalRow(gi, g, cols, sum) {
    const amountIdx = cols.findIndex(col => col.id === 'amount');
    if (amountIdx === -1) return '';
    const merge = (g.total_merge && Array.isArray(g.total_merge.groups)) ? g.total_merge.groups : [];
    const mergeMap = {}; // i → span (>=2) ; -1 = skip
    merge.forEach(([s, e]) => {
      if (s == null || e == null || s >= e) return;
      const len = e - s + 1;
      mergeMap[s] = (mergeMap[s] || 0) > len ? mergeMap[s] : len;
      for (let k = s+1; k <= e; k++) mergeMap[k] = -1;
    });
    const cells = [];
    for (let i = 0; i < cols.length; i++) {
      if (mergeMap[i] === -1) continue;
      const span = mergeMap[i] && mergeMap[i] > 0 ? mergeMap[i] : 1;
      const inRange = i <= amountIdx && (i + span - 1) >= amountIdx;
      const merged = span > 1 ? 'mt-merged' : '';
      const dataAttr = `data-gi="${gi}" data-mt-cell="${i}" data-mt-span="${span}"`;
      const colspanAttr = span > 1 ? `colspan="${span}"` : '';
      if (inRange) {
        // 합계 셀 (병합 범위에 amount 포함)
        const labelPrefix = (i < amountIdx) ? '<b>공급가 합계</b> ' : '';
        cells.push(`<td class="r ${merged}" ${colspanAttr} ${dataAttr} data-grp-total="${gi}">${labelPrefix}<b>${fmt.krw(sum)}</b></td>`);
      } else if (i + span - 1 === amountIdx - 1 && i <= amountIdx - 1) {
        // amount 바로 좌측까지 병합됨 → 라벨
        cells.push(`<td class="r ${merged}" ${colspanAttr} ${dataAttr}><b>공급가 합계</b></td>`);
      } else if (i === amountIdx - 1 && span === 1) {
        cells.push(`<td class="r" ${dataAttr}><b>공급가 합계</b></td>`);
      } else {
        cells.push(`<td class="${merged}" ${colspanAttr} ${dataAttr}></td>`);
      }
    }
    cells.push('<td></td>'); // 액션 컬럼
    return `<tr class="qe-total-row" data-mt-row="${gi}" style="background:#fff8e1;font-weight:700">${cells.join('')}</tr>`;
  },

  // 합계 행 셀 클릭/Shift+클릭 → 병합/해제
  _bindTotalRowMerge(container) {
    container.querySelectorAll('[data-mt-cell]').forEach(td => {
      td.addEventListener('click', e => {
        const gi = parseInt(td.dataset.gi);
        const ci = parseInt(td.dataset.mtCell);
        const span = parseInt(td.dataset.mtSpan) || 1;
        const g = this._state.groups[gi];
        if (!g) return;
        g.total_merge = g.total_merge || { groups: [] };

        // 이미 병합된 셀 클릭 (Shift 없이) → 해제
        if (span > 1 && !e.shiftKey) {
          g.total_merge.groups = g.total_merge.groups.filter(([s, end]) => !(s === ci && end === ci + span - 1));
          this._renderGroups();
          this._schedulePreview();
          return;
        }
        // Shift+클릭 → 앵커부터 클릭한 셀까지 병합
        if (e.shiftKey && this._mtAnchor && this._mtAnchor.gi === gi) {
          const a = this._mtAnchor.ci, b = ci;
          const s = Math.min(a, b), end = Math.max(a, b);
          if (s === end) return;
          // 기존 겹치는 병합은 제거
          g.total_merge.groups = (g.total_merge.groups || []).filter(([gs, ge]) => ge < s || gs > end);
          g.total_merge.groups.push([s, end]);
          this._mtAnchor = null;
          this._renderGroups();
          this._schedulePreview();
          return;
        }
        // 단순 클릭 → 앵커 설정 (시각 표시)
        container.querySelectorAll('.mt-anchor').forEach(el => el.classList.remove('mt-anchor'));
        td.classList.add('mt-anchor');
        this._mtAnchor = { gi, ci };
      });
    });
  },

  // 컬럼의 효과적 너비 (저장값 우선, 없으면 카탈로그 기본값)
  _effectiveColumnWidth(col) {
    const def = COLUMN_CATALOG[col.id] || {};
    return col.width != null ? col.width : (def.width || 100);
  },

  // 모든 컬럼 너비 합계 (테이블 폭 계산)
  _tableWidth(cols) {
    return cols.reduce((s, c) => s + this._effectiveColumnWidth(c), 0);
  },

  // Excel 스타일 컬럼 리사이저 — 드래그한 컬럼은 키우고 다음 컬럼이 그만큼 줄어듦.
  // 테이블 총 폭(=블럭 폭)은 고정. 컬럼 너비는 design 단위(설계상 비율 기준의 픽셀)로 저장,
  // 렌더는 테이블의 100% 폭에 대한 비율(%)로 출력 → 테이블이 항상 블럭 크기를 채움.
  _bindColumnResize(container) {
    const MIN = 30;
    container.querySelectorAll('.col-resize-handle').forEach(handle => {
      handle.addEventListener('mousedown', e => {
        e.preventDefault();
        e.stopPropagation();
        const gi = parseInt(handle.dataset.gi);
        const ci = parseInt(handle.dataset.ci);
        const g = this._state.groups[gi];
        if (!g || !g.columns) return;
        if (ci >= g.columns.length - 1) return;

        const table = container.querySelector(`[data-gi-table="${gi}"]`);
        const colEls = table?.querySelectorAll('colgroup col') || [];

        // 모든 컬럼 너비 확정
        g.columns.forEach((col, idx) => {
          g.columns[idx] = { ...col, width: this._effectiveColumnWidth(col) };
        });

        const designTotal = this._tableWidth(g.columns); // 합 = 100%에 대응
        const startW1 = g.columns[ci].width;
        const startW2 = g.columns[ci+1].width;
        const pairTotal = startW1 + startW2; // 두 컬럼 합도 고정

        // 화면 픽셀 → design 단위 변환 비율
        const measured1 = colEls[ci]?.getBoundingClientRect().width || 100;
        const measured2 = colEls[ci+1]?.getBoundingClientRect().width || 100;
        const screenPair = measured1 + measured2;
        const designPerPx = pairTotal / Math.max(1, screenPair);

        const startX = e.clientX;
        handle.classList.add('active');
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        // 가이드 라인 (엑셀 스타일)
        const guide = document.createElement('div');
        guide.style.cssText = 'position:fixed;top:0;bottom:0;width:2px;background:#2563eb;pointer-events:none;z-index:9999;opacity:.7';
        document.body.appendChild(guide);
        guide.style.left = e.clientX + 'px';

        const apply = (dxScreen) => {
          const dxDesign = dxScreen * designPerPx;
          let w1 = startW1 + dxDesign;
          let w2 = startW2 - dxDesign;
          if (w1 < MIN) { w1 = MIN; w2 = pairTotal - MIN; }
          if (w2 < MIN) { w2 = MIN; w1 = pairTotal - MIN; }
          if (colEls[ci])   colEls[ci].style.width   = (w1 / designTotal * 100).toFixed(4) + '%';
          if (colEls[ci+1]) colEls[ci+1].style.width = (w2 / designTotal * 100).toFixed(4) + '%';
          return { w1, w2 };
        };

        const onMove = ev => {
          apply(ev.clientX - startX);
          guide.style.left = ev.clientX + 'px';
        };
        const onUp = ev => {
          const { w1, w2 } = apply(ev.clientX - startX);
          g.columns[ci]   = { ...g.columns[ci],   width: Math.round(w1) };
          g.columns[ci+1] = { ...g.columns[ci+1], width: Math.round(w2) };
          handle.classList.remove('active');
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
          guide.remove();
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          this._schedulePreview();
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    });
  },

  _renderItemRow(gi, ii, it, cols) {
    it.custom_fields = it.custom_fields || {};
    const fmtN = n => (Number(n) || 0).toLocaleString('ko-KR'); // 콤마 포맷
    const cells = cols.map(col => {
      // 커스텀 컬럼 처리
      if (col.custom || (!COLUMN_CATALOG[col.id] && col.id.startsWith('cf_'))) {
        const rawVal = it.custom_fields[col.id] ?? '';
        if (col.type === 'currency') {
          // 통화 입력 — 콤마 포맷 + 우측 정렬 + ₩ 프리픽스
          const display = (rawVal === '' || rawVal == null) ? '' : fmtN(rawVal);
          return `<td><div class="price-cell"><input data-gi="${gi}" data-i="${ii}" data-cf="${UI.esc(col.id)}" data-num="currency" type="text" inputmode="numeric" value="${UI.esc(display)}" placeholder="${UI.esc(col.label || '')}" style="text-align:right"></div></td>`;
        }
        if (col.type === 'number') {
          return `<td><input data-gi="${gi}" data-i="${ii}" data-cf="${UI.esc(col.id)}" type="number" value="${UI.esc(rawVal)}" placeholder="${UI.esc(col.label || '')}" style="text-align:right"></td>`;
        }
        return `<td><input data-gi="${gi}" data-i="${ii}" data-cf="${UI.esc(col.id)}" type="text" value="${UI.esc(rawVal)}" placeholder="${UI.esc(col.label || '')}"></td>`;
      }
      switch (col.id) {
        case 'category':
          return `<td><input data-gi="${gi}" data-i="${ii}" data-f="category" value="${UI.esc(it.category)}" placeholder="구분"></td>`;
        case 'description': {
          const summary = this._descriptionSummary(it);
          return `<td class="qe-desc-cell" data-gi="${gi}" data-i="${ii}"
            onclick="event.stopPropagation();Views.quotes._editItemDescription(${gi},${ii})"
            title="클릭하여 내역 편집"
            style="cursor:pointer;padding:6px 8px">${summary}</td>`;
        }
        case 'qty':
          return `<td><input data-gi="${gi}" data-i="${ii}" data-f="qty" type="number" value="${it.qty}" min="0" step="0.5" style="text-align:right"></td>`;
        case 'list_price':
          return `<td><div class="price-cell"><input data-gi="${gi}" data-i="${ii}" data-f="list_price" data-num="currency" type="text" inputmode="numeric" value="${fmtN(it.list_price)}" style="text-align:right"></div></td>`;
        case 'unit_price': {
          const supply = this._calcSupply(it);
          return `<td class="r" data-grp-supply="${gi}-${ii}" title="자동 계산: 소비자단가 × (1 − 할인율/100)">${fmt.krw(supply)}</td>`;
        }
        case 'discount_rate':
          return `<td><input data-gi="${gi}" data-i="${ii}" data-f="discount_rate" type="number" value="${it.discount_rate}" min="0" max="100" style="text-align:right"></td>`;
        case 'amount':
          return `<td class="r text-bold" data-grp-amt="${gi}-${ii}">${fmt.krw(this._calcAmount(it))}</td>`;
        case 'note':
          return `<td><input data-gi="${gi}" data-i="${ii}" data-f="note" value="${UI.esc(it.note)}" placeholder="비고"></td>`;
        default: return '<td></td>';
      }
    });
    cells.push(`<td><button class="btn btn-sm btn-danger" onclick="Views.quotes._removeItem(${gi}, ${ii})">×</button></td>`);
    return `<tr>${cells.join('')}</tr>`;
  },

  _addItem(gi, mode = 'product') {
    this._state.groups[gi].items.push({
      _mode: mode,
      product_id: '', edition_id: '', price_item_id: '',
      category: '', description: '',
      qty: 1, period_value: 1,
      list_price: 0, unit_price: 0, discount_rate: 0, note: '',
    });
    this._renderGroups();
    // 새 항목 → 즉시 내역 입력 팝업 자동 오픈
    const ii = this._state.groups[gi].items.length - 1;
    this._editItemDescription(gi, ii);
  },

  // 내역 셀 요약 표시 (제품/에디션/가격/직접입력)
  _descriptionSummary(it) {
    const parts = [];
    if (it.product_id) {
      const p = this._state.products.find(x => x.id == it.product_id);
      if (p) parts.push(`<b>${UI.esc(p.name)}</b>`);
      const editions = this._state.productEditions[it.product_id] || (p?.editions) || [];
      if (it.edition_id) {
        const ed = editions.find(e => e.id == it.edition_id);
        if (ed) parts.push(UI.esc(ed.name));
      }
      if (it.price_item_id) {
        const ed = editions.find(e => e.id == it.edition_id);
        const pi = ed?.prices?.find(x => x.id == it.price_item_id);
        if (pi) parts.push(`<span class="muted text-sm">${(window.LICENSE && LICENSE[pi.license_unit]) || pi.license_unit || ''}/${(window.PERIOD && PERIOD[pi.period]) || pi.period || ''}</span>`);
      }
    }
    if (it.description) parts.push(`<div class="text-sm muted" style="margin-top:2px">${UI.esc(it.description)}</div>`);
    if (!parts.length) return '<span class="muted">📝 클릭하여 입력</span>';
    return parts.join(' ');
  },

  // 내역 편집 모달 열기
  async _editItemDescription(gi, ii) {
    const it = this._state.groups[gi].items[ii];
    if (!it) return;

    // 이미 선택된 제품의 에디션을 미리 로드
    if (it.product_id && !this._state.productEditions[it.product_id]) {
      try {
        const p = await API.get(`/api/products/${it.product_id}`);
        this._state.productEditions[it.product_id] = p.editions;
      } catch {}
    }

    this._editDescTarget = { gi, ii };
    const mode = (it._mode === 'product' || it.product_id) ? 'product' : 'text';

    UI.modal({
      title: '내역 입력',
      wide: true,
      body: `
        <div class="field">
          <label>입력 방식</label>
          <div class="flex" style="gap:16px">
            <label style="cursor:pointer"><input type="radio" name="desc-mode" value="product" ${mode==='product'?'checked':''}> 제품에서 선택</label>
            <label style="cursor:pointer"><input type="radio" name="desc-mode" value="text" ${mode==='text'?'checked':''}> 직접 입력</label>
          </div>
        </div>

        <div id="desc-product-section" style="${mode==='text'?'display:none':''}">
          <div class="row-2">
            <div class="field"><label>제품</label>
              <select id="desc-product" class="select">
                <option value="">선택</option>
                ${this._state.products.map(p => `<option value="${p.id}" ${it.product_id==p.id?'selected':''}>${UI.esc(p.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>에디션</label>
              <select id="desc-edition" class="select"><option value="">먼저 제품 선택</option></select>
            </div>
          </div>
          <div class="field"><label>가격 항목 (라이센스/기간 단위)</label>
            <select id="desc-price" class="select"><option value="">먼저 에디션 선택</option></select>
            <div class="muted text-sm mt-2">선택 시 소비자단가가 자동 적용됩니다.</div>
          </div>
        </div>

        <div class="field">
          <label id="desc-text-label">${mode==='text' ? '내역' : '추가 설명 (선택)'}</label>
          <textarea id="desc-text" class="textarea" rows="3" placeholder="${mode==='text' ? '내역을 자유롭게 입력하세요' : '제품 외 부가 설명 (선택)'}">${UI.esc(it.description || '')}</textarea>
        </div>
      `,
      footer: `
        <button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.quotes._saveItemDescription()">확인</button>
      `
    });

    // 모드 토글
    document.querySelectorAll('input[name="desc-mode"]').forEach(r => {
      r.addEventListener('change', e => {
        const m = e.target.value;
        document.getElementById('desc-product-section').style.display = m === 'text' ? 'none' : '';
        document.getElementById('desc-text-label').textContent = m === 'text' ? '내역' : '추가 설명 (선택)';
        const ta = document.getElementById('desc-text');
        ta.placeholder = m === 'text' ? '내역을 자유롭게 입력하세요' : '제품 외 부가 설명 (선택)';
      });
    });

    // 제품/에디션 변경 시 하위 옵션 로드
    document.getElementById('desc-product').addEventListener('change', () => {
      this._descLoadEditions();
    });
    document.getElementById('desc-edition').addEventListener('change', () => {
      this._descLoadPrices();
    });

    // 초기 옵션 로드
    if (it.product_id) {
      await this._descLoadEditions(it.edition_id, it.price_item_id);
    }
  },

  async _descLoadEditions(preselectEditionId, preselectPriceId) {
    const productId = parseInt(document.getElementById('desc-product').value);
    const editionSel = document.getElementById('desc-edition');
    const priceSel = document.getElementById('desc-price');
    if (!productId) {
      editionSel.innerHTML = '<option value="">먼저 제품 선택</option>';
      priceSel.innerHTML = '<option value="">먼저 에디션 선택</option>';
      return;
    }
    if (!this._state.productEditions[productId]) {
      const p = await API.get(`/api/products/${productId}`);
      this._state.productEditions[productId] = p.editions;
    }
    const editions = this._state.productEditions[productId];
    editionSel.innerHTML = '<option value="">선택</option>' + editions.map(e =>
      `<option value="${e.id}" ${preselectEditionId == e.id ? 'selected' : ''}>${UI.esc(e.name)}</option>`).join('');
    if (preselectEditionId) {
      await this._descLoadPrices(preselectPriceId);
    } else {
      priceSel.innerHTML = '<option value="">먼저 에디션 선택</option>';
    }
  },

  async _descLoadPrices(preselectPriceId) {
    const productId = parseInt(document.getElementById('desc-product').value);
    const editionId = parseInt(document.getElementById('desc-edition').value);
    const priceSel = document.getElementById('desc-price');
    if (!productId || !editionId) {
      priceSel.innerHTML = '<option value="">먼저 에디션 선택</option>';
      return;
    }
    const editions = this._state.productEditions[productId] || [];
    const ed = editions.find(e => e.id == editionId);
    priceSel.innerHTML = '<option value="">선택</option>' + (ed?.prices || []).map(pi =>
      `<option value="${pi.id}" data-price="${pi.unit_price}" ${preselectPriceId == pi.id ? 'selected' : ''}>${(window.LICENSE && LICENSE[pi.license_unit]) || pi.license_unit}/${(window.PERIOD && PERIOD[pi.period]) || pi.period} - ${fmt.krw(pi.unit_price)}</option>`).join('');
  },

  _saveItemDescription() {
    if (!this._editDescTarget) return;
    const { gi, ii } = this._editDescTarget;
    const it = this._state.groups[gi].items[ii];
    if (!it) return UI.closeModal();

    const mode = document.querySelector('input[name="desc-mode"]:checked')?.value || 'text';
    const desc = document.getElementById('desc-text').value.trim();
    it._mode = mode;
    it.description = desc;

    if (mode === 'product') {
      it.product_id    = parseInt(document.getElementById('desc-product').value) || '';
      it.edition_id    = parseInt(document.getElementById('desc-edition').value) || '';
      it.price_item_id = parseInt(document.getElementById('desc-price').value) || '';
      const opt = document.getElementById('desc-price').selectedOptions[0];
      if (opt && opt.dataset.price) {
        const price = parseFloat(opt.dataset.price);
        it.list_price = price;
        // unit_price는 _calcSupply 가 자동 계산
      }
    } else {
      it.product_id = '';
      it.edition_id = '';
      it.price_item_id = '';
    }
    UI.closeModal();
    this._editDescTarget = null;
    this._renderGroups();
    UI.toast('내역 업데이트됨', 'success');
  },

  async _editRichBlock(gi) {
    const g = this._state.groups[gi];
    const r = await RichEditor.open({
      title: `자유글 블럭 편집 — ${g.name}`,
      html: g.content_html || '',
    });
    if (r) {
      g.content_html = r.html;
      this._renderGroups();
      this._schedulePreview();
      UI.toast('저장됨', 'success');
    }
  },

  async _addFromConfig(gi) {
    const allCfgs = this._state.configs;
    if (!allCfgs.length) { UI.toast('저장된 견적내역이 없습니다. 먼저 등록하세요.', 'error'); return; }
    const group = this._state.groups[gi];
    const blockType = group.block_type || 'quote';
    const tplId = group.template_id;
    let cfgs;
    let hint = '';

    if (blockType === 'rich') {
      // 자유글 블럭: HTML 콘텐츠가 있는 자유입력 내역만 표시
      cfgs = allCfgs.filter(c => !!c.default_html);
      hint = '자유입력 내역(HTML 콘텐츠)만 표시됩니다. 선택 시 블럭 본문이 교체됩니다.';
    } else {
      // 일반 블럭(견적/정보): HTML 자유입력이 아닌 모든 내역
      cfgs = allCfgs.filter(c => !c.default_html);
      hint = tplId
        ? `이 블럭의 템플릿에 매칭되는 내역이 상단에 표시됩니다. 그 외 내역도 모두 선택 가능합니다.`
        : '저장된 모든 견적 내역을 표시합니다.';
      // 블럭 템플릿이 지정된 경우 템플릿 일치 항목을 위로 정렬
      if (tplId) {
        cfgs = [...cfgs].sort((a, b) => {
          const am = a.block_template_id === tplId ? 0 : (a.block_template_id ? 2 : 1);
          const bm = b.block_template_id === tplId ? 0 : (b.block_template_id ? 2 : 1);
          return am - bm;
        });
      }
    }

    if (!cfgs.length) { UI.toast('이 블럭에 매칭되는 저장된 내역이 없습니다.', 'error'); return; }
    this._cfgTargetGroup = gi;
    this._filteredCfgs = cfgs;
    UI.modal({
      title: `블럭 #${gi+1} - 저장된 견적내역에서 불러오기 (${cfgs.length}개)`,
      wide: true,
      body: `
        ${hint ? `<div class="muted text-sm mb-2">🔗 ${hint}</div>` : ''}
        <input id="cfg-search" class="input mb-3" placeholder="내역명/구분 검색" oninput="Views.quotes._filterCfg(this.value)">
        <div id="cfg-list" style="max-height:420px;overflow:auto;border:1px solid var(--gray-200);border-radius:8px">
          ${this._renderCfgList(cfgs)}
        </div>
      `,
      footer: `<button class="btn" data-close>닫기</button>`
    });
  },

  _renderCfgList(cfgs) {
    return cfgs.map(c => `<div style="padding:10px 12px;border-bottom:1px solid var(--gray-200);display:flex;justify-content:space-between;align-items:center;gap:12px">
      <div style="flex:1;min-width:0">
        <div class="text-bold">${UI.esc(c.name)}</div>
        <div class="muted text-sm">${UI.esc(c.category || '-')} · ${c.product_name ? UI.esc(c.product_name) + (c.edition_name ? ' / ' + UI.esc(c.edition_name) : '') : '자유항목'}</div>
        ${c.description ? `<div class="text-sm" style="margin-top:2px">${UI.esc(c.description)}</div>` : ''}
        <div class="text-sm muted mt-2">기본 ${c.default_qty}수량 / 소비자가 ${fmt.krw(c.list_price)} / 공급가 ${fmt.krw(c.supply_price)}</div>
      </div>
      <button class="btn btn-sm btn-primary" onclick="Views.quotes._pickConfig(${c.id})">선택</button>
    </div>`).join('');
  },

  _filterCfg(q) {
    const base = this._filteredCfgs || this._state.configs;
    const filtered = base.filter(c =>
      (c.name + (c.category||'') + (c.description||'')).toLowerCase().includes(q.toLowerCase()));
    document.getElementById('cfg-list').innerHTML = this._renderCfgList(filtered);
  },

  _pickConfig(cfgId) {
    const c = this._state.configs.find(x => x.id === cfgId);
    if (!c) return;
    const gi = this._cfgTargetGroup ?? 0;
    const group = this._state.groups[gi];

    // 자유글 블럭: 자유입력 내역의 HTML 콘텐츠를 블럭 본문으로 교체
    if ((group.block_type || 'quote') === 'rich') {
      if (group.content_html && !confirm(`기존 본문이 있습니다. "${c.name}" 내용으로 교체할까요?`)) return;
      group.content_html = c.default_html || '';
      UI.closeModal();
      this._renderGroups();
      UI.toast(`"${c.name}" 내용이 적용됨`, 'success');
      return;
    }

    // 일반 블럭: 항목 추가
    group.items.push({
      _mode: c.product_id ? 'product' : 'text',
      product_id: c.product_id || '', edition_id: c.edition_id || '', price_item_id: c.price_item_id || '',
      category: c.category || '', description: c.description || c.name,
      qty: c.default_qty || 1, period_value: c.default_period || 1,
      list_price: c.list_price || 0, unit_price: c.supply_price || 0,
      discount_rate: c.default_discount || 0, note: c.note || '',
    });
    UI.closeModal();
    this._renderGroups();
    UI.toast(`"${c.name}" 추가됨`, 'success');
  },

  async _loadEditions(gi, ii, it) {
    if (!it.product_id) return;
    if (!this._state.productEditions[it.product_id]) {
      const p = await API.get(`/api/products/${it.product_id}`);
      this._state.productEditions[it.product_id] = p.editions;
    }
    const editions = this._state.productEditions[it.product_id];
    const editionSel = document.querySelector(`[data-gi="${gi}"][data-i="${ii}"][data-f="edition_id"]`);
    if (!editionSel) return;
    editionSel.innerHTML = '<option value="">에디션</option>' + editions.map(e =>
      `<option value="${e.id}" ${it.edition_id == e.id ? 'selected' : ''}>${UI.esc(e.name)}</option>`).join('');

    const ed = editions.find(e => e.id == it.edition_id);
    const priceSel = document.querySelector(`[data-gi="${gi}"][data-i="${ii}"][data-f="price_item_id"]`);
    if (priceSel) {
      priceSel.innerHTML = '<option value="">가격</option>' + (ed?.prices || []).map(pi =>
        `<option value="${pi.id}" data-price="${pi.unit_price}" ${it.price_item_id == pi.id ? 'selected' : ''}>${LICENSE[pi.license_unit]||pi.license_unit}/${PERIOD[pi.period]||pi.period} - ${fmt.krw(pi.unit_price)}</option>`).join('');
    }
  },

  async _onItemChange(e) {
    const gi = parseInt(e.target.dataset.gi);
    const ii = parseInt(e.target.dataset.i);
    const it = this._state.groups[gi].items[ii];
    const isCurrencyInput = e.target.dataset.num === 'currency';
    // 통화 입력 — 숫자만 추출하고 콤마 포맷으로 즉시 갱신
    if (isCurrencyInput) {
      const raw = String(e.target.value).replace(/[^\d]/g, '');
      const num = raw === '' ? 0 : parseInt(raw, 10);
      const formatted = num.toLocaleString('ko-KR');
      // 커서 위치 보존 (가능한 한)
      const prevPos = e.target.selectionStart || 0;
      const prevLen = e.target.value.length;
      e.target.value = formatted;
      const newLen = formatted.length;
      const newPos = Math.max(0, prevPos + (newLen - prevLen));
      try { e.target.setSelectionRange(newPos, newPos); } catch {}
      // 데이터 저장
      const cfName = e.target.dataset.cf;
      const fName  = e.target.dataset.f;
      if (cfName) {
        it.custom_fields = it.custom_fields || {};
        it.custom_fields[cfName] = num;
      } else if (fName) {
        it[fName] = num;
      }
      this._updateTotalsRow(gi, ii);
      return;
    }
    // 커스텀 컬럼 변경 (텍스트/숫자)
    const cf = e.target.dataset.cf;
    if (cf) {
      it.custom_fields = it.custom_fields || {};
      it.custom_fields[cf] = e.target.value;
      this._schedulePreview();
      return;
    }
    const f = e.target.dataset.f;
    if (['qty','period_value','unit_price','list_price','discount_rate'].includes(f)) {
      it[f] = parseFloat(e.target.value || 0);
    } else {
      it[f] = e.target.value;
    }
    if (f === 'product_id') {
      it.edition_id = ''; it.price_item_id = ''; it.unit_price = 0; it.list_price = 0;
      this._renderGroups(); return;
    }
    if (f === 'edition_id') {
      it.price_item_id = ''; it.unit_price = 0;
      await this._loadEditions(gi, ii, it);
      this._updateTotalsRow(gi, ii);
      return;
    }
    if (f === 'price_item_id') {
      const opt = e.target.selectedOptions[0];
      const price = parseFloat(opt?.dataset.price || 0);
      it.unit_price = price;
      it.list_price = price;
      const pInp = document.querySelector(`[data-gi="${gi}"][data-i="${ii}"][data-f="unit_price"]`);
      if (pInp) pInp.value = it.unit_price;
      const lInp = document.querySelector(`[data-gi="${gi}"][data-i="${ii}"][data-f="list_price"]`);
      if (lInp) lInp.value = it.list_price;
    }
    this._updateTotalsRow(gi, ii);
  },

  _updateTotalsRow(gi, ii) {
    const it = this._state.groups[gi].items[ii];
    // 공급단가 자동 계산 표시 셀
    const supply = this._calcSupply(it);
    it.unit_price = supply; // 항상 동기화
    const supplyCell = document.querySelector(`[data-grp-supply="${gi}-${ii}"]`);
    if (supplyCell) supplyCell.textContent = fmt.krw(supply);
    // 공급가 합계
    const amt = this._calcAmount(it);
    const cell = document.querySelector(`[data-grp-amt="${gi}-${ii}"]`);
    if (cell) cell.innerHTML = fmt.krw(amt);
    const groupSum = this._state.groups[gi].items.reduce((s, x) => s + this._calcAmount(x), 0);
    // 블럭 하단 합계 행
    const totalCell = document.querySelector(`[data-grp-total="${gi}"]`);
    if (totalCell) totalCell.textContent = fmt.krw(groupSum);
    this._updateTotals();
  },

  // 공급단가 = 소비자단가 × (1 − 할인율/100) — 자동 계산
  _calcSupply(it) {
    return (it.list_price || 0) * (1 - ((it.discount_rate || 0) / 100));
  },
  _calcAmount(it) {
    // 공급가 합계 = 공급단가 × 수량 (× 기간) — 할인은 공급단가 산정에 이미 반영됨
    return this._calcSupply(it) * (it.qty || 0) * (it.period_value || 1);
  },

  // 견적블럭만 합계에 반영
  _updateTotals() {
    let sub = 0, disc = 0;
    this._state.groups.forEach(g => {
      if ((g.block_type || 'quote') !== 'quote') return;
      g.items.forEach(it => {
        const base = (it.unit_price || 0) * (it.qty || 0) * (it.period_value || 1);
        const d = base * ((it.discount_rate || 0) / 100);
        sub += base; disc += d;
      });
    });
    const net = sub - disc, vat = Math.round(net * 0.1), total = net + vat;
    const totalEl = document.getElementById('qe-total');
    if (totalEl) totalEl.textContent = fmt.krw(total);
    // 총합계 블럭(들) 갱신 — net(공급가-할인) 기준
    document.querySelectorAll('[data-grp-grandsum]').forEach(el => { el.textContent = fmt.krw(net); });
    // 부가세 라벨 갱신
    const vatLabel = this._vatLabel();
    document.querySelectorAll('[data-grp-vatlabel]').forEach(el => { el.textContent = vatLabel; });
    // 라이브 미리보기 갱신 (디바운스)
    this._schedulePreview();
  },

  _removeItem(gi, ii) {
    this._state.groups[gi].items.splice(ii, 1);
    this._renderGroups();
  },

  _collectGroups() {
    return this._state.groups.map(g => ({
      name: g.name || '구성',
      block_type: g.block_type || 'quote',
      // columns의 모든 필드(label, width, custom, type 등) 보존
      columns: Array.isArray(g.columns) ? g.columns.map(c => ({ ...c })) : null,
      template_id: g.template_id || null,
      assignee: g.assignee || null,
      content_html: g.content_html || null,
      total_merge: (g.total_merge && Array.isArray(g.total_merge.groups) && g.total_merge.groups.length) ? g.total_merge : null,
      title_color: g.title_color || null,
      items: (g.items || []).map(it => ({
        product_id: parseInt(it.product_id) || null,
        edition_id: parseInt(it.edition_id) || null,
        price_item_id: parseInt(it.price_item_id) || null,
        category: it.category || null,
        description: it.description || null,
        qty: parseFloat(it.qty) || 1,
        period_value: parseInt(it.period_value) || 1,
        list_price: parseFloat(it.list_price) || 0,
        // 공급단가는 소비자단가×(1−할인율/100) 으로 자동 계산
        unit_price: this._calcSupply(it),
        discount_rate: parseFloat(it.discount_rate) || 0,
        amount: this._calcAmount(it),
        note: it.note || null,
        custom_fields: it.custom_fields || null,
        product_name: it.product_id ? this._state.products.find(p => p.id == it.product_id)?.name : null,
      })).filter(it => it.product_id || it.description || it.unit_price > 0 || (it.custom_fields && Object.values(it.custom_fields).some(v => v !== ''))),
    })).filter(g => {
      // 자유글(rich) / 총 합계(total) 블럭: 항목이 없어도 항상 보존
      if (g.block_type === 'rich' || g.block_type === 'total') return true;
      // 그 외: 항목이 있거나, 단일 블럭이면 보존
      return g.items.length > 0 || this._state.groups.length === 1;
    });
  },

  async _save() {
    const customer_id = parseInt(document.getElementById('qe-customer').value);
    if (!customer_id) return UI.toast('고객사 선택 필수', 'error');
    const groups = this._collectGroups();
    const totalItems = groups.reduce((s, g) => s + g.items.length, 0);
    if (totalItems === 0) return UI.toast('항목을 1개 이상 입력', 'error');
    const body = {
      customer_id,
      contact_id: parseInt(document.getElementById('qe-contact').value) || null,
      valid_until: document.getElementById('qe-valid').value,
      currency: document.getElementById('qe-cur').value,
      memo: document.getElementById('qe-memo').value,
      vat_inclusive: document.getElementById('qe-vat').checked ? 1 : 0,
      groups,
    };
    try {
      if (this._state.isEdit) {
        await API.patch(`/api/quotes/${this._state.quoteId}`, body);
        UI.toast('수정 저장됨', 'success');
        // 화면 전환 없음 — 작성기 그대로 유지
      } else {
        const r = await API.post('/api/quotes', body);
        UI.toast(`견적 생성: ${r.quote_no}`, 'success');
        // 신규 → 수정 모드로 전환 (다음 저장은 PATCH로)
        this._state.isEdit = true;
        this._state.quoteId = r.id;
        // URL hash만 조용히 갱신 (화면 reload는 아님 — navigate 핸들러가 호출되지만 같은 모드라 재진입)
        // 작성기 상태를 보존하고 싶다면 history.replaceState 사용
        if (history.replaceState) history.replaceState(null, '', `#/quotes/${r.id}/edit`);
        // 헤더의 "← 목록"을 "← 상세"로 갱신 + 저장 버튼 유지
        UI.setTitle('견적 수정', `
          <a href="#/quotes/${r.id}" class="btn">← 상세</a>
          <button class="btn btn-primary" onclick="Views.quotes._save()">💾 저장</button>
        `);
      }
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  // 미리보기 HTML 빌드 (라이브 패널 + 새창에서 공통 사용)
  async _buildPreviewHtml() {
    const groups = this._collectGroups();
    if (!groups.length) return null;
    const body = {
      customer_id: parseInt(document.getElementById('qe-customer')?.value) || null,
      contact_id: parseInt(document.getElementById('qe-contact')?.value) || null,
      valid_until: document.getElementById('qe-valid')?.value,
      currency: document.getElementById('qe-cur')?.value,
      memo: document.getElementById('qe-memo')?.value,
      vat_inclusive: document.getElementById('qe-vat')?.checked ? 1 : 0,
      owner_user_id: Auth.user?.id || null,
      groups,
    };
    try {
      const res = await fetch('/api/quotes/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (Auth?.token || '') },
        body: JSON.stringify(body),
      });
      if (!res.ok) return null;
      return await res.text();
    } catch { return null; }
  },

  _vatLabel() {
    const ck = document.getElementById('qe-vat');
    if (!ck) return '';
    return ck.checked ? '(부가세포함)' : '(부가세별도)';
  },

  // 라이브 미리보기 패널 갱신 (디바운스 — 더 빠른 반응)
  _schedulePreview() {
    clearTimeout(this._previewTimer);
    this._previewTimer = setTimeout(() => this._refreshLivePreview(), 150);
  },
  async _refreshLivePreview() {
    const iframe = document.getElementById('qe-preview-frame');
    if (!iframe) return;
    const html = await this._buildPreviewHtml();
    if (!html) return;
    iframe.onload = () => { try { this._fitPreview(); } catch {} };
    iframe.srcdoc = html;
  },

  // 새창으로 풀사이즈 미리보기
  async _previewWindow() {
    const html = await this._buildPreviewHtml();
    if (!html) return UI.toast('미리볼 내용이 없습니다', 'error');
    const w = window.open('', 'quote-preview', 'width=900,height=1100,popup');
    if (w) { w.document.open(); w.document.write(html); w.document.close(); w.focus(); }
    else UI.toast('팝업이 차단되었습니다. 브라우저 팝업 허용을 확인하세요.', 'error');
  },

  // PDF로 저장 — 화면 밖 hidden iframe에서 print() 호출 (새창 없이 인쇄 다이얼로그만 표시)
  async _saveAsPDF() {
    const html = await this._buildPreviewHtml();
    if (!html) return UI.toast('미리볼 내용이 없습니다', 'error');
    // 기존 PDF iframe이 있으면 제거 (중복 방지)
    document.getElementById('qe-pdf-iframe')?.remove();
    const iframe = document.createElement('iframe');
    iframe.id = 'qe-pdf-iframe';
    iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1100px;border:0;background:#fff';
    document.body.appendChild(iframe);
    iframe.onload = () => {
      setTimeout(() => {
        try {
          iframe.contentWindow.focus();
          iframe.contentWindow.print();
        } catch (e) { UI.toast('인쇄 호출 실패: ' + e.message, 'error'); }
        // 인쇄 다이얼로그 종료 후 iframe 제거
        setTimeout(() => iframe.remove(), 2500);
      }, 250);
    };
    iframe.srcdoc = html;
  },

  async _saveAsTemplate() {
    const groups = this._collectGroups();
    const items = groups.flatMap(g => g.items);
    if (!items.length) return UI.toast('저장할 항목이 없습니다', 'error');
    const name = prompt('견적 템플릿 이름?');
    if (!name) return;
    const description = prompt('설명 (선택)') || '';
    try {
      const r = await API.post('/api/quote-templates', { name, description, items });
      UI.toast(`견적 템플릿 저장됨 (#${r.id})`, 'success');
      const tpls = await API.get('/api/quote-templates');
      this._state.templates = tpls;
      const sel = document.getElementById('qe-tpl');
      sel.innerHTML = `<option value="">📋 견적 템플릿 불러오기...</option>` +
        tpls.map(t => `<option value="${t.id}">${UI.esc(t.name)} (${t.item_count}항목)</option>`).join('');
    } catch (e) { UI.toast(e.message, 'error'); }
  },

  async _sendMail(quoteId) {
    const q = await API.get(`/api/quotes/${quoteId}`);
    const templates = await API.get('/api/emails/templates');
    const tpl = templates.find(t => t.scenario === 'quote') || templates[0];
    const firstItem = q.items[0];
    const subject = (tpl?.subject || `[${q.company}] 견적서 (${q.quote_no})`)
      .replace(/\{\{회사\}\}/g, q.company || '')
      .replace(/\{\{고객명\}\}/g, q.contact_name || '담당자')
      .replace(/\{\{제품명\}\}/g, firstItem?.product_name || firstItem?.description || '')
      .replace(/\{\{견적번호\}\}/g, q.quote_no);
    const body = (tpl?.body || '')
      .replace(/\{\{회사\}\}/g, q.company || '')
      .replace(/\{\{고객명\}\}/g, q.contact_name || '담당자')
      .replace(/\{\{담당자\}\}/g, q.owner_name || '담당자')
      .replace(/\{\{제품명\}\}/g, firstItem?.product_name || firstItem?.description || '')
      .replace(/\{\{견적번호\}\}/g, q.quote_no)
      .replace(/\{\{유효기간\}\}/g, q.valid_until || '')
      .replace(/\{\{합계\}\}/g, fmt.krw(q.total));

    UI.modal({
      title: `✉️ 견적 메일 발송 — ${q.quote_no}`,
      wide: true,
      body: `
        <div class="field"><label>받는 사람</label><input id="m-to" class="input" value="${UI.esc(q.contact_email || '')}"></div>
        <div class="field"><label>제목</label><input id="m-subj" class="input" value="${UI.esc(subject)}"></div>
        <div class="field"><label>본문</label><textarea id="m-body" class="textarea" style="min-height:240px">${UI.esc(body)}</textarea></div>
        <div class="muted text-sm">발송하면 견적 상태가 "발송"으로 변경되며 항목 수정/삭제가 잠깁니다.</div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.quotes._submitMail(${quoteId}, ${q.customer_id}, ${q.contact_id || 'null'})">발송</button>`
    });
  },

  async _submitMail(quoteId, customerId, contactId) {
    const body = {
      customer_id: customerId,
      contact_id: contactId,
      quote_id: quoteId,
      to_email: document.getElementById('m-to').value.trim(),
      subject: document.getElementById('m-subj').value,
      body: document.getElementById('m-body').value,
    };
    if (!body.to_email) return UI.toast('수신자 필수', 'error');
    await API.post('/api/emails/send', body);
    UI.closeModal(); UI.toast('메일 발송됨', 'success'); this.detail(quoteId);
  },
};
