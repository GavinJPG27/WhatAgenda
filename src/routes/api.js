const express = require('express');
const contactsDb = require('../db/contacts');
const messagesDb = require('../db/messages');
const sender = require('../whatsapp/sender');
const { getSock } = require('../whatsapp/state');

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

module.exports = router;
