import mongoose from "mongoose";
import ApiError from "./ApiError.js";

export const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

export const assertObjectId = (id, label = "id") => {
  if (!isValidObjectId(id)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
  return id;
};

export const assertRequired = (payload, fields) => {
  const missing = fields.filter((field) => {
    const value = payload?.[field];
    return value === undefined || value === null || value === "";
  });
  if (missing.length) {
    throw new ApiError(400, `Missing required field(s): ${missing.join(", ")}`);
  }
};

export const EMAIL_REGEX = /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,})+$/;

export const assertEmail = (email) => {
  if (!EMAIL_REGEX.test(String(email || ""))) {
    throw new ApiError(400, "Please enter a valid email address");
  }
  return String(email).toLowerCase().trim();
};

/**
 * Validates a password against the organization's configured policy. Falls back
 * to a 6-character minimum when no policy is supplied.
 */
export const assertPasswordPolicy = (password, policy) => {
  const value = String(password || "");
  const rules = {
    minLength: 6,
    requireUppercase: false,
    requireLowercase: false,
    requireNumber: false,
    requireSpecialChar: false,
    ...(policy || {}),
  };

  const problems = [];
  if (value.length < rules.minLength) {
    problems.push(`be at least ${rules.minLength} characters long`);
  }
  if (rules.requireUppercase && !/[A-Z]/.test(value)) {
    problems.push("contain an uppercase letter");
  }
  if (rules.requireLowercase && !/[a-z]/.test(value)) {
    problems.push("contain a lowercase letter");
  }
  if (rules.requireNumber && !/\d/.test(value)) {
    problems.push("contain a number");
  }
  if (rules.requireSpecialChar && !/[^A-Za-z0-9]/.test(value)) {
    problems.push("contain a special character");
  }

  if (problems.length) {
    throw new ApiError(400, `Password must ${problems.join(", ")}.`);
  }
  return value;
};

export const assertEnum = (value, allowed, label) => {
  if (!allowed.includes(value)) {
    throw new ApiError(
      400,
      `Invalid ${label}. Allowed values: ${allowed.join(", ")}`,
    );
  }
  return value;
};

export const assertDate = (value, label = "date") => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError(400, `Invalid ${label} format`);
  }
  return parsed;
};

/**
 * Accepts a comma separated string or an array and returns a de-duplicated
 * array of valid ObjectId strings.
 */
export const toObjectIdArray = (input, label = "id list") => {
  if (!input) return [];
  const raw = Array.isArray(input) ? input : String(input).split(",");
  const ids = raw.map((v) => String(v).trim()).filter(Boolean);
  ids.forEach((id) => assertObjectId(id, label));
  return [...new Set(ids)];
};

/** Escapes user input before it is used inside a RegExp. */
export const escapeRegex = (value) =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
