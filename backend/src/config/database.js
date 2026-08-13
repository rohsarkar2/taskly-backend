import mongoose from "mongoose";

/**
 * Serverless invocations reuse a warm instance's module scope but not its
 * globals across cold starts, so the connection is cached on `globalThis`. That
 * turns the handshake into a one-time cost per instance rather than a per-request
 * one, and stops a burst of concurrent requests from opening a connection each.
 */
const cache = (globalThis._mongooseCache ??= { conn: null, promise: null });

const connectDB = async () => {
  if (cache.conn) return cache.conn;

  if (!cache.promise) {
    cache.promise = mongoose
      .connect(`${process.env.MONGODB_URI}`, {
        // Fail fast rather than hanging until the function's own timeout kills
        // the request with no useful error.
        serverSelectionTimeoutMS: 8000,
        // Each serverless instance handles few concurrent requests; a large
        // pool multiplied across instances just exhausts the Atlas limit.
        maxPoolSize: 10,
      })
      .then((m) => {
        console.log(`MongoDB Connected: ${m.connection.host}`);
        return m.connection;
      });
  }

  try {
    cache.conn = await cache.promise;
  } catch (err) {
    // Clear the rejected promise so the next request retries instead of
    // replaying the same failure for the life of the instance.
    cache.promise = null;
    console.error(`Error: ${err.message}`);
    throw err;
  }

  return cache.conn;
};

export default connectDB;
