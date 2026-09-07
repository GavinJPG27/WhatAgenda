const express = require('express');
const contactsDb = require('../db/contacts');
const messagesDb = require('../db/messages');
const appointmentsDb = require('../db/appointments');
const sender = require('../whatsapp/sender');
const { getSock, getStatus, getQr } = require('../whatsapp/state');
const { qrToDataUrl } = require('../whatsapp/qr');
const hub = require('../realtime/hub');
const config = require('../config');
const { buildCalendarPayload, resolveRange } = require('../calendar/grid');

const router = express.Router();

router.get('/chats', async (req, res) => {
  res.json(await contactsDb.listContacts());
});

router.get('/chats/:id/messages', async (req, res) => {
  const messages = await messagesDb.listMessagesForContact(req.params.id, 50);
  res.json(messages);
});

router.post('/chats/:id/messages', async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contacto no encontrado' });

  const text = (req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Falta el texto del mensaje' });

  const sock = getSock();
  if (!sock) return res.status(503).json({ error: 'WhatsApp no esta conectado en este momento' });

  await sender.sendText(sock, contact, text, 'human');
  await contactsDb.setAiEnabled(contact.id, false);
  res.json({ ok: true });
});

router.post('/chats/:id/toggle-ai', async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contacto no encontrado' });

  const updated = await contactsDb.setAiEnabled(contact.id, !contact.ai_enabled);
  res.json(updated);
});

router.get('/appointments', async (req, res) => {
  const { from, to, status } = req.query;
  const appointments = await appointmentsDb.listAppointments({
    from: from || undefined,
    to: to || undefined,
    status: status || undefined,
  });
  res.json(appointments);
});

router.get('/calendar', async (req, res) => {
  const { view, date } = req.query;
  const resolved = resolveRange({ view, date, tz: config.businessTz });

  const appointmentRows = await appointmentsDb.listAppointments({
    from: resolved.range.rangeStart.toJSDate(),
    to: resolved.range.rangeEnd.minus({ millisecond: 1 }).toJSDate(),
    status: 'confirmed',
  });

  const { payload } = buildCalendarPayload({ tz: config.businessTz, appointmentRows, resolved });
  res.json(payload);
});

router.get('/whatsapp-status', async (req, res) => {
  const status = getStatus();
  const qr = getQr();
  res.json({ status, qrDataUrl: qr ? await qrToDataUrl(qr) : null });
});

router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('\n');

  const send = (type, payload) => {
    res.write(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  const onMessage = (payload) => send('message', payload);
  const onAppointment = (payload) => send('appointment', payload);
  const onWhatsappStatus = (payload) => send('whatsapp-status', payload);

  hub.on('message', onMessage);
  hub.on('appointment', onAppointment);
  hub.on('whatsapp-status', onWhatsappStatus);

  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    hub.off('message', onMessage);
    hub.off('appointment', onAppointment);
    hub.off('whatsapp-status', onWhatsappStatus);
  });
});

module.exports = router;
