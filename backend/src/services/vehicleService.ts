import { pool, query, queryOne, exec, type Row } from '../db/pool.js';
import { conflict, notFound } from '../utils/errors.js';

export interface VehicleInput {
  vehicleName: string;
  licensePlate: string;
  vehicleType: string;
  isActive?: boolean;
}

const toVehicle = (r: Row) => ({
  id: Number(r.id),
  vehicleName: r.vehicle_name,
  licensePlate: r.license_plate,
  vehicleType: r.vehicle_type,
  isActive: Boolean(r.is_active),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function listVehicles(userId: number, page: number, pageSize: number) {
  const where = 'WHERE user_id = ? AND deleted_at IS NULL';
  const total = await queryOne(pool, `SELECT COUNT(*) AS n FROM vehicles ${where}`, [userId]);
  const rows = await query(pool, `SELECT * FROM vehicles ${where} ORDER BY is_active DESC, vehicle_name LIMIT ? OFFSET ?`, [
    userId,
    pageSize,
    (page - 1) * pageSize,
  ]);
  return { data: rows.map(toVehicle), pagination: { page, pageSize, total: Number(total?.n) } };
}

export async function getVehicle(userId: number, id: number) {
  const row = await queryOne(pool, 'SELECT * FROM vehicles WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [id, userId]);
  if (!row) throw notFound('Vehicle');
  return toVehicle(row);
}

export async function createVehicle(userId: number, v: VehicleInput) {
  const res = await exec(pool, 'INSERT INTO vehicles (user_id, vehicle_name, license_plate, vehicle_type, is_active) VALUES (?, ?, ?, ?, ?)', [
    userId,
    v.vehicleName,
    v.licensePlate,
    v.vehicleType,
    v.isActive ?? true,
  ]);
  return getVehicle(userId, res.insertId);
}

export async function updateVehicle(userId: number, id: number, v: VehicleInput) {
  await getVehicle(userId, id);
  await exec(pool, 'UPDATE vehicles SET vehicle_name = ?, license_plate = ?, vehicle_type = ?, is_active = ? WHERE id = ? AND user_id = ?', [
    v.vehicleName,
    v.licensePlate,
    v.vehicleType,
    v.isActive ?? true,
    id,
    userId,
  ]);
  return getVehicle(userId, id);
}

/** Soft delete: trips keep referencing the vehicle. */
export async function deleteVehicle(userId: number, id: number) {
  await getVehicle(userId, id);
  const active = await queryOne(pool, 'SELECT id FROM trips WHERE vehicle_id = ? AND active_lock = 1', [id]);
  if (active) throw conflict('VEHICLE_IN_USE', 'This vehicle has an active trip');
  await exec(pool, 'UPDATE vehicles SET deleted_at = NOW(3), is_active = 0 WHERE id = ? AND user_id = ?', [id, userId]);
}
