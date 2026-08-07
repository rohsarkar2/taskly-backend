import crypto from "crypto";
import jwt from "jsonwebtoken";
import { REFRESH_TOKEN_SECRET } from "../config/constant.js";
import ApiError from "../utils/ApiError.js";

/**
 * Issues a fresh access/refresh pair and persists the refresh token.
 *
 * The stored token is rotated on every issue, so a previously captured refresh
 * token stops working as soon as a newer one is handed out.
 */
export const issueTokens = async (user, { markLoggedIn = true } = {}) => {
  const accessToken = user.generateAuthToken();
  const refreshToken = user.generateRefreshToken();

  user.refreshToken = refreshToken;
  if (markLoggedIn) {
    user.loggedIn = true;
    user.lastLoginAt = new Date();
  }
  await user.save();

  return { accessToken, refreshToken };
};

/** Verifies a refresh token's signature and returns its payload. */
export const verifyRefreshToken = (token) => {
  if (!token) throw new ApiError(400, "Refresh token is required");
  try {
    return jwt.verify(token, REFRESH_TOKEN_SECRET);
  } catch {
    throw new ApiError(401, "Invalid or expired refresh token");
  }
};

/** Reads a bearer token from the Authorization header or the request body. */
export const extractToken = (req, bodyField = "refreshToken") =>
  (req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.split(" ")[1]
    : null) || req.body?.[bodyField] || null;

/** Hashes a raw reset token the same way the models store it. */
export const hashResetToken = (rawToken) =>
  crypto.createHash("sha256").update(String(rawToken)).digest("hex");
