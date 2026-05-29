import { Task } from "../models/task.model.js";
import { User } from "../models/user.model.js";

// Create a new task
const createTask = async (req, res) => {
  try {
    const { title, description, status, dueDate } = req.body;
    const userId = req.user._id;

    // Basic validation
    if (!title) {
      return res.status(400).json({ message: "Title is required" });
    }

    if (!dueDate) {
      return res.status(400).json({ message: "Due date is required" });
    }

    if (dueDate && isNaN(Date.parse(dueDate))) {
      return res.status(400).json({ message: "Invalid due date format" });
    }

    if (status && !["pending", "in-progress", "completed"].includes(status)) {
      return res.status(400).json({ message: "Invalid status value" });
    }

    if (description && typeof description !== "string") {
      return res.status(400).json({ message: "Description must be a string" });
    }

    //find the user by ID
    const user = await User.findById(userId).select("-password -refreshToken");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const task = new Task({
      user: user,
      title,
      description,
      status,
      dueDate,
    });

    await task.save();

    res.status(201).json({
      message: "Task created successfully",
      task: {
        id: task._id,
        title: task.title,
        description: task.description,
        status: task.status,
        dueDate: task.dueDate,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        user: user,
      },
    });
  } catch (err) {
    console.error(`Error creating task: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

const listTasks = async (req, res) => {
  try {
    const { page = 1, limit = 10, status } = req.query;
    const userId = req.user._id;
    const query = { user: userId };
    if (status) {
      query.status = status;
    }

    // Get total count of tasks matching the query (including status filter)
    const totalTasks = await Task.countDocuments(query);

    const tasks = await Task.find(query)
      .sort({ createdAt: -1 })
      .skip((parseInt(page) - 1) * parseInt(limit))
      .limit(parseInt(limit));

    res.status(200).json({
      tasks: tasks.map((task) => ({
        id: task._id,
        title: task.title,
        description: task.description,
        status: task.status,
        dueDate: task.dueDate,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        userId: userId,
      })),
      pagination: {
        currentPage: parseInt(page),
        limit: parseInt(limit),
        skip: (parseInt(page) - 1) * parseInt(limit),
        total: totalTasks,
        totalPages: Math.ceil(totalTasks / parseInt(limit)),
      },
    });
  } catch (err) {
    console.error(`Error listing tasks: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

const getTaskById = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;

    //find the user by ID
    const user = await User.findById(userId).select("-password -refreshToken");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const task = await Task.findOne({ _id: id, user: userId });

    if (!task) {
      return res.status(404).json({ message: "Task not found" });
    }

    res.status(200).json({
      id: task._id,
      title: task.title,
      description: task.description,
      status: task.status,
      dueDate: task.dueDate,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      user: user,
    });
  } catch (err) {
    console.error(`Error fetching task by ID: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

export { createTask, listTasks, getTaskById };
