const crypto = require('crypto');
const pool = require('./pool');

// ai_active: IA encendida y sin pausa temporal vigente
const SELECT_CONTACT = `SELECT *, (ai_enabled AND (ai_paused_until IS NULL OR ai_paused_until <= now())) AS ai_active FROM contacts`;

async function findOrCreateContact(jid, { phoneNumber, displayName } = {}) {
  const existing = await pool.query(`${SELECT_CONTACT} WHERE jid = $1`, [jid]);
  if (existing.rows.length > 0) {
    if (displayName && displayName !== existing.rows[0].display_name) {
      await pool.query('UPDATE contacts SET display_name = $1, updated_at = now() WHERE id = $2', [displayName, existing.rows[0].id]);
      return getContact(existing.rows[0].id);
    }
    return existing.rows[0];
  }

  const inserted = await pool.query(
    `INSERT INTO contacts (jid, phone_number, display_name)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [jid, phoneNumber || null, displayName || null]
  );
  return getContact(inserted.rows[0].id);
}

async function touchLastMessageAt(contactId) {
  await pool.query('UPDATE contacts SET last_message_at = now(), updated_at = now() WHERE id = $1', [contactId]);
}

async function listContacts() {
  const result = await pool.query(`${SELECT_CONTACT} ORDER BY needs_attention DESC, last_message_at DESC NULLS LAST`);
  return result.rows;
}

async function getContact(id) {
  const result = await pool.query(`${SELECT_CONTACT} WHERE id = $1`, [id]);
  return result.rows[0] || null;
}

async function createManualContact(displayName) {
  const jid = `manual:${crypto.randomUUID()}`;
  const result = await pool.query(
    `INSERT INTO contacts (jid, display_name, ai_enabled)
     VALUES ($1, $2, false)
     RETURNING id`,
    [jid, displayName]
  );
  return getContact(result.rows[0].id);
}

async function setAiEnabled(id, aiEnabled) {
  await pool.query(
    'UPDATE contacts SET ai_enabled = $1, ai_paused_until = NULL, updated_at = now() WHERE id = $2',
    [aiEnabled, id]
  );
  return getContact(id);
}

async function pauseAi(id, minutes) {
  await pool.query(
    `UPDATE contacts SET ai_paused_until = now() + ($1 || ' minutes')::interval, updated_at = now() WHERE id = $2`,
    [minutes, id]
  );
  return getContact(id);
}

async function setNeedsAttention(id, needsAttention) {
  await pool.query('UPDATE contacts SET needs_attention = $1, updated_at = now() WHERE id = $2', [needsAttention, id]);
  return getContact(id);
}

async function countNeedsAttention() {
  const result = await pool.query('SELECT count(*)::int AS n FROM contacts WHERE needs_attention');
  return result.rows[0].n;
}

module.exports = {
  findOrCreateContact,
  touchLastMessageAt,
  listContacts,
  getContact,
  createManualContact,
  setAiEnabled,
  pauseAi,
  setNeedsAttention,
  countNeedsAttention,
};
