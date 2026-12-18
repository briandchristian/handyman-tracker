/**
 * Phone dev server. Vite's own HTTPS server speaks HTTP/2, and a phone that
 * has accepted the certificate can still block the login module and stay on
 * a white page. HTTPS stays on 5173 for the PC. The phone should use HTTP
 * on 5174, which does not ask for a certificate.
 * Both ports keep the socket open and send full script bodies. A 304 or a
 * socket closed at 5 seconds leaves the page on "Login did not start".
 */
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { ipv4Addresses } from './devCertificateHosts.js';
import { loadDevCertificate } from './devCertificate.js';
import {
  configureDevHttpServer,
  ignoreDevRevalidation,
  preventDevRevalidation,
  shareUpgradeListeners,
} from './devHttp.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const httpsPort = 5173;
const httpPort = 5174;
const credentials = loadDevCertificate(rootDir);
const httpsServer = configureDevHttpServer(https.createServer(credentials));
const httpServer = configureDevHttpServer(http.createServer());

const vite = await createServer({
  server: {
    middlewareMode: { server: httpsServer },
    hmr: { server: httpsServer },
  },
});

function logged(server, label, handler) {
  server.on('request', (req, res) => {
    const pathOnly = (req.url || '/').split('?')[0];
    const started = Date.now();
    ignoreDevRevalidation(req);
    preventDevRevalidation(res);
    res.on('finish', () => {
      const interesting = res.statusCode >= 400
        || pathOnly === '/'
        || pathOnly.startsWith('/login')
        || pathOnly.startsWith('/src/main');
      if (interesting) {
        console.log(`${label} ${res.statusCode} ${req.socket.remoteAddress} ${pathOnly} ${Date.now() - started}ms`);
      }
    });
    handler(req, res);
  });
  server.on('error', (err) => {
    console.error(`${label} ${err.message}`);
    if (err.code === 'EADDRINUSE') process.exit(1);
  });
}

logged(httpsServer, 'https', vite.middlewares);
logged(httpServer, 'http', vite.middlewares);
shareUpgradeListeners(httpsServer, httpServer);

// Bind :: so Windows localhost (::1) works. Dual-stack still accepts IPv4 LAN.
httpsServer.listen(httpsPort, '::', () => {
  console.log(`  Local:   https://localhost:${httpsPort}/`);
  console.log(`  Local:   http://127.0.0.1:${httpPort}/`);
  for (const ip of ipv4Addresses(os.networkInterfaces())) {
    if (ip !== '127.0.0.1') {
      console.log(`  Network: https://${ip}:${httpsPort}/`);
      console.log(`  Phone:   http://${ip}:${httpPort}/login`);
    }
  }
});
httpServer.listen(httpPort, '::');

async function shutdown() {
  await vite.close();
  httpsServer.close();
  httpServer.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
