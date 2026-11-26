const base = require('./jest.config.cjs');

module.exports = {
  ...base,
  maxWorkers: 1,
  collectCoverage: false,
  coverageThreshold: undefined,
  testMatch: ['<rootDir>/workflow/**/*.workflow.test.js'],
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/coverage/'],
};
