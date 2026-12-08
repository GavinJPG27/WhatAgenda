const { DateTime } = require('luxon');
const config = require('../config');
const appointmentsDb = require('../db/appointments');
const business = require('../business');
const sender = require('../whatsapp/sender');
const { getSock } = require('../whatsapp/state');

const CHECK_INTERVAL_MS = 60 * 1000;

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

function atBusiness(name) {
  return name ? ` en ${name}` : '';
}

const TEMPLATES = {
  created: (a, b) => `Hola${firstName(a.display_name)}, te confirmamos tu cita${a.title ? ` de ${a.title}` : ''}${atBusiness(b.name)} para el ${whenLabel(a.scheduled_at)}${withWorker(a)}. ¡Te esperamos!`,
  rescheduled: (a, b) => `Hola${firstName(a.display_name)}, tu cita${atBusiness(b.name)} se cambió al ${whenLabel(a.scheduled_at)}${withWorker(a)}. Si no te acomoda, respóndenos por aquí.`,
  cancelled: (a, b) => `Hola${firstName(a.display_name)}, tu cita${atBusiness(b.name)} del ${whenLabel(a.scheduled_at)} fue cancelada. Si quieres agendar otra, escríbenos por aquí.`,
  confirmation: (a, b) => `Hola${firstName(a.display_name)}, te recordamos tu cita${a.title ? ` de ${a.title}` : ''}${atBusiness(b.name)} el ${whenLabel(a.scheduled_at)}${withWorker(a)}. ¿Confirmas tu asistencia? Responde *SÍ* para confirmar o *NO* para cancelarla.`,
  reminder: (a, b) => `Hola${firstName(a.display_name)}, te recordamos tu cita${a.title ? ` de ${a.title}` : ''}${atBusiness(b.name)} hoy a las ${timeLabel(a.scheduled_at)}${withWorker(a)}. ¡Te esperamos!`,
};

// manda un WhatsApp a un contacto; devuelve true si se envio
async function notifyContact(contact, text) {
  const sock = getSock();
  if (!sock || !contact || !contact.jid || contact.jid.startsWith('manual:')) return false;
  try {
    await sender.sendText(sock, contact, text, 'ai');
    return true;
  } catch (err) {
    console.error('[avisos] No se pudo enviar el aviso:', err.message);
    return false;
  }
}

function contactFromAppointment(appt) {
  return { id: appt.contact_id, jid: appt.jid, display_name: appt.display_name, phone_number: appt.phone_number };
}

// manda por WhatsApp el aviso de la cita; devuelve true si se envio
async function notifyAppointment(action, appointmentId) {
  const appt = await appointmentsDb.getAppointmentWithDetails(appointmentId);
  if (!appt) return false;
  const profile = await business.getProfile();
  return notifyContact(contactFromAppointment(appt), TEMPLATES[action](appt, profile));
}

async function sendDue(listFn, markFn, template, label) {
  const profile = await business.getProfile();
  for (const appt of await listFn()) {
    if (!(await markFn(appt.id))) continue;
    const sent = await notifyContact(contactFromAppointment(appt), TEMPLATES[template](appt, profile));
    console.log(`[avisos] ${label} cita ${appt.id}: ${sent ? 'enviado' : 'no enviado'}`);
  }
}

async function runScheduledNotifications() {
  if (!getSock()) return;
  const settings = await business.getNotifications();
  if (settings.confirmationEnabled) {
    await sendDue(() => appointmentsDb.listDueConfirmations(settings.confirmationHours), appointmentsDb.markConfirmationRequested, 'confirmation', 'Confirmación');
  }
  if (settings.reminderEnabled) {
    await sendDue(() => appointmentsDb.listDueReminders(settings.reminderMinutes), appointmentsDb.markReminderSent, 'reminder', 'Recordatorio');
  }
}

// revisa cada minuto si hay citas que necesitan confirmacion o recordatorio
function startReminders() {
  setInterval(() => {
    runScheduledNotifications().catch((err) => console.error('[avisos] Error revisando avisos:', err.message));
  }, CHECK_INTERVAL_MS);
}

module.exports = { notifyAppointment, notifyContact, startReminders };
