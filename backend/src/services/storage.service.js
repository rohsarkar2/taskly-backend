import path from "path";
import fs from "fs";
import crypto from "crypto";

import cloudinary, {
  CLOUDINARY_FOLDER,
  isCloudinaryConfigured,
} from "../config/cloudinary.js";
import { UPLOAD_ROOT, SUBFOLDERS } from "../middlewares/upload.middleware.js";
import ApiError from "../utils/ApiError.js";

/**
 * Cloudinary splits its media library by `resource_type`, and a delete must use
 * the same one the upload did. Deriving it from the MIME type — rather than
 * uploading with "auto" and trusting the response — keeps upload and delete in
 * agreement without storing an extra field on every file subdocument.
 */
const resourceTypeFor = (mimeType) =>
  String(mimeType).startsWith("image/") ? "image" : "raw";

/** Cloudinary rejects public IDs containing most punctuation. */
const slugify = (value) =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "file";

/**
 * Uploads a buffer and resolves with the Cloudinary response.
 *
 * `overwrite` is used for the logo/avatar cases, where a deterministic public ID
 * means re-uploading replaces the old image instead of orphaning it.
 */
const uploadBuffer = (buffer, { publicId, folder, resourceType, overwrite }) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        folder,
        resource_type: resourceType,
        overwrite: Boolean(overwrite),
        // Without this an overwrite keeps serving the cached old image.
        invalidate: Boolean(overwrite),
      },
      (err, result) => (err ? reject(err) : resolve(result)),
    );
    stream.end(buffer);
  });

/** Local-disk fallback so `npm run dev` works with no Cloudinary account. */
const writeToDisk = (file, kind) => {
  const dir = path.join(UPLOAD_ROOT, SUBFOLDERS[kind] || "misc");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
  const fileName = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`;
  fs.writeFileSync(path.join(dir, fileName), file.buffer);

  return {
    fileName,
    url: `/uploads/${SUBFOLDERS[kind] || "misc"}/${fileName}`,
    publicId: null,
  };
};

/**
 * Persists one uploaded file and returns the record shape our documents store.
 *
 * @param {object} file    A multer memory-storage file (`file.buffer` present).
 * @param {object} actor   `req.user`, recorded as the uploader.
 * @param {string} kind    One of the keys in SUBFOLDERS.
 * @param {string} [stableId]  Deterministic public ID suffix. Pass it for
 *   single-slot images (an org's logo, an employee's avatar) so a re-upload
 *   overwrites the previous file rather than leaving it orphaned.
 */
export const saveUpload = async (file, actor, kind, stableId) => {
  if (!file?.buffer) throw new ApiError(400, "Uploaded file is empty");

  const subfolder = SUBFOLDERS[kind] || "misc";
  let stored;

  if (isCloudinaryConfigured()) {
    const resourceType = resourceTypeFor(file.mimetype);
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);

    // Raw assets are delivered at their public ID verbatim, so the extension
    // has to be part of it or the download arrives without one.
    const base = stableId
      ? slugify(stableId)
      : `${Date.now()}-${crypto.randomBytes(8).toString("hex")}`;
    const publicId = resourceType === "raw" ? `${base}${ext}` : base;

    let result;
    try {
      result = await uploadBuffer(file.buffer, {
        publicId,
        folder: `${CLOUDINARY_FOLDER}/${subfolder}`,
        resourceType,
        overwrite: Boolean(stableId),
      });
    } catch (err) {
      // Reported as an upstream failure rather than a generic 500 so the
      // client can tell "storage is down" from "your request was wrong".
      console.error(`Cloudinary upload failed: ${err.message}`);
      throw new ApiError(502, "File storage is unavailable. Please try again.");
    }

    stored = {
      fileName: result.public_id.split("/").pop(),
      url: result.secure_url,
      publicId: result.public_id,
    };
  } else {
    stored = writeToDisk(file, kind);
  }

  return {
    ...stored,
    originalName: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
    uploadedBy: actor?._id || null,
    uploadedByModel: actor?.userType === "admin" ? "Admin" : "Employee",
  };
};

/** Uploads several files concurrently; rejects if any one fails. */
export const saveUploads = (files, actor, kind) =>
  Promise.all(files.map((file) => saveUpload(file, actor, kind)));

/**
 * Best-effort remote delete. Never throws: a file already gone from Cloudinary
 * must not block removing its database record, which is the change the user
 * actually asked for.
 */
export const deleteUpload = async ({ publicId, mimeType }) => {
  if (!publicId || !isCloudinaryConfigured()) return false;

  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceTypeFor(mimeType),
      invalidate: true,
    });
    return true;
  } catch (err) {
    console.warn(`Cloudinary delete failed for ${publicId}: ${err.message}`);
    return false;
  }
};
