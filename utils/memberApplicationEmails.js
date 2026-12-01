import nodemailer from "nodemailer";
import dotenv from "dotenv";
import path from "path";
import Member from "../models/member.js";
import { memberSlipDirectory } from "./memberPaymentSlip.js";

dotenv.config();

const mailTransport = nodemailer.createTransport({
  service: "gmail",
  host: "smtp.gmail.com",
  port: 587,
  secure: false,
  auth: {
    user: process.env.VITE_EMAILL,
    pass: process.env.EMAIL_PASS,
  },
});

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

export async function sendMemberApprovalEmail(member) {
  const result = { approvalEmailSent: false };
  const recipient = String(member.email || "").trim();
  if (!recipient) return result;

  const fullName = [member.title, member.firstName, member.lastName].filter(Boolean).join(" ");
  const address = Array.isArray(member.address) ? member.address.join(", ") : member.address || "Not provided";
  const schoolYears = [member.periodInSchoolFrom, member.periodInSchoolTo].filter(Boolean).join(" – ") || "Not provided";
  const membershipType = String(member.memberType || "Member").replace(/\b\w/g, (letter) => letter.toUpperCase());
  const memberRole = String(member.memberRole || "Member").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  const fields = [
    ["Member number", member.memberId],
    ["Name", fullName],
    ["Membership type", membershipType],
    ["Role", memberRole],
    ["Mobile", member.mobile],
    ["Email", recipient],
    ["Address", address],
    ["School years", schoolYears],
    ["Invited by", member.invitedByName || member.invitedBy],
    ["Invitee mobile", member.invitedByMobile],
    ["Membership fee", member.membershipFeeAmount ? `LKR ${Number(member.membershipFeeAmount).toLocaleString("en-LK")}/-` : undefined],
  ];
  const textDetails = fields.map(([label, value]) => `${label}: ${value || "Not provided"}`).join("\n");
  const htmlDetails = fields.map(([label, value]) => `<tr><th style="padding:10px;text-align:left;border-bottom:1px solid #e2e8f0;color:#64748b">${escapeHtml(label)}</th><td style="padding:10px;border-bottom:1px solid #e2e8f0;color:#0f172a">${escapeHtml(value || "Not provided")}</td></tr>`).join("");

  try {
    await mailTransport.sendMail({
      from: `"TCC Colombo Group" <${process.env.VITE_EMAILL}>`,
      to: recipient,
      subject: `Welcome to TCC Colombo Group · Member ${member.memberId}`,
      text: `Dear ${fullName || "Member"},\n\nWelcome to the Tholangamuwa Central Past Pupils' Colombo Group. Your membership application has been approved. We are pleased to welcome you to our community.\n\nYour registration details:\n${textDetails}\n\nPlease keep your member number for future reference. We look forward to your participation in our activities.\n\nWarm regards,\nTCC Colombo Group`,
      html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:24px auto;padding:28px;color:#1e293b;border:1px solid #e2e8f0;border-radius:18px"><p style="margin:0;color:#4f46e5;font-weight:bold;letter-spacing:2px;text-transform:uppercase;font-size:12px">TCC Colombo Group</p><h1 style="margin:12px 0 20px;color:#0f172a;font-size:26px">Welcome to our community</h1><p>Dear ${escapeHtml(fullName || "Member")},</p><p>Your membership application has been approved. We are pleased to welcome you to the Tholangamuwa Central Past Pupils' Colombo Group.</p><div style="margin:22px 0;padding:16px 18px;background:#eef2ff;border-radius:12px"><p style="margin:0;color:#64748b;font-size:12px;text-transform:uppercase;letter-spacing:1px">Your member number</p><p style="margin:6px 0 0;color:#3730a3;font-size:24px;font-weight:bold">${escapeHtml(member.memberId)}</p></div><h2 style="font-size:16px;color:#0f172a">Registration details</h2><table style="width:100%;border-collapse:collapse">${htmlDetails}</table><p style="margin-top:22px">Please keep your member number for future reference. We look forward to your participation in our activities.</p><p style="margin-bottom:0">Warm regards,<br><strong>TCC Colombo Group</strong></p></div>`,
    });
    result.approvalEmailSent = true;
  } catch (error) {
    console.error("Member approval welcome email failed:", error.message);
  }

  return result;
}

export async function sendMemberApplicationEmails(member, slipFile) {
  const fullName = [member.title, member.firstName, member.lastName].filter(Boolean).join(" ");
  const address = Array.isArray(member.address) ? member.address.join(", ") : member.address || "Not provided";
  const fields = [
    ["Member ID", member.memberId],
    ["Name", fullName],
    ["Mobile", member.mobile],
    ["Email", member.email],
    ["Address", address],
    ["School years", [member.periodInSchoolFrom, member.periodInSchoolTo].filter(Boolean).join(" – ") || "Not provided"],
    ["Invited by", member.invitedByName || "Not provided"],
    ["Invitee mobile", member.invitedByMobile || "Not provided"],
    ["Membership requested", "Life membership"],
    ["Fee", "LKR 1,000"],
    ["Application status", "Pending review"],
  ];
  const textDetails = fields.map(([label, value]) => `${label}: ${value}`).join("\n");
  const htmlDetails = fields.map(([label, value]) => `<tr><th style="padding:8px;text-align:left;border-bottom:1px solid #e2e8f0">${escapeHtml(label)}</th><td style="padding:8px;border-bottom:1px solid #e2e8f0">${escapeHtml(value)}</td></tr>`).join("");
  const from = `"TCC Colombo Group" <${process.env.VITE_EMAILL}>`;
  const subject = `Life membership application received · ${member.memberId}`;
  const safeName = escapeHtml(fullName);
  const result = { applicantEmailSent: false, officerEmailSent: false };

  try {
    await mailTransport.sendMail({
      from,
      to: member.email,
      subject: "Life membership application received",
      text: `Hello ${fullName},\n\nWe have received your life membership application and payment slip. Your application is under review. The Secretary and Treasurer will contact you after reviewing the details.\n\nTCC Colombo Group`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;color:#1e293b"><h2 style="color:#3730a3">Application received</h2><p>Hello ${safeName},</p><p>We have received your life membership application and deposit slip. Your application is now under review. The Secretary and Treasurer will contact you after reviewing it.</p><p>Application reference: <strong>${escapeHtml(member.memberId)}</strong></p><p>TCC Colombo Group</p></div>`,
    });
    result.applicantEmailSent = true;
  } catch (error) {
    console.error("Member application confirmation email failed:", error.message);
  }

  let officerEmails = [];
  try {
    const officers = await Member.find({
      memberRole: { $in: ["secretary", "treasurer"] },
      isActive: { $ne: false },
      isDeleted: { $ne: true },
      email: { $nin: [null, ""] },
    }).select("email memberRole").lean();
    officerEmails = officers.map((officer) => officer.email?.trim().toLowerCase()).filter(Boolean);
  } catch (error) {
    console.error("Could not look up Secretary and Treasurer email addresses:", error.message);
  }

  const recipients = [...new Set(["colombogrouptcc@gmail.com", ...officerEmails])];
  try {
    await mailTransport.sendMail({
      from,
      to: recipients,
      subject,
      text: `A life membership application was submitted and is pending review.\n\n${textDetails}\n\nThe uploaded deposit slip is attached. Applicant passwords are never included in this email.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;padding:24px;color:#1e293b"><h2>New life membership application</h2><p>A new application is pending review. The deposit slip is attached.</p><table style="width:100%;border-collapse:collapse">${htmlDetails}</table></div>`,
      attachments: [{
        filename: path.basename(slipFile.originalname),
        path: path.resolve(memberSlipDirectory, slipFile.filename),
      }],
    });
    result.officerEmailSent = true;
  } catch (error) {
    console.error("Member application officer notification failed:", error.message);
  }

  return result;
}
