const { DateTime } = require('luxon');
const config = require('../config');
const appointmentsDb = require('../db/appointments');
const sender = require('../whatsapp/sender');
const { getSock } = require('../whatsapp/state');

const REMINDER_MINUTES = 30;
const REMINDER_CHECK_MS = 60 * 1000;

function firstName(name) {
  return name ? ` ${name.trim().split(/\s+/)[0]}` : '';
}

function whenLabel(scheduledAt) {
  return DateTime.fromJSDate(new Date(scheduledAt)).setZone(config.businessTz)
    .setLocale('es-MX').toFormat("cccc d 'de' LLLL 'a las' h:mm a");
}

function timeLabel(scheduledAt) {
  return DateTime.fromJSDate(new Date(scheduledAt)).setZone(config.businessTz)
    .setLocale('es-MX').toFormat('h:mm a');
}

function withWorker(appt) {
  return appt.worker_name ? ` con ${appt.worker_name}` : '';
}

const TEMPLATES = {
  created: (a) => `Hola${firstName(a.display_name)}, te confirmamos tu cita${a.title ? ` de ${a.title}` : ''} para el ${whenLabel(a.scheduled_at)}${withWorker(a)}. ¡Te esperamos!`,
  rescheduled: (a) => `Hola${firstName(a.display_name)}, tu cita${a.title ? ` de ${a.title}` : ''} se cambió al ${whenLabel(a.scheduled_at)}${withWorker(a)}. Si no te acomoda, respóndenos por aquí.`,
  cancelled: (a) => `Hola${firstName(a.display_name)}, tu cita del ${whenLabel(a.scheduled_at)} fue cancelada. Si quieres agendar otra, escríbenos por aquí.`,
  reminder: (a) => `Hola${firstName(a.display_name)}, te recordamos tu cita${a.title ? ` de ${a.title}` : ''} hoy a las ${timeLabel(a.scheduled_at)}${withWorker(a)}. ¡Te esperamos!`,
};

// manda por WhatsApp el aviso de la cita; devuelve true si se envio
async function notifyAppointment(action, appointmentId) {
  const appt = await appointmentsDb.getAppointmentWithDetails(appointmentId);
  if (!appt || !appt.jid || appt.jid.startsWith('manual:')) return false;
  return sendToContact(appt, TEMPLATES[action](appt));
}

async function sendToContact(appt, text) {
  const sock = getSock();
  if (!sock) return false;
  try {
    const contact = { id: appt.contact_id, jid: appt.jid, display_name: appt.display_name, phone_number: appt.phone_number };
    await sender.sendText(sock, contact, text, 'ai');
    return true;
  } catch (err) {
    console.error('[avisos] No se pudo enviar el aviso:', err.message);
    return false;
  }
}

async function sendDueReminders() {
  if (!getSock()) return;
  const due = await appointmentsDb.listDueReminders(REMINDER_MINUTES);
  for (const appt of due) {
    if (!(await appointmentsDb.markReminderSent(appt.id))) continue;
    const sent = await sendToContact(appt, TEMPLATES.reminder(appt));
    console.log(`[avisos] Recordatorio cita ${appt.id}: ${sent ? 'enviado' : 'no enviado'}`);
  }
}

// revisa cada minuto si hay citas que necesitan recordatorio
function startReminders() {
  setInterval(() => {
    sendDueReminders().catch((err) => console.error('[avisos] Error revisando recordatorios:', err.message));
  }, REMINDER_CHECK_MS);
}

module.exports = { notifyAppointment, startReminders };
