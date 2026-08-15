import nodemailer from "nodemailer";
import { APP_NAME, RESET_OTP_EXPIRES_MS } from "../config/constant.js";
import { passwordResetOtpEmail } from "../emails/passwordResetOtp.js";

const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM } =
  process.env;

export const isMailConfigured = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);

const fromAddress = MAIL_FROM || `${APP_NAME} <${SMTP_USER}>`;

let transporter = null;

const getTransporter = () => {
  if (transporter) return transporter;

  const port = Number(SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,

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

export const sendMail = async ({ to, subject, html, text }) => {
  if (!isMailConfigured) {
    console.error(
      `[mail] dropped "${subject}" to ${to} — SMTP is not configured`,
    );
    return false;
  }

  try {
    await getTransporter().sendMail({
      from: fromAddress,
      to,
      subject,
      html,
      text,
    });
    return true;
  } catch (err) {
    console.error(`[mail] failed to send "${subject}" to ${to}:`, err.message);
    return false;
  }
};

export const sendPasswordResetOtp = async ({
  to,
  name,
  otp,
  organizationName,
}) => {
  const message = passwordResetOtpEmail({
    appName: APP_NAME,
    recipientName: name,
    otp,
    expiresInMinutes: Math.round(RESET_OTP_EXPIRES_MS / 60000),
    organizationName,
  });

  try {
    return await sendMail({ to, ...message });
  } catch (err) {
    console.error("[mail] password reset OTP dispatch failed:", err.message);
    return false;
  }
};
