/** Errors whose message is safe to show to end users. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.expose = true;
  }
}

export class ValidationError extends HttpError {
  constructor(message) {
    super(400, message);
  }
}

export class NotFoundError extends HttpError {
  constructor(message) {
    super(404, message);
  }
}

export class UpstreamError extends HttpError {
  constructor(message = 'The air quality service is temporarily unavailable. Please try again shortly.') {
    super(502, message);
  }
}
