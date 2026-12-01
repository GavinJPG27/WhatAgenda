(function () {
  const form = document.getElementById('add-worker-form');
  const nameInput = document.getElementById('worker-name');
  const root = document.getElementById('worker-list-root');

  const modal = document.getElementById('worker-modal');
  const editForm = document.getElementById('worker-edit-form');
  const editName = document.getElementById('worker-edit-name');
  const editUsesBusiness = document.getElementById('worker-edit-uses-business');
  const editWeek = document.getElementById('worker-edit-week');
  const editError = document.getElementById('worker-edit-error');

  let workers = window.__WORKERS__ || [];
  let editingId = null;

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function avatarClassFor(name) {
    let sum = 0;
    for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
    return `avatar-${sum % 6}`;
  }

  function initialsFor(name) {
    return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  }

  function render() {
    if (workers.length === 0) {
      root.innerHTML = '<p class="empty">Todavía no hay trabajadores registrados.</p>';
      return;
    }
    root.innerHTML = `<ul class="worker-list">${workers.map((w) => `
      <li class="worker-row" data-id="${w.id}">
        <div class="worker-row-main">
          <span class="avatar ${avatarClassFor(w.name)}">${escapeHtml(initialsFor(w.name))}</span>
          <div class="chat-row-text">
            <span class="worker-name">${escapeHtml(w.name)}</span>
            <span class="row-subtext">${escapeHtml(w.schedule ? WeekEditor.summary(w.schedule) : 'Horario del negocio')}</span>
          </div>
        </div>
        <div class="row-actions">
          <button type="button" class="cal-btn worker-edit" data-id="${w.id}">Editar</button>
          <label class="switch">
            <input type="checkbox" class="worker-toggle" data-id="${w.id}" ${w.active ? 'checked' : ''}>
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="switch-label">${w.active ? 'Disponible' : 'No disponible'}</span>
          </label>
        </div>
      </li>`).join('')}</ul>`;
  }

  function replaceWorker(updated) {
    workers = workers.map((w) => (w.id === updated.id ? updated : w));
    render();
  }

  root.addEventListener('change', async (e) => {
    const input = e.target.closest('.worker-toggle');
    if (!input) return;
    input.disabled = true;
    const res = await fetch(`/api/workers/${input.dataset.id}/toggle`, { method: 'POST' });
    if (!res.ok) {
      alert('No se pudo actualizar la disponibilidad');
      input.checked = !input.checked;
      input.disabled = false;
      return;
    }
    replaceWorker(await res.json());
  });

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('.worker-edit');
    if (btn) openEdit(Number(btn.dataset.id));
  });

  function syncWeekVisibility() {
    editWeek.hidden = editUsesBusiness.checked;
  }
  editUsesBusiness.addEventListener('change', syncWeekVisibility);

  function openEdit(id) {
    const worker = workers.find((w) => w.id === id);
    if (!worker) return;
    editingId = id;
    editError.hidden = true;
    editName.value = worker.name;
    editUsesBusiness.checked = !worker.schedule;
    WeekEditor.render(editWeek, worker.schedule || window.__BUSINESS_HOURS__);
    syncWeekVisibility();
    modal.hidden = false;
    editName.focus();
  }

  function closeModal() {
    modal.hidden = true;
    editingId = null;
  }

  modal.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    editError.hidden = true;
    const button = editForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const res = await fetch(`/api/workers/${editingId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.value.trim(),
          schedule: editUsesBusiness.checked ? null : WeekEditor.read(editWeek),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        editError.textContent = data.error || 'No se pudo guardar';
        editError.hidden = false;
        return;
      }
      replaceWorker(data);
      closeModal();
    } finally {
      button.disabled = false;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;

    const submitBtn = form.querySelector('button');
    submitBtn.disabled = true;
    try {
      const res = await fetch('/api/workers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'No se pudo agregar el trabajador');
        return;
      }
      workers = [...workers, await res.json()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
      render();
      nameInput.value = '';
    } finally {
      submitBtn.disabled = false;
    }
  });

  render();
})();
