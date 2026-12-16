/**
 * Request plumbing shared by every route: proxy trust, JSON bodies,
 * the Vercel catchall path, optional debug logs, and the database gate.
 */
import express from 'express';
import cors from 'cors';

import { getClientIp } from './middleware/auth.js';
import { connectDB } from './db.js';

export function installApiMiddleware(app) {
  const DEBUG_API = /^(1|true|yes)$/i.test(process.env.DEBUG_API || '');
  // Trust proxy to get real client IPs (important for LAN connections)
  app.set('trust proxy', true);

  // On Vercel, same-origin POST can have empty req.body; read raw stream first for JSON
  if (process.env.VERCEL === '1') {
    app.use((req, res, next) => {
      if (!/^(POST|PUT|PATCH)$/i.test(req.method)) return next();
      const ct = req.headers['content-type'] || '';
      if (!ct.includes('application/json')) return next();
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        try {
          const raw = Buffer.concat(chunks).toString('utf8');
          req.body = raw ? JSON.parse(raw) : {};
        } catch (_) {
          req.body = {};
        }
        next();
      });
      req.on('error', next);
    });
  }

  app.use(cors());
  const jsonParser = express.json({ limit: '2mb' });
  app.use((req, res, next) => {
    if (req.body !== undefined) return next();
    jsonParser(req, res, next);
  });

  // On Vercel, normalize path so Express routes see /api/:path (catchall rewrite passes path as query param)
  app.use((req, res, next) => {
    if (DEBUG_API) req._debugRawUrl = req.url;
    const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    if (process.env.VERCEL === '1' && req.query && req.query.path != null) {
      const pathSeg = Array.isArray(req.query.path) ? req.query.path.join('/') : String(req.query.path);
      req.url = '/api/' + pathSeg + q;
      req.originalUrl = '/api/' + pathSeg + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '');
      return next();
    }
    if (req.path === '/api/catchall' || req.path === '/catchall') {
      const pathSeg = (req.query.path != null)
        ? (Array.isArray(req.query.path) ? req.query.path.join('/') : String(req.query.path))
        : '';
      const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      req.url = '/api/' + pathSeg + qs;
      req.originalUrl = '/api/' + pathSeg + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '');
    } else if (process.env.VERCEL === '1') {
      const pathname = req.url.includes('?') ? req.url.slice(0, req.url.indexOf('?')) : req.url;
      if (pathname && !pathname.startsWith('/api')) {
        req.url = '/api' + (pathname.startsWith('/') ? pathname : '/' + pathname) + q;
        req.originalUrl = '/api' + (pathname.startsWith('/') ? pathname : '/' + pathname) + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '');
      }
    }
    next();
  });

  // Optional debug logging: request path + response status (enable with DEBUG_API=1)
  app.use((req, res, next) => {
    if (!DEBUG_API) return next();
    const ts = new Date().toISOString();
    const pathInfo = req._debugRawUrl !== undefined && req._debugRawUrl !== req.url
      ? ` (normalized from ${req._debugRawUrl})`
      : '';
    console.log(`[DEBUG_API] ${ts} ${req.method} url=${req.url} path=${req.path} query.path=${JSON.stringify(req.query?.path)} VERCEL=${process.env.VERCEL || '0'}${pathInfo}`);
    res.on('finish', () => {
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      console.log(`[DEBUG_API] ${ts} ${req.method} ${req.url} -> ${res.statusCode} [${level}]`);
    });
    next();
  });

  // Ensure DB connection before handling requests (for serverless)
  app.use(async (req, res, next) => {
    try {
      await connectDB();
      next();
    } catch (err) {
      console.error('Database connection failed:', err);
      console.error('MongoDB URI present:', !!process.env.MONGO_URI);

      let errorMsg = 'Database connection error. Please try again.';
      if (err.message.includes('ENOTFOUND')) {
        errorMsg = 'Cannot reach database server. Please check your MongoDB connection string.';
      } else if (err.message.includes('authentication failed')) {
        errorMsg = 'Database authentication failed. Please check your MongoDB credentials.';
      } else if (err.message.includes('timeout')) {
        errorMsg = 'Database connection timed out. Please try again in a moment.';
      }

      return res.status(503).json({ 
        msg: errorMsg,
        details: process.env.NODE_ENV === 'development' ? err.message : 'Service temporarily unavailable'
      });
    }
  });

  // Debug middleware - log authentication-related requests with IP
  app.use((req, res, next) => {
    const authEndpoints = ['/api/login', '/api/register'];
    if (authEndpoints.includes(req.url)) {
      const timestamp = new Date().toISOString();
      const clientIp = getClientIp(req);
      console.log(`[${timestamp}] 📥 ${req.method} ${req.url} - IP: ${clientIp}`);
    }
    next();
  });
  return DEBUG_API;
}
