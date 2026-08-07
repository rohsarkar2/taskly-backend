class ApiResponse {
  constructor(statusCode, data = null, message = "Success") {
    this.statusCode = statusCode;
    this.success = statusCode < 400;
    this.message = message;
    this.data = data;
  }
}

/**
 * Sends a consistently shaped success envelope. Extra top-level keys (such as
 * `pagination`) can be merged in through `extra`.
 */
export const sendSuccess = (
  res,
  statusCode,
  message,
  data = null,
  extra = {},
) =>
  res.status(statusCode).json({
    success: true,
    message,
    data,
    ...extra,
  });

export default ApiResponse;
export { ApiResponse };
