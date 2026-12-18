import type { Request, Response } from 'express';
import * as vehicles from '../services/vehicleService.js';
import { uid } from '../middleware/auth.js';
import { idParam, pagination, vehicleBody } from '../validators/index.js';

export async function list(req: Request, res: Response) {
  const { page, pageSize } = pagination.parse(req.query);
  res.json(await vehicles.listVehicles(uid(req), page, pageSize));
}

export async function get(req: Request, res: Response) {
  res.json(await vehicles.getVehicle(uid(req), idParam.parse(req.params).id));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await vehicles.createVehicle(uid(req), vehicleBody.parse(req.body)));
}

export async function update(req: Request, res: Response) {
  res.json(await vehicles.updateVehicle(uid(req), idParam.parse(req.params).id, vehicleBody.parse(req.body)));
}

export async function remove(req: Request, res: Response) {
  await vehicles.deleteVehicle(uid(req), idParam.parse(req.params).id);
  res.status(204).end();
}
