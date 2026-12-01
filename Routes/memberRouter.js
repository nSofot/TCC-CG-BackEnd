import express from "express";
import { memberPaymentSlipUpload } from "../utils/memberPaymentSlip.js";
import {
  CreateMember,
  getMembers,
  getMemberById,
  getMemberPaymentSlip,
  deleteMember,
  updateMember,
  searchMembers
} from "../controllers/memberController.js";

const memberRouter = express.Router();
const parsePaymentSlip = (req, res, next) => memberPaymentSlipUpload.single("paymentSlip")(req, res, (error) => {
  if (error) return res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Payment slip must be 5 MB or smaller." : error.message });
  next();
});

// ======================== MEMBER ROUTES ========================

// Create a new member
memberRouter.post("/", parsePaymentSlip, CreateMember);

// Search members (must come before /:memberId)
memberRouter.get("/search", searchMembers);

// Get all members
memberRouter.get("/", getMembers);

// Private payment evidence for membership reviewers
memberRouter.get("/:memberId/payment-slip", getMemberPaymentSlip);

// Get a single member by memberId
memberRouter.get("/:memberId", getMemberById);

// Update a member by memberId
memberRouter.put("/:memberId", parsePaymentSlip, updateMember);

// Soft delete a member by memberId
memberRouter.delete("/:memberId", deleteMember);

export default memberRouter;
