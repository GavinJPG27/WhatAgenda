const pool = require('./pool');

async function insertMessage({ contactId, waMessageId, direction, sender, body, messageType = 'text', rawPayload = null }) {
  if (waMessageId) {
    const existing = await pool.query('SELECT * FROM messages WHERE wa_message_id = $1', [waMessageId]);
    if (existing.rows.length > 0) {
      return existing.rows[0];
    }
  }

  const result = await pool.query(
    `INSERT INTO messages (contact_id, wa_message_id, direction, sender, body, message_type, raw_payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [contactId, waMessageId || null, direction, sender, body, messageType, rawPayload]
  );
  return result.rows[0];
}

async function listMessagesForContact(contactId, limit = 20) {
  const result = await pool.query(
    `SELECT * FROM (
       SELECT * FROM messages WHERE contact_id = $1 ORDER BY created_at DESC LIMIT $2
     ) sub ORDER BY created_at ASC`,
    [contactId, limit]
  );
  return result.rows;
}

module.exports = {
  insertMessage,
  listMessagesForContact,
};
