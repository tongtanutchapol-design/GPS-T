import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, buildQuery } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView, PageHeader, Pagination, TripBadge } from '../../components/ui';
import { TRIP_STATUS, date, time, km, thb, duration } from '../../utils/format';
import type { Paged, Trip, TripStatus, Vehicle } from '../../types';

export interface TripFilter { from: string; to: string; vehicleId: string; status: string; q: string }
export const emptyFilter: TripFilter = { from: '', to: '', vehicleId: '', status: '', q: '' };

/** Shared filter row (trip history and reports). */
export function TripFilters({ value, onChange, showSearch = true, showStatus = true }: { value: TripFilter; onChange: (f: TripFilter) => void; showSearch?: boolean; showStatus?: boolean }) {
  const vehicles = useApi((signal) => api.get<Paged<Vehicle>>('/vehicles', { pageSize: 100 }, signal), []);
  const set = (k: keyof TripFilter) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="row g-2 mb-3 no-print">
      <div className="col-6 col-md"><label className="form-label small mb-0" htmlFor="f-from">ตั้งแต่</label><input id="f-from" type="date" className="form-control" value={value.from} onChange={set('from')} /></div>
      <div className="col-6 col-md"><label className="form-label small mb-0" htmlFor="f-to">ถึง</label><input id="f-to" type="date" className="form-control" value={value.to} onChange={set('to')} /></div>
      <div className="col-6 col-md">
        <label className="form-label small mb-0" htmlFor="f-veh">รถ</label>
        <select id="f-veh" className="form-select" value={value.vehicleId} onChange={set('vehicleId')}>
          <option value="">ทั้งหมด</option>
          {vehicles.data?.data.map((v) => <option key={v.id} value={v.id}>{v.vehicleName} · {v.licensePlate}</option>)}
        </select>
      </div>
      {showStatus && (
        <div className="col-6 col-md">
          <label className="form-label small mb-0" htmlFor="f-status">สถานะ</label>
          <select id="f-status" className="form-select" value={value.status} onChange={set('status')}>
            <option value="">ทั้งหมด</option>
            {(Object.keys(TRIP_STATUS) as TripStatus[]).map((s) => <option key={s} value={s}>{TRIP_STATUS[s].label}</option>)}
          </select>
        </div>
      )}
      {showSearch && <div className="col-12 col-md"><label className="form-label small mb-0" htmlFor="f-q">เลขที่ทริป</label><input id="f-q" className="form-control" placeholder="TRP-…" value={value.q} onChange={set('q')} /></div>}
    </div>
  );
}

export default function TripHistoryPage() {
  const [filter, setFilter] = useState<TripFilter>(emptyFilter);
  const [page, setPage] = useState(1);
  const state = useApi((signal) => api.get<Paged<Trip>>('/trips', { ...filter, page, pageSize: 20 }, signal), [filter, page]);

  return (
    <>
      <PageHeader title="Trip History">
        <a className="btn btn-outline-secondary" href={`/api/reports/export${buildQuery({ type: 'trips', ...filter })}`}><i className="bi bi-download me-1" />CSV</a>
      </PageHeader>
      <TripFilters value={filter} onChange={(f) => { setFilter(f); setPage(1); }} />
      <AsyncView state={state} isEmpty={(d) => d.data.length === 0} empty="ไม่พบทริปตามเงื่อนไข">
        {(d) => (
          <>
            <div className="card">
              <div className="table-responsive">
                <table className="table table-hover align-middle mb-0">
                  <thead>
                    <tr><th>เลขที่ทริป</th><th>วันที่ / เวลา</th><th className="d-none d-md-table-cell">รถ</th><th className="d-none d-lg-table-cell">ระยะเวลา</th>
                      <th className="text-end">Actual KM</th><th className="text-end d-none d-md-table-cell">Estimated KM</th><th className="text-end">ค่าเบิก</th><th>สถานะ</th></tr>
                  </thead>
                  <tbody>
                    {d.data.map((t) => (
                      <tr key={t.id}>
                        <td><Link to={`/trips/${t.id}`}>{t.tripNumber}</Link><div className="small text-secondary text-truncate" style={{ maxWidth: 200 }}>{t.purpose}</div></td>
                        <td className="num">{date(t.startTime)}<div className="small text-secondary">{time(t.startTime)}–{time(t.endTime)}</div></td>
                        <td className="d-none d-md-table-cell">{t.vehicleName}<div className="small text-secondary">{t.licensePlate}</div></td>
                        <td className="d-none d-lg-table-cell">{duration(t.totalDurationSeconds)}</td>
                        <td className="text-end num fw-semibold">{km(t.actualDistanceKm)}</td>
                        <td className="text-end num text-secondary d-none d-md-table-cell">{km(t.estimatedDistanceKm)}</td>
                        <td className="text-end num">{t.expense && t.expense.status !== 'CANCELLED' ? thb(t.expense.totalAmount) : '–'}</td>
                        <td><TripBadge status={t.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <Pagination {...d.pagination} onPage={setPage} />
          </>
        )}
      </AsyncView>
    </>
  );
}
