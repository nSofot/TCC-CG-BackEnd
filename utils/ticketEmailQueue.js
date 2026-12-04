import dotenv from "dotenv";
import nodemailer from "nodemailer";
import path from "path";
import { fileURLToPath } from "url";
import TicketEmailJob from "../models/ticketEmailJob.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const sender = process.env.VITE_EMAILL;
const mailTransport = nodemailer.createTransport({
  service: "gmail",
  host: "smtp.gmail.com",
  port: 587,
  secure: false,
  auth: {
    user: sender,
    // Prefer the dedicated mail password if both legacy variables are present.
    pass: process.env.EMAIL_PASS || process.env.VITE_EMAIL_PASSWORD,
  },
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 30000,
});

const maxAttempts = 8;
const staleLockMs = 5 * 60 * 1000;
let processing = false;

export async function queueTicketEmails(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return;
  await TicketEmailJob.insertMany(messages.map((message) => ({
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    attachments: message.attachments?.map((attachment) => ({
      filename: attachment.filename,
      content: attachment.content,
      contentType: attachment.contentType,
    })) || [],
  })));
}

export async function processTicketEmailQueue() {
  if (processing || !sender || !(process.env.EMAIL_PASS || process.env.VITE_EMAIL_PASSWORD)) return;
  processing = true;

  try {
    await TicketEmailJob.updateMany(
      { status: "processing", lockedAt: { $lt: new Date(Date.now() - staleLockMs) } },
      { $set: { status: "queued", lockedAt: null, nextAttemptAt: new Date() } }
    );

    while (true) {
      const job = await TicketEmailJob.findOneAndUpdate(
        { status: "queued", nextAttemptAt: { $lte: new Date() } },
        { $set: { status: "processing", lockedAt: new Date() }, $inc: { attempts: 1 } },
        { new: true, sort: { createdAt: 1 } }
      );

      if (!job) break;

      try {
        await mailTransport.sendMail({
          from: `"TCC Colombo Group" <${sender}>`,
          to: job.to,
          subject: job.subject,
          text: job.text,
          html: job.html,
          attachments: (job.attachments || []).map((attachment) => ({
            filename: attachment.filename,
            content: Buffer.from(attachment.content),
            contentType: attachment.contentType,
          })),
        });
        job.status = "sent";
        job.lastError = "";
        console.info(`Ticket email sent to ${job.to}.`);
      } catch (error) {
        const detail = `${error.code || "SMTP_ERROR"}: ${error.message || "Email delivery failed."}`.slice(0, 1000);
        job.lastError = detail;
        if (job.attempts >= maxAttempts) {
          job.status = "failed";
          console.error(`Ticket email permanently failed for ${job.to} after ${job.attempts} attempts: ${detail}`);
        } else {
          job.status = "queued";
          job.nextAttemptAt = new Date(Date.now() + Math.min(60, 2 ** job.attempts) * 60 * 1000);
          console.error(`Ticket email attempt ${job.attempts} failed for ${job.to}; retry scheduled: ${detail}`);
        }
      }

      job.lockedAt = null;
      await job.save();
    }
  } catch (error) {
    console.error("Ticket email queue processing failed:", error);
  } finally {
    processing = false;
  }
}

export function startTicketEmailWorker() {
  if (!sender || !(process.env.EMAIL_PASS || process.env.VITE_EMAIL_PASSWORD)) {
    console.error("Ticket email worker cannot send mail: VITE_EMAILL and a mail password must be configured on the backend.");
  }
  void processTicketEmailQueue();
  const timer = setInterval(() => void processTicketEmailQueue(), 10000);
  timer.unref();
}
