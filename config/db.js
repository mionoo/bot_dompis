const mongoose = require('mongoose');
async function connectDB() {
  await mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/bot_TA?replicaSet=rs0', { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000, socketTimeoutMS: 30000 });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName) throw new Error('PILOTING_REPLICA_SET_REQUIRED');
}
module.exports = connectDB;
