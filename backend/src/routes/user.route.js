import { Router } from "express";
import {
  registerUser,
  loginUser,
  logoutUser,
  refreshAccessToken,
  userInitialize,
} from "../controllers/user.controller.js";

const router = Router();

// Register a new user
router.post("/register", registerUser);

// Login a user
router.post("/login", loginUser);

// Logout a user
router.post("/logout", logoutUser);

// Refresh access token (Public endpoint - no auth required)
router.get("/refresh-token", refreshAccessToken);

//User initialize call
router.get("/initialize", userInitialize);

export default router;
