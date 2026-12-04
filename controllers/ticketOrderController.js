import TicketOrder from "../models/ticketOrder.js";
import TicketCounter from "../models/ticketCounter.js";
import dotenv from "dotenv";
import path from "path";
import { randomUUID } from "crypto";
import { fileURLToPath } from "url";
import { deleteTicketSlip, downloadTicketSlip, isTicketSlipStorageConfigured, uploadTicketSlip } from "../utils/ticketSlipStorage.js";
import { queueTicketEmails, processTicketEmailQueue } from "../utils/ticketEmailQueue.js";
import { buildNewTicketOrderEmails, buildTicketStatusEmail } from "../utils/ticketOrderEmailTemplates.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const slipDirectory = path.resolve(__dirname, "../uploads/ticket-slips");
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const ticketReviewRoles = ["admin", "president", "treasurer"];
const ticketCapacity = 75;
const ticketPrice = 7500;

function canReviewTickets(req, res) {
  if (!req.user || !ticketReviewRoles.includes(req.user.memberRole)) {
    res.status(req.user ? 403 : 401).json({ message: "You are not authorized to review ticket orders." });
    return false;
  }
  return true;
}

export async function createTicketOrder(req, res) {
  const { eventName, firstName, lastName, mobileNumber, emailAddress, paidAmount } = req.body;
  const required = { eventName, firstName, lastName, mobileNumber, emailAddress, paidAmount };
  if (Object.values(required).some((value) => value === undefined || String(value).trim() === "") || !req.file) {
    return res.status(400).json({ message: "Complete all fields and attach a payment slip." });
  }
  const amount = Number(paidAmount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ message: "Paid amount must be greater than zero." });
  }
  const quantity = Number(req.body.ticketQuantity ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    return res.status(400).json({ message: "Choose between 1 and 10 tickets per request." });
  }
  if (amount !== quantity * ticketPrice) {
    return res.status(400).json({ message: `The total amount must be LKR ${(quantity * ticketPrice).toLocaleString("en-LK", { minimumFractionDigits: 2 })}.` });
  }
  const recipientEmail = String(emailAddress).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
    return res.status(400).json({ message: "Enter a valid email address." });
  }
  try {
    const currentSales = await TicketOrder.aggregate([
      { $match: { status: { $ne: "rejected" } } },
      { $group: { _id: null, sold: { $sum: { $ifNull: ["$ticketQuantity", 1] } } } },
    ]);
    const sold = currentSales[0]?.sold || 0;
    if (sold + quantity > ticketCapacity) {
      return res.status(409).json({ message: `Only ${Math.max(0, ticketCapacity - sold)} tickets remain.` });
    }
    const now = new Date();

    const yearPart = String(now.getFullYear()).slice(-2);

    const counter = await TicketCounter.findOneAndUpdate(
      { date: yearPart },
      { $inc: { sequence: 1 } },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      }
    );

    if (counter.sequence > 9999) {
      return res.status(503).json({ message: "Ticket reference numbers are full for this year." });
    }
    const referenceNumber = `CG-${yearPart}${String(counter.sequence).padStart(4, "0")}`;

    const supabaseConfigured = isTicketSlipStorageConfigured();
    const slipPath = `ticket-orders/${referenceNumber}/${randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
    const paymentSlipStorage = supabaseConfigured ? "supabase" : "mongodb";
    if (supabaseConfigured) {
      try {
        await uploadTicketSlip(req.file, slipPath);
      } catch (storageError) {
        console.error(`Could not store payment slip for ${referenceNumber}:`, storageError);
        return res.status(503).json({ message: "The payment slip could not be saved securely. Please try again later." });
      }
    } else {
      console.warn(`Supabase ticket storage is not configured; storing ${referenceNumber} payment slip privately in MongoDB.`);
    }

    let order;
    try {
      order = await TicketOrder.create({
        referenceNumber, eventName, firstName, lastName, mobileNumber, emailAddress: recipientEmail,
        paidAmount: amount,
        ticketQuantity: quantity,
        paymentSlip: slipPath,
        paymentSlipData: supabaseConfigured ? undefined : req.file.buffer,
        paymentSlipMimeType: req.file.mimetype,
        paymentSlipStorage,
      });
    } catch (databaseError) {
      if (supabaseConfigured) {
        try {
          await deleteTicketSlip(slipPath);
        } catch (cleanupError) {
          console.error(`Could not remove orphaned payment slip for ${referenceNumber}:`, cleanupError);
        }
      }
      throw databaseError;
    }
    let emailQueued = false;
    try {
      await queueTicketEmails(buildNewTicketOrderEmails(order, req.file));
      emailQueued = true;
      void processTicketEmailQueue();
    } catch (queueError) {
      console.error(`Could not queue ticket emails for ${order.referenceNumber}:`, queueError);
    }
    return res.status(201).json({
      message: emailQueued
        ? "Ticket request submitted for payment review. Confirmation and committee emails are queued."
        : "Ticket request submitted, but the email notifications could not be queued.",
      referenceNumber: order.referenceNumber,
      confirmationEmailSent: false,
      emailDeliveryPending: emailQueued,
    });
  } catch (error) {
    console.error("Ticket order submission failed:", error);
    return res.status(500).json({ message: "Could not submit the ticket request." });
  }
}

export async function getTicketOrders(req, res) {
  if (!canReviewTickets(req, res)) return;
  try {
    const filter = req.query.status && ["pending", "approved", "rejected"].includes(req.query.status)
      ? { status: req.query.status }
      : {};
    const orders = await TicketOrder.find(filter).sort({ createdAt: -1 }).lean();
    return res.json(orders);
  } catch (error) {
    console.error("Ticket order lookup failed:", error);
    return res.status(500).json({ message: "Could not load ticket orders." });
  }
}

// Public endpoint exposes only aggregate availability, never order details.
export async function getTicketAvailability(_req, res) {
  try {
    const result = await TicketOrder.aggregate([
      { $match: { status: { $ne: "rejected" } } },
      { $group: { _id: null, sold: { $sum: { $ifNull: ["$ticketQuantity", 1] } } } },
    ]);
    const sold = result[0]?.sold || 0;
    return res.json({ sold });
  } catch (error) {
    console.error("Ticket availability lookup failed:", error);
    return res.status(500).json({ message: "Could not load ticket availability." });
  }
}

export async function getPaymentSlip(req, res) {
  if (!canReviewTickets(req, res)) return;
  try {
    const order = await TicketOrder.findById(req.params.orderId)
      .select("+paymentSlipData +paymentSlipMimeType +paymentSlipStorage");
    if (!order) return res.status(404).json({ message: "Ticket order not found." });
    if (!order.paymentSlip) return res.status(404).json({ message: "No payment slip is attached to this order." });
    if (order.paymentSlipStorage === "supabase") {
      const fileBuffer = await downloadTicketSlip(order.paymentSlip);
      res.set("Content-Type", order.paymentSlipMimeType || "application/octet-stream");
      res.set("Cache-Control", "private, no-store");
      res.set("Content-Disposition", "inline");
      return res.send(fileBuffer);
    }
    if (order.paymentSlipData?.length) {
      res.set("Content-Type", order.paymentSlipMimeType || "application/octet-stream");
      res.set("Cache-Control", "private, no-store");
      res.set("Content-Disposition", "inline");
      return res.send(Buffer.from(order.paymentSlipData));
    }
    const filePath = path.resolve(slipDirectory, path.basename(order.paymentSlip));
    return res.sendFile(filePath, { headers: { "Cache-Control": "private, no-store" } }, (error) => {
      if (error && !res.headersSent) {
        console.error("Payment slip file unavailable:", error.message);
        res.status(error.statusCode === 404 ? 404 : 500).json({ message: "Payment slip file could not be found." });
      }
    });
  } catch (error) {
    console.error("Payment slip lookup failed:", error);
    return res.status(500).json({ message: "Could not load payment slip." });
  }
}

export async function updateTicketOrderStatus(req, res) {
  if (!canReviewTickets(req, res)) return;
  const { status } = req.body;
  if (!["approved", "rejected"].includes(status)) {
    return res.status(400).json({ message: "Status must be approved or rejected." });
  }
  try {
    const order = await TicketOrder.findByIdAndUpdate(
      req.params.orderId,
      { status },
      { new: true, runValidators: true }
    ).lean();
    if (!order) return res.status(404).json({ message: "Ticket order not found." });
    let emailQueued = false;
    if (order.emailAddress) {
      try {
        await queueTicketEmails([buildTicketStatusEmail(order, status)]);
        emailQueued = true;
        void processTicketEmailQueue();
      } catch (queueError) {
        console.error(`Could not queue ticket ${status} email for ${order.referenceNumber || order._id}:`, queueError);
      }
    } else {
      console.warn(`Ticket ${status} notification skipped: buyer email missing for ${order.referenceNumber || order._id}.`);
    }
    // Return as soon as the email is durably queued. SMTP delivery and retries
    // happen in the worker, so the approve/reject request never waits for Gmail.
    const message = `Ticket order ${status}.${emailQueued ? " Email notification queued." : " Email notification could not be queued."}`;
    return res.json({ message, notificationSent: false, emailQueued, order });
  } catch (error) {
    console.error("Ticket order review failed:", error);
    return res.status(500).json({ message: "Could not update ticket order." });
  }
}
