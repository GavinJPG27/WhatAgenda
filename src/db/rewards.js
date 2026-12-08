const pool = require('./pool');

async function createReward({ contactId, kind, percent }) {
  const result = await pool.query(
    'INSERT INTO rewards (contact_id, kind, percent) VALUES ($1, $2, $3) RETURNING *',
    [contactId, kind, percent]
  );
  return result.rows[0];
}

// premios sin usar del contacto (apartados o libres)
async function listOpenRewards(contactId) {
  const result = await pool.query(
    'SELECT * FROM rewards WHERE contact_id = $1 AND used_at IS NULL ORDER BY created_at ASC',
    [contactId]
  );
  return result.rows;
}

async function listRewardsForAppointment(appointmentId) {
  const result = await pool.query('SELECT * FROM rewards WHERE appointment_id = $1 ORDER BY id', [appointmentId]);
  return result.rows;
}

// aparta el premio libre mas antiguo para una cita
async function attachOldestFree(contactId, appointmentId) {
  const result = await pool.query(
    `UPDATE rewards SET appointment_id = $2
     WHERE id = (
       SELECT id FROM rewards
       WHERE contact_id = $1 AND used_at IS NULL AND appointment_id IS NULL
       ORDER BY created_at ASC LIMIT 1
     )
     RETURNING *`,
    [contactId, appointmentId]
  );
  return result.rows[0] || null;
}

async function releaseForAppointment(appointmentId) {
  await pool.query('UPDATE rewards SET appointment_id = NULL WHERE appointment_id = $1 AND used_at IS NULL', [appointmentId]);
}

async function markUsedForAppointment(appointmentId) {
  const result = await pool.query(
    'UPDATE rewards SET used_at = now() WHERE appointment_id = $1 AND used_at IS NULL RETURNING *',
    [appointmentId]
  );
  return result.rows;
}

module.exports = {
  createReward,
  listOpenRewards,
  listRewardsForAppointment,
  attachOldestFree,
  releaseForAppointment,
  markUsedForAppointment,
};
