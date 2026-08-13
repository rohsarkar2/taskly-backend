import express from "express";
import cors from "cors";
import fs from "fs";

import adminRouter from "./routes/admin.route.js";
import employeeRouter from "./routes/employee.route.js";
import { globalLimiter } from "./middlewares/rateLimit.middleware.js";
import { notFoundHandler, errorHandler } from "./middlewares/error.middleware.js";
import { UPLOAD_ROOT } from "./middlewares/upload.middleware.js";

const app = express();

// Behind a proxy (Render/Heroku/nginx) so rate limiting sees the real client IP.
app.set("trust proxy", 1);

/**
 * Allowed origins come from CORS_ORIGINS (comma separated) when set, otherwise
 * the local development defaults. Requests without an Origin header — mobile
 * apps, curl, server-to-server — are always allowed.
 */
const allowedOrigins = (
  process.env.CORS_ORIGINS ||
  "http://localhost:3000,http://localhost:3001,http://localhost:8081"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(globalLimiter);

// Serve uploaded files. The directory is created lazily on first upload, so it
// is ensured here to keep the static handler from erroring on a cold start.
// Wrapped because a read-only filesystem (serverless) would otherwise take the
// whole app down at import time over a non-essential route.
try {
  if (!fs.existsSync(UPLOAD_ROOT)) fs.mkdirSync(UPLOAD_ROOT, { recursive: true });
  app.use("/uploads", express.static(UPLOAD_ROOT, { maxAge: "7d" }));
} catch (err) {
  console.warn(`Static /uploads disabled: ${err.message}`);
}

app.get("/health", (_req, res) =>
  res.status(200).json({
    success: true,
    message: "Taskly backend is running",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  }),
);

app.get("/api/v1", (_req, res) =>
  res.status(200).json({
    success: true,
    message: "Taskly API v1",
    clients: {
      admin: "/api/v1/admin",
      employee: "/api/v1/employee",
    },
  }),
);

app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/employee", employeeRouter);

// Must be registered last, in this order.
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
