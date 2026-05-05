/* 견적서 미리보기 팝업 */
window.QuotePreview = {
  // html(string) 또는 url(string) 중 하나로 미리보기
  showHtml(html, title = '견적서 미리보기') {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    this._show(url, title, () => URL.revokeObjectURL(url));
  },
  showUrl(url, title = '견적서 미리보기') {
    this._show(url, title);
  },
  _show(url, title, onClose) {
    UI.modal({
      title,
      wide: true,
      cardClass: 'preview',
      body: `<iframe id="preview-frame" src="${url}"></iframe>`,
      footer: `
        <button class="btn" onclick="QuotePreview.print()">🖨 PDF로 인쇄</button>
        <span class="spacer" style="flex:1"></span>
        <button class="btn" data-close>닫기</button>
      `,
      onClose,
    });
  },
  print() {
    const f = document.getElementById('preview-frame');
    if (!f) return;
    try { f.contentWindow.focus(); f.contentWindow.print(); }
    catch (e) { UI.toast('인쇄 호출 실패', 'error'); }
  },
  // 저장 전 데이터로 미리보기
  async fromBody(body, title) {
    const r = await fetch('/api/quotes/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (Auth?.token || '') },
      body: JSON.stringify(body),
    });
    if (!r.ok) { UI.toast('미리보기 실패', 'error'); return; }
    const html = await r.text();
    this.showHtml(html, title);
  },
  // 저장된 견적 미리보기
  async fromQuoteId(id) {
    // /api/quotes/:id/print 는 인증 미들웨어가 적용됨 — fetch로 가져와서 표시
    const r = await fetch(`/api/quotes/${id}/print`, {
      headers: { 'Authorization': 'Bearer ' + (Auth?.token || '') },
    });
    if (!r.ok) { UI.toast('미리보기 실패', 'error'); return; }
    const html = await r.text();
    this.showHtml(html, '견적서 미리보기');
  },
};

/* 서브 다이얼로그 (modal 위에 띄울 수 있음) */
window.UIDialog = {
  // 커스텀 컬럼 추가용 모달
  askCustomColumn() {
    return new Promise(resolve => {
      const dlg = document.createElement('div');
      dlg.className = 'sub-dialog';
      dlg.innerHTML = `
        <div class="sub-dialog-bg"></div>
        <div class="sub-dialog-card">
          <header>
            <h3>✨ 커스텀 컬럼 추가</h3>
            <button class="close" data-cancel>×</button>
          </header>
          <div class="body">
            <div class="muted text-sm mb-3">기본 컬럼 외에 자유 텍스트나 숫자를 입력받는 컬럼을 추가합니다.</div>
            <div class="field">
              <label>컬럼 이름 *</label>
              <input id="cc-label" class="input" placeholder="예: 우선순위, 담당자, 비고 2" autofocus>
            </div>
            <div class="field">
              <label>컬럼 타입</label>
              <div class="type-toggle">
                <label class="type-opt active" data-type="text">
                  <input type="radio" name="cc-type" value="text" checked>
                  <span class="ico">📝</span>
                  <div><b>텍스트</b><div class="muted text-sm">자유 입력 (예: 등급, 메모)</div></div>
                </label>
                <label class="type-opt" data-type="number">
                  <input type="radio" name="cc-type" value="number">
                  <span class="ico">🔢</span>
                  <div><b>숫자</b><div class="muted text-sm">정량 값 (예: 일수, 인원)</div></div>
                </label>
                <label class="type-opt" data-type="currency">
                  <input type="radio" name="cc-type" value="currency">
                  <span class="ico">💰</span>
                  <div><b>금액</b><div class="muted text-sm">통화 포맷 (예: 차액, 추가비용)</div></div>
                </label>
              </div>
            </div>
          </div>
          <footer>
            <button class="btn" data-cancel>취소</button>
            <button class="btn btn-primary" data-ok>추가</button>
          </footer>
        </div>
      `;
      document.body.appendChild(dlg);

      const finish = (val) => { dlg.remove(); resolve(val); };

      // 타입 토글
      dlg.querySelectorAll('.type-opt').forEach(opt => {
        opt.addEventListener('click', () => {
          dlg.querySelectorAll('.type-opt').forEach(o => o.classList.remove('active'));
          opt.classList.add('active');
          opt.querySelector('input[type="radio"]').checked = true;
        });
      });

      const submit = () => {
        const label = dlg.querySelector('#cc-label').value.trim();
        if (!label) {
          dlg.querySelector('#cc-label').focus();
          UI.toast('컬럼 이름을 입력하세요', 'error');
          return;
        }
        const type = dlg.querySelector('input[name="cc-type"]:checked').value;
        finish({ label, type });
      };

      dlg.addEventListener('click', e => {
        if (e.target.matches('[data-cancel]') || e.target.matches('.sub-dialog-bg')) finish(null);
        else if (e.target.matches('[data-ok]')) submit();
      });
      dlg.querySelector('#cc-label').addEventListener('keydown', e => {
        if (e.key === 'Enter') submit();
        if (e.key === 'Escape') finish(null);
      });

      setTimeout(() => dlg.querySelector('#cc-label').focus(), 50);
    });
  },
};

/* 공용 UI 유틸 */
const UI = {
  toast(message, type = '') {
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.textContent = message;
    document.getElementById('toast').appendChild(t);
    setTimeout(() => t.remove(), 2800);
  },

  modal({ title, body, footer, wide = false, cardClass = '', onClose }) {
    const m = document.getElementById('modal');
    const card = m.querySelector('.modal-card');
    card.classList.toggle('wide', !!wide);
    // 이전 추가 클래스 제거 후 신규 적용
    [...card.classList].forEach(c => { if (!['modal-card','wide'].includes(c)) card.classList.remove(c); });
    if (cardClass) cardClass.split(/\s+/).forEach(c => c && card.classList.add(c));
    document.getElementById('modal-title').textContent = title || '';
    const bodyEl = document.getElementById('modal-body');
    bodyEl.innerHTML = '';
    if (body instanceof Node) bodyEl.appendChild(body);
    else bodyEl.innerHTML = body || '';
    document.getElementById('modal-footer').innerHTML = footer || '';
    m.classList.remove('hidden');
    UI._modalOnClose = onClose;
  },

  closeModal() {
    document.getElementById('modal').classList.add('hidden');
    if (UI._modalOnClose) { try { UI._modalOnClose(); } catch {} }
    UI._modalOnClose = null;
  },

  confirm(msg) { return Promise.resolve(window.confirm(msg)); },

  setTitle(title, actions = '') {
    document.getElementById('page-title').textContent = title;
    document.getElementById('page-actions').innerHTML = actions;
  },

  empty(msg = '데이터가 없습니다.', icon = '📭') {
    return `<div class="empty"><div class="ico">${icon}</div>${msg}</div>`;
  },

  el(html) {
    const div = document.createElement('div');
    div.innerHTML = html.trim();
    return div.firstElementChild;
  },

  esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[c]));
  },
};

/* 전역 모달 닫기 */
document.addEventListener('click', e => {
  if (e.target.matches('[data-close]') || e.target.matches('.modal-bg')) UI.closeModal();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.getElementById('modal').classList.contains('hidden')) UI.closeModal();
});

/* 숫자 입력 — focus 시 0이면 비우고, blur 시 비어있으면 0 복원 */
document.addEventListener('focusin', e => {
  if (e.target.matches('input[type="number"]')) {
    if (e.target.value === '0' || parseFloat(e.target.value) === 0) {
      e.target.dataset.was = e.target.value;
      e.target.value = '';
    }
    // 전체 선택 (사용자가 바로 새 값 입력 가능)
    setTimeout(() => { try { e.target.select(); } catch {} }, 0);
  }
});
document.addEventListener('focusout', e => {
  if (e.target.matches('input[type="number"]')) {
    if (e.target.value === '' || e.target.value == null) {
      e.target.value = '0';
      e.target.dispatchEvent(new Event('input', { bubbles: true }));
      e.target.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
});
