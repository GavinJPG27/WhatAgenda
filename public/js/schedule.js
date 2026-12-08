(function () {
  const form = document.getElementById('schedule-form');
  const editor = document.getElementById('business-week');
  const status = document.getElementById('schedule-status');

  const holidayForm = document.getElementById('holiday-form');
  const holidayDate = document.getElementById('holiday-date');
  const holidayName = document.getElementById('holiday-name');
  const holidayList = document.getElementById('holiday-list');
  const holidayStatus = document.getElementById('holiday-status');

  let holidays = window.__HOLIDAYS__ || [];

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function showStatus(el, text, isError) {
    el.textContent = text;
    el.classList.toggle('is-error', Boolean(isError));
    el.hidden = false;
  }

  async function putJson(url, body) {
    const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: res.ok, data: await res.json().catch(() => ({})) };
  }

  WeekEditor.render(editor, window.__BUSINESS_HOURS__);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const { ok, data } = await putJson('/api/settings/business-hours', WeekEditor.read(editor));
      if (!ok) return showStatus(status, data.error || 'No se pudo guardar el horario', true);
      WeekEditor.render(editor, data);
      showStatus(status, 'Horario guardado');
    } finally {
      button.disabled = false;
    }
  });

  function formatDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function renderHolidays() {
    const today = new Date().toISOString().slice(0, 10);
    if (holidays.length === 0) {
      holidayList.innerHTML = '<li class="holiday-empty">No hay días festivos registrados.</li>';
      return;
    }
    holidayList.innerHTML = holidays.map((h) => `
      <li class="holiday-row${h.date < today ? ' is-past' : ''}">
        <span class="holiday-date">${escapeHtml(formatDate(h.date))}</span>
        <span class="holiday-name">${escapeHtml(h.name || '')}</span>
        <button type="button" class="cal-btn cal-btn-danger holiday-remove" data-date="${h.date}">Quitar</button>
      </li>`).join('');
  }

  async function saveHolidays(next) {
    const { ok, data } = await putJson('/api/settings/holidays', next);
    if (!ok) {
      showStatus(holidayStatus, data.error || 'No se pudo guardar', true);
      return false;
    }
    holidays = data;
    holidayStatus.hidden = true;
    renderHolidays();
    return true;
  }

  holidayForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = holidayForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const saved = await saveHolidays([...holidays, { date: holidayDate.value, name: holidayName.value.trim() }]);
      if (saved) holidayForm.reset();
    } finally {
      button.disabled = false;
    }
  });

  holidayList.addEventListener('click', (e) => {
    const btn = e.target.closest('.holiday-remove');
    if (btn) saveHolidays(holidays.filter((h) => h.date !== btn.dataset.date));
  });

  renderHolidays();
})();
