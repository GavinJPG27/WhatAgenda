const pool = require('./pool');

async function listWorkers() {
  const result = await pool.query('SELECT * FROM workers ORDER BY name ASC');
  return result.rows;
}

async function listActiveWorkers() {
  const result = await pool.query('SELECT * FROM workers WHERE active = true ORDER BY name ASC');
  return result.rows;
}

async function getWorker(id) {
  const result = await pool.query('SELECT * FROM workers WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function createWorker(name) {
  const result = await pool.query(
    'INSERT INTO workers (name) VALUES ($1) RETURNING *',
    [name]
  );
  return result.rows[0];
}

async function updateWorker(id, { name, schedule }) {
  const result = await pool.query(
    'UPDATE workers SET name = $1, schedule = $2, updated_at = now() WHERE id = $3 RETURNING *',
    [name, schedule ? JSON.stringify(schedule) : null, id]
  );
  return result.rows[0] || null;
}

async function setActive(id, active) {
  const result = await pool.query(
    'UPDATE workers SET active = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [active, id]
  );
  return result.rows[0] || null;
}

module.exports = {
  listWorkers,
  listActiveWorkers,
  getWorker,
  createWorker,
  updateWorker,
  setActive,
};
