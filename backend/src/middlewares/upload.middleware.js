import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import {
  ALLOWED_IMAGE_MIME,
  ALLOWED_DOCUMENT_MIME,
  UPLOAD_LIMITS,
} from "../config/constant.js";
import ApiError from "../utils/ApiError.js";

const UPLOAD_ROOT = path.resolve(process.cwd(), "uploads");

const SUBFOLDERS = {
  logo: "logos",
  avatar: "avatars",
  attachment: "attachments",
  document: "documents",
};

/** Creates the destination folder on first use. */
const ensureDir = (dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
};

const storageFor = (kind) =>
  multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, ensureDir(path.join(UPLOAD_ROOT, SUBFOLDERS[kind] || "misc")));
    },
    filename: (_req, file, cb) => {
      // Random name keeps user-supplied names out of the filesystem path.
      const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`);
    },
  });

const fileFilterFor = (allowed) => (_req, file, cb) => {
  if (!allowed.includes(file.mimetype)) {
    return cb(new ApiError(400, `Unsupported file type: ${file.mimetype}`));
  }
  cb(null, true);
};

const buildUploader = (kind, allowed, maxBytes) =>
  multer({
    storage: storageFor(kind),
    fileFilter: fileFilterFor(allowed),
    limits: { fileSize: maxBytes },
  });

export const uploadLogo = buildUploader(
  "logo",
  ALLOWED_IMAGE_MIME,
  UPLOAD_LIMITS.LOGO_MAX_BYTES,
).single("logo");

export const uploadAvatar = buildUploader(
  "avatar",
  ALLOWED_IMAGE_MIME,
  UPLOAD_LIMITS.AVATAR_MAX_BYTES,
).single("avatar");

export const uploadAttachments = buildUploader(
  "attachment",
  ALLOWED_DOCUMENT_MIME,
  UPLOAD_LIMITS.ATTACHMENT_MAX_BYTES,
).array("files", 5);

export const uploadProjectDocuments = buildUploader(
  "document",
  ALLOWED_DOCUMENT_MIME,
  UPLOAD_LIMITS.DOCUMENT_MAX_BYTES,
).array("files", 10);

/** Maps a multer file into the shape stored on our documents. */
export const toFileRecord = (file, actor) => ({
  fileName: file.filename,
  originalName: file.originalname,
  url: `/uploads/${path.relative(UPLOAD_ROOT, file.path).split(path.sep).join("/")}`,
  mimeType: file.mimetype,
  size: file.size,
  uploadedBy: actor?._id || null,
  uploadedByModel: actor?.userType === "admin" ? "Admin" : "Employee",
});

export { UPLOAD_ROOT };
