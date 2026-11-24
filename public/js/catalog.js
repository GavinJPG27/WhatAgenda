(function () {
  const addToggleBtn = document.getElementById('catalog-add-toggle');
  const addCancelBtn = document.getElementById('catalog-add-cancel');
  const form = document.getElementById('add-catalog-form');
  const typeSelect = document.getElementById('catalog-type');
  const nameInput = document.getElementById('catalog-name');
  const priceInput = document.getElementById('catalog-price');
  const durationWrap = document.getElementById('catalog-duration-wrap');
  const durationInput = document.getElementById('catalog-duration');
  const container = document.querySelector('main.container');

  function openForm() {
    form.hidden = false;
    addToggleBtn.hidden = true;
    nameInput.focus();
  }

  function closeForm() {
    form.hidden = true;
    addToggleBtn.hidden = false;
    form.reset();
    updateDurationVisibility();
  }

  addToggleBtn.addEventListener('click', openForm);
  addCancelBtn.addEventListener('click', closeForm);

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function updateDurationVisibility() {
    durationWrap.hidden = typeSelect.value !== 'service';
  }
  typeSelect.addEventListener('change', updateDurationVisibility);
  updateDurationVisibility();

  function bindToggle(input) {
    input.addEventListener('change', async () => {
      input.disabled = true;
      try {
        const res = await fetch(`/api/catalog/${input.dataset.id}/toggle`, { method: 'POST' });
        if (!res.ok) {
          alert('No se pudo actualizar el estado');
          input.checked = !input.checked;
          return;
        }
        const item = await res.json();
        const label = input.closest('.switch').querySelector('.switch-label');
        label.textContent = item.active ? 'Activo' : 'Inactivo';
      } finally {
        input.disabled = false;
      }
    });
  }

  document.querySelectorAll('.catalog-toggle').forEach(bindToggle);

  function buildRow(item) {
    const li = document.createElement('li');
    li.className = 'catalog-row';
    li.dataset.id = item.id;
    const isService = item.type === 'service';
    li.innerHTML = `
      <div class="catalog-row-main">
        <span class="badge ${isService ? 'badge-service' : 'badge-product'}">${isService ? 'Servicio' : 'Producto'}</span>
        <span class="catalog-name">${escapeHtml(item.name)}</span>
      </div>
      <div class="catalog-row-meta">
        <span class="catalog-price">$${Number(item.price).toFixed(2)}</span>
        ${item.duration_minutes ? `<span class="catalog-duration">${item.duration_minutes} min</span>` : ''}
        <label class="switch">
          <input type="checkbox" class="catalog-toggle" data-id="${item.id}" checked>
          <span class="switch-track"><span class="switch-thumb"></span></span>
          <span class="switch-label">Activo</span>
        </label>
      </div>
    `;
    return li;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;

    const submitBtn = form.querySelector('[type="submit"]');
    submitBtn.disabled = true;
    try {
      const res = await fetch('/api/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: typeSelect.value,
          name,
          price: priceInput.value,
          durationMinutes: typeSelect.value === 'service' ? durationInput.value : null,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'No se pudo agregar');
        return;
      }
      const item = await res.json();

      let list = container.querySelector('#catalog-list');
      if (!list) {
        container.querySelector('.empty')?.remove();
        list = document.createElement('ul');
        list.id = 'catalog-list';
        list.className = 'catalog-list';
        container.appendChild(list);
      }

      const li = buildRow(item);
      list.appendChild(li);
      bindToggle(li.querySelector('.catalog-toggle'));

      closeForm();
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
