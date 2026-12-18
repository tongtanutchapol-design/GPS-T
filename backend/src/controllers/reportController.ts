import type { Request, Response } from 'express';
import * as reports from '../services/reportService.js';
import { uid } from '../middleware/auth.js';
import { exportQuery, reportQuery } from '../validators/index.js';

/** `year` is shorthand for from = Jan 1, to = Dec 31. */
function filters(req: Request) {
  const { year, ...f } = reportQuery.parse(req.query);
  return year ? { ...f, from: f.from ?? `${year}-01-01`, to: f.to ?? `${year}-12-31` } : f;
}

export async function dashboard(req: Request, res: Response) {
  res.json(await reports.dashboard(uid(req)));
}

export const period = (g: reports.Granularity) => async (req: Request, res: Response) => {
  res.json(await reports.periodReport(uid(req), g, filters(req)));
};

export async function mileage(req: Request, res: Response) {
  const f = filters(req);
  res.json({ filters: f, vehicles: await reports.vehicleSummary(uid(req), f) });
}

export async function expense(req: Request, res: Response) {
  const f = filters(req);
  res.json({ filters: f, byStatus: await reports.expenseSummary(uid(req), f) });
}

export async function exportCsv(req: Request, res: Response) {
  const { type, format: _format, year, ...f } = exportQuery.parse(req.query);
  const range = year ? { from: f.from ?? `${year}-01-01`, to: f.to ?? `${year}-12-31` } : {};
  const csv = await reports.exportCsv(uid(req), type, { ...f, ...range });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="mileage-${type}-${reports.localDate()}.csv"`);
  res.send(csv);
}
