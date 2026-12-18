import { inject } from 'vitest';
import { testEnv } from './globalSetup.js';

// Runs before each test file imports app code (config/env.ts reads process.env at import).
Object.assign(process.env, testEnv(inject('dbPort'), inject('dbUser'), inject('dbName')));
