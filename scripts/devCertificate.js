/**
 * Dev HTTPS certificate that includes this computer's IP addresses.
 * A phone opens the site by IP. That IP has to be on the certificate as an
 * IP name, or the phone blocks the login script.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPrivateKey } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { ipv4Addresses, subjectAltNameExtension } from './devCertificateHosts.js';

function privateKeyPem(parts) {
  const url = (value) => Buffer.from(value, 'base64').toString('base64url');
  const key = createPrivateKey({
    key: {
      kty: 'RSA',
      n: url(parts.n),
      e: url(parts.e),
      d: url(parts.d),
      p: url(parts.p),
      q: url(parts.q),
      dp: url(parts.dp),
      dq: url(parts.dq),
      qi: url(parts.qi),
    },
    format: 'jwk',
  });
  return key.export({ type: 'pkcs8', format: 'pem' });
}

export function loadDevCertificate(rootDir) {
  const dir = path.join(rootDir, 'node_modules', '.vite', 'dev-cert');
  const certPath = path.join(dir, 'cert.pem');
  const keyPath = path.join(dir, 'key.pem');
  const partsPath = path.join(dir, 'key-parts.json');
  const metaPath = path.join(dir, 'hosts.json');
  const san = subjectAltNameExtension(ipv4Addresses(os.networkInterfaces()));
  const stamp = JSON.stringify({ san });
  if (fs.existsSync(metaPath) && fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    const cachedKey = fs.readFileSync(keyPath);
    if (fs.readFileSync(metaPath, 'utf8') === stamp && cachedKey.includes('-----BEGIN PRIVATE KEY-----')) {
      return { cert: fs.readFileSync(certPath), key: cachedKey };
    }
  }
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', path.join(rootDir, 'scripts', 'write-dev-certificate.ps1'),
    '-CertPath', certPath,
    '-KeyPath', partsPath,
    '-SanExtension', san,
  ], { stdio: 'inherit' });
  const parts = JSON.parse(fs.readFileSync(partsPath, 'utf8'));
  fs.writeFileSync(keyPath, privateKeyPem(parts));
  fs.rmSync(partsPath, { force: true });
  fs.writeFileSync(metaPath, stamp);
  return { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) };
}
