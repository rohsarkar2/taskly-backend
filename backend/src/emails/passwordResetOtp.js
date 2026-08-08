import { renderLayout, PALETTE, FONT } from "./layout.js";

/**
 * The code must survive being read off a screen and typed into another device,
 * so it is live text — never an image. Images are blocked by default in most
 * clients, and an OTP nobody can copy is an OTP nobody can use.
 *
 * Escaped because it is interpolated into HTML. The generator only ever
 * produces digits, but the template should not be the thing that depends on it.
 */
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Builds the password-reset OTP email.
 *
 * Returns `{ subject, html, text }`. The plain-text part is not decoration:
 * some clients prefer it, screen readers handle it better, and a message with
 * no text alternative scores worse with spam filters.
 */
export const passwordResetOtpEmail = ({
  appName = "Taskly",
  recipientName,
  otp,
  expiresInMinutes,
  organizationName,
}) => {
  const safeOtp = escapeHtml(otp);
  const safeName = recipientName ? escapeHtml(recipientName) : null;
  const greeting = safeName ? `Hi ${safeName},` : "Hi,";
  const scope = organizationName
    ? ` for <strong style="color:${PALETTE.ink};">${escapeHtml(organizationName)}</strong>`
    : "";
  const window = plural(expiresInMinutes, "minute");

  const content = `
                  <tr>
                    <td style="font-family:${FONT};font-size:20px;line-height:28px;font-weight:600;color:${PALETTE.ink};padding-bottom:14px;">
                      Your verification code
                    </td>
                  </tr>
                  <tr>
                    <td style="font-family:${FONT};font-size:15px;line-height:24px;color:${PALETTE.body};padding-bottom:6px;">
                      ${greeting}
                    </td>
                  </tr>
                  <tr>
                    <td style="font-family:${FONT};font-size:15px;line-height:24px;color:${PALETTE.body};padding-bottom:26px;">
                      Enter this code to reset the password on your ${escapeHtml(appName)} account${scope}.
                    </td>
                  </tr>

                  <tr>
                    <td align="center" style="padding-bottom:26px;">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#f8f9fc;border:1px solid ${PALETTE.border};border-radius:10px;">
                        <tr>
                          <td align="center" style="padding:26px 16px;font-family:${FONT};font-size:34px;line-height:42px;font-weight:700;letter-spacing:9px;text-indent:9px;color:${PALETTE.ink};">
                            ${safeOtp}
                          </td>
                        </tr>
                        <tr>
                          <td align="center" style="padding:0 16px 20px;font-family:${FONT};font-size:13px;line-height:20px;color:${PALETTE.muted};">
                            Expires in ${window}
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td style="font-family:${FONT};font-size:14px;line-height:22px;color:${PALETTE.muted};padding-bottom:22px;">
                      The code can only be used once. After ${window} — or five incorrect
                      attempts — you will need to request a new one.
                    </td>
                  </tr>

                  <tr>
                    <td style="border-top:1px solid ${PALETTE.border};padding-top:20px;font-family:${FONT};font-size:14px;line-height:22px;color:${PALETTE.muted};">
                      <strong style="color:${PALETTE.body};">Didn't request this?</strong>
                      You can ignore this email — your password stays as it is. Nobody can
                      change it without the code above, so it is worth making sure no one else
                      has seen it.
                    </td>
                  </tr>`;

  const html = renderLayout({
    title: `Your ${appName} verification code`,
    // Deliberately excludes the code: inbox previews and lock-screen
    // notifications are visible to anyone holding the phone.
    preheader: `Use the code in this email to reset your ${appName} password. It expires in ${window}.`,
    appName: escapeHtml(appName),
    content,
    footer: `This is an automated message from ${escapeHtml(appName)}. Please do not reply.`,
  });

  const text = [
    greeting.replace(/<[^>]*>/g, ""),
    "",
    `Enter this code to reset the password on your ${appName} account${
      organizationName ? ` for ${organizationName}` : ""
    }:`,
    "",
    `    ${otp}`,
    "",
    `The code expires in ${window} and can only be used once. After five`,
    "incorrect attempts you will need to request a new one.",
    "",
    "Didn't request this? You can ignore this email — your password stays as",
    "it is. Nobody can change it without the code above.",
    "",
    `— ${appName} (automated message, please do not reply)`,
  ].join("\n");

  return { subject: `Your ${appName} verification code`, html, text };
};

export default passwordResetOtpEmail;
