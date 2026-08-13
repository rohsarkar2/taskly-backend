# Deploying Taskly Backend to Vercel

Vercel runs this app as a **serverless function**, not a long-lived process.
Three parts of a conventional Express app do not survive that, and each has a
replacement here.

| Conventional | On Vercel |
|---|---|
| `app.listen()` in `backend/src/index.js` | `api/index.js` exports a handler; `index.js` is used only by `npm run dev` |
| `setInterval` reminder sweeps | `api/cron.js`, invoked by Vercel Cron (`vercel.json` → `crons`) |
| `multer.diskStorage` → `uploads/` | Files buffered in memory, streamed to Cloudinary by `backend/src/services/storage.service.js` |

## File storage

The deployment bundle is read-only and `/tmp` is per-instance and ephemeral, so
uploads must go somewhere external. `storage.service.js` uploads to Cloudinary
when credentials are present and falls back to the local `uploads/` directory
when they are not.

**The fallback is for local development only.** With no Cloudinary credentials
on Vercel, uploads appear to succeed and then vanish. The app logs a warning at
boot in that state.

Layout inside the Cloudinary account:

```
taskly/logos/org-<organizationId>        overwritten on re-upload
taskly/avatars/employee-<employeeId>     overwritten on re-upload
taskly/attachments/<timestamp>-<random>
taskly/documents/<timestamp>-<random>
```

Logos and avatars use a deterministic public ID so replacing one overwrites the
old image rather than orphaning it. Attachments and documents get random IDs and
are deleted explicitly via `deleteUpload` when their record is removed.

Non-image files (PDF, DOCX, ZIP) upload as Cloudinary `raw` resources with the
extension kept in the public ID. `resourceTypeFor` derives the type from the
MIME type so uploads and deletes always agree.

## Environment variables

Set every key from `.env.example` in **Vercel → Settings → Environment
Variables**, with these deployment-specific differences:

- **Omit `PORT`** — Vercel ignores it.
- **`DISABLE_SCHEDULERS=true`** — the in-process timer cannot run; `/api/cron` replaces it.
- **`CRON_SECRET`** — required, or `/api/cron` rejects every request.
- **`CORS_ORIGINS`** — the real frontend origin. Not `*`: the app sends `credentials: true`, and browsers reject wildcard-plus-credentials.

Changing a variable requires a redeploy to take effect.

## MongoDB Atlas

Vercel function IPs rotate, so **Network Access** must allow `0.0.0.0/0`. The
connection string password is the only gate — keep it strong.

`connectDB` caches the connection on `globalThis` so a warm instance reuses it
instead of reconnecting per request.

## Cron

`vercel.json` schedules `/api/cron` daily at 06:00 UTC. The rewrite rule
deliberately excludes that path so it reaches its own function rather than being
routed into Express:

```json
{ "source": "/((?!api/cron).*)", "destination": "/api/index.js" }
```

Verify manually:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<app>.vercel.app/api/cron
```

Hobby plans allow one cron job per account, running at most once per day.

## Local development

Unchanged: `npm run dev` still uses `backend/src/index.js`, listens on `PORT`,
and runs the in-process schedulers. Without Cloudinary credentials, uploads land
in `uploads/` and are served from `/uploads` as before.
