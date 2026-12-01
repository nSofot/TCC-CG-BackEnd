import fs from "fs";
import fsPromises from "fs/promises";
import multer from "multer";
import path from "path";
import { randomUUID } from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const memberSlipDirectory = path.resolve(__dirname, "../uploads/member-slips");
fs.mkdirSync(memberSlipDirectory, { recursive: true });

const storage = multer.diskStorage({
  destination: memberSlipDirectory,
  filename: (_req, file, callback) => callback(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
});

export const memberPaymentSlipUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    callback(allowed.includes(file.mimetype) ? null : new Error("Upload a JPG, PNG, or WebP image."), allowed.includes(file.mimetype));
  },
});

export async function removeMemberPaymentSlip(file) {
  if (!file?.path) return;
  try {
    await fsPromises.unlink(file.path);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Could not remove unused membership slip:", error.message);
  }
}
