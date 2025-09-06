// src/models/Session.js
import mongoose from "mongoose";

const SessionSchema = new mongoose.Schema({
  mainUserId: { type: String, required: true, index: true },
  status: {
    type: String,
    enum: ["pending", "connected", "disconnected"],
    default: "pending",
  },
  authState: { type: Object },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

SessionSchema.pre("save", function (next) {
  this.updatedAt = new Date();
  next();
});

export default mongoose.model("Session", SessionSchema);