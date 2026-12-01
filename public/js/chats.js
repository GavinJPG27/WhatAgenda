(function () {
  const root = document.getElementById('chat-list-root');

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

  // etiqueta del estado de la IA: activa, pausada o pausada temporalmente
  function aiBadge(c) {
    if (c.ai_active) return '<span class="badge badge-ai">IA activa</span>';
    if (c.ai_enabled && c.ai_paused_until) {
      const until = new Date(c.ai_paused_until).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' });
      return `<span class="badge badge-human">IA pausada hasta ${escapeHtml(until)}</span>`;
    }
    return '<span class="badge badge-human">IA pausada</span>';
  }

  function render(contacts) {
    if (contacts.length === 0) {
      root.innerHTML = '<p class="empty">Todavía no hay conversaciones. Mándale un mensaje al número de WhatsApp del bot para empezar.</p>';
      return;
    }

    root.innerHTML = `<ul class="chat-list">${contacts.map((c) => {
      const label = c.display_name || c.phone_number || c.jid || '?';
      return `
      <li>
        <a href="/chats/${c.id}" class="chat-row${c.needs_attention ? ' needs-attention' : ''}">
          <div class="chat-row-main">
            <span class="avatar ${avatarClassFor(label)}">${escapeHtml(initialsFor(label))}</span>
            <div class="chat-row-text">
              <span class="chat-name">${escapeHtml(c.display_name || c.phone_number || c.jid)}</span>
              <span class="chat-phone">${escapeHtml(c.phone_number || '')}</span>
            </div>
          </div>
          <div class="chat-row-meta">
            ${c.needs_attention ? '<span class="badge badge-alert">⚠ Requiere atención</span>' : ''}
            ${aiBadge(c)}
            ${c.last_message_at ? `<span class="chat-time">${new Date(c.last_message_at).toLocaleString('es-MX')}</span>` : ''}
          </div>
        </a>
      </li>`;
    }).join('')}</ul>`;

    const alertCount = contacts.filter((c) => c.needs_attention).length;
    const navLink = document.querySelector('.topnav a[href="/chats"]');
    let navBadge = document.getElementById('nav-alert-count');
    if (alertCount > 0) {
      if (!navBadge) {
        navBadge = document.createElement('span');
        navBadge.id = 'nav-alert-count';
        navBadge.className = 'nav-alert';
        navLink.append(' ', navBadge);
      }
      navBadge.textContent = alertCount;
    } else if (navBadge) {
      navBadge.remove();
    }
  }

  async function refresh() {
    const res = await fetch('/api/chats');
    if (!res.ok) return;
    render(await res.json());
  }

  render(window.__CONTACTS__ || []);

  const events = new EventSource('/api/events');
  events.addEventListener('message', refresh);
  events.addEventListener('contact', refresh);
})();
