import { Router } from "express";
import {
  registerAdmin,
  loginAdmin,
  logoutAdmin,
  refreshAdminToken,
} from "../controllers/admin.controller.js";
import { verifyToken } from "../middlewares/auth.middleware.js";

const router = Router();

// Register admin
router.post("/register", registerAdmin);

// Login admin
router.post("/login", loginAdmin);

// Logout admin (protected route)
router.post("/logout", verifyToken, logoutAdmin);

// Refresh admin access token
router.get("/refresh-token", refreshAdminToken);

export default router;
