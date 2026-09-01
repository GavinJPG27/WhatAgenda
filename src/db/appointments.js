const pool = require('./pool');

async function createAppointment({ contactId, scheduledAt, durationMinutes = 30, title, notes, createdBy = 'ai' }) {
  const result = await pool.query(
    `INSERT INTO appointments (contact_id, title, scheduled_at, duration_minutes, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [contactId, title || null, scheduledAt, durationMinutes, notes || null, createdBy]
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

async function listUpcomingForContact(contactId, limit = 10) {
  const result = await pool.query(
    `SELECT * FROM appointments
     WHERE contact_id = $1 AND status = 'confirmed' AND scheduled_at > now()
     ORDER BY scheduled_at ASC
     LIMIT $2`,
    [contactId, limit]
  );
  return result.rows;
}

async function listAppointments({ from, to, status } = {}) {
  const result = await pool.query(
    `SELECT a.*, c.display_name, c.phone_number
     FROM appointments a
     JOIN contacts c ON c.id = a.contact_id
     WHERE ($1::timestamptz IS NULL OR a.scheduled_at >= $1)
       AND ($2::timestamptz IS NULL OR a.scheduled_at <= $2)
       AND ($3::text IS NULL OR a.status = $3)
     ORDER BY a.scheduled_at ASC`,
    [from || null, to || null, status || null]
  );
  return result.rows;
}

async function findConflicts(scheduledAt, durationMinutes, excludeAppointmentId = null) {
  const result = await pool.query(
    `SELECT * FROM appointments
     WHERE status = 'confirmed'
       AND ($3::int IS NULL OR id != $3)
       AND scheduled_at < ($1::timestamptz + ($2 || ' minutes')::interval)
       AND (scheduled_at + (duration_minutes || ' minutes')::interval) > $1::timestamptz`,
    [scheduledAt, durationMinutes, excludeAppointmentId]
  );
  return result.rows;
}

module.exports = {
  createAppointment,
  rescheduleAppointment,
  cancelAppointment,
  getAppointment,
  listUpcomingForContact,
  listAppointments,
  findConflicts,
};
