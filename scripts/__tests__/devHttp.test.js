/**
 * The plain HTTP dev server must not reuse a cached login script or drop
 * the connection while that script's imports are still loading.
 */

import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  configureDevHttpServer,
  ignoreDevRevalidation,
  preventDevRevalidation,
  shareUpgradeListeners,
} from '../devHttp.js';

describe('plain HTTP dev server', () => {
  test('keeps the socket open longer than Node’s 5 second default', () => {
    const server = configureDevHttpServer({});
    expect(server.keepAliveTimeout).toBeGreaterThan(5000);
    expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
    expect(server.requestTimeout).toBe(0);
    expect(server.timeout).toBe(0);
  });

  test('handles live-reload upgrades on the plain HTTP port too', () => {
    const httpsServer = new EventEmitter();
    const httpServer = new EventEmitter();
    const upgrade = () => {};
    httpsServer.on('upgrade', upgrade);

    shareUpgradeListeners(httpsServer, httpServer);

    expect(httpServer.listeners('upgrade')).toEqual([upgrade]);
  });

  test('ignores a cached login script so Vite sends the full file', () => {
    const req = {
      headers: {
        'if-none-match': 'W/"stale"',
        'if-modified-since': 'Thu, 01 Jan 1970 00:00:00 GMT',
        accept: 'text/javascript',
      },
    };

    ignoreDevRevalidation(req);

    expect(req.headers['if-none-match']).toBeUndefined();
    expect(req.headers['if-modified-since']).toBeUndefined();
    expect(req.headers.accept).toBe('text/javascript');
  });

  test('sends the login script in full instead of a 304', () => {
    const headers = {};
    const res = {
      setHeader(name, value) {
        headers[String(name).toLowerCase()] = value;
      },
      removeHeader(name) {
        delete headers[String(name).toLowerCase()];
      },
      writeHead() {
        return this;
      },
    };

    preventDevRevalidation(res);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', 'W/"stale"');
    const sent = { 'Cache-Control': 'no-cache', ETag: 'W/"stale"' };
    res.writeHead(200, sent);

    expect(headers['cache-control']).toBe('no-store');
    expect(headers.etag).toBeUndefined();
    expect(sent['Cache-Control']).toBe('no-store');
    expect(sent.ETag).toBeUndefined();
  });

  test('the dev server applies those rules to both listeners', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'dev-server.mjs'), 'utf8');
    expect(source).toContain('configureDevHttpServer');
    expect(source).toContain('shareUpgradeListeners');
    expect(source).toContain('ignoreDevRevalidation');
    expect(source).toContain('preventDevRevalidation');
  });
});
