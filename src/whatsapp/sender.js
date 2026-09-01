const messagesDb = require('../db/messages');
const hub = require('../realtime/hub');

async function sendText(sock, contact, text, sender = 'ai') {
  const sent = await sock.sendMessage(contact.jid, { text });

  const savedMessage = await messagesDb.insertMessage({
    contactId: contact.id,
    waMessageId: sent?.key?.id || null,
    direction: 'outbound',
    sender,
    body: text,
  });
  hub.emit('message', { message: savedMessage, contact });
}

module.exports = { sendText };
