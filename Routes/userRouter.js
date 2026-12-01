import express from "express";
import { memberPaymentSlipUpload } from "../utils/memberPaymentSlip.js";
import {
  loginUsers,
  loginWithGoogle,
  getUsers,
  getUser,
  updateUser,
  deleteUser,
  sendOTP,
  createGoogleUser,
  resetPassword
} from "../controllers/userController.js";

const userRouter = express.Router();

// ======================== AUTH ROUTES ========================
userRouter.post("/login", loginUsers);
userRouter.post("/login-google", loginWithGoogle);
userRouter.post("/send-OTP", sendOTP);        // fixed typo
userRouter.post("/reset-password", resetPassword);
userRouter.post("/create-google-user", (req, res, next) => memberPaymentSlipUpload.single("paymentSlip")(req, res, (error) => {
  if (error) return res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Payment slip must be 5 MB or smaller." : error.message });
  next();
}), createGoogleUser);

// ======================== USER MANAGEMENT ========================
userRouter.get("/users", getUsers);          // get all users (admin)
userRouter.get("/", getUser);                // get authenticated user
userRouter.put("/:memberId", updateUser);    // update user
userRouter.delete("/:memberId", deleteUser); // delete user

export default userRouter;
