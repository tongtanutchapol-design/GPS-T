import type { Request, Response } from 'express';
import * as trips from '../services/tripService.js';
import * as checkins from '../services/checkinService.js';
import { createExpense } from '../services/expenseService.js';
import { uid } from '../middleware/auth.js';
import { idParam, locationBatchBody, pagination, routeEstimateBody, startTripBody, tripActionBody, tripListQuery } from '../validators/index.js';
import type { TripAction } from '../services/tripStateMachine.js';

export async function start(req: Request, res: Response) {
  res.status(201).json(await trips.startTrip(uid(req), startTripBody.parse(req.body)));
}

export async function list(req: Request, res: Response) {
  const { page, pageSize, ...filters } = tripListQuery.parse(req.query);
  res.json(await trips.listTrips(uid(req), filters, page, pageSize));
}

export async function active(req: Request, res: Response) {
  res.json({ trip: await trips.getActiveTrip(uid(req)) });
}

export async function get(req: Request, res: Response) {
  res.json(await trips.getTrip(uid(req), idParam.parse(req.params).id));
}

export async function track(req: Request, res: Response) {
  res.json(await trips.getTrack(uid(req), idParam.parse(req.params).id));
}

export async function uploadLocations(req: Request, res: Response) {
  const { points, tracking } = locationBatchBody.parse(req.body);
  res.json(await trips.uploadLocations(uid(req), idParam.parse(req.params).id, points, tracking));
}

export const transition = (action: Exclude<TripAction, 'interrupt'>) => async (req: Request, res: Response) => {
  const { at } = tripActionBody.parse(req.body ?? {});
  res.json(await trips.transitionTrip(uid(req), idParam.parse(req.params).id, action, at));
};

export async function routeEstimate(req: Request, res: Response) {
  res.json(await trips.estimateRoute(uid(req), idParam.parse(req.params).id, routeEstimateBody.parse(req.body ?? {})));
}

export async function tripCheckins(req: Request, res: Response) {
  const { page, pageSize } = pagination.parse(req.query);
  res.json(await checkins.listCheckins(uid(req), page, pageSize, idParam.parse(req.params).id));
}

export async function createTripExpense(req: Request, res: Response) {
  res.status(201).json(await createExpense(uid(req), idParam.parse(req.params).id));
}
