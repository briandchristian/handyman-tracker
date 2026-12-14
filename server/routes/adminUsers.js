/** Approve, reject, and pay-rate changes for staff accounts. */
import bcrypt from 'bcryptjs';

import { User } from '../models/index.js';
import { adminMiddleware, authMiddleware, superAdminMiddleware } from '../middleware/auth.js';
import { recordActivity } from '../middleware/activity.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export function registerAdminUserRoutes(app) {
  // Admin User Management Routes
  // Get all users (admin only)
  app.get('/api/admin/users', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const users = await User.find()
        .select('-password')
        .populate('approvedBy', 'username')
        .sort({ createdAt: -1 });
      res.json(users);
    }, { log: 'Error fetching users:' }));

  // Get pending users (admin only)
  app.get('/api/admin/users/pending', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const pendingUsers = await User.find({ status: 'pending' })
        .select('-password')
        .sort({ createdAt: -1 });
      res.json(pendingUsers);
    }, { log: 'Error fetching pending users:' }));

  // Approve user (admin only)
  app.put('/api/admin/users/:id/approve', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const { role } = req.body;
      const userId = req.params.id;

      // Omitted role stays admin so existing approvals do not change. Staff is the limited role.
      if (role && role !== 'admin' && role !== 'staff') {
        return res.status(400).json({ msg: 'Invalid role. Must be "admin" or "staff".' });
      }

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ msg: 'User not found' });
      }

      if (user.status === 'approved') {
        return res.status(400).json({ msg: 'User is already approved' });
      }

      user.status = 'approved';
      user.role = role === 'staff' ? 'staff' : 'admin';
      user.approvedBy = req.user.id;
      user.approvedAt = new Date();
      await user.save();

      console.log(`✅ User approved: ${user.username} by ${req.user.username}`);
      res.json({ 
        msg: `User ${user.username} has been approved as ${user.role}`,
        user: {
          id: user._id,
          username: user.username,
          email: user.email,
          role: user.role,
          status: user.status
        }
      });
    }, { log: 'Error approving user:' }));

  // Reject user (admin only)
  app.put('/api/admin/users/:id/reject', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const userId = req.params.id;

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ msg: 'User not found' });
      }

      user.status = 'rejected';
      await user.save();

      console.log(`❌ User rejected: ${user.username} by ${req.user.username}`);
      res.json({ 
        msg: `User ${user.username} has been rejected`,
        user: {
          id: user._id,
          username: user.username,
          email: user.email,
          status: user.status
        }
      });
    }, { log: 'Error rejecting user:' }));

  // Delete user (super-admin only)
  app.delete('/api/admin/users/:id', authMiddleware, superAdminMiddleware, asyncHandler(async (req, res) => {
      const userId = req.params.id;

      // Prevent deleting yourself
      if (userId === req.user.id) {
        return res.status(400).json({ msg: 'Cannot delete your own account' });
      }

      const user = await User.findByIdAndDelete(userId);
      if (!user) {
        return res.status(404).json({ msg: 'User not found' });
      }

      console.log(`🗑️ User deleted: ${user.username} by ${req.user.username}`);
      res.json({ msg: `User ${user.username} has been deleted` });
    }, { log: 'Error deleting user:' }));

  // Promote user to super-admin (super-admin only)
  app.put('/api/admin/users/:id/promote', authMiddleware, superAdminMiddleware, asyncHandler(async (req, res) => {
      const userId = req.params.id;

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ msg: 'User not found' });
      }

      if (user.role === 'super-admin') {
        return res.status(400).json({ msg: 'User is already a super-admin' });
      }
      if (user.role === 'customer') {
        return res.status(400).json({ msg: 'Customers cannot be promoted.' });
      }

      user.role = 'super-admin';
      user.status = 'approved';
      await user.save();

      console.log(`⬆️ User promoted to super-admin: ${user.username} by ${req.user.username}`);
      res.json({ 
        msg: `User ${user.username} has been promoted to super-admin`,
        user: {
          id: user._id,
          username: user.username,
          email: user.email,
          role: user.role
        }
      });
    }, { log: 'Error promoting user:' }));

  // Pay rate is what the company owes this person. Admins set it. Old time entries keep their own copy.
  app.put('/api/admin/users/:id/labor-rate', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const rate = Number(req.body?.laborRate);
      if (!Number.isFinite(rate) || rate < 0) {
        return res.status(400).json({ msg: 'laborRate must be a non-negative number' });
      }
      const user = await User.findById(req.params.id);
      if (!user) return res.status(404).json({ msg: 'User not found' });
      if (user.role === 'customer') {
        return res.status(400).json({ msg: 'Customers do not have a pay rate.' });
      }
      user.laborRate = rate;
      await user.save();
      await recordActivity(req, {
        action: 'set the pay rate for',
        entityType: 'user',
        entityId: user._id,
        detail: user.username,
      });
      res.json({
        id: user._id,
        username: user.username,
        laborRate: user.laborRate,
      });
    }, { log: 'Error updating pay rate:' }));

  // Reset user password (admin only)
  app.put('/api/admin/users/:id/password', authMiddleware, adminMiddleware, asyncHandler(async (req, res) => {
      const { newPassword } = req.body;
      const userId = req.params.id;

      if (!newPassword) {
        return res.status(400).json({ msg: 'New password is required' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ msg: 'Password must be at least 6 characters' });
      }

      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ msg: 'User not found' });
      }

      user.password = await bcrypt.hash(newPassword, 10);
      await user.save();

      console.log(`🔑 Password reset for user: ${user.username} by ${req.user.username}`);
      res.json({ msg: `Password updated for ${user.username}` });
    }, { log: 'Error resetting user password:' }));
}
