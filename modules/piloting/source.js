const mongoose = require('mongoose');
function database() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) throw new Error('PILOTING_MONGO_NOT_READY');
  return mongoose.connection.db;
}
function tickets() { return database().collection('piloting_tickets'); }
const nonAnomaly = { status_validasi: { $ne: 'ANOMALI' } };
async function excludeAnomalies(rows, collection = tickets()) {
  const ids = [...new Set(rows.map(row => row.incident).filter(Boolean))];
  if (!ids.length) return rows;
  const rejected = await collection.find(
    { incident: { $in: ids }, status_validasi: 'ANOMALI' },
    { projection: { incident: 1 } },
  ).toArray();
  const excluded = new Set(rejected.map(row => row.incident));
  return rows.filter(row => !excluded.has(row.incident));
}
module.exports = { database, tickets, nonAnomaly, excludeAnomalies };
