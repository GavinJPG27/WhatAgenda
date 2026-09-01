const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const config = require('../config');
const sockState = require('./state');
const hub = require('../realtime/hub');
const { qrToDataUrl } = require('./qr');

const logger = pino({ level: 'silent' });

async function connect(onMessages) {
  const { state, saveCreds } = await useMultiFileAuthState(config.authDir);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({ version, auth: state, logger });
  sockState.setSock(sock);

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log('Escanea este QR con WhatsApp (Dispositivos vinculados):');
      qrcode.generate(qr, { small: true });

      sockState.setQr(qr);
      sockState.setStatus('qr');
      qrToDataUrl(qr)
        .then((qrDataUrl) => hub.emit('whatsapp-status', { status: 'qr', qrDataUrl }))
        .catch((err) => console.error('[whatsapp] No se pudo generar la imagen del QR:', err.message));
    }

    if (connection === 'open') {
      console.log('[whatsapp] Conectado.');
      sockState.setStatus('open');
      hub.emit('whatsapp-status', { status: 'open' });
    }

    if (connection === 'close') {
      sockState.setSock(null);
      sockState.setStatus('close');
      hub.emit('whatsapp-status', { status: 'close' });

      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;

      if (loggedOut) {
        console.log('[whatsapp] Sesion cerrada desde el telefono. Borra la carpeta auth/ y vuelve a escanear el QR.');
        try {
          fs.rmSync(config.authDir, { recursive: true, force: true });
        } catch (err) {
          console.error('[whatsapp] No se pudo limpiar auth/:', err.message);
        }
        return;
      }

      console.log('[whatsapp] Conexion cerrada, reintentando en 3s...', statusCode || '');
      setTimeout(() => connect(onMessages), 3000);
    }
  });

  sock.ev.on('messages.upsert', async (upsert) => {
    if (upsert.type !== 'notify') return;
    for (const msg of upsert.messages) {
      try {
        await onMessages(sock, msg);
      } catch (err) {
        console.error('[whatsapp] Error procesando mensaje:', err);
      }
    }
  });

  return sock;
}

module.exports = { connect };
