import express from "express";

const app = express();

app.use(express.json());

// Import routes
import adminRouter from "./routes/admin.route.js";
import employeeRouter from "./routes/employee.route.js";
// import taskRouter from "./routes/task.route.js";

// Use routes
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/employee", employeeRouter);
// app.use("/api/v1/tasks", taskRouter);

export default app;
