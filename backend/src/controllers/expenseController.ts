import path from 'node:path';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import * as expenses from '../services/expenseService.js';
import { localDateToUtc } from '../services/tripService.js';
import { uid } from '../middleware/auth.js';
import { AppError } from '../utils/errors.js';
import { attachmentParams, expenseListQuery, expenseUpdateBody, idParam } from '../validators/index.js';

export async function list(req: Request, res: Response) {
  const { page, pageSize, from, to, ...rest } = expenseListQuery.parse(req.query);
  const range = { from: from ? localDateToUtc(from) : undefined, to: to ? localDateToUtc(to, true) : undefined };
  res.json(await expenses.listExpenses(uid(req), { ...rest, ...range }, page, pageSize));
}

export async function get(req: Request, res: Response) {
  res.json(await expenses.getExpense(uid(req), idParam.parse(req.params).id));
}

export async function update(req: Request, res: Response) {
  res.json(await expenses.updateExpense(uid(req), idParam.parse(req.params).id, expenseUpdateBody.parse(req.body)));
}

export async function record(req: Request, res: Response) {
  res.json(await expenses.recordExpense(uid(req), idParam.parse(req.params).id));
}

export async function cancel(req: Request, res: Response) {
  res.json(await expenses.cancelExpense(uid(req), idParam.parse(req.params).id));
}

export async function addAttachment(req: Request, res: Response) {
  if (!req.file) throw new AppError(400, 'VALIDATION_ERROR', 'Send the file in the "file" field');
  res.status(201).json(await expenses.addAttachment(uid(req), idParam.parse(req.params).id, req.file));
}

export async function downloadAttachment(req: Request, res: Response) {
  const { id, attachmentId } = attachmentParams.parse(req.params);
  const file = await expenses.getAttachment(uid(req), id, attachmentId);
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.sendFile(file.storedName, { root: path.resolve(env.UPLOAD_DIR) }); // root: no path traversal
}

export async function deleteAttachment(req: Request, res: Response) {
  const { id, attachmentId } = attachmentParams.parse(req.params);
  await expenses.deleteAttachment(uid(req), id, attachmentId);
  res.status(204).end();
}
