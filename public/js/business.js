(function () {
  const form = document.getElementById('business-form');
  const status = document.getElementById('business-status');
  const PROFILE_FIELDS = ['name', 'description', 'address', 'mapsUrl', 'phone', 'payments', 'policies', 'faqs', 'botInstructions'];

  function showStatus(text, isError) {
    status.textContent = text;
    status.classList.toggle('is-error', Boolean(isError));
    status.hidden = false;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const el = form.elements;
    const body = {
      profile: Object.fromEntries(PROFILE_FIELDS.map((f) => [f, el[f].value])),
      notifications: {
        confirmationEnabled: el.confirmationEnabled.checked,
        confirmationHours: el.confirmationHours.value,
        reminderEnabled: el.reminderEnabled.checked,
        reminderMinutes: el.reminderMinutes.value,
      },
    };

    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const res = await fetch('/api/settings/business', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return showStatus(data.error || 'No se pudo guardar', true);
      el.confirmationHours.value = data.notifications.confirmationHours;
      el.reminderMinutes.value = data.notifications.reminderMinutes;
      showStatus('Guardado');
    } finally {
      button.disabled = false;
    }
  });
})();
