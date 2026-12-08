(function () {
  const page = document.querySelector('.chat-page');
  const contactId = page.dataset.contactId;

  const form = document.getElementById('send-form');
  const input = document.getElementById('send-text');
  const toggleBtn = document.getElementById('toggle-ai-btn');
  const messageList = document.getElementById('message-list');
  const banner = document.getElementById('attention-banner');
  const resolveBtn = document.getElementById('resolve-alert-btn');

  const SENDER_LABELS = { contact: 'Cliente', ai: 'Bot', human: 'Persona' };
  const TYPE_ICONS = { audio: '🎤 ' };

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function appendMessage(message) {
    const li = document.createElement('li');
    li.className = `message message-${message.direction} sender-${message.sender}`;
    const icon = TYPE_ICONS[message.message_type] || '';
    li.innerHTML = `
      <div class="message-body">${icon}${escapeHtml(message.body)}</div>
      <div class="message-meta">${SENDER_LABELS[message.sender] || message.sender}${message.message_type === 'audio' ? ' · audio transcrito' : ''} · ${new Date(message.created_at).toLocaleString('es-MX')}</div>
    `;
    messageList.appendChild(li);
    return li;
  }

  // pinta el boton de IA y el aviso de atencion segun el contacto
  function renderContact(contact) {
    let text;
    if (contact.ai_active) {
      text = 'IA activa (clic para pausar)';
    } else if (contact.ai_enabled && contact.ai_paused_until) {
      const until = new Date(contact.ai_paused_until).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
      text = `IA pausada hasta ${until} (clic para reactivar)`;
    } else {
      text = 'IA pausada (clic para reactivar)';
    }
    toggleBtn.textContent = text;
    toggleBtn.className = `badge ${contact.ai_active ? 'badge-ai' : 'badge-human'}`;
    banner.hidden = !contact.needs_attention;
  }

  async function refreshContact() {
    const res = await fetch('/api/chats');
    if (!res.ok) return;
    const contact = (await res.json()).find((c) => String(c.id) === String(contactId));
    if (contact) renderContact(contact);
  }

  (window.__MESSAGES__ || []).forEach(appendMessage);
  messageList.lastElementChild?.scrollIntoView({ block: 'end' });
  renderContact(window.__CONTACT__);

  const events = window.appEvents;
  events.addEventListener('message', (e) => {
    const payload = JSON.parse(e.data);
    if (String(payload.contact.id) !== String(contactId)) return;
    appendMessage(payload.message).scrollIntoView({ behavior: 'smooth', block: 'end' });
    refreshContact();
  });
  events.addEventListener('contact', (e) => {
    const payload = JSON.parse(e.data);
    if (String(payload.contact.id) === String(contactId)) renderContact(payload.contact);
  });

  // --- lealtad ---
  const loyaltyProgress = document.getElementById('loyalty-progress');
  const loyaltyToggleBtn = document.getElementById('loyalty-toggle-btn');
  const loyaltyRewards = document.getElementById('loyalty-rewards');
  const referralForm = document.getElementById('referral-form');
  const referralInput = document.getElementById('referral-input');
  const referralOptions = document.getElementById('referral-options');
  const referralInfo = document.getElementById('referral-info');
  let referralLookup = new Map();

  function renderLoyalty(summary) {
    loyaltyToggleBtn.textContent = summary.enabled ? 'Desactivar' : 'Activar programa';
    loyaltyToggleBtn.classList.toggle('cal-btn-primary', !summary.enabled);
    loyaltyProgress.textContent = summary.enabled
      ? `${summary.visits} de ${summary.visitsRequired} visitas para su premio`
      : 'Programa no activo para este cliente';

    loyaltyRewards.innerHTML = summary.rewards.map((r) => `
      <span class="reward-chip">${escapeHtml(r.label)}${r.appointmentId ? ' · apartado para su próxima cita' : ' · disponible'}</span>
    `).join('');

    referralInfo.hidden = !summary.referredBy;
    if (summary.referredBy) referralInfo.textContent = `Recomendado por ${summary.referredBy.name}`;
    referralForm.hidden = !summary.referralEnabled || Boolean(summary.referredBy);
  }

  async function loadLoyalty() {
    const res = await fetch(`/api/chats/${contactId}/loyalty`);
    if (res.ok) renderLoyalty(await res.json());
  }

  async function toggleLoyalty() {
    const res = await fetch(`/api/chats/${contactId}/loyalty/toggle`, { method: 'POST' });
    if (!res.ok) return alert('No se pudo cambiar el programa de lealtad');
    renderLoyalty(await res.json());
  }

  loyaltyToggleBtn.addEventListener('click', toggleLoyalty);

  referralInput.addEventListener('focus', async () => {
    if (referralLookup.size) return;
    const res = await fetch('/api/chats');
    if (!res.ok) return;
    const contacts = (await res.json()).filter((c) => String(c.id) !== String(contactId));
    referralOptions.innerHTML = contacts.map((c) => {
      const label = `${c.display_name || c.phone_number || 'Sin nombre'}${c.phone_number ? ` — ${c.phone_number}` : ''}`;
      referralLookup.set(label, c.id);
      return `<option value="${escapeHtml(label)}"></option>`;
    }).join('');
  });

  referralForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const referrerId = referralLookup.get(referralInput.value.trim());
    if (!referrerId) return alert('Elige un cliente de la lista');
    const res = await fetch(`/api/chats/${contactId}/referral`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referrerId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return alert(data.error || 'No se pudo guardar');
    renderLoyalty(data);
  });

  loadLoyalty();
  window.appEvents.addEventListener('appointment', (e) => {
    const payload = JSON.parse(e.data);
    if (payload.contact && String(payload.contact.id) === String(contactId)) loadLoyalty();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;

    // comando interno: no se manda al cliente
    if (text.toLowerCase() === '/lealtad') {
      input.value = '';
      await toggleLoyalty();
      return;
    }

    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const res = await fetch(`/api/chats/${contactId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'No se pudo enviar el mensaje');
        return;
      }
      input.value = '';
      refreshContact();
    } finally {
      button.disabled = false;
    }
  });

  toggleBtn.addEventListener('click', async () => {
    toggleBtn.disabled = true;
    try {
      const res = await fetch(`/api/chats/${contactId}/toggle-ai`, { method: 'POST' });
      if (!res.ok) {
        alert('No se pudo cambiar el estado de la IA');
        return;
      }
      renderContact(await res.json());
    } finally {
      toggleBtn.disabled = false;
    }
  });

  resolveBtn.addEventListener('click', async () => {
    resolveBtn.disabled = true;
    try {
      const res = await fetch(`/api/chats/${contactId}/resolve-alert`, { method: 'POST' });
      if (!res.ok) {
        alert('No se pudo quitar la alerta');
        return;
      }
      renderContact(await res.json());
    } finally {
      resolveBtn.disabled = false;
    }
  });
})();
