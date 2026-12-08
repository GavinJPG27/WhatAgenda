// conexion de eventos en vivo compartida por todas las paginas del panel
(function () {
  window.appEvents = new EventSource('/api/events');

  const banner = document.getElementById('whatsapp-banner');
  let disconnectTimer = null;

  // muestra el aviso solo si la desconexion dura mas de unos segundos (evita parpadeos al reconectar)
  function applyStatus(status) {
    clearTimeout(disconnectTimer);
    if (status === 'open') {
      banner.hidden = true;
      return;
    }
    disconnectTimer = setTimeout(() => { banner.hidden = false; }, 8000);
  }

  if (window.__WHATSAPP_STATUS__ !== 'open') banner.hidden = false;
  window.appEvents.addEventListener('whatsapp-status', (e) => applyStatus(JSON.parse(e.data).status));

  setupPush().catch(() => {});

  document.addEventListener('click', (e) => {
    document.querySelectorAll('.nav-menu[open]').forEach((menu) => {
      if (!menu.contains(e.target)) menu.removeAttribute('open');
    });
  });

  // campana para activar o desactivar las notificaciones push en este dispositivo
  async function setupPush() {
    const button = document.getElementById('push-toggle');
    if (!button || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;

    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;

    const post = (url, body) => fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });

    async function render() {
      const sub = await registration.pushManager.getSubscription();
      const on = Boolean(sub) && Notification.permission === 'granted';
      button.textContent = on ? '🔔' : '🔕';
      button.setAttribute('aria-pressed', String(on));
      button.title = on ? 'Notificaciones activadas en este dispositivo (toca para desactivar)' : 'Activar notificaciones en este dispositivo';
      button.hidden = false;
      // reenvia la suscripcion por si el servidor la perdio
      if (on) post('/api/push/subscribe', sub.toJSON());
    }

    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const current = await registration.pushManager.getSubscription();
        if (current) {
          await post('/api/push/unsubscribe', { endpoint: current.endpoint });
          await current.unsubscribe();
        } else {
          const permission = await Notification.requestPermission();
          if (permission !== 'granted') {
            alert('Las notificaciones están bloqueadas. Actívalas en los ajustes del navegador para este sitio.');
            return;
          }
          const keyRes = await fetch('/api/push/public-key');
          if (!keyRes.ok) throw new Error('El servidor no tiene las notificaciones disponibles');
          const { publicKey } = await keyRes.json();
          const sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(publicKey) });
          const res = await post('/api/push/subscribe', sub.toJSON());
          if (!res.ok) throw new Error((await res.json()).error || 'No se pudo guardar la suscripción');
          post('/api/push/test');
        }
      } catch (err) {
        alert('No se pudieron cambiar las notificaciones: ' + err.message);
      } finally {
        button.disabled = false;
        render();
      }
    });

    // al salir, este dispositivo deja de recibir avisos de esta cuenta
    const logoutForm = button.closest('form');
    logoutForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sub = await registration.pushManager.getSubscription().catch(() => null);
      if (sub) await post('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
      if (sub) await sub.unsubscribe().catch(() => {});
      logoutForm.submit();
    });

    render();
  }

  function base64ToBytes(base64) {
    const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
  }
})();
