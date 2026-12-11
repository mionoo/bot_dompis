const mongoose = require('mongoose');
function database() {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) throw new Error('PILOTING_MONGO_NOT_READY');
  return mongoose.connection.db;
}
function tickets() { return database().collection('piloting_tickets'); }
module.exports = { database, tickets };
