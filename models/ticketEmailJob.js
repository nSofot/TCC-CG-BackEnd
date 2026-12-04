import mongoose from "mongoose";

const attachmentSchema = new mongoose.Schema({
  filename: { type: String, required: true },
  content: { type: Buffer, required: true },
  contentType: { type: String, default: "application/octet-stream" },
}, { _id: false });

const ticketEmailJobSchema = new mongoose.Schema({
  to: { type: String, required: true },
  subject: { type: String, required: true },
  text: { type: String, required: true },
  html: { type: String, required: true },
  // This model is only read by the private mail worker; keeping bytes selected
  // avoids accidentally sending a name-only attachment after queue reload.
  attachments: { type: [attachmentSchema], default: [] },
  status: { type: String, enum: ["queued", "processing", "sent", "failed"], default: "queued" },
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now },
  lockedAt: { type: Date, default: null },
  lastError: { type: String, default: "" },
}, { timestamps: true });

ticketEmailJobSchema.index({ status: 1, nextAttemptAt: 1, createdAt: 1 });

export default mongoose.model("TicketEmailJob", ticketEmailJobSchema);
