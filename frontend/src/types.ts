// Shapes returned by the backend API (see docs/API.md). Decimals arrive as exact strings.
export type Role = 'USER' | 'ADMIN';
export interface User { id: number; name: string; email: string; role: Role; lineUserId: string | null }

export interface Paged<T> { data: T[]; pagination: { page: number; pageSize: number; total: number } }

export interface Vehicle {
  id: number;
  vehicleName: string;
  licensePlate: string;
  vehicleType: 'PERSONAL_CAR';
  isActive: boolean;
}

export type TripStatus = 'RECORDING' | 'PAUSED' | 'COMPLETED' | 'INTERRUPTED' | 'CANCELLED';
export interface Place { latitude: number; longitude: number; name: string | null }
export interface Trip {
  id: number;
  tripNumber: string;
  vehicleId: number;
  vehicleName: string | null;
  licensePlate: string | null;
  purpose: string;
  status: TripStatus;
  startTime: string;
  endTime: string | null;
  startLocation: Place | null;
  endLocation: Place | null;
  actualDistanceKm: string;
  estimatedDistanceKm: string | null;
  totalDurationSeconds: number | null;
  pausedSeconds: number;
  pausedAt: string | null;
  lastPointAt: string | null;
  expense: { id: number; status: ExpenseStatus; totalAmount: string } | null;
}

export interface TrackPoint {
  clientPointId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  recordedAt: string;
  status: 'ACCEPTED' | 'REJECTED' | 'FLAGGED';
  reason: string | null;
  segmentNo: number | null;
  distanceM: number;
}
export interface Track {
  trip: Trip;
  points: TrackPoint[];
  segments: { segmentNo: number; startAt: string; endAt: string; distanceM: number; points: number }[];
  gaps: { from: string; to: string; seconds: number }[];
  stats: { total: number; accepted: number; rejected: number; flagged: number };
  estimatedRoute: { type: 'LineString'; coordinates: [number, number][] } | null;
}

export type ExpenseStatus = 'DRAFT' | 'RECORDED' | 'CANCELLED';
export interface Expense {
  id: number;
  tripId: number;
  tripNumber: string | null;
  tripStartTime: string | null;
  tripActualDistanceKm: string | null;
  vehicleName: string | null;
  mileageRateId: number;
  actualDistanceKm: string;
  ratePerKm: string;
  totalAmount: string;
  currency: string;
  status: ExpenseStatus;
  note: string | null;
  recordedAt: string | null;
  createdAt: string;
}
export interface ExpenseDetail extends Expense {
  auditLogs: { id: number; action: string; oldValue: unknown; newValue: unknown; createdAt: string }[];
  attachments: { id: number; fileName: string; mimeType: string; fileSize: number; createdAt: string }[];
}

export interface Checkin {
  id: number;
  tripId: number | null;
  locationName: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  note: string | null;
  checkedInAt: string;
}

export interface Agg { trips: number; distanceKm: string; expenseAmount: string; recordedAmount: string }
export interface Dashboard {
  today: Agg;
  month: Agg;
  totals: Agg;
  activeTrip: Trip | null;
  dailyMileage: { date: string; distanceKm: string; trips: number }[];
  monthlyExpense: { month: string; expenseAmount: string; distanceKm: string }[];
  tripStats: { byStatus: Partial<Record<TripStatus, number>>; averageDistanceKm: string; longestDistanceKm: string };
  recentTrips: Trip[];
}
export interface PeriodReport { granularity: 'day' | 'week' | 'month' | 'year'; rows: (Agg & { period: string })[]; totals: Agg }

export interface Rate { id: number; vehicleType: string; ratePerKm: string; currency: string; effectiveFrom: string; effectiveTo: string | null; isActive: boolean }
export interface AppConfig {
  map: { tileUrl: string; attribution: string; maxZoom: number };
  routingEnabled: boolean;
  currentRate: Rate | null;
  gps: { minAccuracyM: number; maxGapSeconds: number; interruptAfterSeconds: number };
  currency: string;
}
export interface RouteEstimate {
  estimatedDistanceKm: string;
  estimatedDurationSeconds: number;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  actualDistanceKm: string;
  note: string;
}
