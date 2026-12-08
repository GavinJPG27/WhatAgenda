const { DateTime } = require('luxon');
const pool = require('./pool');

// arma los numeros del panel de metricas para el periodo [from, to)
async function getMetrics(from, to, tz) {
  const [apptRows, serviceRows, newClients, rewardsIssued] = await Promise.all([
    pool.query(
      `SELECT a.id, a.status, a.created_by, a.scheduled_at, a.client_confirmed_at,
              COALESCE(w.name, 'Sin asignar') AS worker_name,
              COALESCE(i.total, 0) AS items_total,
              COALESCE(r.percent, 0) AS discount_percent
       FROM appointments a
       LEFT JOIN workers w ON w.id = a.worker_id
       LEFT JOIN (SELECT appointment_id, SUM(price * quantity) AS total FROM appointment_items GROUP BY appointment_id) i ON i.appointment_id = a.id
       LEFT JOIN (SELECT appointment_id, MAX(percent) AS percent FROM rewards WHERE appointment_id IS NOT NULL GROUP BY appointment_id) r ON r.appointment_id = a.id
       WHERE a.scheduled_at >= $1 AND a.scheduled_at < $2`,
      [from.toJSDate(), to.toJSDate()]
    ),
    pool.query(
      `SELECT ai.name, SUM(ai.quantity)::int AS count, SUM(ai.price * ai.quantity) AS total
       FROM appointment_items ai
       JOIN appointments a ON a.id = ai.appointment_id
       WHERE a.scheduled_at >= $1 AND a.scheduled_at < $2 AND a.status <> 'cancelled'
       GROUP BY ai.name ORDER BY count DESC, total DESC LIMIT 8`,
      [from.toJSDate(), to.toJSDate()]
    ),
    pool.query(
      `SELECT count(*)::int AS n FROM contacts WHERE created_at >= $1 AND created_at < $2 AND jid NOT LIKE 'manual:%'`,
      [from.toJSDate(), to.toJSDate()]
    ),
    pool.query('SELECT count(*)::int AS n FROM rewards WHERE created_at >= $1 AND created_at < $2', [from.toJSDate(), to.toJSDate()]),
  ]);

  const rows = apptRows.rows;
  const byStatus = { confirmed: 0, completed: 0, cancelled: 0, no_show: 0 };
  const byCreator = { ai: 0, human: 0 };
  const byWorker = new Map();
  const byDay = new Map();
  let revenue = 0;
  let expectedRevenue = 0;

  for (let d = from; d < to; d = d.plus({ days: 1 })) byDay.set(d.toISODate(), 0);

  for (const row of rows) {
    byStatus[row.status] = (byStatus[row.status] || 0) + 1;
    if (row.status === 'cancelled') continue;
    byCreator[row.created_by] += 1;
    byWorker.set(row.worker_name, (byWorker.get(row.worker_name) || 0) + 1);
    const day = DateTime.fromJSDate(row.scheduled_at).setZone(tz).toISODate();
    if (byDay.has(day)) byDay.set(day, byDay.get(day) + 1);
    const net = Number(row.items_total) * (1 - Number(row.discount_percent) / 100);
    if (row.status === 'completed') revenue += net;
    if (row.status === 'confirmed') expectedRevenue += net;
  }

  const attended = byStatus.completed + byStatus.no_show;
  const active = rows.length - byStatus.cancelled;
  return {
    total: rows.length,
    active,
    byStatus,
    byCreator,
    botShare: active ? byCreator.ai / active : 0,
    noShowRate: attended ? byStatus.no_show / attended : 0,
    revenue,
    expectedRevenue,
    newClients: newClients.rows[0].n,
    rewardsIssued: rewardsIssued.rows[0].n,
    byDay: [...byDay.entries()].map(([date, count]) => ({ date, count })),
    byWorker: [...byWorker.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    topServices: serviceRows.rows.map((s) => ({ name: s.name, count: s.count, total: Number(s.total) })),
  };
}

module.exports = { getMetrics };
