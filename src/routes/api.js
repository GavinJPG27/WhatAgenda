const express = require('express');
const contactsDb = require('../db/contacts');
const messagesDb = require('../db/messages');
const appointmentsDb = require('../db/appointments');
const workersDb = require('../db/workers');
const catalogDb = require('../db/catalog');
const usersDb = require('../db/users');
const { resolveCatalogItems } = require('../appointments/catalogSelection');
const availability = require('../appointments/availability');
const { notifyAppointment } = require('../appointments/notify');
const loyalty = require('../appointments/loyalty');
const rewardsDb = require('../db/rewards');
const metricsDb = require('../db/metrics');
const business = require('../business');
const push = require('../push');
const { DateTime } = require('luxon');
const sender = require('../whatsapp/sender');
const { getSock, getStatus, getQr } = require('../whatsapp/state');
const { qrToDataUrl } = require('../whatsapp/qr');
const hub = require('../realtime/hub');
const config = require('../config');
const auth = require('../auth');
const { buildCalendarPayload, resolveRange } = require('../calendar/grid');
const asyncHandler = require('../utils/asyncHandler');
const { localNaiveToUtcIso } = require('../ai/timezone');

const router = express.Router();
const FORCEABLE_CODES = ['outside_hours', 'worker_unavailable', 'holiday'];
const CALENDAR_STATUSES = ['confirmed', 'completed', 'no_show'];

function contactSummary(contact) {
  return contact ? { id: contact.id, display_name: contact.display_name, phone_number: contact.phone_number } : null;
}

async function emitAppointment(action, appointment) {
  const contact = await contactsDb.getContact(appointment.contact_id);
  hub.emit('appointment', { action, appointment, contact: contactSummary(contact) });
}

// valida el horario; responde 409 (y devuelve false) si no se puede
async function ensureAvailable(res, slot, force) {
  const check = await availability.checkAvailability({ ...slot, ignoreHours: Boolean(force) });
  if (check.ok) return true;
  res.status(409).json({ error: check.message, code: check.code, canForce: FORCEABLE_CODES.includes(check.code) });
  return false;
}

async function resolveWorkerId(res, workerId) {
  if (!workerId) return null;
  const worker = await workersDb.getWorker(workerId);
  if (!worker || !worker.active) {
    res.status(400).json({ error: 'Ese trabajador ya no esta disponible' });
    return undefined;
  }
  return worker.id;
}

function parseLocalDate(res, value) {
  try {
    return localNaiveToUtcIso(value);
  } catch (err) {
    res.status(400).json({ error: 'Fecha u hora invalida' });
    return null;
  }
}

// --- chats ---

router.get('/chats', asyncHandler(async (req, res) => {
  res.json(await contactsDb.listContacts());
}));

router.get('/chats/:id/messages', asyncHandler(async (req, res) => {
  res.json(await messagesDb.listMessagesForContact(req.params.id, 50));
}));

router.post('/chats/:id/messages', asyncHandler(async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contacto no encontrado' });

  const text = (req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Falta el texto del mensaje' });

  const sock = getSock();
  if (!sock) return res.status(503).json({ error: 'WhatsApp no esta conectado en este momento' });

  await sender.sendText(sock, contact, text, 'human');
  await contactsDb.setNeedsAttention(contact.id, false);
  await contactsDb.setAiEnabled(contact.id, false);
  res.json({ ok: true });
}));

router.post('/chats/:id/toggle-ai', asyncHandler(async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contacto no encontrado' });

  const updated = await contactsDb.setAiEnabled(contact.id, !contact.ai_active);
  hub.emit('contact', { contact: updated });
  res.json(updated);
}));

router.post('/chats/:id/resolve-alert', asyncHandler(async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contacto no encontrado' });

  const updated = await contactsDb.setNeedsAttention(contact.id, false);
  hub.emit('contact', { contact: updated });
  res.json(updated);
}));

// --- lealtad por contacto ---

router.get('/chats/:id/loyalty', asyncHandler(async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contacto no encontrado' });
  res.json(await loyalty.getSummary(contact.id));
}));

router.post('/chats/:id/loyalty/toggle', asyncHandler(async (req, res) => {
  const contact = await contactsDb.getContact(req.params.id);
  if (!contact) return res.status(404).json({ error: 'Contacto no encontrado' });
  await contactsDb.setLoyaltyEnabled(contact.id, !contact.loyalty_enabled);
  res.json(await loyalty.getSummary(contact.id));
}));

router.post('/chats/:id/referral', asyncHandler(async (req, res) => {
  try {
    await loyalty.setReferral(Number(req.params.id), Number(req.body.referrerId));
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  res.json(await loyalty.getSummary(Number(req.params.id)));
}));

// --- citas ---

router.get('/appointments', asyncHandler(async (req, res) => {
  const { from, to, status } = req.query;
  res.json(await appointmentsDb.listAppointments({
    from: from || undefined,
    to: to || undefined,
    statuses: status ? [status] : undefined,
  }));
}));

router.get('/appointments/:id', asyncHandler(async (req, res) => {
  const appointment = await appointmentsDb.getAppointmentWithDetails(req.params.id);
  if (!appointment) return res.status(404).json({ error: 'Cita no encontrada' });
  const [items, rewards] = await Promise.all([
    appointmentsDb.getAppointmentItems(appointment.id),
    rewardsDb.listRewardsForAppointment(appointment.id),
  ]);
  res.json({ ...appointment, items, rewards: rewards.map((r) => ({ percent: r.percent, label: loyalty.rewardLabel(r), used: Boolean(r.used_at) })) });
}));

router.post('/appointments', asyncHandler(async (req, res) => {
  const { contactId, contactName, workerId, scheduledAt, durationMinutes, title, notes, itemIds, force } = req.body;
  if (!scheduledAt) return res.status(400).json({ error: 'Falta la fecha/hora' });

  let contact;
  if (contactId) {
    contact = await contactsDb.getContact(contactId);
    if (!contact) return res.status(404).json({ error: 'Contacto no encontrado' });
  } else if (!(contactName || '').trim()) {
    return res.status(400).json({ error: 'Escribe un nombre o selecciona un contacto existente' });
  }

  const resolvedWorkerId = await resolveWorkerId(res, workerId);
  if (resolvedWorkerId === undefined) return;
  const scheduledAtUtc = parseLocalDate(res, scheduledAt);
  if (!scheduledAtUtc) return;

  const durationMinutesValue = Number(durationMinutes) || 30;
  const slot = { scheduledAtUtc, durationMinutes: durationMinutesValue, workerId: resolvedWorkerId };
  if (!(await ensureAvailable(res, slot, force))) return;

  if (!contact) contact = await contactsDb.createManualContact(contactName.trim());

  const created = await appointmentsDb.createAppointment({
    contactId: contact.id,
    workerId: resolvedWorkerId,
    scheduledAt: scheduledAtUtc,
    durationMinutes: durationMinutesValue,
    title,
    notes,
    createdBy: 'human',
  });

  const resolvedItems = await resolveCatalogItems(itemIds);
  const savedItems = resolvedItems.length > 0
    ? await appointmentsDb.addAppointmentItems(created.id, resolvedItems)
    : [];

  const reward = await loyalty.onAppointmentCreated(created);
  await emitAppointment('created', created);
  const notified = await notifyAppointment('created', created.id);
  res.json({ ...created, items: savedItems, notified, reward: reward ? loyalty.rewardLabel(reward) : null });
}));

router.post('/appointments/:id/reschedule', asyncHandler(async (req, res) => {
  const appointment = await appointmentsDb.getAppointment(req.params.id);
  if (!appointment) return res.status(404).json({ error: 'Cita no encontrada' });
  if (appointment.status !== 'confirmed') return res.status(400).json({ error: 'Solo se pueden reagendar citas confirmadas' });

  const { scheduledAt, workerId, force } = req.body;
  if (!scheduledAt) return res.status(400).json({ error: 'Falta la fecha/hora' });

  const resolvedWorkerId = await resolveWorkerId(res, workerId);
  if (resolvedWorkerId === undefined) return;
  const scheduledAtUtc = parseLocalDate(res, scheduledAt);
  if (!scheduledAtUtc) return;

  const slot = { scheduledAtUtc, durationMinutes: appointment.duration_minutes, workerId: resolvedWorkerId, excludeId: appointment.id };
  if (!(await ensureAvailable(res, slot, force))) return;

  const rescheduled = await appointmentsDb.rescheduleAppointment(appointment.id, scheduledAtUtc, resolvedWorkerId);
  await emitAppointment('rescheduled', rescheduled);
  const notified = await notifyAppointment('rescheduled', rescheduled.id);
  res.json({ ...rescheduled, notified });
}));

router.post('/appointments/:id/status', asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!['completed', 'no_show'].includes(status)) return res.status(400).json({ error: 'Estado invalido' });

  const appointment = await appointmentsDb.getAppointment(req.params.id);
  if (!appointment) return res.status(404).json({ error: 'Cita no encontrada' });
  if (appointment.status !== 'confirmed') return res.status(400).json({ error: 'Solo se puede marcar una cita confirmada' });

  const updated = await appointmentsDb.setStatus(appointment.id, status);
  if (status === 'completed') await loyalty.onAppointmentCompleted(updated);
  else await loyalty.onAppointmentReleased(updated.id);
  await emitAppointment('status', updated);
  res.json(updated);
}));

router.post('/appointments/:id/cancel', asyncHandler(async (req, res) => {
  const appointment = await appointmentsDb.getAppointment(req.params.id);
  if (!appointment) return res.status(404).json({ error: 'Cita no encontrada' });
  if (appointment.status === 'cancelled') return res.json(appointment);

  const wasUpcoming = appointment.status === 'confirmed' && new Date(appointment.scheduled_at) > new Date();
  const cancelled = await appointmentsDb.cancelAppointment(appointment.id);
  await loyalty.onAppointmentReleased(appointment.id);
  await emitAppointment('cancelled', cancelled);
  const notified = wasUpcoming ? await notifyAppointment('cancelled', cancelled.id) : false;
  res.json({ ...cancelled, notified });
}));

router.get('/calendar', asyncHandler(async (req, res) => {
  const { view, date } = req.query;
  const resolved = resolveRange({ view, date, tz: config.businessTz });

  const appointmentRows = await appointmentsDb.listAppointments({
    from: resolved.range.rangeStart.toJSDate(),
    to: resolved.range.rangeEnd.minus({ millisecond: 1 }).toJSDate(),
    statuses: CALENDAR_STATUSES,
  });

  const { payload } = buildCalendarPayload({ tz: config.businessTz, appointmentRows, resolved });
  res.json(payload);
}));

// --- trabajadores ---

function parseSchedule(res, schedule) {
  if (!schedule) return null;
  try {
    return availability.normalizeWeek(schedule);
  } catch (err) {
    res.status(400).json({ error: err.message });
    return undefined;
  }
}

router.get('/workers', asyncHandler(async (req, res) => {
  res.json(await workersDb.listWorkers());
}));

router.post('/workers', auth.requireAdmin, asyncHandler(async (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Falta el nombre del trabajador' });
  res.json(await workersDb.createWorker(name));
}));

router.put('/workers/:id', auth.requireAdmin, asyncHandler(async (req, res) => {
  const worker = await workersDb.getWorker(req.params.id);
  if (!worker) return res.status(404).json({ error: 'Trabajador no encontrado' });

  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Falta el nombre del trabajador' });
  const schedule = parseSchedule(res, req.body.schedule);
  if (schedule === undefined) return;

  res.json(await workersDb.updateWorker(worker.id, { name, schedule }));
}));

router.post('/workers/:id/toggle', auth.requireAdmin, asyncHandler(async (req, res) => {
  const worker = await workersDb.getWorker(req.params.id);
  if (!worker) return res.status(404).json({ error: 'Trabajador no encontrado' });
  res.json(await workersDb.setActive(worker.id, !worker.active));
}));

// --- catalogo ---

function parseCatalogBody(res, body) {
  const { type, name, price, durationMinutes } = body;
  if (!['product', 'service'].includes(type)) {
    res.status(400).json({ error: 'El tipo debe ser producto o servicio' });
    return null;
  }
  const trimmedName = (name || '').trim();
  if (!trimmedName) {
    res.status(400).json({ error: 'Falta el nombre' });
    return null;
  }
  const priceValue = Number(price);
  if (!Number.isFinite(priceValue) || priceValue < 0) {
    res.status(400).json({ error: 'Precio invalido' });
    return null;
  }
  return {
    type,
    name: trimmedName,
    price: priceValue,
    durationMinutes: type === 'service' ? Number(durationMinutes) || null : null,
  };
}

router.get('/catalog', asyncHandler(async (req, res) => {
  res.json(await catalogDb.listCatalogItems());
}));

router.post('/catalog', auth.requireAdmin, asyncHandler(async (req, res) => {
  const data = parseCatalogBody(res, req.body);
  if (!data) return;
  res.json(await catalogDb.createCatalogItem(data));
}));

router.put('/catalog/:id', auth.requireAdmin, asyncHandler(async (req, res) => {
  const item = await catalogDb.getCatalogItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'No encontrado' });
  const data = parseCatalogBody(res, req.body);
  if (!data) return;
  res.json(await catalogDb.updateCatalogItem(item.id, data));
}));

router.post('/catalog/:id/toggle', auth.requireAdmin, asyncHandler(async (req, res) => {
  const item = await catalogDb.getCatalogItem(req.params.id);
  if (!item) return res.status(404).json({ error: 'No encontrado' });
  res.json(await catalogDb.setActive(item.id, !item.active));
}));

// --- horario del negocio ---

router.get('/settings/business-hours', asyncHandler(async (req, res) => {
  res.json(await availability.getBusinessHours());
}));

router.put('/settings/business-hours', auth.requireAdmin, asyncHandler(async (req, res) => {
  try {
    res.json(await availability.setBusinessHours(req.body));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}));

router.get('/settings/holidays', asyncHandler(async (req, res) => {
  res.json(await availability.getHolidays());
}));

router.put('/settings/holidays', auth.requireAdmin, asyncHandler(async (req, res) => {
  try {
    res.json(await availability.setHolidays(req.body));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}));

// --- negocio, avisos y lealtad ---

router.get('/settings/business', auth.requireAdmin, asyncHandler(async (req, res) => {
  const [profile, notifications] = await Promise.all([business.getProfile(), business.getNotifications()]);
  res.json({ profile, notifications });
}));

router.put('/settings/business', auth.requireAdmin, asyncHandler(async (req, res) => {
  const [profile, notifications] = await Promise.all([
    business.setProfile(req.body.profile || {}),
    business.setNotifications(req.body.notifications || {}),
  ]);
  res.json({ profile, notifications });
}));

router.get('/settings/loyalty', asyncHandler(async (req, res) => {
  res.json(await business.getLoyalty());
}));

router.put('/settings/loyalty', auth.requireAdmin, asyncHandler(async (req, res) => {
  res.json(await business.setLoyalty(req.body));
}));

// --- metricas ---

router.get('/metrics', auth.requireAdmin, asyncHandler(async (req, res) => {
  const tz = config.businessTz;
  const today = DateTime.now().setZone(tz).startOf('day');
  let from = req.query.from ? DateTime.fromISO(req.query.from, { zone: tz }).startOf('day') : today.minus({ days: 29 });
  let to = req.query.to ? DateTime.fromISO(req.query.to, { zone: tz }).startOf('day').plus({ days: 1 }) : today.plus({ days: 1 });
  if (!from.isValid || !to.isValid || from >= to) return res.status(400).json({ error: 'Rango de fechas invalido' });
  if (to.diff(from, 'days').days > 366) from = to.minus({ days: 366 });
  res.json({ from: from.toISODate(), to: to.minus({ days: 1 }).toISODate(), ...(await metricsDb.getMetrics(from, to, tz)) });
}));

// --- usuarios ---

router.get('/users', auth.requireAdmin, asyncHandler(async (req, res) => {
  res.json(await usersDb.listUsers());
}));

router.post('/users', auth.requireAdmin, asyncHandler(async (req, res) => {
  const name = (req.body.name || '').trim();
  const username = (req.body.username || '').trim();
  const role = req.body.role === 'admin' ? 'admin' : 'operator';
  if (!name || !username) return res.status(400).json({ error: 'Falta el nombre o el usuario' });
  const passwordError = auth.validatePassword(req.body.password);
  if (passwordError) return res.status(400).json({ error: passwordError });
  if (await usersDb.getUserWithPasswordByUsername(username)) return res.status(409).json({ error: 'Ese usuario ya existe' });

  res.json(await usersDb.createUser({ username, name, passwordHash: auth.hashPassword(req.body.password), role }));
}));

router.put('/users/:id', auth.requireAdmin, asyncHandler(async (req, res) => {
  const user = await usersDb.getUser(req.params.id);
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

  const name = (req.body.name || '').trim();
  const role = req.body.role === 'admin' ? 'admin' : 'operator';
  const active = req.body.active !== false;
  if (!name) return res.status(400).json({ error: 'Falta el nombre' });

  const isSelf = user.id === req.user.id;
  if (isSelf && (!active || role !== 'admin')) {
    return res.status(400).json({ error: 'No puedes quitarte el rol de administrador ni desactivarte a ti mismo' });
  }
  const losesAdmin = user.role === 'admin' && user.active && (role !== 'admin' || !active);
  if (losesAdmin && (await usersDb.countActiveAdmins()) <= 1) {
    return res.status(400).json({ error: 'Debe quedar al menos un administrador activo' });
  }

  if (req.body.password) {
    const passwordError = auth.validatePassword(req.body.password);
    if (passwordError) return res.status(400).json({ error: passwordError });
    await usersDb.setPassword(user.id, auth.hashPassword(req.body.password));
    if (!isSelf) await usersDb.deleteUserSessions(user.id);
  }

  const updated = await usersDb.updateUser(user.id, { name, role, active });
  if (!active) await usersDb.deleteUserSessions(user.id);
  res.json(updated);
}));

// --- notificaciones push del dispositivo ---

router.get('/push/public-key', (req, res) => {
  const key = push.getPublicKey();
  if (!key) return res.status(503).json({ error: 'Las notificaciones no están disponibles' });
  res.json({ publicKey: key });
});

router.post('/push/subscribe', asyncHandler(async (req, res) => {
  try {
    await push.saveSubscription(req.user.id, req.body);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  res.json({ ok: true });
}));

router.post('/push/unsubscribe', asyncHandler(async (req, res) => {
  if (req.body.endpoint) await push.removeSubscription(req.body.endpoint);
  res.json({ ok: true });
}));

router.post('/push/test', asyncHandler(async (req, res) => {
  push.notifyAll({ title: '🔔 Notificaciones activadas', body: 'Así te avisaremos de chats que necesitan atención, citas nuevas y desconexiones.', url: '/chats', tag: 'test', userId: req.user.id });
  res.json({ ok: true });
}));

// --- estado de WhatsApp y eventos en vivo ---

router.get('/whatsapp-status', asyncHandler(async (req, res) => {
  const status = getStatus();
  const qr = getQr();
  res.json({ status, qrDataUrl: qr ? await qrToDataUrl(qr) : null });
}));

router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('\n');

  const eventTypes = ['message', 'appointment', 'whatsapp-status', 'contact'];
  const listeners = eventTypes.map((type) => {
    const listener = (payload) => res.write(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`);
    hub.on(type, listener);
    return [type, listener];
  });

  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    listeners.forEach(([type, listener]) => hub.off(type, listener));
  });
});

module.exports = router;
