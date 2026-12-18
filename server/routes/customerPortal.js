/** Public bid requests and the signed-in customer profile. */
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

import { sendMetaLeadEvent } from '../lib/metaCapi.js';
import { nextCustomerRecordNumber, validateBid } from '../lib/customerWork.js';
import { customerPackageCopy } from '../../src/utils/buildBid.js';
import { collectAccountNumbers, nextAccountNumber, normalizeNumber } from '../lib/jobIdentity.js';
import { Customer, User } from '../models/index.js';
import { authMiddleware, customerMiddleware, getClientIp } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { notifyStaffOfBid } from '../lib/bidAlertDelivery.js';

export function registerCustomerPortalRoutes(app) {
  // Public Customer Bid Route (no authentication required)
  app.post('/api/customer-bid', asyncHandler(async (req, res) => {
      const { address, projectName, projectDescription } = req.body;

      // Public form input: autofill and copy-paste routinely add surrounding
      // whitespace, which the email regex below would otherwise reject.
      const name = String(req.body.name ?? '').trim();
      const email = String(req.body.email ?? '').trim();
      const phone = String(req.body.phone ?? '').trim();

      // Validation
      if (!name || !email || !phone) {
        return res.status(400).json({ msg: 'Name, email, and phone are required' });
      }

      if (!projectName || !projectDescription) {
        return res.status(400).json({ msg: 'Bid name and description are required' });
      }

      // Email validation
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        return res.status(400).json({ msg: 'Invalid email format' });
      }

      // Check if customer already exists by email
      let customer = await Customer.findOne({ email });

      const siteAddress = String(address ?? '').trim();
      async function ensureAccountNumber(record) {
        if (normalizeNumber(record.accountNumber)) return;
        const existing = await Customer.find({}).select('accountNumber').lean();
        record.accountNumber = nextAccountNumber(collectAccountNumbers(existing));
      }
      const packageCopy = customerPackageCopy(req.body?.packageOffer);
      function addBid(record) {
        const assigned = nextCustomerRecordNumber(
          record.accountNumber,
          'bid',
          (record.bids || []).map((bid) => bid.quoteNumber)
        );
        if (assigned.error) {
          const error = new Error(assigned.error);
          error.statusCode = 400;
          throw error;
        }
        const checked = validateBid({
          name: String(projectName).trim(),
          description: String(projectDescription).trim(),
          status: 'draft',
          quotedAmount: packageCopy ? packageCopy.total : undefined,
        });
        if (checked.error) {
          const error = new Error(checked.error);
          error.statusCode = 400;
          throw error;
        }
        const bid = { ...checked.value, quoteNumber: assigned.value };
        if (packageCopy) bid.packageCopy = packageCopy;
        record.bids.push(bid);
      }

      let status = 201;
      let payload;
      if (customer) {
        // A later request adds a bid and does not change how the customer was first obtained.
        customer.heroBidUnread = true;
        await ensureAccountNumber(customer);
        addBid(customer);
        await customer.save();
        status = 200;
        payload = {
          msg: 'Bid request submitted successfully! We found your existing account and added this bid to it.',
          customer: {
            name: customer.name,
            email: customer.email
          }
        };
      } else {
        const newCustomer = new Customer({
          name,
          email,
          phone,
          address: siteAddress,
          obtainedVia: 'hero-bid',
          heroBidUnread: true,
          projects: [],
        });
        await ensureAccountNumber(newCustomer);
        addBid(newCustomer);
        await newCustomer.save();
        payload = {
          msg: 'Bid request submitted successfully! We will contact you soon.',
          customer: {
            name: newCustomer.name,
            email: newCustomer.email
          }
        };
      }

      // The customer is already stored. Finish the email before responding:
      // Vercel stops the function when the response is sent.
      await notifyStaffOfBid({
        name,
        email,
        phone,
        address: String(address ?? '').trim(),
        projectName: String(projectName ?? '').trim(),
        projectDescription: String(projectDescription ?? '').trim(),
        packageOffer: req.body?.packageOffer,
      });

      res.status(status).json(payload);

      // Server-side Meta Conversions API Lead event. The browser pixel is often
      // blocked, so this is the more reliable conversion signal. Deliberately not
      // awaited: the response is already sent, and email/phone are hashed inside
      // sendMetaLeadEvent. No-ops when META_CAPI_ACCESS_TOKEN is unset. Both the
      // synchronous and asynchronous paths are guarded so a CAPI problem can
      // never turn a saved bid into a failed request.
      try {
        Promise.resolve(
          sendMetaLeadEvent({
            email,
            phone,
            eventSourceUrl: req.headers?.referer,
            clientIpAddress: getClientIp(req),
            clientUserAgent: req.headers?.['user-agent'],
          })
        ).catch((capiErr) => {
          console.error('Meta CAPI Lead event failed:', capiErr?.message || capiErr);
        });
      } catch (capiErr) {
        console.error('Meta CAPI Lead event failed:', capiErr?.message || capiErr);
      }
    }, { log: 'Error submitting customer bid:', message: 'Server error during bid submission' }));

  // Customer Register (Phase 1): same data as request a bid + password; creates Customer + User (role customer)
  app.post('/api/customer/register', asyncHandler(async (req, res) => {
      const { name, email, phone, address, projectName, projectDescription, password } = req.body;

      if (!name || !email || !phone || !password) {
        return res.status(400).json({ msg: 'Name, email, phone, and password are required' });
      }
      if (password.length < 6) {
        return res.status(400).json({ msg: 'Password must be at least 6 characters' });
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        return res.status(400).json({ msg: 'Invalid email format' });
      }

      const existingUser = await User.findOne({ $or: [{ username: email }, { email }] });
      if (existingUser) {
        return res.status(400).json({ msg: 'An account with this email already exists. Please login instead.' });
      }

      let customer = await Customer.findOne({ email });
      if (customer) {
        // Update existing customer with registration data so record stays consistent
        customer.name = name.trim();
        customer.phone = phone;
        customer.address = address !== undefined ? (address || '') : customer.address;
        if (projectName && projectDescription) {
          customer.projects.push({
            name: projectName,
            description: projectDescription,
            status: 'Pending',
            createdAt: new Date()
          });
        }
        await customer.save();
      } else {
        customer = new Customer({
          name,
          email,
          phone,
          address: address || '',
          projects: projectName && projectDescription
            ? [{ name: projectName, description: projectDescription, status: 'Pending', createdAt: new Date() }]
            : []
        });
        await customer.save();
      }

      const hashed = await bcrypt.hash(password, 10);
      const user = new User({
        username: email,
        email,
        password: hashed,
        role: 'customer',
        status: 'approved',
        customerId: customer._id
      });
      await user.save();

      const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
      res.status(201).json({
        token,
        user: {
          id: user._id,
          username: user.username,
          email: user.email,
          role: 'customer',
          customerId: customer._id
        },
        msg: 'Account created. You are now logged in.'
      });
    }, { log: 'Error in customer register:', message: 'Server error during registration' }));

  // Customer My Info (Phase 2): view/edit profile only; does not change Customer Management
  app.get('/api/customer/me', authMiddleware, customerMiddleware, asyncHandler(async (req, res) => {
      const customer = await Customer.findById(req.user.customerId);
      if (!customer) {
        return res.status(404).json({ msg: 'Customer record not found' });
      }
      const user = await User.findById(req.user.id).select('customerProfile');
      const profile = user?.customerProfile || {};
      res.json({ customer, profile: { phone: profile.phone || '', address: profile.address || '' } });
    }, { log: 'Error fetching customer me:' }));

  app.put('/api/customer/me', authMiddleware, customerMiddleware, asyncHandler(async (req, res) => {
      const { phone, address } = req.body;
      const user = await User.findById(req.user.id);
      if (!user) return res.status(401).json({ msg: 'User not found' });
      if (!user.customerProfile) user.customerProfile = {};
      if (phone !== undefined) user.customerProfile.phone = phone;
      if (address !== undefined) user.customerProfile.address = address;
      await user.save();
      const profile = user.customerProfile || {};
      res.json({ profile: { phone: profile.phone || '', address: profile.address || '' } });
    }, { log: 'Error updating customer profile:' }));

  // Request for Service / New Bid (logged-in customer; name/email from account)
  app.post('/api/customer/me/bid', authMiddleware, customerMiddleware, asyncHandler(async (req, res) => {
      const { projectName, projectDescription, phone, address } = req.body;
      if (!projectName || !projectDescription) {
        return res.status(400).json({ msg: 'Project name and description are required' });
      }
      const customer = await Customer.findById(req.user.customerId);
      if (!customer) return res.status(404).json({ msg: 'Customer record not found' });
      if (!customer.projects) customer.projects = [];
      customer.projects.push({
        name: projectName.trim(),
        description: projectDescription.trim(),
        status: 'Pending',
        createdAt: new Date()
      });
      await customer.save();
      res.status(201).json({
        msg: 'Request for service submitted. We will contact you soon.',
        customer: { name: customer.name, email: customer.email }
      });
    }, { log: 'Error submitting customer new bid:' }));
}
