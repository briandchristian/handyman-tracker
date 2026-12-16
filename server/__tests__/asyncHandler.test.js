/**
 * Routes that fail the same way share one 500 response.
 * The log line, the message, and whether the error text is included
 * stay with the route, because those strings are part of the API.
 * A handler that already sent a response does not send a second one.
 */

import { asyncHandler } from '../middleware/asyncHandler.js';

function mockRes() {
  return {
    headersSent: false,
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('asyncHandler', () => {
  test('leaves a successful response alone', async () => {
    const res = mockRes();
    const handler = asyncHandler(async (_req, response) => {
      response.status(201).json({ ok: true });
    });

    await handler({}, res);

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ ok: true });
  });

  test('sends the shared server error when the handler throws', async () => {
    const res = mockRes();
    const handler = asyncHandler(async () => {
      throw new Error('database down');
    }, { log: 'Error loading customers' });

    await handler({}, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ msg: 'Server error', error: 'database down' });
    expect(console.error).toHaveBeenCalledWith('Error loading customers', expect.any(Error));
  });

  test('keeps a route-specific message and can omit the error text', async () => {
    const res = mockRes();
    const handler = asyncHandler(async () => {
      throw new Error('nope');
    }, {
      log: 'Error saving bid template',
      message: 'Server error saving the bid template',
      includeError: false,
    });

    await handler({}, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ msg: 'Server error saving the bid template' });
    expect(res.body.error).toBeUndefined();
  });

  test('does not write a second response after the handler already sent one', async () => {
    const res = mockRes();
    res.status(200).json({ started: true });
    res.headersSent = true;
    const handler = asyncHandler(async () => {
      throw new Error('late');
    });

    await handler({}, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ started: true });
  });
});
