const { DateTime } = require('luxon');
const config = require('../config');
const settingsDb = require('../db/settings');
const workersDb = require('../db/workers');
const appointmentsDb = require('../db/appointments');

// dias en formato luxon: 1 = lunes ... 7 = domingo
const DAY_NAMES = { 1: 'lunes', 2: 'martes', 3: 'miércoles', 4: 'jueves', 5: 'viernes', 6: 'sábado', 7: 'domingo' };
const DEFAULT_BUSINESS_HOURS = {
  1: { open: true, start: '09:00', end: '18:00' },
  2: { open: true, start: '09:00', end: '18:00' },
  3: { open: true, start: '09:00', end: '18:00' },
  4: { open: true, start: '09:00', end: '18:00' },
  5: { open: true, start: '09:00', end: '18:00' },
  6: { open: true, start: '09:00', end: '14:00' },
  7: { open: false, start: '09:00', end: '14:00' },
};
const SLOT_STEP_MINUTES = 30;
const SUGGESTION_DAYS = 7;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// valida y limpia un horario semanal; lanza Error con mensaje legible
function normalizeWeek(input) {
  if (!input || typeof input !== 'object') throw new Error('Horario invalido');
  const week = {};
  for (let day = 1; day <= 7; day++) {
    const entry = input[day] || input[String(day)] || {};
    const open = Boolean(entry.open);
    const start = String(entry.start || '09:00');
    const end = String(entry.end || '18:00');
    if (!TIME_RE.test(start) || !TIME_RE.test(end)) throw new Error(`Hora invalida el ${DAY_NAMES[day]}`);
    if (open && toMinutes(start) >= toMinutes(end)) throw new Error(`El ${DAY_NAMES[day]} la hora de cierre debe ser después de la de apertura`);
    week[day] = { open, start, end };
  }
  return week;
}

async function getBusinessHours() {
  const stored = await settingsDb.getSetting('business_hours');
  return stored || DEFAULT_BUSINESS_HOURS;
}

async function setBusinessHours(input) {
  return settingsDb.setSetting('business_hours', normalizeWeek(input));
}

function fitsWeek(week, start, durationMinutes) {
  const day = week[start.weekday] || week[String(start.weekday)];
  if (!day || !day.open) return false;
  const startMin = start.hour * 60 + start.minute;
  return startMin >= toMinutes(day.start) && startMin + durationMinutes <= toMinutes(day.end);
}

function overlaps(start, durationMinutes, appointments) {
  const s = start.toMillis();
  const e = s + durationMinutes * 60000;
  return appointments.some((a) => {
    const as = new Date(a.scheduled_at).getTime();
    return as < e && as + a.duration_minutes * 60000 > s;
  });
}

// revisa pasado, horario del negocio, horario del trabajador y choques
async function checkAvailability({ scheduledAtUtc, durationMinutes, workerId = null, excludeId = null, ignoreHours = false }) {
  const start = DateTime.fromISO(scheduledAtUtc).setZone(config.businessTz);
  if (start < DateTime.now()) {
    return { ok: false, code: 'past', message: 'Esa fecha y hora ya pasaron.' };
  }

  if (!ignoreHours) {
    const business = await getBusinessHours();
    if (!fitsWeek(business, start, durationMinutes)) {
      return { ok: false, code: 'outside_hours', message: 'Ese horario está fuera del horario de atención.' };
    }
    if (workerId) {
      const worker = await workersDb.getWorker(workerId);
      if (worker && worker.schedule && !fitsWeek(worker.schedule, start, durationMinutes)) {
        return { ok: false, code: 'worker_unavailable', message: `${worker.name} no trabaja en ese horario.` };
      }
    }
  }

  const conflicts = await appointmentsDb.findConflicts(scheduledAtUtc, durationMinutes, workerId, excludeId);
  if (conflicts.length > 0) {
    return { ok: false, code: 'conflict', message: 'Ese horario ya está ocupado.' };
  }
  return { ok: true };
}

// busca los siguientes horarios libres a partir de la fecha pedida
async function suggestSlots({ fromUtc, durationMinutes, workerId = null, excludeId = null, count = 3 }) {
  const tz = config.businessTz;
  const now = DateTime.now().setZone(tz);
  const requested = DateTime.fromISO(fromUtc).setZone(tz).startOf('day');
  const searchStart = requested > now ? requested : now;
  const searchEnd = searchStart.startOf('day').plus({ days: SUGGESTION_DAYS });

  const business = await getBusinessHours();
  const worker = workerId ? await workersDb.getWorker(workerId) : null;
  const booked = (await appointmentsDb.listAppointments({
    from: searchStart.toJSDate(),
    to: searchEnd.toJSDate(),
    statuses: ['confirmed'],
  })).filter((a) => (a.worker_id || null) === (workerId || null) && a.id !== excludeId);

  const minutesIntoDay = searchStart.hour * 60 + searchStart.minute;
  let cursor = searchStart.startOf('day').plus({ minutes: Math.ceil(minutesIntoDay / SLOT_STEP_MINUTES) * SLOT_STEP_MINUTES });
  const slots = [];
  while (cursor < searchEnd && slots.length < count) {
    const fits = fitsWeek(business, cursor, durationMinutes)
      && (!worker || !worker.schedule || fitsWeek(worker.schedule, cursor, durationMinutes))
      && !overlaps(cursor, durationMinutes, booked);
    if (fits) slots.push(cursor);
    cursor = cursor.plus({ minutes: SLOT_STEP_MINUTES });
  }
  return slots;
}

function formatSlot(dt) {
  return dt.setLocale('es-MX').toFormat("cccc d 'a las' h:mm a");
}

function describeWeek(week) {
  return Object.keys(DAY_NAMES).map((day) => {
    const entry = week[day] || week[String(day)];
    return entry && entry.open ? `${DAY_NAMES[day]} ${entry.start} a ${entry.end}` : `${DAY_NAMES[day]} cerrado`;
  }).join(', ');
}

module.exports = {
  DAY_NAMES,
  normalizeWeek,
  getBusinessHours,
  setBusinessHours,
  checkAvailability,
  suggestSlots,
  formatSlot,
  describeWeek,
};
