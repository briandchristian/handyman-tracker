/**
 * Routes that fail the same way share one 500 response.
 * The log line, the message, and whether the error text is included
 * stay with the route, because those strings are part of the API.
 * A handler that already sent a response does not send a second one.
 */

export function asyncHandler(handler, {
  log = 'Request failed',
  message = 'Server error',
  includeError = true,
} = {}) {
  return async function handledRoute(req, res, next) {
    try {
      await handler(req, res, next);
    } catch (err) {
      if (res.headersSent) return;
      console.error(log, err);
      const body = { msg: message };
      if (includeError) body.error = err.message;
      res.status(500).json(body);
    }
  };
}
