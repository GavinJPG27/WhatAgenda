const contacts = require('../db/contacts');
const messages = require('../db/messages');
const sender = require('./sender');
const orchestrator = require('../ai/orchestrator');
const hub = require('../realtime/hub');

function isGroupJid(jid) {
  return jid.endsWith('@g.us');
}

function extractText(message) {
  return message?.conversation ?? message?.extendedTextMessage?.text ?? null;
}

async function handleIncomingMessage(sock, msg) {
  const jid = msg.key.remoteJid;
  if (!jid || isGroupJid(jid) || msg.key.fromMe) return;

  const text = extractText(msg.message);
  if (!text) return;

  const contact = await contacts.findOrCreateContact(jid, {
    phoneNumber: jid.split('@')[0],
    displayName: msg.pushName || null,
  });
  await contacts.touchLastMessageAt(contact.id);

  const savedMessage = await messages.insertMessage({
    contactId: contact.id,
    waMessageId: msg.key.id,
    direction: 'inbound',
    sender: 'contact',
    body: text,
    rawPayload: msg,
  });
  hub.emit('message', { message: savedMessage, contact });

  console.log(`[whatsapp] Mensaje de ${contact.display_name || contact.phone_number}: ${text}`);

  const reply = await orchestrator.handleIncomingMessage(contact);
  if (reply) {
    await sender.sendText(sock, contact, reply, 'ai');
    console.log(`[whatsapp] Respuesta IA -> ${contact.display_name || contact.phone_number}: ${reply}`);
  }
}

module.exports = { handleIncomingMessage };
