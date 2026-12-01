const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const pino = require('pino');
const contacts = require('../db/contacts');
const messages = require('../db/messages');
const sender = require('./sender');
const { getSock } = require('./state');
const orchestrator = require('../ai/orchestrator');
const groq = require('../ai/groq');
const hub = require('../realtime/hub');

const REPLY_DELAY_MS = 5000;
const PHONE_PAUSE_MINUTES = 120;
const OWN_MESSAGE_MAX_AGE_S = 120;
const FALLBACK_REPLY = '¡Gracias por tu mensaje! Déjame revisarlo y en un momento te respondo 😊';
const MEDIA_LABELS = {
  image: '[Imagen]',
  video: '[Video]',
  document: '[Documento]',
  sticker: '[Sticker]',
  location: '[Ubicación]',
  contact: '[Contacto]',
};

const logger = pino({ level: 'silent' });
const pendingReplies = new Map();

function isIgnoredJid(jid) {
  return jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter');
}

function unwrap(message) {
  return message?.ephemeralMessage?.message
    || message?.viewOnceMessage?.message
    || message?.viewOnceMessageV2?.message
    || message;
}

// identifica el tipo de mensaje; null = no se guarda (reacciones, avisos internos, etc.)
function classify(message) {
  const m = unwrap(message);
  if (!m) return null;
  if (m.conversation) return { type: 'text', text: m.conversation };
  if (m.extendedTextMessage?.text) return { type: 'text', text: m.extendedTextMessage.text };
  if (m.audioMessage) return { type: 'audio' };
  if (m.imageMessage) return { type: 'image', text: m.imageMessage.caption };
  if (m.videoMessage) return { type: 'video', text: m.videoMessage.caption };
  if (m.documentMessage) return { type: 'document', text: m.documentMessage.fileName };
  if (m.stickerMessage) return { type: 'sticker' };
  if (m.locationMessage || m.liveLocationMessage) return { type: 'location' };
  if (m.contactMessage || m.contactsArrayMessage) return { type: 'contact' };
  return null;
}

function mediaBody(content) {
  return [MEDIA_LABELS[content.type], content.text].filter(Boolean).join(' ');
}

async function transcribe(sock, msg) {
  try {
    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
    return await groq.transcribeAudio(buffer);
  } catch (err) {
    console.error('[whatsapp] No se pudo transcribir el audio:', err.message);
    return null;
  }
}

// marca el chat para que lo revise una persona; opcionalmente avisa al cliente una sola vez
async function flagAttention(contactId, { sendFallback = false } = {}) {
  const before = await contacts.getContact(contactId);
  const contact = await contacts.setNeedsAttention(contactId, true);
  hub.emit('contact', { contact });

  const sock = getSock();
  if (sendFallback && !before.needs_attention && sock) {
    await sender.sendText(sock, contact, FALLBACK_REPLY, 'ai');
  }
}

function cancelPendingReply(contactId) {
  const entry = pendingReplies.get(contactId);
  if (entry && entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
}

// espera unos segundos tras el ultimo mensaje para contestar todos juntos
function scheduleReply(contactId) {
  const entry = pendingReplies.get(contactId) || { timer: null, running: false, again: false };
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    entry.timer = null;
    runReply(contactId);
  }, REPLY_DELAY_MS);
  pendingReplies.set(contactId, entry);
}

async function runReply(contactId) {
  const entry = pendingReplies.get(contactId);
  if (entry.running) {
    entry.again = true;
    return;
  }
  entry.running = true;
  try {
    await replyTo(contactId);
  } catch (err) {
    console.error('[whatsapp] Error respondiendo:', err);
  } finally {
    entry.running = false;
    if (entry.again) {
      entry.again = false;
      scheduleReply(contactId);
    } else if (!entry.timer) {
      pendingReplies.delete(contactId);
    }
  }
}

async function replyTo(contactId) {
  const contact = await contacts.getContact(contactId);
  const sock = getSock();
  if (!contact || !contact.ai_active || !sock) return;

  let reply = null;
  try {
    reply = await orchestrator.handleIncomingMessage(contact);
  } catch (err) {
    console.error('[ia] Error generando respuesta:', err.message);
  }

  if (!reply) {
    await flagAttention(contact.id, { sendFallback: true });
    return;
  }
  await sender.sendText(sock, contact, reply, 'ai');
  console.log(`[whatsapp] Respuesta IA -> ${contact.display_name || contact.phone_number}: ${reply}`);
}

// mensaje escrito por una persona desde el telefono del negocio: se guarda y pausa la IA
async function handleOwnMessage(msg, content) {
  if (sender.isBotMessage(msg.key.id)) return;
  const sentAt = Number(msg.messageTimestamp) || 0;
  if (Date.now() / 1000 - sentAt > OWN_MESSAGE_MAX_AGE_S) return;

  const jid = msg.key.remoteJid;
  const contact = await contacts.findOrCreateContact(jid, { phoneNumber: jid.split('@')[0] });
  const body = content.type === 'text' ? content.text : (content.type === 'audio' ? '[Audio]' : mediaBody(content));
  const saved = await messages.insertMessage({
    contactId: contact.id,
    waMessageId: msg.key.id,
    direction: 'outbound',
    sender: 'human',
    body,
    messageType: content.type,
  });

  cancelPendingReply(contact.id);
  await contacts.setNeedsAttention(contact.id, false);
  const updated = await contacts.pauseAi(contact.id, PHONE_PAUSE_MINUTES);
  hub.emit('message', { message: saved, contact: updated });
  console.log(`[whatsapp] Respuesta desde el telefono -> ${contact.display_name || contact.phone_number}; IA pausada ${PHONE_PAUSE_MINUTES} min`);
}

async function handleIncomingMessage(sock, msg, upsertType = 'notify') {
  const jid = msg.key.remoteJid;
  if (!jid || isIgnoredJid(jid)) return;

  const content = classify(msg.message);
  if (!content) return;

  if (msg.key.fromMe) return handleOwnMessage(msg, content);
  if (upsertType !== 'notify') return;

  const contact = await contacts.findOrCreateContact(jid, {
    phoneNumber: jid.split('@')[0],
    displayName: msg.pushName || null,
  });
  await contacts.touchLastMessageAt(contact.id);

  let body;
  let replyable = false;
  let transcriptionFailed = false;
  if (content.type === 'text') {
    body = content.text;
    replyable = true;
  } else if (content.type === 'audio') {
    const transcript = await transcribe(sock, msg);
    if (transcript) {
      body = transcript;
      replyable = true;
    } else {
      body = '[Audio sin transcribir]';
      transcriptionFailed = true;
    }
  } else {
    body = mediaBody(content);
  }

  const savedMessage = await messages.insertMessage({
    contactId: contact.id,
    waMessageId: msg.key.id,
    direction: 'inbound',
    sender: 'contact',
    body,
    messageType: content.type,
    rawPayload: msg,
  });
  hub.emit('message', { message: savedMessage, contact });
  console.log(`[whatsapp] Mensaje (${content.type}) de ${contact.display_name || contact.phone_number}: ${body}`);

  if (replyable) {
    scheduleReply(contact.id);
  } else if (contact.ai_active) {
    await flagAttention(contact.id, { sendFallback: transcriptionFailed });
  }
}

module.exports = { handleIncomingMessage };
