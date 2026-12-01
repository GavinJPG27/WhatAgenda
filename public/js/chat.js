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

  const events = new EventSource('/api/events');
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

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;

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
