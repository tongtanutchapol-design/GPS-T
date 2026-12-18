import { Router } from 'express';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import * as auth from '../controllers/authController.js';
import * as vehicles from '../controllers/vehicleController.js';
import * as trips from '../controllers/tripController.js';
import * as expenses from '../controllers/expenseController.js';
import * as reports from '../controllers/reportController.js';
import * as misc from '../controllers/miscController.js';

const limiter = (limit: number) =>
  rateLimit({ windowMs: 15 * 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => env.NODE_ENV === 'test',
    message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, try again later' } } });

// defParamCharset: browsers send UTF-8 file names (Thai receipts); multer's default is latin1.
const upload = multer({ storage: multer.memoryStorage(), defParamCharset: 'utf8', limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 } });

export const api = Router();

api.use(limiter(1500));
api.get('/health', misc.health);

// Auth (public endpoints get a much tighter limit against password guessing)
api.post('/auth/register', limiter(20), auth.register);
api.post('/auth/login', limiter(20), auth.login);
api.get('/auth/registration', misc.registrationStatus);
api.post('/auth/logout', auth.logout);

api.use(requireAuth);

api.get('/auth/me', auth.me);
api.put('/auth/me', auth.updateMe);
api.post('/auth/change-password', limiter(20), auth.changePassword);
api.get('/config', misc.config);

api.get('/vehicles', vehicles.list);
api.post('/vehicles', vehicles.create);
api.get('/vehicles/:id', vehicles.get);
api.put('/vehicles/:id', vehicles.update);
api.delete('/vehicles/:id', vehicles.remove);

api.post('/trips/start', trips.start);
api.get('/trips', trips.list);
api.get('/trips/active', trips.active);
api.get('/trips/:id', trips.get);
api.get('/trips/:id/track', trips.track);
api.post('/trips/:id/locations/batch', trips.uploadLocations);
api.post('/trips/:id/pause', trips.transition('pause'));
api.post('/trips/:id/resume', trips.transition('resume'));
api.post('/trips/:id/stop', trips.transition('stop'));
api.post('/trips/:id/cancel', trips.transition('cancel'));
api.post('/trips/:id/route-estimate', trips.routeEstimate);
api.get('/trips/:id/checkins', trips.tripCheckins);
api.post('/trips/:id/expense', trips.createTripExpense);

api.post('/checkins', misc.createCheckin);
api.get('/checkins', misc.listCheckins);

api.get('/expenses', expenses.list);
api.get('/expenses/:id', expenses.get);
api.put('/expenses/:id', expenses.update);
api.post('/expenses/:id/record', expenses.record);
api.post('/expenses/:id/cancel', expenses.cancel);
api.post('/expenses/:id/attachments', upload.single('file'), expenses.addAttachment);
api.get('/expenses/:id/attachments/:attachmentId', expenses.downloadAttachment);
api.delete('/expenses/:id/attachments/:attachmentId', expenses.deleteAttachment);

api.get('/reports/dashboard', reports.dashboard);
api.get('/reports/daily', reports.period('day'));
api.get('/reports/weekly', reports.period('week'));
api.get('/reports/monthly', reports.period('month'));
api.get('/reports/yearly', reports.period('year'));
api.get('/reports/mileage', reports.mileage);
api.get('/reports/expense', reports.expense);
api.get('/reports/export', reports.exportCsv);

api.get('/admin/settings', requireAdmin, misc.getSettings);
api.put('/admin/settings', requireAdmin, misc.updateSettings);
api.post('/admin/mileage-rates', requireAdmin, misc.createRate);
