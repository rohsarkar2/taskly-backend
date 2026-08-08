/**
 * Shared shell for every transactional email.
 *
 * Mail clients are not browsers. Gmail strips <style> blocks in some contexts,
 * Outlook renders through Word (no flexbox, no grid, unreliable margins), and
 * most clients block remote images by default. So: tables for layout, styles
 * inlined on the elements themselves, no external assets of any kind, and a
 * 600px cap because that is what the narrowest desktop preview panes fit.
 */

const PALETTE = {
  ink: "#111827",
  body: "#374151",
  muted: "#6b7280",
  faint: "#9ca3af",
  border: "#e5e7eb",
  surface: "#ffffff",
  canvas: "#f3f4f6",
  accent: "#4f46e5",
};

// System stack: webfonts need a network fetch that most clients refuse.
const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/**
 * Text shown in the inbox preview line, after the subject.
 *
 * Without one, clients scrape the first visible text — usually the greeting —
 * which wastes the most valuable real estate in the inbox. It is hidden in the
 * body itself, then padded so nothing after it leaks into the preview.
 */
const preheaderBlock = (preheader) => `
      <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${PALETTE.canvas};opacity:0;">
        ${preheader}${"&#847;&zwnj;&nbsp;".repeat(60)}
      </div>`;

/**
 * Wraps body content in the branded shell.
 *
 * `content` is raw HTML — table rows, not a fragment that needs styling, since
 * each caller already knows the layout it wants inside the card.
 */
export const renderLayout = ({ title, preheader, appName, content, footer }) => `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge" />
    <meta name="x-apple-disable-message-reformatting" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${title}</title>
    <!--[if mso]>
      <style type="text/css">
        body, table, td, div, p, a { font-family: Arial, sans-serif !important; }
      </style>
    <![endif]-->
  </head>
  <body style="margin:0;padding:0;width:100%;background-color:${PALETTE.canvas};-webkit-font-smoothing:antialiased;">
${preheaderBlock(preheader)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${PALETTE.canvas};">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">

            <tr>
              <td align="center" style="padding-bottom:20px;font-family:${FONT};font-size:15px;font-weight:600;letter-spacing:0.4px;color:${PALETTE.muted};">
                ${appName}
              </td>
            </tr>

            <tr>
              <td style="background-color:${PALETTE.surface};border:1px solid ${PALETTE.border};border-radius:12px;padding:36px 32px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${content}
                </table>
              </td>
            </tr>

            <tr>
              <td align="center" style="padding:22px 12px 0;font-family:${FONT};font-size:12px;line-height:19px;color:${PALETTE.faint};">
                ${footer}
              </td>
            </tr>

          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

export { PALETTE, FONT };
