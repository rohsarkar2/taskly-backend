import dotenv from "dotenv";

// Loaded before anything else imports config/constant.js, which reads
// process.env at module-evaluation time.
dotenv.config({ path: "./.env" });

const { default: connectDB } = await import("./config/database.js");
const { default: app } = await import("./app.js");
const { startSchedulers } = await import("./services/scheduler.service.js");
const { verifyMailTransport } = await import("./services/email.service.js");

const PORT = process.env.PORT || 8000;

const startServer = async () => {
  try {
    await connectDB();

    const server = app.listen(PORT, () => {
      console.log(`Taskly backend running on port ${PORT}`);
    });

    server.on("error", (err) => {
      console.error(`Server error: ${err.message}`);
      process.exit(1);
    });

    startSchedulers();

    // Reports SMTP state at boot rather than leaving a broken mailer to be
    // discovered by the first user who forgets their password. Not awaited —
    // a slow or unreachable SMTP host must not hold up serving requests.
    verifyMailTransport();

    const shutdown = (signal) => {
      console.log(`${signal} received, shutting down gracefully...`);
      server.close(() => process.exit(0));
      // Force-exit if connections do not drain in time.
      setTimeout(() => process.exit(1), 10000).unref();
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  } catch (err) {
    console.error(`Failed to start server: ${err.message}`);
    process.exit(1);
  }
};

startServer();
