const config = require('../config');

function buildSystemPrompt() {
  const now = new Date().toLocaleString('es-MX', { timeZone: config.businessTz, dateStyle: 'full', timeStyle: 'short' });
  return [
    'Eres el asistente de WhatsApp de un negocio. Respondes en español, de forma breve y amable.',
    `Fecha y hora actual del negocio: ${now} (zona horaria ${config.businessTz}).`,
    'Por ahora solo puedes conversar; todavia no puedes agendar, reagendar ni cancelar citas.',
    'Siempre debes responder usando la herramienta reply_text.',
  ].join('\n');
}

function toGroqRole(sender) {
  if (sender === 'contact') return 'user';
  return 'assistant';
}

function buildMessages(history) {
  const messages = [{ role: 'system', content: buildSystemPrompt() }];
  for (const msg of history) {
    if (!msg.body) continue;
    messages.push({ role: toGroqRole(msg.sender), content: msg.body });
  }
  return messages;
}

module.exports = { buildMessages };
