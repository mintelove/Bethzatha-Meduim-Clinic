export class ApiResponse {
  constructor({ success = true, message = 'OK', data = null, meta = null }) {
    this.success = success;
    this.message = message;
    this.data = data;
    if (meta) {
      this.meta = meta;
    }
  }
}

export const sendSuccess = (res, { statusCode = 200, message = 'OK', data = null, meta = null }) => {
  return res.status(statusCode).json(new ApiResponse({ success: true, message, data, meta }));
};
