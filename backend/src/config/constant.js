export const DB_NAME = "Taskly";

// JWT Configuration
export const JWT_SECRET =
  process.env.JWT_SECRET || "your-secret-key-change-this-in-production";
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";
export const REFRESH_TOKEN_SECRET =
  process.env.REFRESH_TOKEN_SECRET ||
  "your-refresh-secret-key-change-this-in-production";
export const REFRESH_TOKEN_EXPIRES_IN =
  process.env.REFRESH_TOKEN_EXPIRES_IN || "30d";
