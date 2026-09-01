(function () {
  const page = document.querySelector('.chat-page');
  const contactId = page.dataset.contactId;

  const form = document.getElementById('send-form');
  const input = document.getElementById('send-text');
  const toggleBtn = document.getElementById('toggle-ai-btn');
  const messageList = document.getElementById('message-list');

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function appendMessage(message) {
    const li = document.createElement('li');
    li.className = `message message-${message.direction} sender-${message.sender}`;
    li.innerHTML = `
      <div class="message-body">${escapeHtml(message.body)}</div>
      <div class="message-meta">${message.sender} · ${new Date(message.created_at).toLocaleString('es-MX')}</div>
    `;
    messageList.appendChild(li);
    li.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  const events = new EventSource('/api/events');
  events.addEventListener('message', (e) => {
    const payload = JSON.parse(e.data);
    if (String(payload.contact.id) === String(contactId)) {
      appendMessage(payload.message);
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;

    form.querySelector('button').disabled = true;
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
      window.location.reload();
    } finally {
      form.querySelector('button').disabled = false;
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
      window.location.reload();
    } finally {
      toggleBtn.disabled = false;
    }
  });
})();
