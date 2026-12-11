const { randomUUID } = require('node:crypto');
const { database } = require('../piloting/source');
function createSource(db = database()) {
  const owner = randomUUID();
  const leases = db.collection('worker_leases');
  const tickets = db.collection('piloting_tickets');
  let locked = false;
  async function renew() {
    const now = new Date();
    const result = await leases.updateOne({ _id: 'ffg-status-worker', owner, expires_at: { $gt: now } },
      { $set: { expires_at: new Date(now.getTime() + 120000) } });
    if (result.matchedCount !== 1) { locked = false; throw new Error('FFG source lock lost'); }
  }
  return {
    async lock() {
      const now = new Date();
      try {
        const lease = await leases.findOneAndUpdate({ _id: 'ffg-status-worker',
          $or: [{ expires_at: { $lte: now } }, { owner }] },
        { $set: { owner, expires_at: new Date(now.getTime() + 120000) } },
        { upsert: true, returnDocument: 'after', includeResultMetadata: false });
        if (lease?.owner !== owner) throw new Error('Another FFG worker is running');
        locked = true;
      } catch (error) {
        if (error.code === 11000) throw new Error('Another FFG worker is running');
        throw error;
      }
    },
    async byIncidents(incidents) {
      if (!locked) throw new Error('FFG source lock not acquired');
      await renew();
      if (!incidents.length) return [];
      return tickets.find({ incident: { $in: incidents } }).maxTimeMS(15000).toArray();
    },
    async close() {
      await leases.deleteOne({ _id: 'ffg-status-worker', owner });
      locked = false;
    },
  };
}
module.exports = { createSource };
