/**
 * Vercel serverless entry point.
 *
 * Vercel never runs `backend/src/index.js` — there is no long-lived process to
 * call `app.listen()` on. Instead every request invokes this handler, so the
 * connect-then-serve sequence that `startServer()` does once at boot has to
 * happen per invocation (cheaply — see `connectDB`'s warm-instance cache).
 *
 * Environment variables come from the Vercel project settings, so there is no
 * `dotenv.config()` here.
 */
import connectDB from "../backend/src/config/database.js";
import app from "../backend/src/app.js";

export default async function handler(req, res) {
  try {
    await connectDB();
  } catch (err) {
    // Surfacing this as JSON keeps clients on the API's error contract instead
    // of handing them Vercel's generic FUNCTION_INVOCATION_FAILED page.
    console.error(`Database connection failed: ${err.message}`);
    return res.status(503).json({
      success: false,
      message: "Service temporarily unavailable. Please try again.",
    });
  }

  return app(req, res);
}
