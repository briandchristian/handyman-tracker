/**
 * Integration Tests for Authentication Routes
 * Testing: POST /api/register, POST /api/login, POST /api/customer-bid
 */

import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

// Set environment variables before importing app
process.env.JWT_SECRET = 'test-secret-key-for-auth';
process.env.VERCEL = '1'; // Prevent server from starting

// SAFETY CHECK: Store original MONGO_URI to detect if we accidentally use production
const originalMongoUri = process.env.MONGO_URI;

let mongoServer;
let app;

beforeAll(async () => {
  // SAFETY CHECK: Warn if we detect a production database URI before tests
  if (originalMongoUri && (
    originalMongoUri.includes('mongodb.net') || // MongoDB Atlas
    originalMongoUri.includes('mongodb+srv://') || // MongoDB Atlas connection string
    originalMongoUri.includes('production') || // Contains "production"
    (!originalMongoUri.includes('localhost') && !originalMongoUri.includes('127.0.0.1'))
  )) {
    console.warn('⚠️  WARNING: Original MONGO_URI detected (may be production):', 
      originalMongoUri.replace(/\/\/[^:]+:[^@]+@/, '//***:***@')); // Hide credentials
  }
  
  // Create in-memory MongoDB instance
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  
  // CRITICAL: Set MONGO_URI environment variable BEFORE importing app
  // This ensures the app uses the in-memory database instead of production
  process.env.MONGO_URI = mongoUri;
  
  // Disconnect any existing connections (should be safe now that MONGO_URI is set)
  await mongoose.disconnect();
  
  // Connect to in-memory database
  await mongoose.connect(mongoUri);
  
  // Verify we're connected to the in-memory database
  const connectedUri = mongoose.connection.client?.s?.url || '';
  if (!connectedUri.includes('127.0.0.1') && !connectedUri.includes('localhost')) {
    throw new Error(`CRITICAL: Connected to unexpected database: ${connectedUri}. Tests aborted to protect production data!`);
  }
  
  // Import app after database is connected and MONGO_URI is set
  // Use index.js which has the full admin approval system
  const appModule = await import('../../server/app.js');
  app = appModule.default;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
  // Restore original MONGO_URI if it existed
  if (originalMongoUri) {
    process.env.MONGO_URI = originalMongoUri;
  } else {
    delete process.env.MONGO_URI;
  }
});

afterEach(async () => {
  // SAFETY CHECK: Only clear collections if connected to in-memory database
  // Verify we're connected to the in-memory test database, not production
  const inMemoryUri = mongoServer?.getUri() || '';
  const currentUri = mongoose.connection.client?.s?.url || mongoose.connection.host || '';
  
  // Check if current connection matches the in-memory server URI
  // or contains localhost/127.0.0.1 (typical for in-memory servers)
  const isInMemoryDB = inMemoryUri && (
    currentUri.includes('127.0.0.1') || 
    currentUri.includes('localhost') ||
    inMemoryUri === currentUri ||
    currentUri.startsWith('mongodb://127.0.0.1') ||
    currentUri.startsWith('mongodb://localhost')
  );
  
  // Double-check: Only proceed if we're definitely using in-memory database
  if (isInMemoryDB && mongoose.connection.readyState === 1 && mongoServer) {
    // Clear all collections after each test
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }
  } else {
    // Log warning if we detect we might be connected to production
    console.error('❌ CRITICAL: Skipping collection cleanup - may be connected to production database!');
    console.error(`   Expected in-memory URI: ${inMemoryUri}`);
    console.error(`   Current connection URI: ${currentUri}`);
    console.error(`   Connection state: ${mongoose.connection.readyState}`);
    throw new Error('Test safety check failed: Possible production database connection detected!');
  }
});

describe('POST /api/register', () => {
  describe('Successful Registration', () => {
    test('should register a new user with valid credentials', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'newuser',
          password: 'password123',
          email: 'newuser@example.com'
        });
      
      expect(response.status).toBe(201);
      // First user gets different message, subsequent users get pending approval message
      expect(response.body).toHaveProperty('msg');
      expect(['First user created successfully as super-admin. You can now login.', 
              'Registration successful! Your account is pending admin approval. You will be notified when approved.']).toContain(response.body.msg);
      
      // Verify user was actually created in database
      const User = mongoose.model('User');
      const user = await User.findOne({ username: 'newuser' });
      expect(user).toBeTruthy();
      expect(user.username).toBe('newuser');
      expect(user.email).toBe('newuser@example.com');
      
      // Verify password was hashed
      expect(user.password).not.toBe('password123');
      const isValidPassword = await bcrypt.compare('password123', user.password);
      expect(isValidPassword).toBe(true);
    });

    test('should hash password with bcrypt before storing', async () => {
      const plainPassword = 'mySecurePass123';
      
      await request(app)
        .post('/api/register')
        .send({
          username: 'secureuser',
          password: plainPassword,
          email: 'secureuser@example.com'
        });
      
      const User = mongoose.model('User');
      const user = await User.findOne({ username: 'secureuser' });
      
      // Password should be hashed
      expect(user.password).not.toBe(plainPassword);
      expect(user.password).toMatch(/^\$2[aby]\$.{56}$/); // Bcrypt hash format
    });

    test('should accept minimum valid username length (3 chars)', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'abc',
          password: 'password123',
          email: 'abc@example.com'
        });
      
      expect(response.status).toBe(201);
    });

    test('should accept minimum valid password length (6 chars)', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: `testuser${Date.now()}`,
          password: '123456',
          email: `testuser${Date.now()}@example.com`
        });
      
      expect(response.status).toBe(201);
    });

    test('should accept long usernames', async () => {
      const longUsername = 'a'.repeat(50);
      const response = await request(app)
        .post('/api/register')
        .send({
          username: longUsername,
          password: 'password123',
          email: 'longuser@example.com'
        });
      
      expect(response.status).toBe(201);
    });
  });

  describe('Validation Errors', () => {
    test('should reject registration without username', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          password: 'password123',
          email: 'test@example.com'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username, password, and email are required');
    });

    test('should reject registration without password', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'testuser',
          email: 'test@example.com'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username, password, and email are required');
    });

    test('should reject registration without email', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'testuser',
          password: 'password123'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username, password, and email are required');
    });

    test('should reject registration without all required fields', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({});
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username, password, and email are required');
    });

    test('should reject username shorter than 3 characters', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'ab',
          password: 'password123',
          email: 'test@example.com'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username must be at least 3 characters');
    });

    test('should reject password shorter than 6 characters', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'testuser',
          password: '12345',
          email: 'test@example.com'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Password must be at least 6 characters');
    });

    test('should reject empty string username', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: '',
          password: 'password123',
          email: 'test@example.com'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username, password, and email are required');
    });

    test('should reject empty string password', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'testuser',
          password: '',
          email: 'test@example.com'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username, password, and email are required');
    });

    test('should reject invalid email format', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'testuser',
          password: 'password123',
          email: 'invalid-email'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Invalid email format');
    });
  });

  describe('Duplicate User Handling', () => {
    beforeEach(async () => {
      // Create a user before each test
      await request(app)
        .post('/api/register')
        .send({
          username: 'existinguser',
          password: 'password123',
          email: 'existing@example.com'
        });
    });

    test('should reject registration with duplicate username', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'existinguser',
          password: 'differentpass',
          email: 'different@example.com'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username or email already exists');
    });

    test('should reject registration with duplicate email', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'differentuser',
          password: 'password123',
          email: 'existing@example.com'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username or email already exists');
    });

    test('should handle case-sensitive usernames correctly', async () => {
      // MongoDB by default is case-sensitive
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'ExistingUser', // Different case
          password: 'password123',
          email: 'existinguser2@example.com'
        });
      
      // Should succeed since case is different
      expect(response.status).toBe(201);
    });
  });

  describe('Edge Cases', () => {
    test('should handle special characters in username', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'user@123',
          password: 'password123',
          email: 'user123@example.com'
        });
      
      expect(response.status).toBe(201);
    });

    test('should handle special characters in password', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: `testuser${Date.now()}`,
          password: 'P@ssw0rd!#$%',
          email: `testuser${Date.now()}@example.com`
        });
      
      expect(response.status).toBe(201);
    });

    test('should handle unicode characters in username', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'user本',
          password: 'password123',
          email: 'user@example.com'
        });
      
      expect(response.status).toBe(201);
    });

    test('should trim or handle whitespace in credentials', async () => {
      const response = await request(app)
        .post('/api/register')
        .send({
          username: 'testuser ',
          password: 'password123',
          email: 'testuser@example.com'
        });
      
      // Should either succeed or fail consistently
      expect([201, 400]).toContain(response.status);
    });
  });
});

describe('POST /api/login', () => {
  const testUser = {
    username: 'testuser',
    password: 'password123'
  };

  beforeEach(async () => {
    // Clear any existing testuser first
    const User = mongoose.model('User');
    await User.deleteMany({ username: testUser.username });
    
    // Register a user before each login test
    // First user becomes super-admin automatically, so they can login
    const registerResponse = await request(app)
      .post('/api/register')
      .send({
        ...testUser,
        email: 'testuser@example.com'
      });
    
    // If registration failed, try to find existing user
    if (registerResponse.status !== 201) {
      const existingUser = await User.findOne({ username: testUser.username });
      if (existingUser && existingUser.status === 'pending') {
        existingUser.status = 'approved';
        existingUser.role = 'admin';
        await existingUser.save();
      }
    } else {
      // If not first user, need to approve them for login to work
      const user = await User.findOne({ username: testUser.username });
      if (user && user.status === 'pending') {
        user.status = 'approved';
        user.role = 'admin';
        await user.save();
      }
    }
  });

  describe('Successful Login', () => {
    test('should login with valid credentials', async () => {
      // Ensure user exists and is approved with correct password
      const User = mongoose.model('User');
      let user = await User.findOne({ username: testUser.username });
      
      if (!user) {
        // Create user directly with hashed password
        const bcrypt = await import('bcryptjs');
        const hashedPassword = await bcrypt.hash(testUser.password, 10);
        user = new User({
          username: testUser.username,
          email: 'testuser@example.com',
          password: hashedPassword,
          role: 'admin',
          status: 'approved'
        });
        await user.save();
      } else {
        // Update existing user to ensure correct password and status
        const bcrypt = await import('bcryptjs');
        const hashedPassword = await bcrypt.hash(testUser.password, 10);
        user.password = hashedPassword;
        user.status = 'approved';
        user.role = 'admin';
        await user.save();
      }
      
      const response = await request(app)
        .post('/api/login')
        .send(testUser);
      
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('token');
      expect(typeof response.body.token).toBe('string');
      expect(response.body.token.length).toBeGreaterThan(0);
    });

    test('should return valid JWT token', async () => {
      // Ensure user exists with correct password
      const User = mongoose.model('User');
      let user = await User.findOne({ username: testUser.username });
      if (!user || user.status !== 'approved') {
        const bcrypt = await import('bcryptjs');
        const hashedPassword = await bcrypt.hash(testUser.password, 10);
        if (!user) {
          user = new User({
            username: testUser.username,
            email: 'testuser@example.com',
            password: hashedPassword,
            role: 'admin',
            status: 'approved'
          });
          await user.save();
        } else {
          user.password = hashedPassword;
          user.status = 'approved';
          user.role = 'admin';
          await user.save();
        }
      }
      
      const response = await request(app)
        .post('/api/login')
        .send(testUser);
      
      expect(response.status).toBe(200);
      const token = response.body.token;
      
      // Verify JWT structure (3 parts separated by dots)
      expect(token.split('.')).toHaveLength(3);
      
      // Verify token can be decoded
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      expect(decoded).toHaveProperty('id');
      expect(decoded).toHaveProperty('exp');
      expect(decoded).toHaveProperty('iat');
    });

    test('should include user ID in JWT payload', async () => {
      // Ensure user exists with correct password
      const User = mongoose.model('User');
      let user = await User.findOne({ username: testUser.username });
      if (!user || user.status !== 'approved') {
        const bcrypt = await import('bcryptjs');
        const hashedPassword = await bcrypt.hash(testUser.password, 10);
        if (!user) {
          user = new User({
            username: testUser.username,
            email: 'testuser@example.com',
            password: hashedPassword,
            role: 'admin',
            status: 'approved'
          });
          await user.save();
        } else {
          user.password = hashedPassword;
          user.status = 'approved';
          user.role = 'admin';
          await user.save();
        }
      }
      
      const response = await request(app)
        .post('/api/login')
        .send(testUser);
      
      expect(response.status).toBe(200);
      const decoded = jwt.verify(response.body.token, process.env.JWT_SECRET);
      
      // Get user from database
      const dbUser = await User.findOne({ username: testUser.username });
      
      expect(decoded.id).toBe(dbUser._id.toString());
    });

    test('should set token expiration to 1 hour', async () => {
      // Ensure user exists with correct password
      const User = mongoose.model('User');
      let user = await User.findOne({ username: testUser.username });
      if (!user || user.status !== 'approved') {
        const bcrypt = await import('bcryptjs');
        const hashedPassword = await bcrypt.hash(testUser.password, 10);
        if (!user) {
          user = new User({
            username: testUser.username,
            email: 'testuser@example.com',
            password: hashedPassword,
            role: 'admin',
            status: 'approved'
          });
          await user.save();
        } else {
          user.password = hashedPassword;
          user.status = 'approved';
          user.role = 'admin';
          await user.save();
        }
      }
      
      const response = await request(app)
        .post('/api/login')
        .send(testUser);
      
      expect(response.status).toBe(200);
      const decoded = jwt.verify(response.body.token, process.env.JWT_SECRET);
      
      const issuedAt = decoded.iat;
      const expiresAt = decoded.exp;
      const diff = expiresAt - issuedAt;
      
      // Should be 1 hour (3600 seconds)
      expect(diff).toBe(3600);
    });
  });

  describe('Authentication Failures', () => {
    test('should reject login without username', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({
          password: 'password123'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username and password are required');
    });

    test('should reject login without password', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({
          username: 'testuser'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username and password are required');
    });

    test('should reject login with non-existent user', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({
          username: 'nonexistentuser',
          password: 'password123'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Invalid credentials');
    });

    test('should reject login with incorrect password', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({
          username: testUser.username,
          password: 'wrongpassword'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Invalid credentials');
    });

    test('should not reveal whether username or password is wrong', async () => {
      // Test with wrong username
      const response1 = await request(app)
        .post('/api/login')
        .send({
          username: 'wronguser',
          password: 'password123'
        });
      
      // Test with wrong password
      const response2 = await request(app)
        .post('/api/login')
        .send({
          username: testUser.username,
          password: 'wrongpassword'
        });
      
      // Both should return same error message (security best practice)
      expect(response1.body.msg).toBe(response2.body.msg);
      expect(response1.body.msg).toBe('Invalid credentials');
    });

    test('should reject empty credentials', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({
          username: '',
          password: ''
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Username and password are required');
    });
  });

  describe('Password Verification', () => {
    test('should correctly verify hashed passwords', async () => {
      const response = await request(app)
        .post('/api/login')
        .send(testUser);
      
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('token');
    });

    test('should reject password with slight variations', async () => {
      const wrongPasswords = [
        'password124', // One digit off
        'Password123', // Wrong case
        'password12',  // Too short
        ' password123', // Extra space
        'password123 ', // Trailing space
      ];

      for (const wrongPassword of wrongPasswords) {
        const response = await request(app)
          .post('/api/login')
          .send({
            username: testUser.username,
            password: wrongPassword
          });
        
        expect(response.status).toBe(400);
        expect(response.body.msg).toBe('Invalid credentials');
      }
    });
  });

  describe('Case Sensitivity', () => {
    test('should treat username as case-sensitive', async () => {
      const response = await request(app)
        .post('/api/login')
        .send({
          username: 'TestUser', // Different case
          password: testUser.password
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Invalid credentials');
    });
  });
});

describe('POST /api/customer-bid (Public Route)', () => {
  describe('Successful Bid Submission', () => {
    test('should create new customer with bid request', async () => {
      const bidData = {
        name: 'John Doe',
        email: 'john@example.com',
        phone: '555-1234',
        address: '123 Main St',
        projectName: 'Kitchen Remodel',
        projectDescription: 'Need to remodel kitchen with new cabinets'
      };

      const response = await request(app)
        .post('/api/customer-bid')
        .send(bidData);
      
      expect(response.status).toBe(201);
      expect(response.body.msg).toContain('Bid request submitted successfully');
      expect(response.body.customer).toHaveProperty('name', 'John Doe');
      expect(response.body.customer).toHaveProperty('email', 'john@example.com');
      
      // Verify customer was created in database
      const Customer = mongoose.model('Customer');
      const customer = await Customer.findOne({ email: 'john@example.com' });
      expect(customer).toBeTruthy();
      expect(customer.projects).toHaveLength(0);
      expect(customer.serviceJobs).toHaveLength(0);
      expect(customer.bids).toHaveLength(1);
      expect(customer.bids[0].name).toBe('Kitchen Remodel');
      expect(customer.bids[0].description).toBe('Need to remodel kitchen with new cabinets');
      expect(customer.bids[0].status).toBe('draft');
      expect(customer.bids[0].quoteNumber).toMatch(/^A-\d+-B0001$/);
    });

    test('should add project to existing customer', async () => {
      const firstBid = {
        name: 'Jane Smith',
        email: 'jane@example.com',
        phone: '555-5678',
        address: '456 Oak Ave',
        projectName: 'Bathroom Remodel',
        projectDescription: 'Upgrade bathroom fixtures'
      };

      // Submit first bid
      await request(app)
        .post('/api/customer-bid')
        .send(firstBid);
      
      // Submit second bid with same email
      const secondBid = {
        name: 'Jane Smith',
        email: 'jane@example.com',
        phone: '555-5678',
        address: '456 Oak Ave',
        projectName: 'Deck Construction',
        projectDescription: 'Build new deck in backyard'
      };

      const response = await request(app)
        .post('/api/customer-bid')
        .send(secondBid);
      
      expect(response.status).toBe(200);
      expect(response.body.msg).toContain('added this bid');
      
      // Verify customer has 2 bids, and no job or project
      const Customer = mongoose.model('Customer');
      const customer = await Customer.findOne({ email: 'jane@example.com' });
      expect(customer.projects).toHaveLength(0);
      expect(customer.serviceJobs).toHaveLength(0);
      expect(customer.bids).toHaveLength(2);
      expect(customer.bids[1].name).toBe('Deck Construction');
      expect(customer.bids[1].quoteNumber).toMatch(/-B0002$/);
    });

    test('should work without address (optional field)', async () => {
      const bidData = {
        name: 'Bob Johnson',
        email: 'bob@example.com',
        phone: '555-9999',
        projectName: 'Fence Repair',
        projectDescription: 'Fix broken fence sections'
      };

      const response = await request(app)
        .post('/api/customer-bid')
        .send(bidData);
      
      expect(response.status).toBe(201);
      
      const Customer = mongoose.model('Customer');
      const customer = await Customer.findOne({ email: 'bob@example.com' });
      expect(customer.address).toBe('');
    });
  });

  describe('Validation Errors', () => {
    test('should reject bid without name', async () => {
      const response = await request(app)
        .post('/api/customer-bid')
        .send({
          email: 'test@example.com',
          phone: '555-1234',
          projectName: 'Test Project',
          projectDescription: 'Test description'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Name, email, and phone are required');
    });

    test('should reject bid without email', async () => {
      const response = await request(app)
        .post('/api/customer-bid')
        .send({
          name: 'John Doe',
          phone: '555-1234',
          projectName: 'Test Project',
          projectDescription: 'Test description'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Name, email, and phone are required');
    });

    test('should reject bid without phone', async () => {
      const response = await request(app)
        .post('/api/customer-bid')
        .send({
          name: 'John Doe',
          email: 'test@example.com',
          projectName: 'Test Project',
          projectDescription: 'Test description'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Name, email, and phone are required');
    });

    test('should reject bid without project name', async () => {
      const response = await request(app)
        .post('/api/customer-bid')
        .send({
          name: 'John Doe',
          email: 'test@example.com',
          phone: '555-1234',
          projectDescription: 'Test description'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Bid name and description are required');
    });

    test('should reject bid without project description', async () => {
      const response = await request(app)
        .post('/api/customer-bid')
        .send({
          name: 'John Doe',
          email: 'test@example.com',
          phone: '555-1234',
          projectName: 'Test Project'
        });
      
      expect(response.status).toBe(400);
      expect(response.body.msg).toBe('Bid name and description are required');
    });

    test('should reject invalid email format', async () => {
      const invalidEmails = [
        'notanemail',
        'missing@domain',
        '@nodomain.com',
        'spaces in@email.com',
        'double@@email.com'
      ];

      for (const email of invalidEmails) {
        const response = await request(app)
          .post('/api/customer-bid')
          .send({
            name: 'Test User',
            email,
            phone: '555-1234',
            projectName: 'Test',
            projectDescription: 'Test'
          });
        
        expect(response.status).toBe(400);
        expect(response.body.msg).toBe('Invalid email format');
      }
    });

    test('should accept valid email formats', async () => {
      const validEmails = [
        'simple@example.com',
        'name.surname@example.com',
        'user+tag@example.co.uk',
        'user123@test-domain.com'
      ];

      for (const email of validEmails) {
        const response = await request(app)
          .post('/api/customer-bid')
          .send({
            name: 'Test User',
            email,
            phone: '555-1234',
            projectName: 'Test Project',
            projectDescription: 'Test description'
          });
        
        expect([200, 201]).toContain(response.status);
      }
    });
  });

  describe('Bid status', () => {
    test('should set the new bid status to draft', async () => {
      await request(app)
        .post('/api/customer-bid')
        .send({
          name: 'Test User',
          email: 'pending@example.com',
          phone: '555-0000',
          projectName: 'Test Project',
          projectDescription: 'Test'
        });
      
      const Customer = mongoose.model('Customer');
      const customer = await Customer.findOne({ email: 'pending@example.com' });
      expect(customer.projects).toHaveLength(0);
      expect(customer.serviceJobs).toHaveLength(0);
      expect(customer.bids[0].status).toBe('draft');
    });

    test('should set createdAt timestamp', async () => {
      const beforeTime = new Date();
      
      await request(app)
        .post('/api/customer-bid')
        .send({
          name: 'Test User',
          email: 'timestamp@example.com',
          phone: '555-0000',
          projectName: 'Test Project',
          projectDescription: 'Test'
        });
      
      const afterTime = new Date();
      
      const Customer = mongoose.model('Customer');
      const customer = await Customer.findOne({ email: 'timestamp@example.com' });
      const createdAt = new Date(customer.bids[0].createdAt);
      
      expect(createdAt.getTime()).toBeGreaterThanOrEqual(beforeTime.getTime());
      expect(createdAt.getTime()).toBeLessThanOrEqual(afterTime.getTime());
    });
  });
});

