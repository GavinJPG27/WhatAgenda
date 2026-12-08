const { DateTime } = require('luxon');
const config = require('../config');
const settingsDb = require('../db/settings');
const workersDb = require('../db/workers');
const appointmentsDb = require('../db/appointments');

// dias en formato luxon: 1 = lunes ... 7 = domingo
const DAY_NAMES = { 1: 'lunes', 2: 'martes', 3: 'miércoles', 4: 'jueves', 5: 'viernes', 6: 'sábado', 7: 'domingo' };
const weekday = (start, end) => ({ open: true, ranges: [{ start, end }] });
const DEFAULT_BUSINESS_HOURS = {
  1: weekday('09:00', '18:00'),
  2: weekday('09:00', '18:00'),
  3: weekday('09:00', '18:00'),
  4: weekday('09:00', '18:00'),
  5: weekday('09:00', '18:00'),
  6: weekday('09:00', '14:00'),
  7: { open: false, ranges: [{ start: '09:00', end: '14:00' }] },
};
const SLOT_STEP_MINUTES = 30;
const SUGGESTION_DAYS = 7;
const MAX_RANGES_PER_DAY = 6;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// acepta el formato viejo {open,start,end} y el nuevo {open,ranges:[...]}
function rangesOf(entry) {
  if (!entry) return [];
  if (Array.isArray(entry.ranges)) return entry.ranges;
  if (entry.start && entry.end) return [{ start: entry.start, end: entry.end }];
  return [];
}

// valida y limpia un horario semanal; lanza Error con mensaje legible
function normalizeWeek(input) {
  if (!input || typeof input !== 'object') throw new Error('Horario invalido');
  const week = {};
  for (let day = 1; day <= 7; day++) {
    const entry = input[day] || input[String(day)] || {};
    const open = Boolean(entry.open);
    const ranges = rangesOf(entry)
      .map((r) => ({ start: String(r.start || ''), end: String(r.end || '') }))
      .sort((a, b) => a.start.localeCompare(b.start));

    if (ranges.length > MAX_RANGES_PER_DAY) throw new Error(`Máximo ${MAX_RANGES_PER_DAY} rangos por día`);
    if (open && ranges.length === 0) throw new Error(`Agrega al menos un rango el ${DAY_NAMES[day]} o márcalo como cerrado`);
    ranges.forEach((r, i) => {
      if (!TIME_RE.test(r.start) || !TIME_RE.test(r.end)) throw new Error(`Hora invalida el ${DAY_NAMES[day]}`);
      if (open && toMinutes(r.start) >= toMinutes(r.end)) throw new Error(`El ${DAY_NAMES[day]} cada rango debe terminar después de empezar`);
      if (open && i > 0 && toMinutes(r.start) < toMinutes(ranges[i - 1].end)) throw new Error(`El ${DAY_NAMES[day]} hay rangos que se enciman`);
    });
    week[day] = { open, ranges: ranges.length ? ranges : [{ start: '09:00', end: '18:00' }] };
  }
  return week;
}

function normalizeHolidays(input) {
  if (!Array.isArray(input)) throw new Error('Lista de días festivos invalida');
  const seen = new Set();
  return input.map((h) => {
    const date = String(h.date || '');
    const name = String(h.name || '').trim().slice(0, 80);
    if (!DATE_RE.test(date) || !DateTime.fromISO(date).isValid) throw new Error(`Fecha invalida: ${date}`);
    if (seen.has(date)) throw new Error(`La fecha ${date} está repetida`);
    seen.add(date);
    return { date, name };
  }).sort((a, b) => a.date.localeCompare(b.date));
}

async function getBusinessHours() {
  const stored = await settingsDb.getSetting('business_hours');
  return stored ? normalizeWeek(stored) : DEFAULT_BUSINESS_HOURS;
}

async function setBusinessHours(input) {
  return settingsDb.setSetting('business_hours', normalizeWeek(input));
}

async function getHolidays() {
  return (await settingsDb.getSetting('holidays')) || [];
}

async function setHolidays(input) {
  return settingsDb.setSetting('holidays', normalizeHolidays(input));
}

// true si la cita cabe completa dentro de uno de los rangos del dia
function fitsWeek(week, start, durationMinutes) {
  const day = week[start.weekday] || week[String(start.weekday)];
  if (!day || !day.open) return false;
  const startMin = start.hour * 60 + start.minute;
  const endMin = startMin + durationMinutes;
  return rangesOf(day).some((r) => startMin >= toMinutes(r.start) && endMin <= toMinutes(r.end));
}

function isHoliday(holidays, start) {
  const date = start.toISODate();
  return holidays.find((h) => h.date === date) || null;
}

function overlaps(start, durationMinutes, appointments) {
  const s = start.toMillis();
  const e = s + durationMinutes * 60000;
  return appointments.some((a) => {
    const as = new Date(a.scheduled_at).getTime();
    return as < e && as + a.duration_minutes * 60000 > s;
  });
}

// busca horarios libres sin tocar la base (para poder probarlo)
function findSlots({ from, until, durationMinutes, business, workerSchedule, holidays, booked, count }) {
  const minutesIntoDay = from.hour * 60 + from.minute;
  let cursor = from.startOf('day').plus({ minutes: Math.ceil(minutesIntoDay / SLOT_STEP_MINUTES) * SLOT_STEP_MINUTES });
  const slots = [];
  while (cursor < until && slots.length < count) {
    const fits = !isHoliday(holidays, cursor)
      && fitsWeek(business, cursor, durationMinutes)
      && (!workerSchedule || fitsWeek(workerSchedule, cursor, durationMinutes))
      && !overlaps(cursor, durationMinutes, booked);
    if (fits) slots.push(cursor);
    cursor = cursor.plus({ minutes: SLOT_STEP_MINUTES });
  }
  return slots;
}

// revisa pasado, festivos, horario del negocio, horario del trabajador y choques
async function checkAvailability({ scheduledAtUtc, durationMinutes, workerId = null, excludeId = null, ignoreHours = false }) {
  const start = DateTime.fromISO(scheduledAtUtc).setZone(config.businessTz);
  if (start < DateTime.now()) {
    return { ok: false, code: 'past', message: 'Esa fecha y hora ya pasaron.' };
  }

  if (!ignoreHours) {
    const holiday = isHoliday(await getHolidays(), start);
    if (holiday) {
      return { ok: false, code: 'holiday', message: `Ese día no abrimos${holiday.name ? ` (${holiday.name})` : ''}.` };
    }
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
  const from = requested > now ? requested : now;
  const until = from.startOf('day').plus({ days: SUGGESTION_DAYS });

  const [business, holidays, worker] = await Promise.all([
    getBusinessHours(),
    getHolidays(),
    workerId ? workersDb.getWorker(workerId) : null,
  ]);
  const booked = (await appointmentsDb.listAppointments({
    from: from.toJSDate(),
    to: until.toJSDate(),
    statuses: ['confirmed'],
  })).filter((a) => (a.worker_id || null) === (workerId || null) && a.id !== excludeId);

  return findSlots({ from, until, durationMinutes, business, workerSchedule: worker?.schedule, holidays, booked, count });
}

function formatSlot(dt) {
  return dt.setLocale('es-MX').toFormat("cccc d 'a las' h:mm a");
}

function describeWeek(week) {
  return Object.keys(DAY_NAMES).map((day) => {
    const entry = week[day] || week[String(day)];
    if (!entry || !entry.open) return `${DAY_NAMES[day]} cerrado`;
    return `${DAY_NAMES[day]} ${rangesOf(entry).map((r) => `${r.start} a ${r.end}`).join(' y ')}`;
  }).join(', ');
}

module.exports = {
  DAY_NAMES,
  normalizeWeek,
  normalizeHolidays,
  getBusinessHours,
  setBusinessHours,
  getHolidays,
  setHolidays,
  fitsWeek,
  isHoliday,
  findSlots,
  checkAvailability,
  suggestSlots,
  formatSlot,
  describeWeek,
};
