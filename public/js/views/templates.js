window.Views = window.Views || {};

Views.templates = {
  async render() {
    UI.setTitle('메일 템플릿', `<button class="btn btn-primary" onclick="Views.templates.openCreate()">+ 템플릿 추가</button>`);
    await this.load();
  },

  async load() {
    const list = await API.get('/api/emails/templates');
    document.getElementById('view').innerHTML = list.length === 0 ? UI.empty('템플릿이 없습니다.', '📝') : `
      <div class="grid cols-2">
        ${list.map(t => `
          <div class="card">
            <div class="card-h">
              <span><span class="badge badge-blue">${UI.esc(t.scenario)}</span> <b>${UI.esc(t.name)}</b></span>
              <div>
                <button class="btn btn-sm" onclick='Views.templates.openEdit(${t.id})'>수정</button>
                <button class="btn btn-sm btn-danger" onclick="Views.templates.del(${t.id})">×</button>
              </div>
            </div>
            <div class="card-pad">
              <div class="muted text-sm">제목</div>
              <div class="text-bold mb-3">${UI.esc(t.subject)}</div>
              <div class="muted text-sm">본문</div>
              <pre style="background:#f9fafb;padding:12px;border-radius:6px;font-family:'Segoe UI',sans-serif;font-size:12px;white-space:pre-wrap;max-height:200px;overflow:auto;border:1px solid var(--gray-200)">${UI.esc(t.body)}</pre>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  },

  openCreate() { this._form({}); },
  async openEdit(id) {
    const list = await API.get('/api/emails/templates');
    const t = list.find(x => x.id === id);
    this._form(t);
  },

  _form(t) {
    const isEdit = !!t.id;
    UI.modal({
      title: isEdit ? `템플릿 수정 — ${UI.esc(t.name)}` : '템플릿 추가',
      wide: true,
      body: `
        <div class="row-2">
          <div class="field"><label>이름 *</label><input id="tp-name" class="input" value="${UI.esc(t.name || '')}"></div>
          <div class="field"><label>시나리오</label>
            <select id="tp-sc" class="select">
              <option value="intro" ${t.scenario === 'intro' ? 'selected' : ''}>첫 인사</option>
              <option value="document" ${t.scenario === 'document' ? 'selected' : ''}>자료 전달</option>
              <option value="quote" ${t.scenario === 'quote' ? 'selected' : ''}>견적 발송</option>
              <option value="remind" ${t.scenario === 'remind' ? 'selected' : ''}>리마인드</option>
            </select>
          </div>
        </div>
        <div class="field"><label>제목 *</label><input id="tp-subj" class="input" value="${UI.esc(t.subject || '')}"></div>
        <div class="field"><label>본문 *</label><textarea id="tp-body" class="textarea" style="min-height:240px">${UI.esc(t.body || '')}</textarea></div>
        <div class="muted text-sm">치환변수: {{회사}}, {{고객명}}, {{담당자}}, {{제품명}}, {{견적번호}}, {{유효기간}}, {{합계}}, {{다운로드링크}}</div>
      `,
      footer: `<button class="btn" data-close>취소</button>
        <button class="btn btn-primary" onclick="Views.templates._save(${t.id || 'null'})">${isEdit ? '저장' : '추가'}</button>`
    });
  },

  async _save(id) {
    const body = {
      name: document.getElementById('tp-name').value.trim(),
      scenario: document.getElementById('tp-sc').value,
      subject: document.getElementById('tp-subj').value.trim(),
      body: document.getElementById('tp-body').value,
    };
    if (!body.name || !body.subject || !body.body) return UI.toast('이름/제목/본문 필수', 'error');
    if (id) await API.patch(`/api/emails/templates/${id}`, body);
    else    await API.post(`/api/emails/templates`, body);
    UI.closeModal(); UI.toast('저장됨', 'success'); this.load();
  },

  async del(id) {
    if (!await UI.confirm('템플릿을 삭제하시겠습니까?')) return;
    await API.del(`/api/emails/templates/${id}`); UI.toast('삭제됨', 'success'); this.load();
  },
};
