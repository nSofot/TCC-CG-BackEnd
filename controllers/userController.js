import Member from "../models/member.js";
import OTP from "../models/otp.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import axios from "axios";
import nodemailer from "nodemailer";
import { sendMemberApplicationEmails } from "../utils/memberApplicationEmails.js";
import { removeMemberPaymentSlip } from "../utils/memberPaymentSlip.js";
import dotenv from "dotenv";
import { randomInt } from "node:crypto";

dotenv.config();

// ✅ Role utilities
export function isAdmin(req) {
  return req.member && req.member.memberRole === "admin";
}

export function isPresident(req) {
  return req.member && req.member.memberRole === "president";
}

export function isSecretary(req) {
  return req.member && req.member.memberRole === "secretary";
}

export function isTreasurer(req) {
  return req.member && req.member.memberRole === "treasurer";
}

export function isExecutive(req) {
  return req.member && req.member.memberRole === "executive";
}

export function getUserRole(req) {
  const allowedRoles = ["member","president","secretary","treasurer","executive","admin"];
  if (req.member && allowedRoles.includes(req.member.memberRole)) {
    return req.member.memberRole;
  }
  return null;
}

// ======================== LOGIN USER ========================
export async function loginUsers(req, res) {
  const { loginId, password } = req.body;

  if (!loginId || !password) {
    return res.status(400).json({
      message: "Member ID, Mobile or Email and password are required",
    });
  }

  try {
    const member = await Member.findOne({
      $or: [{ memberId: loginId }, { mobile: loginId }, { email: loginId }],
    }).select("+password");

    if (!member) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // 🔒 VERY IMPORTANT CHECK
    if (!member.password) {
      return res.status(401).json({
        message: "This account uses Google login. Please login with Google.",
      });
    }

    const valid = await bcrypt.compare(password, member.password);
    if (!valid) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign(
      {
        memberId: member.memberId,
        memberRole: member.memberRole,
      },
      process.env.JWT_KEY,
      { expiresIn: "1d" }
    );

    res.json({
      message: "Login successful",
      token,
      memberId: member.memberId,
      memberRole: member.memberRole,
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({
      message: "Login failed",
      error: err.message,
    });
  }
}


// ======================== GOOGLE LOGIN ========================
export async function loginWithGoogle(req, res) {
  const { accessToken } = req.body;

  if (!accessToken) {
    return res.status(400).json({ message: "Access token is required" });
  }

  try {
    // 🔹 GET USER INFO FROM GOOGLE
    const response = await axios.get(
      "https://www.googleapis.com/oauth2/v3/userinfo",
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    const email = response.data.email?.toLowerCase().trim();

    if (!email) {
      return res.status(400).json({ message: "Invalid Google user info" });
    }

    // 🔹 FIND MEMBER IN YOUR DATABASE
    const member = await Member.findOne({
      email,
      isDeleted: { $ne: true },
    });

    if (!member) {
      return res.status(404).json({
        message: "User not found in the database",
      });
    }

    // 🔥 CREATE YOUR SYSTEM JWT (ERP LOGIN)
    const token = jwt.sign(
      {
        memberId: member.memberId,
        mobile: member.mobile,
        email: member.email,
        firstName: member.firstName,
        lastName: member.lastName,
        memberRole: member.memberRole,
      },
      process.env.JWT_KEY,
      { expiresIn: "1d" }
    );

    // ✅ OPTIONAL: VERIFY DRIVE ACCESS (GOOD PRACTICE)
    try {
      await axios.get("https://www.googleapis.com/drive/v3/about", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        params: {
          fields: "user",
        },
      });
    } catch (driveErr) {
      console.warn("Drive permission not granted");
    }

    // 🔥 FINAL RESPONSE
    res.json({
      message: "Login successful",

      // ERP TOKEN
      token,

      // USER DATA
      memberId: member.memberId,
      mobile: member.mobile,
      email: member.email,
      firstName: member.firstName,
      lastName: member.lastName,
      memberRole: member.memberRole,

      // 🔥 IMPORTANT: SEND GOOGLE TOKEN BACK
      googleAccessToken: accessToken,
    });

  } catch (err) {
    console.error("Google login failed:", err?.response?.data || err.message);

    res.status(500).json({
      message: "Google login failed",
    });
  }
}

// ======================== EMAIL TRANSPORTER ========================
const mailSender = process.env.VITE_EMAILL || process.env.EMAIL_USER;
const mailPassword = process.env.EMAIL_PASS || process.env.VITE_EMAIL_PASSWORD;
const transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: Number(process.env.SMTP_PORT) || 587,
  secure: process.env.SMTP_SECURE === "true",
  auth: {
    user: mailSender,
    pass: mailPassword,
  },
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 20000,
});

// ======================== SEND OTP ========================
export async function sendOTP(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const mobile = String(req.body?.mobile || "").trim();

    if (!email || !mobile) {
      return res.status(400).json({ message: "Email and Mobile are required" });
    }

    if (!mailSender || !mailPassword) {
      console.error("Forgot password email is not configured: set VITE_EMAILL (or EMAIL_USER) and EMAIL_PASS (or VITE_EMAIL_PASSWORD) on the backend.");
      return res.status(503).json({ message: "Password reset email is temporarily unavailable. Please try again later." });
    }

    const member = await Member.findOne({ email, mobile });
    if (!member) {
      return res.status(404).json({
        message: "Member not found or details do not match"
      });
    }

    const randomOTP = randomInt(100000, 1000000);
    const expiresAt = Date.now() + 10 * 60 * 1000;

    const otpRecord = await OTP.create({
      email,
      mobile,
      otp: randomOTP,
      expiresAt,
    });

    try {
      await transport.sendMail({
        from: `"TCC Colombo Group" <${mailSender}>`,
        to: email,
        subject: "Reset Your Password – TCC Colombo Group",
        text: `Your OTP is ${randomOTP}. It expires in 10 minutes.`,
        html: `
        <div style="font-family: Arial, sans-serif; background:#f5f6fa; padding:24px;">
          <div style="max-width:520px; margin:auto; background:#ffffff; border-radius:8px; padding:24px;">
            
            <h2 style="color:#6b21a8; margin-bottom:8px;">
              Password Reset Request
            </h2>

            <p style="color:#333; font-size:14px;">
              We received a request to reset your password for your
              <strong>TCC Colombo Group</strong> account.
            </p>

            <p style="color:#333; font-size:14px;">
              Please use the OTP below to continue:
            </p>

            <div style="
              background:#f3e8ff;
              color:#6b21a8;
              font-size:24px;
              font-weight:bold;
              letter-spacing:4px;
              text-align:center;
              padding:16px;
              border-radius:6px;
              margin:20px 0;
            ">
              ${randomOTP}
            </div>

            <p style="color:#555; font-size:13px;">
              ⏱ This OTP will expire in <strong>10 minutes</strong>.
            </p>

            <p style="color:#777; font-size:13px;">
              If you did not request a password reset, please ignore this email.
            </p>

            <hr style="border:none; border-top:1px solid #eee; margin:20px 0;" />

            <p style="font-size:12px; color:#999; text-align:center;">
              © 2025 TCC Colombo Group<br/>
              Powered by nSoft Technologies
            </p>
          </div>
        </div>
        `,
      });
    } catch (mailError) {
      await OTP.deleteOne({ _id: otpRecord._id });
      throw mailError;
    }

    await OTP.deleteMany({ email, mobile, _id: { $ne: otpRecord._id } });

    res.json({ message: "OTP sent successfully" });

  } catch (err) {
    console.error("Send OTP Error:", err);
    const isMailTimeout = ["ETIMEDOUT", "ESOCKET", "ECONNECTION", "ETLS"].includes(err.code);
    res.status(isMailTimeout ? 504 : 500).json({
      message: isMailTimeout
        ? "The email service took too long to respond. Please try again."
        : "Failed to send OTP. Please try again later.",
    });
  }
}



// ======================== RESET PASSWORD ========================
export async function resetPassword(req, res) {
  try {
    let { email, mobile, otp, newPassword } = req.body;

    email = email.toLowerCase().trim();
    mobile = mobile.trim();

    const otpDoc = await OTP.findOne({ email, mobile });
    if (!otpDoc) {
      return res.status(403).json({ message: "OTP not found" });
    }

    if (Date.now() > otpDoc.expiresAt) {
      return res.status(403).json({ message: "OTP expired" });
    }

    if (String(otp) !== String(otpDoc.otp)) {
      return res.status(403).json({ message: "Invalid OTP" });
    }

    const member = await Member.findOne({ email, mobile });
    if (!member) {
      return res.status(404).json({ message: "Member not found" });
    }

    member.password = await bcrypt.hash(newPassword, 12);
    await member.save();

    await OTP.deleteMany({ email, mobile });

    res.json({ message: "Password reset successful" });

  } catch (err) {
    console.error("Reset error:", err);
    res.status(500).json({ message: "Reset failed" });
  }
}



// ======================== DELETE USER (Soft Delete) ========================
export async function deleteUser(req, res) {
  if (!isAdmin(req)) return res.status(403).json({ message: "You are not authorized to delete member" });

  try {
    const result = await Member.updateOne({ memberId: req.params.userId }, { isDeleted: true });

    if (result.matchedCount === 0) return res.status(404).json({ message: "Member not found" });

    res.json({ message: "Member deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete member", error: err.message });
  }
}

// ======================== UPDATE USER ========================
export async function updateUser(req, res) {
  if (!isAdmin(req)) return res.status(403).json({ message: "Unauthorized access" });

  try {
    const { memberId } = req.params;

    const result = await User.updateOne({ memberId: memberId }, req.body);

    if (result.matchedCount === 0) return res.status(404).json({ message: "Member not found" });

    res.json({ message: "Member updated successfully" });
  } catch (err) {
    res.status(500).json({ message: "Failed to update member", error: err.message });
  }
}

// ======================== GET ALL USERS ========================
export async function getUsers(req, res) {
  try {
    const members = await Member.find();
    res.json(members);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch members", error: err.message });
  }
}

// ======================== GET AUTHENTICATED USER ========================
export function getUser(req, res) {
  if (!req.user) {
    return res.status(403).json({ message: "Unauthorized" });
  }

  const {
    memberId,
    mobile,
    email,
    firstName,
    lastName,
    memberRole,
  } = req.user;

  res.json({
    memberId,
    mobile,
    email,
    firstName,
    lastName,
    memberRole,
  });
}


export async function createGoogleUser(req, res) {
    const { accessToken, mobile, invitedBy, invitedByName, invitedByMobile } = req.body;

    if (!accessToken || !mobile || !req.file) {
        await removeMemberPaymentSlip(req.file);
        return res.status(400).json({ message: "Access token, mobile, and a deposit slip are required." });
    }

    let memberWasSaved = false;
    try {
        // Get Google user info
        const response = await axios.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            { headers: { Authorization: `Bearer ${accessToken}` } }
        );

        const { email: googleEmail, picture } = response.data;
        const email = String(googleEmail || "").trim().toLowerCase();
        const enteredEmail = String(req.body.email || "").trim().toLowerCase();
        const firstName = String(req.body.firstName || "").trim();
        const lastName = String(req.body.lastName || "").trim();
        if (!email || !firstName || !lastName) {
            await removeMemberPaymentSlip(req.file);
            return res.status(400).json({ message: "Google account email, first name, and last name are required." });
        }
        if (enteredEmail && enteredEmail !== email) {
            await removeMemberPaymentSlip(req.file);
            return res.status(400).json({ message: "Enter the same email address used by your Google account." });
        }

        /* ===============================
           CHECK EXISTING EMAIL OR MOBILE
        ================================ */
        const existingUser = await Member.findOne({
            $or: [
                { email },
                { mobile }
            ]
        });

        if (existingUser) {
            await removeMemberPaymentSlip(req.file);
            if (existingUser.email === email) {
                return res.status(409).json({ message: "Email already exists" });
            }
            if (existingUser.mobile === mobile) {
                return res.status(409).json({ message: "Mobile number already exists" });
            }
        }

        /* ===============================
           GENERATE MEMBER ID
        ================================ */
        const lastMember = await Member.find({
            memberType: "guest",
            memberId: { $exists: true }
        })
            .sort({ createdAt: -1 })
            .limit(1);

        let memberId;
        if (lastMember.length && lastMember[0].memberId) {
            const lastNumber = parseInt(lastMember[0].memberId.replace(/\D/g, "")) || 0;
            memberId = "T" + String(lastNumber + 1).padStart(3, "0");
        } else {
            memberId = "T001";
        }

        /* ===============================
           CREATE USER
        ================================ */
        const hashpassword = bcrypt.hashSync(
            process.env.JWT_KEY + "googleUser",
            10
        );

        const user = new Member({
            memberId,
            title: req.body.title || undefined,
            mobile,
            invitedBy,
            invitedByName,
            invitedByMobile,
            email,
            firstName,
            lastName,
            address: req.body.address?.trim() ? [req.body.address.trim()] : undefined,
            periodInSchoolFrom: req.body.periodInSchoolFrom ? Number(req.body.periodInSchoolFrom) : undefined,
            periodInSchoolTo: req.body.periodInSchoolTo ? Number(req.body.periodInSchoolTo) : undefined,
            password: hashpassword,
            image: picture,
            memberRole: "guest",
            memberType: "guest",
            requestedMemberType: "life",
            applicationStatus: "pending",
            membershipFeeAmount: 1000,
            paymentSlip: req.file.filename,
            isActive: true,
        });

        await user.save();
        memberWasSaved = true;

        const notificationStatus = await sendMemberApplicationEmails(user, req.file);

        res.json({
            message: "Your life membership application was received and is under review.",
            memberId,
            ...notificationStatus,
        });

    } catch (err) {
        if (!memberWasSaved) await removeMemberPaymentSlip(req.file);
        console.error("Google user creation failed:", err);
        res.status(500).json({
            message: "User not added",
            error: err.message
        });
    }
}

