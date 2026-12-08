const { DateTime } = require('luxon');
const config = require('../config');
const { describeWeek } = require('../appointments/availability');

function formatDate(date) {
  return new Date(date).toLocaleString('es-MX', { timeZone: config.businessTz, dateStyle: 'full', timeStyle: 'short' });
}

function buildUpcomingDaysTable(days = 14) {
  const today = DateTime.now().setZone(config.businessTz).startOf('day');
  const lines = [];
  for (let i = 0; i < days; i++) {
    const day = today.plus({ days: i });
    const label = day.setLocale('es-MX').toFormat("cccc d 'de' LLLL 'de' yyyy");
    lines.push(`- ${label}${i === 0 ? ' (hoy)' : ''}: fecha ${day.toFormat('yyyy-MM-dd')}`);
  }
  return lines.join('\n');
}

function buildWorkersBlock(activeWorkers) {
  if (!activeWorkers || activeWorkers.length === 0) {
    return 'No hay trabajadores registrados: crea la cita sin worker_id.';
  }
  const scheduleOf = (w) => (w.schedule ? ` (su horario: ${describeWeek(w.schedule)})` : '');
  if (activeWorkers.length === 1) {
    return `Solo hay un trabajador disponible, usalo directamente sin preguntar: id ${activeWorkers[0].id} (${activeWorkers[0].name})${scheduleOf(activeWorkers[0])}.`;
  }
  return [
    'Trabajadores disponibles para agendar (pregunta al contacto con cual prefiere antes de crear la cita, y usa el id exacto en worker_id):',
    ...activeWorkers.map((w) => `- id ${w.id}: ${w.name}${scheduleOf(w)}`),
  ].join('\n');
}

function buildBusinessHoursBlock(businessHours) {
  if (!businessHours) return '';
  return `Horario de atencion del negocio: ${describeWeek(businessHours)}. Solo agenda dentro de este horario (y dentro del horario del trabajador si tiene uno propio); si piden otra hora, ofrece una dentro del horario.`;
}

function buildCatalogBlock(activeCatalog) {
  if (!activeCatalog || activeCatalog.length === 0) {
    return 'No hay productos ni servicios registrados: agenda la cita sin item_ids, sin ofrecer catalogo.';
  }
  const lines = activeCatalog.map((c) => {
    const kind = c.type === 'service' ? 'servicio' : 'producto';
    const duration = c.duration_minutes ? `, ${c.duration_minutes} min` : '';
    return `- id ${c.id} [${kind}]: ${c.name}, $${Number(c.price).toFixed(2)}${duration}`;
  });
  return [
    'Catalogo de productos y servicios disponibles (usa el id exacto en item_ids al crear la cita):',
    ...lines,
    'Cuando el contacto quiera agendar, pregunta de forma natural que servicio o producto desea (no le impongas ni recites la lista completa sin que la pida). Si no sabe que hay disponible, resume brevemente el catalogo de forma natural, sin ser invasivo. Despues de anotar cada eleccion, pregunta si desea agregar algo mas antes de confirmar la cita. Al confirmar en reply_message, menciona los items elegidos y el total estimado (suma de sus precios de la lista de arriba).',
  ].join('\n');
}

const PROFILE_LABELS = {
  description: 'A que se dedica',
  address: 'Direccion',
  mapsUrl: 'Ubicacion en mapa',
  phone: 'Telefono de contacto',
  payments: 'Formas de pago',
  policies: 'Politicas',
  faqs: 'Preguntas frecuentes',
};

// datos del negocio que el bot puede usar para contestar
function buildProfileBlock(profile) {
  if (!profile) return '';
  const lines = Object.entries(PROFILE_LABELS)
    .filter(([key]) => profile[key])
    .map(([key, label]) => `${label}: ${profile[key]}`);
  const parts = [];
  if (lines.length) {
    parts.push('Informacion del negocio (usala para responder preguntas; si algo no esta aqui, di que lo consultaras y no lo inventes):', ...lines);
  } else {
    parts.push('No tienes informacion del negocio como direccion o precios fuera del catalogo; si te preguntan, di que lo consultaras y no lo inventes.');
  }
  if (profile.botInstructions) parts.push(`Instrucciones del negocio para ti: ${profile.botInstructions}`);
  return parts.join('\n');
}

function buildHolidaysBlock(holidays) {
  const today = DateTime.now().setZone(config.businessTz).toISODate();
  const upcoming = (holidays || []).filter((h) => h.date >= today).slice(0, 10);
  if (upcoming.length === 0) return '';
  return `Dias festivos en que el negocio NO abre (no agendes en estas fechas): ${upcoming.map((h) => `${h.date}${h.name ? ` (${h.name})` : ''}`).join(', ')}.`;
}

function buildSystemPrompt({ upcomingAppointments = [], activeWorkers = [], activeCatalog = [], businessHours = null, holidays = [], profile = null, rewardsText = '' }) {
  const now = formatDate(new Date());

  const appointmentsBlock = upcomingAppointments.length === 0
    ? 'El contacto no tiene citas proximas confirmadas.'
    : [
        'Citas proximas confirmadas del contacto (usa el id exacto para reagendar/cancelar/confirmar asistencia):',
        ...upcomingAppointments.map((a) => {
          const pending = a.confirmation_requested_at && !a.client_confirmed_at ? ' [PENDIENTE de que confirme asistencia: si responde que si o que no, usa confirm_attendance]' : '';
          const confirmed = a.client_confirmed_at ? ' [asistencia confirmada]' : '';
          return `- id ${a.id}: ${a.title || 'Cita'} el ${formatDate(a.scheduled_at)}${a.worker_name ? ` con ${a.worker_name}` : ''} (${a.duration_minutes} min)${pending}${confirmed}`;
        }),
      ].join('\n');

  const intro = profile && profile.name
    ? `Eres el asistente de WhatsApp de "${profile.name}". Respondes en español, de forma breve y amable.`
    : 'Eres el asistente de WhatsApp de un negocio. Respondes en español, de forma breve y amable.';

  return [
    intro,
    `Fecha y hora actual del negocio: ${now} (zona horaria ${config.businessTz}).`,
    buildProfileBlock(profile),
    'Puedes conversar, crear citas, reagendarlas o cancelarlas usando las herramientas disponibles.',
    'Si la intencion del contacto es agendar/reagendar/cancelar pero falta informacion (fecha, hora, o cual cita), usa ask_clarification en vez de adivinar.',
    'Para reagendar o cancelar, usa unicamente los ids de la lista de citas proximas de abajo; si no encuentras la cita ahi, pregunta.',
    'Cuando generes scheduled_at o new_scheduled_at, escribe SIEMPRE la hora local del negocio SIN offset ni sufijo de zona horaria (nunca agregues Z ni +/-HH:mm), formato YYYY-MM-DDTHH:mm:ss.',
    'IMPORTANTE: para saber a que fecha corresponde un dia de la semana (ej. "jueves", "el lunes que viene"), NO calcules tu mismo la fecha. Busca el nombre del dia en esta tabla y usa exactamente la fecha que aparece junto a el:',
    buildUpcomingDaysTable(),
    buildBusinessHoursBlock(businessHours),
    buildHolidaysBlock(holidays),
    buildWorkersBlock(activeWorkers),
    buildCatalogBlock(activeCatalog),
    appointmentsBlock,
    rewardsText,
    'Si un mensaje del contacto dice [Imagen], [Ubicación], [Video] u otro texto entre corchetes, es un archivo que no puedes ver; no inventes su contenido.',
    'Siempre debes responder llamando exactamente una herramienta.',
  ].filter(Boolean).join('\n');
}

function toGroqRole(sender) {
  if (sender === 'contact') return 'user';
  return 'assistant';
}

function buildMessages(history, context) {
  const messages = [{ role: 'system', content: buildSystemPrompt(context) }];
  for (const msg of history) {
    if (!msg.body) continue;
    messages.push({ role: toGroqRole(msg.sender), content: msg.body });
  }
  return messages;
}

module.exports = { buildMessages, buildSystemPrompt, formatDate };
