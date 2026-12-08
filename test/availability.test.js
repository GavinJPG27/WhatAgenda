const test = require('node:test');
const assert = require('node:assert/strict');
const { DateTime } = require('luxon');
const availability = require('../src/appointments/availability');

const TZ = 'America/Mexico_City';
const at = (iso) => DateTime.fromISO(iso, { zone: TZ });

// lunes con descanso de comida, sabado medio dia, domingo cerrado
const WEEK = availability.normalizeWeek({
  1: { open: true, ranges: [{ start: '10:00', end: '13:00' }, { start: '15:00', end: '19:00' }] },
  2: { open: true, ranges: [{ start: '09:00', end: '18:00' }] },
  3: { open: true, ranges: [{ start: '09:00', end: '18:00' }] },
  4: { open: true, ranges: [{ start: '09:00', end: '18:00' }] },
  5: { open: true, ranges: [{ start: '09:00', end: '18:00' }] },
  6: { open: true, ranges: [{ start: '09:00', end: '14:00' }] },
  7: { open: false, ranges: [] },
});

test('acepta el formato viejo de un solo rango', () => {
  const week = availability.normalizeWeek({ 1: { open: true, start: '09:00', end: '18:00' } });
  assert.deepEqual(week[1], { open: true, ranges: [{ start: '09:00', end: '18:00' }] });
  assert.equal(week[7].open, false);
});

test('rechaza rangos invertidos o que se enciman', () => {
  assert.throws(() => availability.normalizeWeek({ 1: { open: true, ranges: [{ start: '18:00', end: '09:00' }] } }), /terminar después/);
  assert.throws(() => availability.normalizeWeek({
    1: { open: true, ranges: [{ start: '09:00', end: '13:00' }, { start: '12:00', end: '15:00' }] },
  }), /enciman/);
  assert.throws(() => availability.normalizeWeek({ 1: { open: true, ranges: [{ start: '9:00', end: '13:00' }] } }), /Hora invalida/);
});

test('ordena los rangos por hora de inicio', () => {
  const week = availability.normalizeWeek({
    1: { open: true, ranges: [{ start: '15:00', end: '19:00' }, { start: '10:00', end: '13:00' }] },
  });
  assert.equal(week[1].ranges[0].start, '10:00');
});

test('una cita debe caber completa dentro de un rango', () => {
  // 2026-12-14 es lunes
  assert.equal(availability.fitsWeek(WEEK, at('2026-12-14T10:00'), 60), true);
  assert.equal(availability.fitsWeek(WEEK, at('2026-12-14T12:30'), 30), true);
  assert.equal(availability.fitsWeek(WEEK, at('2026-12-14T12:30'), 60), false, 'no puede cruzar la hora de comida');
  assert.equal(availability.fitsWeek(WEEK, at('2026-12-14T14:00'), 30), false, 'en la hora de comida');
  assert.equal(availability.fitsWeek(WEEK, at('2026-12-14T15:00'), 240), true);
  assert.equal(availability.fitsWeek(WEEK, at('2026-12-14T18:45'), 30), false, 'se pasa del cierre');
  assert.equal(availability.fitsWeek(WEEK, at('2026-12-20T10:00'), 30), false, 'domingo cerrado');
});

test('detecta dias festivos', () => {
  const holidays = availability.normalizeHolidays([{ date: '2026-12-25', name: 'Navidad' }]);
  assert.equal(availability.isHoliday(holidays, at('2026-12-25T10:00')).name, 'Navidad');
  assert.equal(availability.isHoliday(holidays, at('2026-12-24T10:00')), null);
});

test('valida la lista de festivos', () => {
  assert.throws(() => availability.normalizeHolidays([{ date: '2026-13-01' }]), /invalida/);
  assert.throws(() => availability.normalizeHolidays([{ date: '2026-12-25' }, { date: '2026-12-25' }]), /repetida/);
  const sorted = availability.normalizeHolidays([{ date: '2026-12-31' }, { date: '2026-01-01' }]);
  assert.equal(sorted[0].date, '2026-01-01');
});

test('sugiere horarios libres saltando comida, citas ocupadas y festivos', () => {
  const booked = [{ scheduled_at: at('2026-12-14T10:00').toJSDate(), duration_minutes: 60 }];
  const slots = availability.findSlots({
    from: at('2026-12-14T09:00'),
    until: at('2026-12-21T00:00'),
    durationMinutes: 60,
    business: WEEK,
    workerSchedule: null,
    holidays: [{ date: '2026-12-15', name: 'Festivo' }],
    booked,
    count: 4,
  });
  const labels = slots.map((s) => s.toFormat('yyyy-MM-dd HH:mm'));
  assert.deepEqual(labels, ['2026-12-14 11:00', '2026-12-14 11:30', '2026-12-14 12:00', '2026-12-14 15:00']);
});

test('respeta el horario propio del trabajador', () => {
  const workerSchedule = availability.normalizeWeek({ 2: { open: true, ranges: [{ start: '16:00', end: '18:00' }] } });
  const slots = availability.findSlots({
    from: at('2026-12-14T09:00'),
    until: at('2026-12-21T00:00'),
    durationMinutes: 60,
    business: WEEK,
    workerSchedule,
    holidays: [],
    booked: [],
    count: 3,
  });
  assert.deepEqual(slots.map((s) => s.toFormat('ccc HH:mm', { locale: 'es' })), ['mar 16:00', 'mar 16:30', 'mar 17:00']);
});

test('describe la semana para el bot', () => {
  const text = availability.describeWeek(WEEK);
  assert.match(text, /lunes 10:00 a 13:00 y 15:00 a 19:00/);
  assert.match(text, /domingo cerrado/);
});
