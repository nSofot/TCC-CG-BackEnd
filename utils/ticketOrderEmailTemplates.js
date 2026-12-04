import path from "path";
import { createETicketPdf } from "./eTicket.js";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

export function buildNewTicketOrderEmails(order, paymentFile) {
  const name = `${order.firstName} ${order.lastName}`;
  const safeName = escapeHtml(name);
  const safeReference = escapeHtml(order.referenceNumber);
  const safeEvent = escapeHtml(order.eventName);
  const safeMobile = escapeHtml(order.mobileNumber);
  const safeEmail = escapeHtml(order.emailAddress);
  const safeAmount = escapeHtml(new Intl.NumberFormat("en-LK", { style: "currency", currency: "LKR" }).format(order.paidAmount));
  const fileAttachment = {
    filename: path.basename(paymentFile.originalname),
    content: paymentFile.buffer,
    contentType: paymentFile.mimetype,
  };

  return [
    {
      to: order.emailAddress,
      subject: `Ticket request received · ${order.referenceNumber}`,
      text: `Hello ${name},\n\nWe received your ticket request.\nReference number: ${order.referenceNumber}\nEvent: ${order.eventName}\nTickets: ${order.ticketQuantity}\nAmount paid: ${safeAmount}\nStatus: Pending payment review\nMobile: ${order.mobileNumber}\n\nPlease keep your reference number for follow-up. Your ticket will be confirmed after payment review.\n\nTCC Colombo Group`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#1e293b"><h2 style="color:#3730a3">Ticket request received</h2><p>Hello ${safeName},</p><p>We received your ticket request. Keep this reference number for follow-up:</p><p style="font-size:24px;font-weight:bold;letter-spacing:1px;color:#3730a3">${safeReference}</p><table style="border-collapse:collapse;width:100%"><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Event</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">${safeEvent}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Tickets</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">${order.ticketQuantity}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Amount paid</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">${safeAmount}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Status</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">Pending payment review</td></tr><tr><td style="padding:8px">Mobile</td><td style="padding:8px">${safeMobile}</td></tr></table><p>Your ticket will be confirmed after the payment slip is reviewed.</p><p>TCC Colombo Group</p></div>`,
    },
    ...[
      { to: "bharatha@dpr.lk", name: "Treasurer" },
      { to: "colombogrouptcc@gmail.com", name: "Colombo Group" },
    ].map(({ to }) => ({
      to,
      subject: `New ticket request · ${order.referenceNumber}`,
      text: `A ticket request was submitted.\n\nReference number: ${order.referenceNumber}\nEvent: ${order.eventName}\nFirst name: ${order.firstName}\nLast name: ${order.lastName}\nMobile: ${order.mobileNumber}\nPurchaser email: ${order.emailAddress}\nTickets: ${order.ticketQuantity}\nAmount paid: LKR ${Number(order.paidAmount).toFixed(2)}\nStatus: Pending payment review\n\nThe payment slip is attached.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;color:#1e293b"><h2>New ticket request</h2><table style="border-collapse:collapse;width:100%"><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Reference</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">${safeReference}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Event</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">${safeEvent}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Name</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">${escapeHtml(name)}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Mobile</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">${safeMobile}</td></tr><tr><td style="padding:8px;border-bottom:1px solid #e2e8f0">Purchaser email</td><td style="padding:8px;border-bottom:1px solid #e2e8f0">${safeEmail}</td></tr><tr><td style="padding:8px">Amount paid</td><td style="padding:8px">${safeAmount}</td></tr></table><p>The payment slip is attached.</p></div>`,
      attachments: [fileAttachment],
    })),
  ];
}

export function buildTicketStatusEmail(order, status) {
  const name = `${order.firstName} ${order.lastName}`;
  const safeName = escapeHtml(name);
  const safeEvent = escapeHtml(order.eventName);
  const reference = order.referenceNumber || "Ticket order";
  const safeReference = escapeHtml(reference);

  if (status === "approved") {
    const ticketPdf = createETicketPdf(order);
    return {
      to: order.emailAddress,
      subject: `Your e-ticket · ${order.referenceNumber}`,
      text: `Hello ${name},\n\nYour ticket request for ${order.eventName} has been approved. Your e-ticket is attached to this email.\nReference number: ${order.referenceNumber}\nTickets: ${order.ticketQuantity || 1}\nAmount paid: LKR ${order.paidAmount}\n\nPlease bring the attached ticket and reference number to the event.\n\nTCC Colombo Group`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#1e293b"><h2 style="color:#3730a3">Your ticket is approved</h2><p>Hello ${safeName},</p><p>Your request for <strong>${safeEvent}</strong> has been approved. Your e-ticket PDF is attached for ${order.ticketQuantity || 1} ticket(s).</p><div style="padding:18px;background:#101a40;color:white;border-left:6px solid #fac033"><p style="margin:0;color:#fac033;font-size:12px">REFERENCE NUMBER</p><p style="margin:8px 0 0;font-size:22px;font-weight:bold">${safeReference}</p></div><p>Bring the attached ticket and reference number to the event.</p><p>TCC Colombo Group</p></div>`,
      attachments: [{ filename: `e-ticket-${order.referenceNumber || order._id}.pdf`, content: ticketPdf, contentType: "application/pdf" }],
    };
  }

  return {
    to: order.emailAddress,
    subject: `Ticket request update · ${order.referenceNumber || "TCC Colombo Group"}`,
    text: `Hello ${name},\n\nWe are sorry, but we could not approve your ticket request for ${order.eventName}. The submitted payment could not be confirmed. If you believe this is an error, please contact the TCC Colombo Group and quote reference ${reference}.\n\nTCC Colombo Group`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#1e293b"><h2 style="color:#9f1239">Ticket request update</h2><p>Hello ${safeName},</p><p>We are sorry, but we could not approve your ticket request for <strong>${safeEvent}</strong>. The submitted payment could not be confirmed.</p><p>Contact the TCC Colombo Group if you believe this is an error, and quote reference <strong>${safeReference}</strong>.</p><p>TCC Colombo Group</p></div>`,
  };
}
