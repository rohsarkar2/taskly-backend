import express from "express";

const app = express();

app.use(express.json());

// Import routes
import userRouter from "./routes/user.route.js";
import taskRouter from "./routes/task.route.js";

// Use routes
app.use("/api/v1/users", userRouter);
app.use("/api/v1/tasks", taskRouter);

export default app;
