import express from "express";
import cors from "cors";

const app = express();

// Configure CORS to allow requests from your Next.js frontend
app.use(
  cors({
    origin: [
      "http://localhost:3000", // Next.js default dev port
      "http://localhost:3001",
      "https://your-production-domain.com", // Replace with your production domain
    ],
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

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
