(function () {
  const form = document.getElementById('loyalty-form');
  const el = form.elements;
  const status = document.getElementById('loyalty-status');
  const example = document.getElementById('loyalty-example');
  const referralFields = document.getElementById('referral-fields');

  function updateExample() {
    const visits = Number(el.visitsRequired.value) || 0;
    const percent = Number(el.rewardPercent.value) || 0;
    const reward = percent >= 100 ? 'gratis' : `con ${percent}% de descuento`;
    example.textContent = `Ejemplo: al completar ${visits} cortes, el corte número ${visits + 1} es ${reward}.`;
  }

  function updateReferral() {
    referralFields.hidden = !el.referralEnabled.checked;
  }

  ['visitsRequired', 'rewardPercent'].forEach((name) => el[name].addEventListener('input', updateExample));
  el.referralEnabled.addEventListener('change', updateReferral);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const res = await fetch('/api/settings/loyalty', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitsRequired: el.visitsRequired.value,
          rewardPercent: el.rewardPercent.value,
          referralEnabled: el.referralEnabled.checked,
          referrerPercent: el.referrerPercent.value,
          referredPercent: el.referredPercent.value,
          notifyClient: el.notifyClient.checked,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        status.textContent = data.error || 'No se pudo guardar';
        status.classList.add('is-error');
      } else {
        Object.entries(data).forEach(([key, value]) => {
          if (el[key] && el[key].type === 'number') el[key].value = value;
        });
        updateExample();
        status.textContent = 'Guardado';
        status.classList.remove('is-error');
      }
      status.hidden = false;
    } finally {
      button.disabled = false;
    }
  });

  updateExample();
  updateReferral();
})();
