import ApiError from "../utils/ApiError.js";

/**
 * Answers "does this router declare a handler for this request?" *before* the
 * auth barrier gets a chance to reply.
 *
 * Both client routers gate everything behind a blanket `router.use(verifyToken,
 * ...)`. That middleware runs on every request under the mount prefix, matched
 * or not, so an unknown path or a wrong HTTP method used to come back as
 * `401 Access token is required` — an auth answer to a routing question.
 *
 * Mount this at the TOP of a router (before the barrier). It resolves the route
 * table lazily, at request time, so routes registered after this call are still
 * seen:
 *
 *   const router = Router();
 *   rejectUnknownRoutes(router);
 *   router.post("/auth/login", loginAdmin);   // public
 *   router.use(verifyToken, verifyAdmin);     // barrier
 *   router.get("/organization", getOrganization);
 *
 * Only direct route definitions are inspected (`router.get`, `router.post`, …).
 * A nested router mounted with `router.use("/prefix", subRouter)` is invisible
 * here, so its paths fall through untouched — add a guard inside the sub-router
 * if it needs one.
 *
 * `Layer#match` is Express internals. If a future version reshapes it, the
 * guard steps aside and behaviour reverts to what it was before this file
 * existed, rather than rejecting valid traffic.
 */
export const rejectUnknownRoutes = (router) => {
  router.use((req, res, next) => {
    // Preflight is handled by cors() upstream; never let the guard answer it.
    if (req.method === "OPTIONS") return next();

    // Express serves HEAD from the GET handler, which is not in `methods`.
    const method = req.method === "HEAD" ? "GET" : req.method;

    let allowed;
    try {
      allowed = new Set();
      let matchedPath = false;

      for (const layer of router.stack) {
        if (!layer.route || typeof layer.match !== "function") continue;
        if (!layer.match(req.path)) continue;
        matchedPath = true;
        for (const [verb, enabled] of Object.entries(layer.route.methods)) {
          if (enabled) allowed.add(verb.toUpperCase());
        }
      }

      if (!matchedPath) {
        throw new ApiError(
          404,
          `Route not found: ${req.method} ${req.originalUrl}`,
        );
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      return next(); // Internals changed shape — defer to the router.
    }

    if (allowed.has(method) || allowed.has("_ALL")) return next();

    const allowList = [...allowed].sort().join(", ");
    res.set("Allow", allowList);
    throw new ApiError(
      405,
      `${req.method} is not supported on ${req.path}. Allowed: ${allowList}`,
    );
  });
};

export default rejectUnknownRoutes;
