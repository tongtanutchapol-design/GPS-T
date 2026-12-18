import pino from 'pino';
import { env } from '../config/env.js';

// Request bodies are never logged: they carry GPS coordinates.
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
});
