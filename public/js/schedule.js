(function () {
  const form = document.getElementById('schedule-form');
  const editor = document.getElementById('business-week');
  const status = document.getElementById('schedule-status');

  WeekEditor.render(editor, window.__BUSINESS_HOURS__);

  function showStatus(text, isError) {
    status.textContent = text;
    status.classList.toggle('is-error', Boolean(isError));
    status.hidden = false;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const res = await fetch('/api/settings/business-hours', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(WeekEditor.read(editor)),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showStatus(data.error || 'No se pudo guardar el horario', true);
        return;
      }
      WeekEditor.render(editor, data);
      showStatus('Horario guardado');
    } finally {
      button.disabled = false;
    }
  });
})();
