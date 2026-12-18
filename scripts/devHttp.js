/**
 * Plain HTTP dev server on port 5174.
 * Node closes an idle socket after 5 seconds. A cold page loads dozens of
 * modules, and a browser that reuses that socket never finishes the login script.
 * A 304 on that script tells the browser to reuse a copy from the previous
 * process, which also leaves the page on "Login did not start".
 */

export function configureDevHttpServer(server) {
  server.keepAliveTimeout = 75_000;
  server.headersTimeout = 80_000;
  server.requestTimeout = 0;
  server.timeout = 0;
  return server;
}

/** Vite attaches the live-reload upgrade handler to the HTTPS server only. */
export function shareUpgradeListeners(fromServer, toServer) {
  for (const listener of fromServer.listeners('upgrade')) {
    toServer.on('upgrade', listener);
  }
  return toServer;
}

/**
 * Vite answers with Cache-Control: no-cache and an ETag. The browser then
 * sends If-None-Match and accepts a 304 with no body. The login module
 * never runs. Drop the conditional headers before Vite sees the request,
 * and mark the response so the browser does not ask again.
 */
export function ignoreDevRevalidation(req) {
  if (!req?.headers) return req;
  delete req.headers['if-none-match'];
  delete req.headers['if-modified-since'];
  return req;
}

export function preventDevRevalidation(res) {
  const setHeader = res.setHeader.bind(res);
  const removeHeader = typeof res.removeHeader === 'function'
    ? res.removeHeader.bind(res)
    : () => {};
  res.setHeader = (name, value) => {
    const header = String(name).toLowerCase();
    if (header === 'etag') return undefined;
    if (header === 'cache-control') return setHeader(name, 'no-store');
    return setHeader(name, value);
  };
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (status, headersOrReason, maybeHeaders) => {
    let headers = headersOrReason;
    let reason;
    if (typeof headersOrReason === 'string') {
      reason = headersOrReason;
      headers = maybeHeaders;
    }
    if (headers && typeof headers === 'object') {
      for (const key of Object.keys(headers)) {
        const header = key.toLowerCase();
        if (header === 'etag') delete headers[key];
        if (header === 'cache-control') headers[key] = 'no-store';
      }
    }
    removeHeader('ETag');
    setHeader('Cache-Control', 'no-store');
    if (reason !== undefined) return writeHead(status, reason, headers);
    return writeHead(status, headers);
  };
  return res;
}
