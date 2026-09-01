(function () {
  const tz = window.BUSINESS_TZ || 'UTC';
  const content = document.getElementById('calendar-content');

  function dayKey(date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  }

  function dayLabel(date) {
    const label = new Intl.DateTimeFormat('es-MX', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(date);
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  function timeLabel(date) {
    return new Intl.DateTimeFormat('es-MX', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(date);
  }

  function render(appointments) {
    if (appointments.length === 0) {
      content.innerHTML = '<p class="empty">No hay citas confirmadas proximas.</p>';
      return;
    }

    const groups = new Map();
    for (const a of appointments) {
      const date = new Date(a.scheduled_at);
      const key = dayKey(date);
      if (!groups.has(key)) groups.set(key, { label: dayLabel(date), items: [] });
      groups.get(key).items.push(a);
    }

    const html = [...groups.values()].map((group) => `
      <section class="day-group">
        <h2 class="day-label">${group.label}</h2>
        <ul class="appointment-list">
          ${group.items.map((a) => `
            <li class="appointment-row">
              <span class="appointment-time">${timeLabel(new Date(a.scheduled_at))}</span>
              <span class="appointment-title">${a.title || 'Cita'}</span>
              <span class="appointment-contact">${a.display_name || a.phone_number || ''}</span>
              <span class="appointment-duration">${a.duration_minutes} min</span>
            </li>
          `).join('')}
        </ul>
      </section>
    `).join('');

    content.innerHTML = html;
  }

  async function refresh() {
    const res = await fetch('/api/appointments?status=confirmed&from=' + encodeURIComponent(new Date().toISOString()));
    if (!res.ok) return;
    render(await res.json());
  }

  const events = new EventSource('/api/events');
  events.addEventListener('appointment', refresh);
})();
