const mongoose = require('mongoose');
function database() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) throw new Error('PILOTING_MONGO_NOT_READY');
  return mongoose.connection.db;
}
function tickets() { return database().collection('piloting_tickets'); }
const nonAnomaly = { status_validasi: { $ne: 'ANOMALI' } };
async function excludeAnomalies(rows) {
  const ids = [...new Set(rows.map(row => row.incident).filter(Boolean))];
  if (!ids.length) return rows;
  const excluded = new Set();
  const db = database();
  for (let start = 0; start < ids.length; start += 1000) {
    const query = { incident: { $in: ids.slice(start, start + 1000) } };
    const options = { projection: { incident: 1 } };
    const current = await db.collection('piloting_tickets')
      .find({ ...query, status_validasi: 'ANOMALI' }, options).toArray();
    const archived = await db.collection('piloting_ticket_anomalies').find(query, options).toArray();
    for (const row of [...current, ...archived]) excluded.add(row.incident);
  }
  return rows.filter(row => !excluded.has(row.incident));
}
module.exports = { database, tickets, nonAnomaly, excludeAnomalies };
