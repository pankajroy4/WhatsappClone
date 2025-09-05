const mongoose = require('mongoose');

async function connectMongoose(uri) {
  if (!uri) throw new Error('MONGO_URI missing');
  await mongoose.connect(uri);
  console.log('Connected to MongoDB');
}

module.exports = { connectMongoose };