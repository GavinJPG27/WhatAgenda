const { generateMessageIDV2 } = require('@whiskeysockets/baileys');
const messagesDb = require('../db/messages');
const hub = require('../realtime/hub');

const BOT_ID_TTL_MS = 10 * 60 * 1000;
const botMessageIds = new Set();

// true si el mensaje lo mando este servidor (no una persona desde el telefono)
function isBotMessage(waMessageId) {
  return botMessageIds.has(waMessageId);
}

async function sendText(sock, contact, text, sender = 'ai') {
  const messageId = generateMessageIDV2(sock.user?.id);
  botMessageIds.add(messageId);
  setTimeout(() => botMessageIds.delete(messageId), BOT_ID_TTL_MS).unref();

  const sent = await sock.sendMessage(contact.jid, { text }, { messageId });

  const savedMessage = await messagesDb.insertMessage({
    contactId: contact.id,
    waMessageId: sent?.key?.id || messageId,
    direction: 'outbound',
    sender,
    body: text,
  });
  hub.emit('message', { message: savedMessage, contact });
}

module.exports = { sendText, isBotMessage };
