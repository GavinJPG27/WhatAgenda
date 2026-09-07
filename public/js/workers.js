(function () {
  const form = document.getElementById('add-worker-form');
  const nameInput = document.getElementById('worker-name');
  const container = document.querySelector('main.container');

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

  function bindToggle(input) {
    input.addEventListener('change', async () => {
      input.disabled = true;
      try {
        const res = await fetch(`/api/workers/${input.dataset.id}/toggle`, { method: 'POST' });
        if (!res.ok) {
          alert('No se pudo actualizar la disponibilidad');
          input.checked = !input.checked;
          return;
        }
        const worker = await res.json();
        const label = input.closest('.switch').querySelector('.switch-label');
        label.textContent = worker.active ? 'Disponible' : 'No disponible';
      } finally {
        input.disabled = false;
      }
    });
  }

  document.querySelectorAll('.worker-toggle').forEach(bindToggle);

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
      const worker = await res.json();

      let list = container.querySelector('#worker-list');
      if (!list) {
        container.querySelector('.empty')?.remove();
        list = document.createElement('ul');
        list.id = 'worker-list';
        list.className = 'worker-list';
        container.appendChild(list);
      }

      const li = document.createElement('li');
      li.className = 'worker-row';
      li.dataset.id = worker.id;
      li.innerHTML = `
        <div class="worker-row-main">
          <span class="avatar ${avatarClassFor(worker.name)}">${escapeHtml(initialsFor(worker.name))}</span>
          <span class="worker-name">${escapeHtml(worker.name)}</span>
        </div>
        <label class="switch">
          <input type="checkbox" class="worker-toggle" data-id="${worker.id}" checked>
          <span class="switch-track"><span class="switch-thumb"></span></span>
          <span class="switch-label">Disponible</span>
        </label>
      `;
      list.appendChild(li);
      bindToggle(li.querySelector('.worker-toggle'));

      nameInput.value = '';
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
