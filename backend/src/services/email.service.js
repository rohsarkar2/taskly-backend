import nodemailer from "nodemailer";
import { APP_NAME, RESET_OTP_EXPIRES_MS } from "../config/constant.js";
import { passwordResetOtpEmail } from "../emails/passwordResetOtp.js";

/**
 * Outbound mail over SMTP, configured entirely from the environment.
 *
 * Gmail is what this is pointed at, but nothing here is Gmail-specific — any
 * SMTP server works by changing SMTP_HOST/USER/PASS. Note that Gmail requires
 * MAIL_FROM to match the authenticated account (or one of its verified
 * aliases); a mismatched From is silently rewritten.
 */

const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM } =
  process.env;

export const isMailConfigured = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);

const fromAddress = MAIL_FROM || `${APP_NAME} <${SMTP_USER}>`;

let transporter = null;

/**
 * Built once, on first use. Creating it at import time would make every test
 * and every CLI script open an SMTP connection pool it never uses.
 */
const getTransporter = () => {
  if (transporter) return transporter;

  const port = Number(SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    // Port 465 is implicit TLS; 587 starts plaintext and upgrades via STARTTLS.
    secure: SMTP_SECURE ? SMTP_SECURE === "true" : port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    pool: true,
    maxConnections: 3,
  });

  return transporter;
};

/** Verifies SMTP credentials. Called at boot so misconfiguration is loud. */
export const verifyMailTransport = async () => {
  if (!isMailConfigured) {
    console.warn(
      "[mail] SMTP is not configured — set SMTP_HOST, SMTP_USER and SMTP_PASS. Email will not be sent.",
    );
    return false;
  }
  try {
    await getTransporter().verify();
    console.log(`[mail] SMTP ready at ${SMTP_HOST}`);
    return true;
  } catch (err) {
    console.error("[mail] SMTP verification failed:", err.message);
    return false;
  }
};

/**
 * Sends one message. Resolves `false` rather than throwing when delivery fails,
 * because no caller should turn a mail outage into a failed API request.
 */
export const sendMail = async ({ to, subject, html, text }) => {
  if (!isMailConfigured) {
    console.error(`[mail] dropped "${subject}" to ${to} — SMTP is not configured`);
    return false;
  }

  try {
    await getTransporter().sendMail({ from: fromAddress, to, subject, html, text });
    return true;
  } catch (err) {
    console.error(`[mail] failed to send "${subject}" to ${to}:`, err.message);
    return false;
  }
};

/**
 * Sends a password-reset OTP.
 *
 * Deliberately NOT awaited by its callers. Awaiting an SMTP round trip would
 * make `forgot-password` measurably slower for addresses that exist than for
 * addresses that do not — handing back, as a timing side channel, exactly the
 * account-enumeration answer the generic 200 response is designed to withhold.
 */
export const sendPasswordResetOtp = ({ to, name, otp, organizationName }) => {
  const message = passwordResetOtpEmail({
    appName: APP_NAME,
    recipientName: name,
    otp,
    expiresInMinutes: Math.round(RESET_OTP_EXPIRES_MS / 60000),
    organizationName,
  });

  return sendMail({ to, ...message }).catch((err) => {
    console.error("[mail] password reset OTP dispatch failed:", err.message);
    return false;
  });
};
