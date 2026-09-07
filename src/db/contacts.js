const crypto = require('crypto');
const pool = require('./pool');

async function findOrCreateContact(jid, { phoneNumber, displayName } = {}) {
  const existing = await pool.query('SELECT * FROM contacts WHERE jid = $1', [jid]);
  if (existing.rows.length > 0) {
    if (displayName && displayName !== existing.rows[0].display_name) {
      const updated = await pool.query(
        'UPDATE contacts SET display_name = $1, updated_at = now() WHERE id = $2 RETURNING *',
        [displayName, existing.rows[0].id]
      );
      return updated.rows[0];
    }
    return existing.rows[0];
  }

  const inserted = await pool.query(
    `INSERT INTO contacts (jid, phone_number, display_name)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [jid, phoneNumber || null, displayName || null]
  );
  return inserted.rows[0];
}

async function touchLastMessageAt(contactId) {
  await pool.query('UPDATE contacts SET last_message_at = now(), updated_at = now() WHERE id = $1', [contactId]);
}

async function listContacts() {
  const result = await pool.query('SELECT * FROM contacts ORDER BY last_message_at DESC NULLS LAST');
  return result.rows;
}

async function getContact(id) {
  const result = await pool.query('SELECT * FROM contacts WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function createManualContact(displayName) {
  const jid = `manual:${crypto.randomUUID()}`;
  const result = await pool.query(
    `INSERT INTO contacts (jid, display_name, ai_enabled)
     VALUES ($1, $2, false)
     RETURNING *`,
    [jid, displayName]
  );
  return result.rows[0];
}

async function setAiEnabled(id, aiEnabled) {
  const result = await pool.query(
    'UPDATE contacts SET ai_enabled = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [aiEnabled, id]
  );
  return result.rows[0];
}

module.exports = {
  findOrCreateContact,
  touchLastMessageAt,
  listContacts,
  getContact,
  createManualContact,
  setAiEnabled,
};
