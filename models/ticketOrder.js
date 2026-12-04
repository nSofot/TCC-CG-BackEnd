import mongoose from "mongoose";

const ticketOrderSchema = new mongoose.Schema({
  referenceNumber: { type: String, unique: true, sparse: true, trim: true },
  eventName: { type: String, required: true, trim: true, maxlength: 120 },
  firstName: { type: String, required: true, trim: true, maxlength: 80 },
  lastName: { type: String, required: true, trim: true, maxlength: 80 },
  mobileNumber: { type: String, required: true, trim: true, maxlength: 30 },
  emailAddress: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  paidAmount: { type: Number, required: true, min: 0 },
  ticketQuantity: { type: Number, required: true, min: 1, max: 75, default: 1 },
  paymentSlip: { type: String, required: true },
  // Keep private receipt bytes in MongoDB so they survive app restarts/redeploys.
  paymentSlipData: { type: Buffer, select: false },
  paymentSlipMimeType: { type: String, select: false },
  paymentSlipStorage: { type: String, enum: ["supabase", "mongodb"], select: false },
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
}, { timestamps: true });

export default mongoose.model("TicketOrder", ticketOrderSchema);
