/**
 * Who is calling, and which roles may continue.
 * Staff can work a job. Admins can too. Customers stay on their own routes.
 */
import jwt from 'jsonwebtoken';

import { User } from '../models/index.js';

// Helper function to get client IP address (defined early for use in middleware)
export const getClientIp = (req) => {
  // Try multiple methods to get the real client IP
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    // X-Forwarded-For can contain multiple IPs, get the first one (original client)
    return forwarded.split(',')[0].trim();
  }
  
  // Express's req.ip (works with trust proxy setting)
  if (req.ip) {
    // Remove IPv6 prefix if present (::ffff:192.168.1.1 -> 192.168.1.1)
    return req.ip.replace(/^::ffff:/, '');
  }
  
  // Fallback to socket address
  if (req.socket && req.socket.remoteAddress) {
    return req.socket.remoteAddress.replace(/^::ffff:/, '');
  }
  
  // Last resort
  return 'Unknown';
};

// Middleware for auth
export const authMiddleware = async (req, res, next) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  const clientIp = getClientIp(req);
  const timestamp = new Date().toISOString();
  const endpoint = req.originalUrl || req.url;
  
  if (!token) {
    console.log(`[${timestamp}] ❌ AUTH FAILED - No token provided - IP: ${clientIp} - Endpoint: ${endpoint}`);
    return res.status(401).json({ msg: 'No token' });
  }
  
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    // Fetch user to check status
    const user = await User.findById(decoded.id);
    if (!user) {
      console.log(`[${timestamp}] ❌ AUTH FAILED - User not found - IP: ${clientIp} - Endpoint: ${endpoint}`);
      return res.status(401).json({ msg: 'User not found' });
    }
    
    if (user.status !== 'approved') {
      console.log(`[${timestamp}] ❌ AUTH FAILED - User not approved (status: ${user.status}) - IP: ${clientIp} - Endpoint: ${endpoint}`);
      return res.status(403).json({ msg: 'Your account is pending admin approval', status: user.status });
    }
    
    req.user = {
      id: decoded.id,
      role: user.role,
      username: user.username,
      customerId: user.customerId,
      customerProfile: user.customerProfile || {}
    };
    console.log(`[${timestamp}] ✅ AUTH SUCCESS - User: ${user.username} (${user.role}) - IP: ${clientIp} - Endpoint: ${endpoint}`);
    next();
  } catch (err) {
    console.log(`[${timestamp}] ❌ AUTH FAILED - Invalid/Expired token - IP: ${clientIp} - Endpoint: ${endpoint} - Error: ${err.message}`);
    res.status(401).json({ msg: 'Invalid token' });
  }
};

// Middleware for admin-only routes (users, books, company rate, pay rates)
export const adminMiddleware = (req, res, next) => {
  if (req.user.role !== 'admin' && req.user.role !== 'super-admin') {
    return res.status(403).json({ msg: 'Access denied. Admin privileges required.' });
  }
  next();
};

// Staff can work the job. Admins can too. Customers cannot.
export const staffMiddleware = (req, res, next) => {
  const role = req.user.role;
  if (role !== 'staff' && role !== 'admin' && role !== 'super-admin') {
    return res.status(403).json({ msg: 'Access denied.' });
  }
  next();
};

export function isAdminRole(role) {
  return role === 'admin' || role === 'super-admin';
}

export function laborViewer(req) {
  return { id: req.user.id, role: req.user.role };
}

// Middleware for super-admin-only routes
export const superAdminMiddleware = (req, res, next) => {
  if (req.user.role !== 'super-admin') {
    return res.status(403).json({ msg: 'Access denied. Super admin privileges required.' });
  }
  next();
};

// Middleware for customer-only routes (Phase 1 & 2)
export const customerMiddleware = (req, res, next) => {
  if (req.user.role !== 'customer') {
    return res.status(403).json({ msg: 'Access denied. Customer account required.' });
  }
  next();
};
