(function () {
  const list = document.querySelector('.chat-list');
  const container = document.querySelector('main.container');

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function initialsFor(label) {
    return label.trim().replace(/^\+/, '').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  }

  function avatarClassFor(label) {
    let sum = 0;
    for (let i = 0; i < label.length; i++) sum += label.charCodeAt(i);
    return `avatar-${sum % 6}`;
  }

  function render(contacts) {
    if (contacts.length === 0) {
      container.querySelector('.empty, .chat-list')?.remove();
      container.insertAdjacentHTML('beforeend', '<p class="empty">Todavia no hay conversaciones. Mandale un mensaje al numero de WhatsApp del bot para empezar.</p>');
      return;
    }

    const html = contacts.map((c) => {
      const label = c.display_name || c.phone_number || c.jid || '?';
      return `
      <li>
        <a href="/chats/${c.id}" class="chat-row">
          <div class="chat-row-main">
            <span class="avatar ${avatarClassFor(label)}">${escapeHtml(initialsFor(label))}</span>
            <div class="chat-row-text">
              <span class="chat-name">${escapeHtml(c.display_name || c.phone_number || c.jid)}</span>
              <span class="chat-phone">${escapeHtml(c.phone_number || '')}</span>
            </div>
          </div>
          <div class="chat-row-meta">
            <span class="badge ${c.ai_enabled ? 'badge-ai' : 'badge-human'}">${c.ai_enabled ? 'IA activa' : 'IA pausada'}</span>
            ${c.last_message_at ? `<span class="chat-time">${new Date(c.last_message_at).toLocaleString('es-MX')}</span>` : ''}
          </div>
        </a>
      </li>
    `;
    }).join('');

    let ul = container.querySelector('.chat-list');
    if (!ul) {
      container.querySelector('.empty')?.remove();
      ul = document.createElement('ul');
      ul.className = 'chat-list';
      container.appendChild(ul);
    }
    ul.innerHTML = html;
  }

  async function refresh() {
    const res = await fetch('/api/chats');
    if (!res.ok) return;
    render(await res.json());
  }

  const events = new EventSource('/api/events');
  events.addEventListener('message', refresh);
})();
