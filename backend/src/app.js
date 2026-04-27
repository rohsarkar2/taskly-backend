import express from "express";

const app = express();

app.use(express.json());

// Import routes
import userRouter from "./routes/user.route.js";

// Use routes
app.use("/api/v1/users", userRouter);

export default app;
