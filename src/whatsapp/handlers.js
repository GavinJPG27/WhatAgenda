const { downloadMediaMessage, jidNormalizedUser } = require('@whiskeysockets/baileys');
const pino = require('pino');
const { DateTime } = require('luxon');
const config = require('../config');
const contacts = require('../db/contacts');
const messages = require('../db/messages');
const appointmentsDb = require('../db/appointments');
const loyalty = require('../appointments/loyalty');
const sender = require('./sender');
const { getSock } = require('./state');
const orchestrator = require('../ai/orchestrator');
const groq = require('../ai/groq');
const hub = require('../realtime/hub');
const push = require('../push');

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

const YES_RE = /^(si+|sip|si confirmo|confirmo|confirmado|confirmada|claro|claro que si|ok|okay|va|de acuerdo|ahi estare|alli estare|si ahi estare)$/;
const NO_RE = /^(no|nop|no puedo|no podre|no voy|no ire|cancelar|cancela|cancelala|cancelarla)$/;

const logger = pino({ level: 'silent' });
const pendingReplies = new Map();

// saca el identificador principal, el alterno (@lid <-> numero) y el telefono real
function identityOf(key) {
  const jid = key.remoteJid;
  if (jid.endsWith('@lid')) {
    const pnJid = key.senderPn ? jidNormalizedUser(key.senderPn) : null;
    return { jid, altJid: pnJid, phoneNumber: pnJid ? pnJid.split('@')[0] : null };
  }
  const lidJid = key.senderLid ? jidNormalizedUser(key.senderLid) : null;
  return { jid, altJid: lidJid, phoneNumber: jid.split('@')[0] };
}

function normalizeReply(text) {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function whenLabel(scheduledAt) {
  return DateTime.fromJSDate(new Date(scheduledAt)).setZone(config.businessTz)
    .setLocale('es-MX').toFormat("cccc d 'a las' h:mm a");
}

// responde SI/NO a la confirmacion de asistencia sin pasar por la IA; true si lo atendio
async function handleConfirmationReply(contact, text) {
  const answer = normalizeReply(text);
  const isYes = YES_RE.test(answer);
  if (!isYes && !NO_RE.test(answer)) return false;

  const appointment = await appointmentsDb.getPendingConfirmation(contact.id);
  if (!appointment) return false;
  const sock = getSock();
  if (!sock) return false;

  if (isYes) {
    const confirmed = await appointmentsDb.setClientConfirmed(appointment.id);
    hub.emit('appointment', { action: 'client_confirmed', appointment: confirmed, contact });
    await sender.sendText(sock, contact, `¡Gracias por confirmar! Te esperamos el ${whenLabel(appointment.scheduled_at)}. 😊`, 'ai');
  } else {
    const cancelled = await appointmentsDb.cancelAppointment(appointment.id);
    await loyalty.onAppointmentReleased(appointment.id);
    hub.emit('appointment', { action: 'cancelled', appointment: cancelled, contact });
    push.notifyAll({ title: '❌ Cita cancelada por el cliente', body: `${contactLabel(contact)} · ${whenLabel(appointment.scheduled_at)}`, url: '/calendar' });
    await sender.sendText(sock, contact, `Listo, cancelamos tu cita del ${whenLabel(appointment.scheduled_at)}. Si quieres agendar en otro horario, dime qué día te acomoda.`, 'ai');
  }
  console.log(`[whatsapp] ${contact.display_name || contact.phone_number} ${isYes ? 'confirmó' : 'canceló'} la cita ${appointment.id}`);
  return true;
}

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

  if (!before.needs_attention) {
    push.notifyAll({
      title: `⚠ ${contactLabel(contact)} necesita atención`,
      body: 'El bot no pudo responder o el cliente mandó algo que la IA no puede ver.',
      url: `/chats/${contact.id}`,
      tag: `attention-${contact.id}`,
    });
  }

  const sock = getSock();
  if (sendFallback && !before.needs_attention && sock) {
    await sender.sendText(sock, contact, FALLBACK_REPLY, 'ai');
  }
}

function contactLabel(contact) {
  return contact.display_name || contact.phone_number || 'Un cliente';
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

  const { jid, altJid, phoneNumber } = identityOf(msg.key);
  const contact = await contacts.findOrCreateContact(jid, { altJid, phoneNumber });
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

  const identity = identityOf(msg.key);
  const contact = await contacts.findOrCreateContact(identity.jid, {
    altJid: identity.altJid,
    phoneNumber: identity.phoneNumber,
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

  if (replyable && contact.ai_active && (await handleConfirmationReply(contact, body))) {
    cancelPendingReply(contact.id);
  } else if (replyable) {
    scheduleReply(contact.id);
  } else if (contact.ai_active) {
    await flagAttention(contact.id, { sendFallback: transcriptionFailed });
  }
}

// corrige contactos @lid guardados antes: pone su numero real y une duplicados
async function repairLidContacts() {
  for (const row of await contacts.listLidContactsWithKnownPhone()) {
    const pnJid = jidNormalizedUser(row.sender_pn);
    await contacts.findOrCreateContact(row.jid, { altJid: pnJid, phoneNumber: pnJid.split('@')[0] });
  }
  await contacts.clearFakeLidPhones();
}

module.exports = { handleIncomingMessage, repairLidContacts, identityOf, normalizeReply, YES_RE, NO_RE };
