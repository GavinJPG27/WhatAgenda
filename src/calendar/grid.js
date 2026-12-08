const { DateTime } = require('luxon');

const DEFAULT_START_HOUR = 7;
const DEFAULT_END_HOUR = 21;

function capitalize(str) {
  return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
}

function startOfWeekSunday(dt) {
  return dt.minus({ days: dt.weekday % 7 }).startOf('day');
}

function buildMonthRange(anchor) {
  const monthStart = anchor.startOf('month');
  const monthEnd = anchor.endOf('month');
  const rangeStart = startOfWeekSunday(monthStart);
  const rangeEnd = startOfWeekSunday(monthEnd).plus({ weeks: 1 });
  return {
    rangeStart,
    rangeEnd,
    label: capitalize(anchor.setLocale('es-MX').toFormat('LLLL yyyy')),
    prevDate: monthStart.minus({ months: 1 }).toISODate(),
    nextDate: monthStart.plus({ months: 1 }).toISODate(),
  };
}

function buildWeekRange(anchor) {
  const rangeStart = startOfWeekSunday(anchor);
  const rangeEnd = rangeStart.plus({ weeks: 1 });
  const last = rangeStart.plus({ days: 6 });
  const label = rangeStart.month === last.month
    ? `${rangeStart.toFormat('d')} - ${capitalize(last.setLocale('es-MX').toFormat('d LLL yyyy'))}`
    : `${capitalize(rangeStart.setLocale('es-MX').toFormat('d LLL'))} - ${capitalize(last.setLocale('es-MX').toFormat('d LLL yyyy'))}`;
  return {
    rangeStart,
    rangeEnd,
    label,
    prevDate: rangeStart.minus({ weeks: 1 }).toISODate(),
    nextDate: rangeStart.plus({ weeks: 1 }).toISODate(),
  };
}

function buildDayRange(anchor) {
  const rangeStart = anchor.startOf('day');
  const rangeEnd = rangeStart.plus({ days: 1 });
  return {
    rangeStart,
    rangeEnd,
    label: capitalize(anchor.setLocale('es-MX').toFormat("cccc d 'de' LLLL")),
    prevDate: rangeStart.minus({ days: 1 }).toISODate(),
    nextDate: rangeStart.plus({ days: 1 }).toISODate(),
  };
}

function buildRange(view, anchor) {
  if (view === 'week') return buildWeekRange(anchor);
  if (view === 'day') return buildDayRange(anchor);
  return buildMonthRange(anchor);
}

function computeHourRange(appointmentsByDay) {
  let startHour = DEFAULT_START_HOUR;
  let endHour = DEFAULT_END_HOUR;
  for (const list of appointmentsByDay.values()) {
    for (const appt of list) {
      startHour = Math.min(startHour, Math.floor(appt.startMinutes / 60));
      endHour = Math.max(endHour, Math.ceil(appt.endMinutes / 60));
    }
  }
  startHour = Math.max(0, startHour);
  endHour = Math.min(24, Math.max(endHour, startHour + 1));
  return { startHour, endHour };
}

function resolveRange({ view, date, tz }) {
  const safeView = ['month', 'week', 'day'].includes(view) ? view : 'month';
  let anchor = date ? DateTime.fromISO(date, { zone: tz }) : DateTime.now().setZone(tz);
  if (!anchor.isValid) anchor = DateTime.now().setZone(tz);
  anchor = anchor.startOf('day');
  const today = DateTime.now().setZone(tz).startOf('day');
  const range = buildRange(safeView, anchor);
  return { safeView, anchor, today, range };
}

function buildCalendarPayload({ view, date, tz, appointmentRows, resolved }) {
  const { safeView, anchor, today, range } = resolved || resolveRange({ view, date, tz });

  const appointmentsByDay = new Map();
  for (const row of appointmentRows) {
    const start = DateTime.fromJSDate(new Date(row.scheduled_at)).setZone(tz);
    const key = start.toISODate();
    const entry = {
      id: row.id,
      contactId: row.contact_id,
      title: row.title || 'Cita',
      status: row.status,
      clientConfirmed: Boolean(row.client_confirmed_at),
      contactName: row.display_name || row.phone_number || '',
      workerId: row.worker_id || null,
      workerName: row.worker_name || null,
      startISO: start.toISO(),
      startMinutes: start.hour * 60 + start.minute,
      durationMinutes: row.duration_minutes,
      endMinutes: start.hour * 60 + start.minute + row.duration_minutes,
      timeLabel: start.setLocale('es-MX').toFormat('h:mm a'),
    };
    if (!appointmentsByDay.has(key)) appointmentsByDay.set(key, []);
    appointmentsByDay.get(key).push(entry);
  }
  for (const list of appointmentsByDay.values()) {
    list.sort((a, b) => a.startMinutes - b.startMinutes);
  }

  const days = [];
  let cursor = range.rangeStart;
  while (cursor < range.rangeEnd) {
    const key = cursor.toISODate();
    days.push({
      date: key,
      dayNumber: cursor.day,
      weekdayShort: capitalize(cursor.setLocale('es-MX').toFormat('ccc')),
      isToday: key === today.toISODate(),
      isCurrentPeriod: safeView !== 'month' || cursor.month === anchor.month,
      appointments: appointmentsByDay.get(key) || [],
    });
    cursor = cursor.plus({ days: 1 });
  }

  const payload = {
    view: safeView,
    date: anchor.toISODate(),
    label: range.label,
    prevDate: range.prevDate,
    nextDate: range.nextDate,
    todayDate: today.toISODate(),
    days,
  };

  if (safeView !== 'month') {
    Object.assign(payload, computeHourRange(appointmentsByDay));
  }

  return {
    payload,
    rangeStart: range.rangeStart,
    rangeEnd: range.rangeEnd,
  };
}

module.exports = { buildCalendarPayload, resolveRange };
