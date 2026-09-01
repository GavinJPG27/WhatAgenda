const { DateTime } = require('luxon');
const config = require('../config');

function localNaiveToUtcIso(localDateTimeStr) {
  const dt = DateTime.fromISO(localDateTimeStr, { zone: config.businessTz });
  if (!dt.isValid) {
    throw new Error(`Fecha invalida: ${localDateTimeStr} (${dt.invalidReason})`);
  }
  return dt.toUTC().toISO();
}

module.exports = { localNaiveToUtcIso };
