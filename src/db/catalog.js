const pool = require('./pool');

async function listCatalogItems() {
  const result = await pool.query('SELECT * FROM catalog_items ORDER BY type ASC, name ASC');
  return result.rows;
}

async function listActiveCatalogItems() {
  const result = await pool.query('SELECT * FROM catalog_items WHERE active = true ORDER BY type ASC, name ASC');
  return result.rows;
}

async function getCatalogItem(id) {
  const result = await pool.query('SELECT * FROM catalog_items WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function getCatalogItemsByIds(ids) {
  if (!ids || ids.length === 0) return [];
  const result = await pool.query('SELECT * FROM catalog_items WHERE id = ANY($1::int[])', [ids]);
  return result.rows;
}

async function createCatalogItem({ type, name, price, durationMinutes }) {
  const result = await pool.query(
    `INSERT INTO catalog_items (type, name, price, duration_minutes)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [type, name, price, durationMinutes || null]
  );
  return result.rows[0];
}

async function updateCatalogItem(id, { type, name, price, durationMinutes }) {
  const result = await pool.query(
    `UPDATE catalog_items SET type = $1, name = $2, price = $3, duration_minutes = $4, updated_at = now()
     WHERE id = $5
     RETURNING *`,
    [type, name, price, durationMinutes || null, id]
  );
  return result.rows[0] || null;
}

async function setActive(id, active) {
  const result = await pool.query(
    'UPDATE catalog_items SET active = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [active, id]
  );
  return result.rows[0] || null;
}

module.exports = {
  listCatalogItems,
  listActiveCatalogItems,
  getCatalogItem,
  getCatalogItemsByIds,
  createCatalogItem,
  updateCatalogItem,
  setActive,
};
