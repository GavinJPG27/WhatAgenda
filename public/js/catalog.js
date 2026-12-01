(function () {
  const addToggleBtn = document.getElementById('catalog-add-toggle');
  const addCancelBtn = document.getElementById('catalog-add-cancel');
  const form = document.getElementById('add-catalog-form');
  const submitBtn = document.getElementById('catalog-submit');
  const typeSelect = document.getElementById('catalog-type');
  const nameInput = document.getElementById('catalog-name');
  const priceInput = document.getElementById('catalog-price');
  const durationWrap = document.getElementById('catalog-duration-wrap');
  const durationInput = document.getElementById('catalog-duration');
  const root = document.getElementById('catalog-list-root');

  let items = window.__CATALOG__ || [];
  let editingId = null;

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function updateDurationVisibility() {
    durationWrap.hidden = typeSelect.value !== 'service';
  }
  typeSelect.addEventListener('change', updateDurationVisibility);

  // abre el formulario; con item lo llena para editar
  function openForm(item) {
    editingId = item ? item.id : null;
    form.reset();
    if (item) {
      typeSelect.value = item.type;
      nameInput.value = item.name;
      priceInput.value = Number(item.price).toFixed(2);
      durationInput.value = item.duration_minutes || '';
    }
    submitBtn.textContent = item ? 'Guardar cambios' : 'Agregar';
    updateDurationVisibility();
    form.hidden = false;
    addToggleBtn.hidden = true;
    form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    nameInput.focus();
  }

  function closeForm() {
    form.hidden = true;
    addToggleBtn.hidden = false;
    editingId = null;
    form.reset();
    updateDurationVisibility();
  }

  addToggleBtn.addEventListener('click', () => openForm(null));
  addCancelBtn.addEventListener('click', closeForm);

  function render() {
    if (items.length === 0) {
      root.innerHTML = '<p class="empty">Todavía no hay productos ni servicios registrados.</p>';
      return;
    }
    root.innerHTML = `<ul class="catalog-list">${items.map((item) => {
      const isService = item.type === 'service';
      return `
      <li class="catalog-row" data-id="${item.id}">
        <div class="catalog-row-main">
          <span class="badge ${isService ? 'badge-service' : 'badge-product'}">${isService ? 'Servicio' : 'Producto'}</span>
          <span class="catalog-name">${escapeHtml(item.name)}</span>
        </div>
        <div class="catalog-row-meta">
          <span class="catalog-price">$${Number(item.price).toFixed(2)}</span>
          ${item.duration_minutes ? `<span class="catalog-duration">${item.duration_minutes} min</span>` : ''}
          <button type="button" class="cal-btn catalog-edit" data-id="${item.id}">Editar</button>
          <label class="switch">
            <input type="checkbox" class="catalog-toggle" data-id="${item.id}" ${item.active ? 'checked' : ''}>
            <span class="switch-track"><span class="switch-thumb"></span></span>
            <span class="switch-label">${item.active ? 'Activo' : 'Inactivo'}</span>
          </label>
        </div>
      </li>`;
    }).join('')}</ul>`;
  }

  function sortItems() {
    items.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'es'));
  }

  root.addEventListener('change', async (e) => {
    const input = e.target.closest('.catalog-toggle');
    if (!input) return;
    input.disabled = true;
    const res = await fetch(`/api/catalog/${input.dataset.id}/toggle`, { method: 'POST' });
    if (!res.ok) {
      alert('No se pudo actualizar el estado');
      input.checked = !input.checked;
      input.disabled = false;
      return;
    }
    const updated = await res.json();
    items = items.map((i) => (i.id === updated.id ? updated : i));
    render();
  });

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('.catalog-edit');
    if (btn) openForm(items.find((i) => i.id === Number(btn.dataset.id)));
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;

    submitBtn.disabled = true;
    try {
      const res = await fetch(editingId ? `/api/catalog/${editingId}` : '/api/catalog', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: typeSelect.value,
          name,
          price: priceInput.value,
          durationMinutes: typeSelect.value === 'service' ? durationInput.value : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(data.error || 'No se pudo guardar');
        return;
      }
      items = editingId ? items.map((i) => (i.id === data.id ? data : i)) : [...items, data];
      sortItems();
      render();
      closeForm();
    } finally {
      submitBtn.disabled = false;
    }
  });

  updateDurationVisibility();
  render();
})();
