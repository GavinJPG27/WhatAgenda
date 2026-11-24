const catalogDb = require('../db/catalog');

async function resolveCatalogItems(itemIds) {
  const ids = Array.isArray(itemIds) ? itemIds.filter((id) => Number.isInteger(id)) : [];
  if (ids.length === 0) return [];

  const rows = await catalogDb.getCatalogItemsByIds(ids);
  return rows
    .filter((row) => row.active)
    .map((row) => ({
      catalogItemId: row.id,
      name: row.name,
      price: Number(row.price),
      quantity: 1,
      durationMinutes: row.duration_minutes || 0,
    }));
}

module.exports = { resolveCatalogItems };
