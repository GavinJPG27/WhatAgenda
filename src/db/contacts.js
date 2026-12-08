const crypto = require('crypto');
const pool = require('./pool');

// ai_active: IA encendida y sin pausa temporal vigente
const SELECT_CONTACT = `SELECT *, (ai_enabled AND (ai_paused_until IS NULL OR ai_paused_until <= now())) AS ai_active FROM contacts`;

// pasa mensajes, citas y premios del contacto duplicado al principal y borra el duplicado
async function mergeContacts(keepId, dropId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE messages SET contact_id = $1 WHERE contact_id = $2', [keepId, dropId]);
    await client.query('UPDATE appointments SET contact_id = $1 WHERE contact_id = $2', [keepId, dropId]);
    await client.query('UPDATE rewards SET contact_id = $1 WHERE contact_id = $2', [keepId, dropId]);
    await client.query('UPDATE contacts SET referred_by = $1 WHERE referred_by = $2', [keepId, dropId]);
    await client.query(
      `UPDATE contacts k SET
         loyalty_enabled = k.loyalty_enabled OR d.loyalty_enabled,
         loyalty_visits = GREATEST(k.loyalty_visits, d.loyalty_visits),
         referred_by = COALESCE(k.referred_by, d.referred_by),
         needs_attention = k.needs_attention OR d.needs_attention,
         last_message_at = GREATEST(k.last_message_at, d.last_message_at),
         updated_at = now()
       FROM contacts d WHERE k.id = $1 AND d.id = $2`,
      [keepId, dropId]
    );
    await client.query('DELETE FROM contacts WHERE id = $1', [dropId]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// busca al contacto por cualquiera de sus dos identificadores (@lid o numero) y une duplicados
async function findOrCreateContact(jid, { altJid, phoneNumber, displayName } = {}) {
  const ids = [jid, altJid].filter(Boolean);
  const found = await pool.query(
    `${SELECT_CONTACT} WHERE jid = ANY($1) OR alt_jid = ANY($1) ORDER BY id ASC`,
    [ids]
  );

  let contact = found.rows[0];
  for (const duplicate of found.rows.slice(1)) {
    await mergeContacts(contact.id, duplicate.id);
    console.log(`[contactos] Unidos los chats ${contact.id} y ${duplicate.id} (mismo cliente)`);
  }

  if (!contact) {
    const inserted = await pool.query(
      `INSERT INTO contacts (jid, alt_jid, phone_number, display_name)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [jid, altJid || null, phoneNumber || null, displayName || null]
    );
    return getContact(inserted.rows[0].id);
  }

  const otherJid = ids.find((id) => id !== contact.jid) || null;
  await pool.query(
    `UPDATE contacts SET
       alt_jid = COALESCE($1, alt_jid),
       phone_number = COALESCE($2, phone_number),
       display_name = COALESCE($3, display_name),
       updated_at = now()
     WHERE id = $4`,
    [otherJid, phoneNumber || null, displayName || null, contact.id]
  );
  return getContact(contact.id);
}

async function setLoyaltyEnabled(id, enabled) {
  await pool.query('UPDATE contacts SET loyalty_enabled = $1, updated_at = now() WHERE id = $2', [enabled, id]);
  return getContact(id);
}

async function setLoyaltyVisits(id, visits) {
  await pool.query('UPDATE contacts SET loyalty_visits = $1, updated_at = now() WHERE id = $2', [visits, id]);
}

async function setReferredBy(id, referrerId) {
  await pool.query('UPDATE contacts SET referred_by = $1, updated_at = now() WHERE id = $2', [referrerId, id]);
  return getContact(id);
}

async function markReferralRewarded(id) {
  await pool.query('UPDATE contacts SET referral_rewarded = true WHERE id = $1', [id]);
}

async function countCompletedAppointments(id) {
  const result = await pool.query("SELECT count(*)::int AS n FROM appointments WHERE contact_id = $1 AND status = 'completed'", [id]);
  return result.rows[0].n;
}

// borra telefonos que en realidad eran el id @lid (no es un numero real)
async function clearFakeLidPhones() {
  await pool.query(
    `UPDATE contacts SET phone_number = NULL
     WHERE jid LIKE '%@lid' AND alt_jid IS NULL AND phone_number = split_part(jid, '@', 1)`
  );
}

// contactos @lid cuyo numero real se puede sacar de mensajes ya guardados
async function listLidContactsWithKnownPhone() {
  const result = await pool.query(
    `SELECT DISTINCT ON (c.id) c.id, c.jid, m.raw_payload->'key'->>'senderPn' AS sender_pn
     FROM contacts c
     JOIN messages m ON m.contact_id = c.id
     WHERE c.jid LIKE '%@lid' AND c.alt_jid IS NULL AND m.raw_payload->'key'->>'senderPn' IS NOT NULL
     ORDER BY c.id, m.created_at DESC`
  );
  return result.rows;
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
  mergeContacts,
  setLoyaltyEnabled,
  setLoyaltyVisits,
  setReferredBy,
  markReferralRewarded,
  countCompletedAppointments,
  listLidContactsWithKnownPhone,
  clearFakeLidPhones,
  touchLastMessageAt,
  listContacts,
  getContact,
  createManualContact,
  setAiEnabled,
  pauseAi,
  setNeedsAttention,
  countNeedsAttention,
};
