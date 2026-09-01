const messagesDb = require('../db/messages');

async function sendText(sock, contact, text, sender = 'ai') {
  const sent = await sock.sendMessage(contact.jid, { text });

  await messagesDb.insertMessage({
    contactId: contact.id,
    waMessageId: sent?.key?.id || null,
    direction: 'outbound',
    sender,
    body: text,
  });
}

module.exports = { sendText };
