(function () {
  const page = document.querySelector('.chat-page');
  const contactId = page.dataset.contactId;

  const form = document.getElementById('send-form');
  const input = document.getElementById('send-text');
  const toggleBtn = document.getElementById('toggle-ai-btn');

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
