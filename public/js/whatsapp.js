(function () {
  const states = {
    open: document.getElementById('status-open'),
    qr: document.getElementById('status-qr'),
    waiting: document.getElementById('status-waiting'),
  };
  const qrImage = document.getElementById('qr-image');

  function show(name) {
    Object.entries(states).forEach(([key, el]) => {
      el.hidden = key !== name;
    });
  }

  function applyStatus(status, qrDataUrl) {
    if (status === 'open') {
      show('open');
      setTimeout(() => window.location.assign('/chats'), 900);
      return;
    }
    if (status === 'qr' && qrDataUrl) {
      qrImage.src = qrDataUrl;
      show('qr');
      return;
    }
    show('waiting');
  }

  applyStatus(window.__WHATSAPP_STATUS__, window.__WHATSAPP_QR_DATAURL__);

  const events = new EventSource('/api/events');
  events.addEventListener('whatsapp-status', (e) => {
    const payload = JSON.parse(e.data);
    applyStatus(payload.status, payload.qrDataUrl);
  });
})();
