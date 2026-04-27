import { User } from "../models/user.model.js";

// Register a new user
const registerUser = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    //basic validation
    if (!name || !email || !password) {
      return res.status(400).json({ message: "All fields are required" });
    }

    // Check if the user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "User already exists" });
    }

    // Create a new user
    const user = new User({ name, email, password });
    await user.save();

    res.status(201).json({
      message: "User registered successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (err) {
    console.error(`Error registering user: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Login a user
const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find the user by email
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    // Check if the password is correct
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    // Update the user's loggedIn status
    user.loggedIn = true;
    await user.save();

    res.status(200).json({ message: "User logged in successfully" });
  } catch (err) {
    console.error(`Error logging in user: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// Logout a user
const logoutUser = async (req, res) => {
  try {
    const { email } = req.body;

    // Find the user by email
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ message: "User not found" });
    }

    // Update the user's loggedIn   status
    user.loggedIn = false;
    await user.save();

    res.status(200).json({ message: "User logged out successfully" });
  } catch (err) {
    console.error(`Error logging out user: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

export { registerUser, loginUser, logoutUser };
