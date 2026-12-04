import express from "express";
import multer from "multer";
import {
  createTicketOrder,
  getTicketOrders,
  getTicketAvailability,
  getPaymentSlip,
  updateTicketOrderStatus,
} from "../controllers/ticketOrderController.js";

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    callback(allowed.includes(file.mimetype) ? null : new Error("Upload a JPG, PNG, WebP, or PDF payment slip."), allowed.includes(file.mimetype));
  },
});

router.get("/", getTicketOrders);
router.get("/availability", getTicketAvailability);
router.get("/:orderId/payment-slip", getPaymentSlip);
router.patch("/:orderId/status", updateTicketOrderStatus);
router.post("/", (req, res, next) => upload.single("paymentSlip")(req, res, (error) => {
  if (error) return res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Payment slip must be 5 MB or smaller." : error.message });
  next();
}), createTicketOrder);

export default router;
