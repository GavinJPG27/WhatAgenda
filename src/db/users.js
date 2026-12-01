const pool = require('./pool');

const PUBLIC_COLUMNS = 'id, username, name, role, active, created_at, updated_at';

async function countUsers() {
  const result = await pool.query('SELECT count(*)::int AS n FROM users');
  return result.rows[0].n;
}

async function countActiveAdmins() {
  const result = await pool.query("SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND active");
  return result.rows[0].n;
}

async function listUsers() {
  const result = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users ORDER BY name ASC`);
  return result.rows;
}

async function getUser(id) {
  const result = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return result.rows[0] || null;
}

async function getUserWithPasswordByUsername(username) {
  const result = await pool.query('SELECT * FROM users WHERE lower(username) = lower($1)', [username]);
  return result.rows[0] || null;
}

async function createUser({ username, name, passwordHash, role }) {
  const result = await pool.query(
    `INSERT INTO users (username, name, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING ${PUBLIC_COLUMNS}`,
    [username, name, passwordHash, role]
  );
  return result.rows[0];
}

async function updateUser(id, { name, role, active }) {
  const result = await pool.query(
    `UPDATE users SET name = $1, role = $2, active = $3, updated_at = now()
     WHERE id = $4
     RETURNING ${PUBLIC_COLUMNS}`,
    [name, role, active, id]
  );
  return result.rows[0] || null;
}

async function setPassword(id, passwordHash) {
  await pool.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [passwordHash, id]);
}

async function createSession(tokenHash, userId, days) {
  await pool.query('DELETE FROM sessions WHERE expires_at < now()');
  await pool.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
    [tokenHash, userId, days]
  );
}

async function getUserBySession(tokenHash) {
  const result = await pool.query(
    `SELECT u.id, u.username, u.name, u.role, u.active
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [tokenHash]
  );
  return result.rows[0] || null;
}

async function deleteSession(tokenHash) {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}

async function deleteUserSessions(userId) {
  await pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

module.exports = {
  countUsers,
  countActiveAdmins,
  listUsers,
  getUser,
  getUserWithPasswordByUsername,
  createUser,
  updateUser,
  setPassword,
  createSession,
  getUserBySession,
  deleteSession,
  deleteUserSessions,
};
