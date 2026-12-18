import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView, Empty, PageHeader, StatCard, TripBadge } from '../../components/ui';
import { BarChart } from '../../components/BarChart';
import { useTracker } from '../gps/useTracker';
import { TRIP_STATUS, km, place, thb, date, time, localToday } from '../../utils/format';
import type { Dashboard, TripStatus } from '../../types';

/** Fills days with no trips so the chart shows a continuous 30-day axis. */
function last30(rows: Dashboard['dailyMileage']) {
  const byDate = new Map(rows.map((r) => [r.date, Number(r.distanceKm)]));
  return Array.from({ length: 30 }, (_, i) => {
    const d = localToday(29 - i);
    const v = byDate.get(d) ?? 0;
    return { key: d, label: d.slice(8), value: v, display: km(v) };
  });
}

function last12(rows: Dashboard['monthlyExpense']) {
  const byMonth = new Map(rows.map((r) => [r.month, Number(r.expenseAmount)]));
  const [y, m] = localToday().split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const dt = new Date(Date.UTC(y, m - 1 - (11 - i), 1));
    const key = dt.toISOString().slice(0, 7);
    const v = byMonth.get(key) ?? 0;
    return { key, label: dt.toLocaleDateString('th-TH', { month: 'short', timeZone: 'UTC' }), value: v, display: thb(v) };
  });
}

export default function DashboardPage() {
  const state = useApi((signal) => api.get<Dashboard>('/reports/dashboard', undefined, signal), []);
  const t = useTracker();

  return (
    <>
      <PageHeader title="Dashboard">
        <button className="btn btn-outline-secondary btn-sm" onClick={state.reload} aria-label="รีเฟรช"><i className="bi bi-arrow-clockwise" /></button>
        <Link to="/track" className="btn btn-primary"><i className="bi bi-play-fill me-1" />Start Trip</Link>
      </PageHeader>
      <AsyncView state={state}>
        {(d) => (
          <>
            {d.activeTrip && (
              <Link to="/track" className={`alert alert-${TRIP_STATUS[d.activeTrip.status].color} d-flex align-items-center gap-2 text-decoration-none`}>
                <i className="bi bi-broadcast fs-4" />
                <div className="flex-grow-1">
                  <div className="fw-semibold">ทริปที่กำลังดำเนินการ: {d.activeTrip.tripNumber} · {TRIP_STATUS[d.activeTrip.status].label}</div>
                  <div className="small">{t.watching ? 'GPS กำลังบันทึกบนอุปกรณ์นี้' : 'อุปกรณ์นี้ไม่ได้บันทึก GPS อยู่ — แตะเพื่อติดตามต่อหรือจบทริป'}</div>
                </div>
                <i className="bi bi-chevron-right" />
              </Link>
            )}
            <div className="row g-3 mb-3">
              <div className="col-6 col-xl-4"><StatCard label="ระยะทางวันนี้ (Actual)" value={km(d.today.distanceKm)} icon="signpost-2" hint={`${d.today.trips} เที่ยว`} /></div>
              <div className="col-6 col-xl-4"><StatCard label="ค่าเบิกวันนี้" value={thb(d.today.expenseAmount)} icon="cash-coin" tone="success" /></div>
              <div className="col-6 col-xl-4"><StatCard label="ระยะทางเดือนนี้" value={km(d.month.distanceKm)} icon="calendar3" hint={`${d.month.trips} เที่ยว`} /></div>
              <div className="col-6 col-xl-4"><StatCard label="ค่าเบิกเดือนนี้" value={thb(d.month.expenseAmount)} icon="wallet2" tone="success" hint={`บันทึกแล้ว ${thb(d.month.recordedAmount)}`} /></div>
              <div className="col-6 col-xl-4"><StatCard label="จำนวนเที่ยวทั้งหมด" value={d.totals.trips.toLocaleString('th-TH')} icon="car-front" hint={`รวม ${km(d.totals.distanceKm)}`} /></div>
              <div className="col-6 col-xl-4">
                <StatCard label="Active Trip" value={d.activeTrip ? TRIP_STATUS[d.activeTrip.status].label : 'ไม่มี'} icon="broadcast" tone={d.activeTrip ? 'warning' : 'secondary'}
                  hint={<>GPS: {t.permission === 'granted' ? 'อนุญาตแล้ว' : t.permission === 'denied' ? 'ถูกปฏิเสธ' : t.permission === 'unsupported' ? 'ไม่รองรับ' : 'ยังไม่ทราบ'} · เน็ต: {t.online ? 'ออนไลน์' : 'ออฟไลน์'}</>} />
              </div>
            </div>

            <div className="row g-3 mb-3">
              <div className="col-lg-7"><div className="card card-body h-100"><BarChart title="ระยะทางรายวัน (30 วัน)" unit="km" bars={last30(d.dailyMileage)} /></div></div>
              <div className="col-lg-5"><div className="card card-body h-100"><BarChart title="ค่าเบิกรายเดือน (12 เดือน)" unit="THB" bars={last12(d.monthlyExpense)} /></div></div>
            </div>

            <div className="card card-body mb-3">
              <div className="fw-semibold mb-2">สถิติการเดินทาง</div>
              <div className="row g-2 text-center">
                {(Object.keys(TRIP_STATUS) as TripStatus[]).map((s) => (
                  <div className="col" key={s}>
                    <div className="stat-value">{d.tripStats.byStatus[s] ?? 0}</div>
                    <TripBadge status={s} />
                  </div>
                ))}
              </div>
              <div className="small text-secondary mt-2">เฉลี่ย {km(d.tripStats.averageDistanceKm)} / เที่ยว · ไกลสุด {km(d.tripStats.longestDistanceKm)}</div>
            </div>

            <div className="card">
              <div className="card-header bg-transparent d-flex justify-content-between">
                <span className="fw-semibold">ทริปล่าสุด</span>
                <Link to="/trips">ดูทั้งหมด</Link>
              </div>
              {d.recentTrips.length === 0 ? (
                <Empty icon="geo-alt">ยังไม่มีการเดินทาง <Link to="/track">เริ่มทริปแรก</Link></Empty>
              ) : (
                <div className="table-responsive">
                  <table className="table table-hover align-middle mb-0">
                    <thead>
                      <tr><th>วันที่</th><th>เวลา</th><th className="d-none d-md-table-cell">จุดเริ่มต้น → สิ้นสุด</th><th className="text-end">Actual KM</th><th className="text-end">ค่าเบิก</th><th>สถานะ</th></tr>
                    </thead>
                    <tbody>
                      {d.recentTrips.map((tr) => (
                        <tr key={tr.id}>
                          <td><Link to={`/trips/${tr.id}`}>{date(tr.startTime)}</Link></td>
                          <td className="num">{time(tr.startTime)}–{time(tr.endTime)}</td>
                          <td className="d-none d-md-table-cell small text-truncate" style={{ maxWidth: 260 }}>{place(tr.startLocation, 3)} → {place(tr.endLocation, 3)}</td>
                          <td className="text-end num">{km(tr.actualDistanceKm)}</td>
                          <td className="text-end num">{tr.expense && tr.expense.status !== 'CANCELLED' ? thb(tr.expense.totalAmount) : '–'}</td>
                          <td><TripBadge status={tr.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </AsyncView>
    </>
  );
}
