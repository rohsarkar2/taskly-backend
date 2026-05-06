import { Router } from "express";
import { createTask, listTasks } from "../controllers/task.controller.js";
import { verifyToken } from "../middlewares/auth.middleware.js";

const router = Router();

// Define task-related routes here

router.post("/create", verifyToken, createTask);
router.get("/list", verifyToken, listTasks);
// router.put("/update/:id", updateTask);
// router.delete("/delete/:id", deleteTask);

export default router;
