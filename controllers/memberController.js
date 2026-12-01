import bcrypt from "bcryptjs";
import Member from "../models/member.js";
import { isAdmin } from "./userController.js";
import { sendMemberApplicationEmails, sendMemberApprovalEmail } from "../utils/memberApplicationEmails.js";
import { memberSlipDirectory, removeMemberPaymentSlip } from "../utils/memberPaymentSlip.js";
import path from "path";

// ======================== CREATE MEMBER =======================

export async function CreateMember(req, res) {
  const isPublicApplication = req.body.registrationSource === "public";
  let pendingApplication = null;
  if (isPublicApplication) {
    const email = String(req.body.email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      await removeMemberPaymentSlip(req.file);
      return res.status(400).json({ message: "Enter a valid email address for application updates." });
    }
    if (!req.file) return res.status(400).json({ message: "Upload your deposit slip to submit the application." });
  }

  let memberId = "";
  try {
    if (req.body.memberType === "guest") {
      const lastMember = await Member.find({ memberType: "guest" })
        .sort({ memberId: -1 })
        .limit(1);
      memberId = lastMember.length
        ? "T" + String(parseInt(lastMember[0].memberId.replace(/\D/g, "")) + 1).padStart(3, "0")
        : "T001";
    } else {
      const existingIds = await Member.find({ memberType: { $ne: "guest" } }).select("memberId");
      const highestId = existingIds.reduce((highest, member) => {
        const numericId = /^\d+$/.test(member.memberId) ? Number(member.memberId) : 0;
        return Math.max(highest, numericId);
      }, 0);
      memberId = String(highestId + 1).padStart(4, "0");
    }
  } catch (err) {
    if (req.file) await removeMemberPaymentSlip(req.file);
    return res.status(500).json({ message: "Failed to generate memberId", error: err.message });
  }

  const { firstName, lastName, mobile } = req.body;

  if (!firstName || !lastName || !mobile) {
    if (req.file) await removeMemberPaymentSlip(req.file);
    return res.status(400).json({
      message: "First name, last name, and mobile are required",
    });
  }

  // remove empty strings
  Object.keys(req.body).forEach(key => {
    if (req.body[key] === "") delete req.body[key];
  });

  if (typeof req.body.address === "string") {
    req.body.address = req.body.address.split(",").map((value) => value.trim()).filter(Boolean);
  }
  if (typeof req.body.image === "string") req.body.image = [req.body.image];

  if (req.body.approvalSource === "pending-application") {
    try {
      pendingApplication = await Member.findOne({
        memberId: req.body.applicationMemberId,
        memberType: "guest",
        applicationStatus: "pending",
        isDeleted: { $ne: true },
      });
    } catch (error) {
      return res.status(500).json({ message: "Could not verify the pending application.", error: error.message });
    }

    if (!pendingApplication) {
      return res.status(404).json({ message: "The pending application could not be found. Refresh the approvals list and try again." });
    }
    if (!pendingApplication.paymentSlip) {
      return res.status(400).json({ message: "This application has no deposit slip on file, so it cannot be approved as a life member." });
    }

    req.body.paymentSlip = pendingApplication.paymentSlip;
    delete req.body.approvalSource;
    delete req.body.applicationMemberId;
  }

  if (req.body.memberType === "life" && !req.file && !req.body.paymentSlip) {
    return res.status(400).json({ message: "Upload the payment slip before adding a life member." });
  }

  if (isPublicApplication) {
    req.body.memberType = "guest";
    req.body.memberRole = "guest";
    req.body.requestedMemberType = "life";
    req.body.applicationStatus = "pending";
    req.body.membershipFeeAmount = 1000;
    req.body.paymentSlip = req.file.filename;
  } else {
    if (req.file) req.body.paymentSlip = req.file.filename;
    if (req.body.memberType === "life") {
      req.body.requestedMemberType = "life";
      req.body.membershipFeeAmount = 1000;
      req.body.applicationStatus = req.body.applicationStatus || "approved";
    }
  }

  // auto password
  const rawPassword = req.body.password || mobile;

  try {
    req.body.password = await bcrypt.hash(rawPassword, 12);
  } catch (err) {
    if (req.file) await removeMemberPaymentSlip(req.file);
    return res.status(500).json({ message: "Failed to hash password", error: err.message });
  }

  req.body.memberId = memberId;
  try {
    let member;
    if (pendingApplication) {
      Object.assign(pendingApplication, req.body);
      await pendingApplication.save();
      member = pendingApplication;
    } else {
      member = new Member(req.body);
      await member.save();
    }

    let notificationStatus = {};
    if (isPublicApplication) {
      notificationStatus = await sendMemberApplicationEmails(member, req.file);
    } else if (pendingApplication) {
      notificationStatus = await sendMemberApprovalEmail(member);
    }

    res.status(201).json({
      message: isPublicApplication ? "Your life membership application was received and is under review." : "Member added successfully",
      memberId,
      convertedPendingApplication: Boolean(pendingApplication),
      ...notificationStatus,
    });
  } catch (error) {
    console.error("Error saving member:", error);
    if (req.file) await removeMemberPaymentSlip(req.file);

    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(400).json({ message: `${field} already exists` });
    }

    res.status(500).json({
      message: "Member not added",
      error: error.message,
    });
  }
}



// ======================== GET ALL MEMBERS ========================
export async function getMembers(req, res) {
  try {
    const members = await Member.find({ isDeleted: false, isActive: true });
    res.json(members);
  } catch (err) {
    res.status(500).json({ message: "Error getting members", error: err.message });
  }
}

// ======================== GET MEMBER BY ID ========================
export async function getMemberById(req, res) {
  const memberId = req.params.memberId;

  try {
    const member = await Member.findOne({ memberId });
    if (!member) return res.status(404).json({ message: "Member not found or inactive" });
    res.json(member);
  } catch (err) {
    res.status(500).json({ message: "Error getting member", error: err.message });
  }
}

// Uploaded application slips remain private and are available only to reviewers.
export async function getMemberPaymentSlip(req, res) {
  const allowedRoles = ["admin", "president", "secretary", "treasurer"];
  if (!req.user || !allowedRoles.includes(req.user.memberRole)) {
    return res.status(req.user ? 403 : 401).json({ message: "You are not authorized to view payment slips." });
  }

  try {
    const member = await Member.findOne({ memberId: req.params.memberId, isDeleted: { $ne: true } }).select("paymentSlip");
    if (!member?.paymentSlip) return res.status(404).json({ message: "No payment slip is attached to this member." });

    const filePath = path.resolve(memberSlipDirectory, member.paymentSlip);
    if (!filePath.startsWith(`${memberSlipDirectory}${path.sep}`)) {
      return res.status(400).json({ message: "Invalid payment slip reference." });
    }

    return res.sendFile(filePath, (error) => {
      if (error && !res.headersSent) res.status(error.statusCode || 404).json({ message: "Payment slip could not be found." });
    });
  } catch (err) {
    return res.status(500).json({ message: "Error retrieving payment slip", error: err.message });
  }
}

// ======================== DELETE MEMBER (Soft Delete) ========================
export async function deleteMember(req, res) {
  // if (!isAdmin(req)) return res.status(403).json({ message: "You are not authorized to delete member" });

  try {
    // const result = await Member.updateOne({ memberId: req.params.memberId }, { isDeleted: true });
    const result = await Member.deleteOne({ memberId: req.params.memberId });
    if (result.deletedCount === 0) return res.status(404).json({ message: "Member not found" });

    res.json({ message: "Member deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete member", error: err.message });
  }
}

// ======================== UPDATE MEMBER ========================
export async function updateMember(req, res) {
  const memberId = req.params.memberId;
  const updatingData = { ...req.body, updatedAt: new Date() };
  if (typeof updatingData.address === "string") {
    updatingData.address = updatingData.address.split(",").map((value) => value.trim()).filter(Boolean);
  }
  if (typeof updatingData.image === "string") updatingData.image = [updatingData.image];
  if (updatingData.periodInSchoolFrom === "") delete updatingData.periodInSchoolFrom;
  if (updatingData.periodInSchoolTo === "") delete updatingData.periodInSchoolTo;
  if (updatingData.memberType === "life") {
    updatingData.requestedMemberType = "life";
    updatingData.membershipFeeAmount = 1000;
    updatingData.applicationStatus = updatingData.applicationStatus || "approved";
  }
  if (req.file) updatingData.paymentSlip = req.file.filename;

  try {
    const currentMember = await Member.findOne({ memberId, isDeleted: false }).select("memberType paymentSlip");
    if (!currentMember) {
      if (req.file) await removeMemberPaymentSlip(req.file);
      return res.status(404).json({ message: "Member not found or deleted" });
    }
    if (currentMember.memberType !== "life" && updatingData.memberType === "life" && !req.file && !updatingData.paymentSlip && !currentMember.paymentSlip) {
      return res.status(400).json({ message: "Upload the payment slip before changing this member to life membership." });
    }

    const result = await Member.updateOne({ memberId, isDeleted: false }, updatingData);

    if (result.matchedCount === 0) {
      if (req.file) await removeMemberPaymentSlip(req.file);
      return res.status(404).json({ message: "Member not found or deleted" });
    }

    res.json({ message: "Member updated successfully" });
  } catch (err) {
    if (req.file) await removeMemberPaymentSlip(req.file);
    res.status(500).json({ message: "Failed to update member", error: err.message });
  }
}

// ======================== SEARCH MEMBERS ========================
export async function searchMembers(req, res) {
  const searchQuery = req.query.query || "";

  try {
    const regex = { $regex: searchQuery, $options: "i" };

    const filter = {
      isDeleted: false,
      isActive: true,
      ...(searchQuery.trim() !== "" && {
        $or: [
          { firstName: regex },
          { lastName: regex },
          { address: regex },
          { mobile: regex },
          { email: regex },
        ],
      }),
    };

    const members = await Member.find(filter);
    res.json(members);
  } catch (err) {
    res.status(500).json({ message: "Error searching members", error: err.message });
  }
}
