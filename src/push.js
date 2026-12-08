const webpush = require('web-push');
const pool = require('./db/pool');
const settingsDb = require('./db/settings');
const config = require('./config');

const PUSH_TTL_SECONDS = 60 * 60;
let vapidPublicKey = null;

// crea las llaves VAPID la primera vez y las guarda en la base
async function initPush() {
  let keys = await settingsDb.getSetting('vapid_keys');
  if (!keys) {
    keys = webpush.generateVAPIDKeys();
    await settingsDb.setSetting('vapid_keys', keys);
  }
  webpush.setVapidDetails(config.vapidSubject, keys.publicKey, keys.privateKey);
  vapidPublicKey = keys.publicKey;
}

function getPublicKey() {
  return vapidPublicKey;
}

async function saveSubscription(userId, subscription) {
  if (!subscription || !subscription.endpoint || !subscription.keys) throw new Error('Suscripción invalida');
  await pool.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, keys) VALUES ($1, $2, $3)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys`,
    [userId, subscription.endpoint, JSON.stringify(subscription.keys)]
  );
}

async function removeSubscription(endpoint) {
  await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
}

// manda la notificacion a los dispositivos de usuarios activos (o solo de un usuario)
async function notifyAll({ title, body, url = '/chats', tag, userId = null }) {
  if (!vapidPublicKey) return;
  const result = await pool.query(
    `SELECT s.endpoint, s.keys FROM push_subscriptions s JOIN users u ON u.id = s.user_id
     WHERE u.active AND ($1::int IS NULL OR u.id = $1)`,
    [userId]
  );
  const payload = JSON.stringify({ title, body, url, tag });
  await Promise.all(result.rows.map(async (row) => {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: row.keys }, payload, { TTL: PUSH_TTL_SECONDS });
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) await removeSubscription(row.endpoint);
      else console.error('[push] No se pudo enviar la notificación:', err.statusCode || err.message);
    }
  }));
}

// version que nunca rompe el flujo de quien la llama
function notifyAllSafe(message) {
  notifyAll(message).catch((err) => console.error('[push] Error:', err.message));
}

module.exports = { initPush, getPublicKey, saveSubscription, removeSubscription, notifyAll: notifyAllSafe };
