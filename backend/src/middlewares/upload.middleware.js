import multer from "multer";
import path from "path";
import {
  ALLOWED_IMAGE_MIME,
  ALLOWED_DOCUMENT_MIME,
  UPLOAD_LIMITS,
} from "../config/constant.js";
import ApiError from "../utils/ApiError.js";

/**
 * Only used by the local-disk fallback in storage.service.js. On Vercel the
 * deployment bundle is read-only and `/tmp` is the sole writable path — and
 * even that is per-instance and ephemeral, which is why the real target is
 * Cloudinary. See DEPLOYMENT.md.
 */
const UPLOAD_ROOT = process.env.VERCEL
  ? "/tmp/uploads"
  : path.resolve(process.cwd(), "uploads");

const SUBFOLDERS = {
  logo: "logos",
  avatar: "avatars",
  attachment: "attachments",
  document: "documents",
};

/**
 * Files are buffered in memory rather than written to disk: the storage service
 * streams the buffer straight to Cloudinary, so there is no temporary file to
 * clean up and nothing depends on a writable filesystem. The per-file size caps
 * below (2–10 MB) keep the memory cost bounded.
 */
const fileFilterFor = (allowed) => (_req, file, cb) => {
  if (!allowed.includes(file.mimetype)) {
    return cb(new ApiError(400, `Unsupported file type: ${file.mimetype}`));
  }
  cb(null, true);
};

const buildUploader = (allowed, maxBytes) =>
  multer({
    storage: multer.memoryStorage(),
    fileFilter: fileFilterFor(allowed),
    limits: { fileSize: maxBytes },
  });

export const uploadLogo = buildUploader(
  ALLOWED_IMAGE_MIME,
  UPLOAD_LIMITS.LOGO_MAX_BYTES,
).single("logo");

export const uploadAvatar = buildUploader(
  ALLOWED_IMAGE_MIME,
  UPLOAD_LIMITS.AVATAR_MAX_BYTES,
).single("avatar");

export const uploadAttachments = buildUploader(
  ALLOWED_DOCUMENT_MIME,
  UPLOAD_LIMITS.ATTACHMENT_MAX_BYTES,
).array("files", 5);

export const uploadProjectDocuments = buildUploader(
  ALLOWED_DOCUMENT_MIME,
  UPLOAD_LIMITS.DOCUMENT_MAX_BYTES,
).array("files", 10);

export { UPLOAD_ROOT, SUBFOLDERS };
