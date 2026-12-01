(function () {
  const root = document.getElementById('user-list-root');
  const addBtn = document.getElementById('user-add-btn');
  const modal = document.getElementById('user-modal');
  const title = document.getElementById('user-modal-title');
  const form = document.getElementById('user-form');
  const nameInput = document.getElementById('user-name');
  const usernameInput = document.getElementById('user-username');
  const roleSelect = document.getElementById('user-role');
  const passwordInput = document.getElementById('user-password');
  const passwordLabel = document.getElementById('user-password-label');
  const activeWrap = document.getElementById('user-active-wrap');
  const activeInput = document.getElementById('user-active');
  const errorEl = document.getElementById('user-error');

  const ROLE_LABELS = { admin: 'Administrador', operator: 'Operador' };
  let users = window.__USERS__ || [];
  let editingId = null;

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function render() {
    root.innerHTML = `<ul class="worker-list">${users.map((u) => `
      <li class="worker-row${u.active ? '' : ' is-inactive'}">
        <div class="worker-row-main">
          <div class="chat-row-text">
            <span class="worker-name">${escapeHtml(u.name)}${u.id === window.__CURRENT_USER_ID__ ? ' (tú)' : ''}</span>
            <span class="row-subtext">@${escapeHtml(u.username)}${u.active ? '' : ' · desactivado'}</span>
          </div>
        </div>
        <div class="row-actions">
          <span class="badge ${u.role === 'admin' ? 'badge-service' : 'badge-ai'}">${ROLE_LABELS[u.role]}</span>
          <button type="button" class="cal-btn user-edit" data-id="${u.id}">Editar</button>
        </div>
      </li>`).join('')}</ul>`;
  }

  function openModal(user) {
    editingId = user ? user.id : null;
    form.reset();
    errorEl.hidden = true;
    title.textContent = user ? 'Editar usuario' : 'Nuevo usuario';
    nameInput.value = user ? user.name : '';
    usernameInput.value = user ? user.username : '';
    usernameInput.disabled = Boolean(user);
    roleSelect.value = user ? user.role : 'operator';
    activeInput.checked = user ? user.active : true;
    activeWrap.hidden = !user;
    passwordInput.required = !user;
    passwordLabel.textContent = user ? 'Nueva contraseña (déjala vacía para no cambiarla)' : 'Contraseña (mínimo 8 caracteres)';
    modal.hidden = false;
    nameInput.focus();
  }

  function closeModal() {
    modal.hidden = true;
  }

  addBtn.addEventListener('click', () => openModal(null));
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('.user-edit');
    if (btn) openModal(users.find((u) => u.id === Number(btn.dataset.id)));
  });
  modal.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeModal));
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.hidden = true;
    const body = {
      name: nameInput.value.trim(),
      role: roleSelect.value,
      password: passwordInput.value || undefined,
    };
    if (editingId) body.active = activeInput.checked;
    else body.username = usernameInput.value.trim();

    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const res = await fetch(editingId ? `/api/users/${editingId}` : '/api/users', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        errorEl.textContent = data.error || 'No se pudo guardar';
        errorEl.hidden = false;
        return;
      }
      users = editingId ? users.map((u) => (u.id === data.id ? data : u)) : [...users, data];
      users.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      render();
      closeModal();
    } finally {
      button.disabled = false;
    }
  });

  render();
})();
