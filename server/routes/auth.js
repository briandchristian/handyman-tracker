/** Staff registration, login, and the current user. */
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

import { User } from '../models/index.js';
import { authMiddleware, getClientIp } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export function registerAuthRoutes(app) {
  // Auth Routes
  app.post('/api/register', async (req, res) => {
    try {
      const { username, password, email } = req.body;
      const clientIp = getClientIp(req);
      const timestamp = new Date().toISOString();

      // Validation
      if (!username || !password || !email) {
        console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Missing credentials - IP: ${clientIp}`);
        return res.status(400).json({ msg: 'Username, password, and email are required' });
      }

      if (username.length < 3) {
        console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Username too short: "${username}" - IP: ${clientIp}`);
        return res.status(400).json({ msg: 'Username must be at least 3 characters' });
      }

      if (password.length < 6) {
        console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Password too short for user: "${username}" - IP: ${clientIp}`);
        return res.status(400).json({ msg: 'Password must be at least 6 characters' });
      }

      // Email validation
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Invalid email: "${email}" - IP: ${clientIp}`);
        return res.status(400).json({ msg: 'Invalid email format' });
      }

      // Check if user already exists
      const existingUser = await User.findOne({ $or: [{ username }, { email }] });
      if (existingUser) {
        console.log(`[${timestamp}] ❌ REGISTRATION FAILED - Username or email already exists: "${username}" - IP: ${clientIp}`);
        return res.status(400).json({ msg: 'Username or email already exists' });
      }

      // Check if a super-admin already exists (atomic check to prevent race condition)
      // This is more reliable than counting all users, as it directly checks for the condition we care about
      const existingSuperAdmin = await User.findOne({ role: 'super-admin' });
      const isFirstUser = !existingSuperAdmin;
      const role = isFirstUser ? 'super-admin' : 'pending';
      const status = isFirstUser ? 'approved' : 'pending';

      // Hash password and create user
      const hashed = await bcrypt.hash(password, 10);
      const user = new User({ 
        username, 
        password: hashed, 
        email,
        role,
        status
      });
      await user.save();

      // After save, verify we're still the only super-admin (handle race condition)
      // If multiple super-admins were created simultaneously, keep only the first one
      if (isFirstUser && role === 'super-admin') {
        const allSuperAdmins = await User.find({ role: 'super-admin' }).sort({ createdAt: 1 });
        if (allSuperAdmins.length > 1) {
          // Multiple super-admins exist - keep only the first one (oldest by createdAt)
          const firstSuperAdmin = allSuperAdmins[0];
          if (user._id.toString() !== firstSuperAdmin._id.toString()) {
            // We're not the first super-admin, downgrade to pending
            user.role = 'pending';
            user.status = 'pending';
            await user.save();
            console.log(`[${timestamp}] ⚠️ RACE CONDITION HANDLED - User "${username}" downgraded from super-admin to pending - IP: ${clientIp}`);

            res.status(201).json({ 
              msg: 'Registration successful! Your account is pending admin approval. You will be notified when approved.',
              status: 'pending'
            });
            return;
          }
        }
      }

      console.log(`[${timestamp}] ✅ REGISTRATION SUCCESS - New user: "${username}" (${role}/${status}) - IP: ${clientIp}`);

      if (isFirstUser && role === 'super-admin') {
        res.status(201).json({ 
          msg: 'First user created successfully as super-admin. You can now login.',
          role: 'super-admin'
        });
      } else {
        res.status(201).json({ 
          msg: 'Registration successful! Your account is pending admin approval. You will be notified when approved.',
          status: 'pending'
        });
      }
    } catch (err) {
      const timestamp = new Date().toISOString();
      const clientIp = getClientIp(req);
      console.error(`[${timestamp}] ❌ REGISTRATION ERROR - IP: ${clientIp} - Error:`, err.message);
      res.status(500).json({ msg: 'Server error during registration' });
    }
  });

  app.post('/api/login', async (req, res) => {
    try {
      const { username, password } = req.body;
      const clientIp = getClientIp(req);
      const timestamp = new Date().toISOString();

      // Validation
      if (!username || !password) {
        console.log(`[${timestamp}] ❌ LOGIN FAILED - Missing credentials - IP: ${clientIp}`);
        return res.status(400).json({ msg: 'Username and password are required' });
      }

      // Allow login by username or email (admin often types email in username field)
      const user = await User.findOne({ $or: [{ username }, { email: username }] });

      if (!user) {
        console.log(`[${timestamp}] ❌ LOGIN FAILED - User not found: "${username}" - IP: ${clientIp}`);
        return res.status(400).json({ msg: 'Invalid credentials' });
      }

      const passwordMatch = await bcrypt.compare(password, user.password);
      if (!passwordMatch) {
        console.log(`[${timestamp}] ❌ LOGIN FAILED - Invalid password for user: "${username}" - IP: ${clientIp}`);
        return res.status(400).json({ msg: 'Invalid credentials' });
      }

      // Check if user is approved
      if (user.status === 'pending') {
        console.log(`[${timestamp}] ❌ LOGIN FAILED - User pending approval: "${username}" - IP: ${clientIp}`);
        return res.status(403).json({ 
          msg: 'Your account is pending admin approval. Please wait for an administrator to approve your account.',
          status: 'pending'
        });
      }

      if (user.status === 'rejected') {
        console.log(`[${timestamp}] ❌ LOGIN FAILED - User rejected: "${username}" - IP: ${clientIp}`);
        return res.status(403).json({ 
          msg: 'Your account has been rejected. Please contact an administrator.',
          status: 'rejected'
        });
      }

      const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
      console.log(`[${timestamp}] ✅ LOGIN SUCCESS - User: "${user.username}" (${user.role}) - IP: ${clientIp}`);
      const payload = {
        token,
        user: {
          id: user._id,
          username: user.username,
          email: user.email,
          role: user.role,
          laborRate: user.laborRate || 0,
        }
      };
      if (user.role === 'customer' && user.customerId) {
        payload.user.customerId = user.customerId;
      }
      res.json(payload);
    } catch (err) {
      const timestamp = new Date().toISOString();
      const clientIp = getClientIp(req);
      console.error(`[${timestamp}] ❌ LOGIN ERROR - IP: ${clientIp} - Error:`, err.message);
      res.status(500).json({ msg: 'Server error during login' });
    }
  });

  app.get('/api/me', authMiddleware, asyncHandler(async (req, res) => {
      const user = await User.findById(req.user.id).select('username email role laborRate');
      if (!user) return res.status(404).json({ msg: 'User not found' });
      res.json({
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        laborRate: user.laborRate || 0,
      });
    }, { log: 'Error loading current user:' }));
}
