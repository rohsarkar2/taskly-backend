import { Router } from "express";
import {
  registerEmployee,
  loginEmployee,
  logoutEmployee,
  refreshEmployeeToken,
  employeeInitialize,
} from "../controllers/employee.controller.js";
import { verifyToken } from "../middlewares/auth.middleware.js";

const router = Router();

// Register employee
router.post("/register", registerEmployee);

// Login employee
router.post("/login", loginEmployee);

// Logout employee (protected route)
router.post("/logout", verifyToken, logoutEmployee);

// Refresh employee access token
router.get("/refresh-token", refreshEmployeeToken);

// Employee initialize call
router.get("/initialize", employeeInitialize);

export default router;
