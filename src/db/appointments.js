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

async function rescheduleAppointment(id, scheduledAt) {
  const result = await pool.query(
    `UPDATE appointments SET scheduled_at = $1, updated_at = now() WHERE id = $2 RETURNING *`,
    [scheduledAt, id]
  );
  return result.rows[0] || null;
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

async function listAppointments({ from, to, status } = {}) {
  const result = await pool.query(
    `SELECT a.*, c.display_name, c.phone_number, w.name AS worker_name, w.active AS worker_active
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     LEFT JOIN workers w ON w.id = a.worker_id
     WHERE ($1::timestamptz IS NULL OR a.scheduled_at >= $1)
       AND ($2::timestamptz IS NULL OR a.scheduled_at <= $2)
       AND ($3::text IS NULL OR a.status = $3)
     ORDER BY a.scheduled_at ASC`,
    [from || null, to || null, status || null]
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
  cancelAppointment,
  getAppointment,
  getAppointmentWithDetails,
  listUpcomingForContact,
  listAppointments,
  addAppointmentItems,
  getAppointmentItems,
  findConflicts,
};
