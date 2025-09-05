const mongoose = require('mongoose');

const SessionSchema = new mongoose.Schema({
  mainUserId: { type: String, required: true, index: true },
  app: { type: String },
  status: { type: String, enum: ['qr','connected','disconnected'], default: 'qr' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
  // authState will store the Baileys creds blob. In production, encrypt this field.
  // authState: { type: Object },
    authState: {
    creds: Object,
    keys: Object
  }
});

SessionSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  next();
});

module.exports = mongoose.model('Session', SessionSchema);