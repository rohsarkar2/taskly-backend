import rateLimit from "express-rate-limit";

const jsonHandler = (message) => (_req, res) =>
  res.status(429).json({ success: false, message });

/** Broad protection applied to the whole API surface. */
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  handler: jsonHandler("Too many requests. Please try again later."),
});

/** Tight limit on credential endpoints to blunt brute-force attempts. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: jsonHandler(
    "Too many authentication attempts. Please try again in 15 minutes.",
  ),
});

/** Password reset requests are cheap for us but costly to abuse. */
export const passwordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: jsonHandler(
    "Too many password reset requests. Please try again in an hour.",
  ),
});

/**
 * OTP verification needs its own budget: it must allow a few honest typos
 * without sharing the tight hourly quota that `passwordResetLimiter` puts on
 * *requesting* a code. Per-account guessing is capped separately by
 * `RESET_OTP_MAX_ATTEMPTS`; this only bounds how fast one IP can try.
 */
export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: jsonHandler(
    "Too many verification attempts. Please try again in 15 minutes.",
  ),
});

/** Report generation is expensive, so it gets its own budget. */
export const reportLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: jsonHandler("Too many report requests. Please slow down."),
});
