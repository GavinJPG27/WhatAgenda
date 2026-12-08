const pool = require('./pool');

async function createAppointment({ contactId, workerId, scheduledAt, durationMinutes = 30, title, notes, createdBy = 'ai' }) {
  const result = await pool.query(
    `INSERT INTO appointments (contact_id, worker_id, title, scheduled_at, duration_minutes, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [contactId, workerId || null, title || null, scheduledAt, durationMinutes, notes || null, createdBy]
  );
  return result.rows[0];
}

async function rescheduleAppointment(id, scheduledAt, workerId) {
  const result = await pool.query(
    `UPDATE appointments
     SET scheduled_at = $1, worker_id = $2, reminder_sent_at = NULL, updated_at = now()
     WHERE id = $3
     RETURNING *`,
    [scheduledAt, workerId || null, id]
  );
  return result.rows[0] || null;
}

async function setStatus(id, status) {
  const result = await pool.query(
    `UPDATE appointments SET status = $1, updated_at = now() WHERE id = $2 RETURNING *`,
    [status, id]
  );
  return result.rows[0] || null;
}

// citas confirmadas que empiezan dentro de los proximos N minutos y aun no tienen recordatorio
async function listDueReminders(minutes) {
  const result = await pool.query(
    `SELECT a.*, c.jid, c.display_name, c.phone_number, w.name AS worker_name
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     LEFT JOIN workers w ON w.id = a.worker_id
     WHERE a.status = 'confirmed'
       AND a.reminder_sent_at IS NULL
       AND a.scheduled_at > now()
       AND a.scheduled_at <= now() + ($1 || ' minutes')::interval
       AND a.updated_at < a.scheduled_at - ($1 || ' minutes')::interval
       AND c.jid NOT LIKE 'manual:%'`,
    [minutes]
  );
  return result.rows;
}

// citas que empiezan dentro de las proximas N horas y aun no piden confirmacion de asistencia
async function listDueConfirmations(hours) {
  const result = await pool.query(
    `SELECT a.*, c.jid, c.display_name, c.phone_number, w.name AS worker_name
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     LEFT JOIN workers w ON w.id = a.worker_id
     WHERE a.status = 'confirmed'
       AND a.confirmation_requested_at IS NULL
       AND a.client_confirmed_at IS NULL
       AND a.scheduled_at > now() + interval '1 hour'
       AND a.scheduled_at <= now() + ($1 || ' hours')::interval
       AND a.updated_at < a.scheduled_at - ($1 || ' hours')::interval
       AND c.jid NOT LIKE 'manual:%'`,
    [hours]
  );
  return result.rows;
}

async function markConfirmationRequested(id) {
  const result = await pool.query(
    'UPDATE appointments SET confirmation_requested_at = now() WHERE id = $1 AND confirmation_requested_at IS NULL RETURNING id',
    [id]
  );
  return result.rowCount > 0;
}

// cita proxima del contacto que espera su respuesta de confirmacion
async function getPendingConfirmation(contactId) {
  const result = await pool.query(
    `SELECT * FROM appointments
     WHERE contact_id = $1 AND status = 'confirmed'
       AND confirmation_requested_at IS NOT NULL AND client_confirmed_at IS NULL
       AND scheduled_at > now()
     ORDER BY scheduled_at ASC LIMIT 1`,
    [contactId]
  );
  return result.rows[0] || null;
}

async function setClientConfirmed(id) {
  const result = await pool.query(
    'UPDATE appointments SET client_confirmed_at = now() WHERE id = $1 RETURNING *',
    [id]
  );
  return result.rows[0] || null;
}

async function markReminderSent(id) {
  const result = await pool.query(
    'UPDATE appointments SET reminder_sent_at = now() WHERE id = $1 AND reminder_sent_at IS NULL RETURNING id',
    [id]
  );
  return result.rowCount > 0;
}

async function cancelAppointment(id) {
  const result = await pool.query(
    `UPDATE appointments SET status = 'cancelled', updated_at = now() WHERE id = $1 RETURNING *`,
    [id]
  );
  return result.rows[0] || null;
}

async function getAppointment(id) {
  const result = await pool.query('SELECT * FROM appointments WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function getAppointmentWithDetails(id) {
  const result = await pool.query(
    `SELECT a.*, c.display_name, c.phone_number, c.jid, w.name AS worker_name
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     LEFT JOIN workers w ON w.id = a.worker_id
     WHERE a.id = $1`,
    [id]
  );
  return result.rows[0] || null;
}

async function listUpcomingForContact(contactId, limit = 10) {
  const result = await pool.query(
    `SELECT a.*, w.name AS worker_name
     FROM appointments a
     LEFT JOIN workers w ON w.id = a.worker_id
     WHERE a.contact_id = $1 AND a.status = 'confirmed' AND a.scheduled_at > now()
     ORDER BY a.scheduled_at ASC
     LIMIT $2`,
    [contactId, limit]
  );
  return result.rows;
}

async function listAppointments({ from, to, statuses } = {}) {
  const result = await pool.query(
    `SELECT a.*, c.display_name, c.phone_number, w.name AS worker_name, w.active AS worker_active
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     LEFT JOIN workers w ON w.id = a.worker_id
     WHERE ($1::timestamptz IS NULL OR a.scheduled_at >= $1)
       AND ($2::timestamptz IS NULL OR a.scheduled_at <= $2)
       AND ($3::text[] IS NULL OR a.status = ANY($3))
     ORDER BY a.scheduled_at ASC`,
    [from || null, to || null, statuses && statuses.length ? statuses : null]
  );
  return result.rows;
}

async function addAppointmentItems(appointmentId, items) {
  if (!items || items.length === 0) return [];
  const values = [];
  const placeholders = items.map((item, i) => {
    const base = i * 5;
    values.push(appointmentId, item.catalogItemId || null, item.name, item.price, item.quantity || 1);
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`;
  }).join(', ');

  const result = await pool.query(
    `INSERT INTO appointment_items (appointment_id, catalog_item_id, name, price, quantity)
     VALUES ${placeholders}
     RETURNING *`,
    values
  );
  return result.rows;
}

async function getAppointmentItems(appointmentId) {
  const result = await pool.query(
    'SELECT * FROM appointment_items WHERE appointment_id = $1 ORDER BY id ASC',
    [appointmentId]
  );
  return result.rows;
}

async function findConflicts(scheduledAt, durationMinutes, workerId = null, excludeAppointmentId = null) {
  const result = await pool.query(
    `SELECT * FROM appointments
     WHERE status = 'confirmed'
       AND worker_id IS NOT DISTINCT FROM $4
       AND ($3::int IS NULL OR id != $3)
       AND scheduled_at < ($1::timestamptz + ($2 || ' minutes')::interval)
       AND (scheduled_at + (duration_minutes || ' minutes')::interval) > $1::timestamptz`,
    [scheduledAt, durationMinutes, excludeAppointmentId, workerId]
  );
  return result.rows;
}

module.exports = {
  createAppointment,
  rescheduleAppointment,
  setStatus,
  listDueReminders,
  markReminderSent,
  listDueConfirmations,
  markConfirmationRequested,
  getPendingConfirmation,
  setClientConfirmed,
  cancelAppointment,
  getAppointment,
  getAppointmentWithDetails,
  listUpcomingForContact,
  listAppointments,
  addAppointmentItems,
  getAppointmentItems,
  findConflicts,
};
