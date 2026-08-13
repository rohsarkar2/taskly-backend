import { v2 as cloudinary } from "cloudinary";

/**
 * Configured from CLOUDINARY_URL if present (the single-variable form
 * Cloudinary's dashboard hands you), otherwise from the three discrete vars.
 * `secure: true` forces https URLs, which browsers require on an https site.
 */
const hasDiscreteVars = Boolean(
  process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET,
);

if (hasDiscreteVars) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
} else if (process.env.CLOUDINARY_URL) {
  // The SDK reads CLOUDINARY_URL on its own; this only pins `secure`.
  cloudinary.config({ secure: true });
}

/**
 * Whether uploads can reach Cloudinary. When false the storage service falls
 * back to local disk so `npm run dev` works without an account — but a
 * serverless deploy with this false will lose every uploaded file.
 */
export const isCloudinaryConfigured = () =>
  hasDiscreteVars || Boolean(process.env.CLOUDINARY_URL);

// Loud at boot, because the disk fallback silently loses every file on a
// serverless host — a failure that would otherwise only surface as broken
// images days later.
if (!isCloudinaryConfigured() && process.env.VERCEL) {
  console.warn(
    "Cloudinary is not configured. Uploads will be written to ephemeral " +
      "storage and lost. Set CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / " +
      "CLOUDINARY_API_SECRET.",
  );
}

/** Root folder for everything this app uploads, so one account can host many. */
export const CLOUDINARY_FOLDER = process.env.CLOUDINARY_FOLDER || "taskly";

export default cloudinary;
