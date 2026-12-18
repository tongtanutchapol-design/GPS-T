import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView, Feedback, PageHeader, TripBadge, ExpenseBadge } from '../../components/ui';
import { BaseMap, LocateButton, PlaybackControls, PlaybackMarker, TrackLayers, usePlayback } from '../../components/maps';
import { unsyncedPointsForTrip, queueEvents } from '../gps/queue';
import { REJECTION_REASON, dateTime, duration, km, place, thb, time } from '../../utils/format';
import type { Checkin, Expense, Paged, RouteEstimate, Track } from '../../types';

type Msg = { type: 'success' | 'danger' | 'warning'; text: string } | null;

export default function TripDetailPage() {
  const id = Number(useParams().id);
  const track = useApi((signal) => api.get<Track>(`/trips/${id}/track`, undefined, signal), [id]);
  const checkins = useApi((signal) => api.get<Paged<Checkin>>(`/trips/${id}/checkins`, { pageSize: 100 }, signal), [id]);
  return (
    <AsyncView state={track}>
      {(t) => <Detail track={t} checkins={checkins.data?.data ?? []} reload={track.reload} />}
    </AsyncView>
  );
}

function Detail({ track, checkins, reload }: { track: Track; checkins: Checkin[]; reload: () => void }) {
  const trip = track.trip;
  const navigate = useNavigate();
  const pb = usePlayback(track.points);
  const [showInvalid, setShowInvalid] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [unsynced, setUnsynced] = useState(0);

  useEffect(() => {
    const refresh = async () => setUnsynced(await unsyncedPointsForTrip(trip.id));
    void refresh();
    queueEvents.addEventListener('change', refresh);
    return () => queueEvents.removeEventListener('change', refresh);
  }, [trip.id]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ type: 'success', text: ok });
      reload();
    } catch (err) {
      setMsg({ type: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const createExpense = () =>
    run(async () => {
      const e = await api.post<Expense>(`/trips/${trip.id}/expense`);
      navigate(`/expenses/${e.id}`);
    }, 'สร้างรายการค่าเบิกแล้ว');

  const estimate = () => run(() => api.post<RouteEstimate>(`/trips/${trip.id}/route-estimate`), 'คำนวณเส้นทางประมาณการ (OSRM) แล้ว');
  const active = trip.status === 'RECORDING' || trip.status === 'PAUSED' || trip.status === 'INTERRUPTED';

  return (
    <>
      <PageHeader title={`ทริป ${trip.tripNumber}`}>
        <TripBadge status={trip.status} />
        <Link className="btn btn-outline-secondary btn-sm" to={`/trips/${trip.id}/map`}><i className="bi bi-arrows-fullscreen me-1" />แผนที่เต็มจอ</Link>
        <button className="btn btn-outline-secondary btn-sm" onClick={() => window.print()}><i className="bi bi-printer" /></button>
      </PageHeader>
      <Feedback msg={msg} />
      {active && <div className="alert alert-info">ทริปยังไม่จบ — <Link to="/track">ไปหน้าบันทึกการเดินทาง</Link></div>}
      {unsynced > 0 && (
        <div className="alert alert-warning small">มี {unsynced} จุด GPS ของทริปนี้ยังไม่ได้ส่งขึ้นเซิร์ฟเวอร์ — ระยะทางอาจเพิ่มขึ้นหลังซิงก์ ควรสร้าง/บันทึกค่าเบิกหลังซิงก์เสร็จ</div>
      )}

      <div className="row g-3 mb-3">
        <div className="col-6 col-md-3"><div className="card card-body"><div className="stat-label">Actual Distance</div><div className="stat-value text-primary">{km(trip.actualDistanceKm, 3)}</div><div className="small text-secondary">จาก GPS ที่ผ่านการตรวจสอบ</div></div></div>
        <div className="col-6 col-md-3"><div className="card card-body"><div className="stat-label">Estimated Distance (OSRM)</div><div className="stat-value text-secondary">{km(trip.estimatedDistanceKm)}</div>
          <button className="btn btn-link btn-sm p-0 text-start no-print" disabled={busy || !trip.startLocation} onClick={estimate}>{trip.estimatedDistanceKm ? 'คำนวณใหม่' : 'คำนวณ'} (ไม่ใช้คิดค่าเบิก)</button></div></div>
        <div className="col-6 col-md-3"><div className="card card-body"><div className="stat-label">ระยะเวลา</div><div className="stat-value">{duration(trip.totalDurationSeconds)}</div><div className="small text-secondary">พัก {duration(trip.pausedSeconds)}</div></div></div>
        <div className="col-6 col-md-3"><div className="card card-body"><div className="stat-label">ค่าเบิก</div>
          {trip.expense ? (
            <><div className="stat-value">{thb(trip.expense.totalAmount)}</div><Link to={`/expenses/${trip.expense.id}`} className="small"><ExpenseBadge status={trip.expense.status} /> ดูรายละเอียด</Link></>
          ) : trip.status === 'COMPLETED' ? (
            <button className="btn btn-success btn-sm mt-1 no-print" disabled={busy} onClick={createExpense}><i className="bi bi-plus-lg me-1" />สร้างค่าเบิก</button>
          ) : <div className="small text-secondary">สร้างได้เมื่อทริปเสร็จสิ้น</div>}
        </div></div>
      </div>

      <div className="row g-3">
        <div className="col-lg-8">
          <BaseMap>
            <LocateButton />
            <TrackLayers track={track} checkins={checkins} showInvalid={showInvalid} />
            <PlaybackMarker point={pb.accepted[pb.index]} />
          </BaseMap>
          <PlaybackControls pb={pb} />
          <div className="form-check mt-2 no-print">
            <input id="invalid" type="checkbox" className="form-check-input" checked={showInvalid} onChange={(e) => setShowInvalid(e.target.checked)} />
            <label className="form-check-label small" htmlFor="invalid">แสดงจุดที่ไม่ผ่านการตรวจสอบ (แดง = REJECTED, ส้ม = FLAGGED)</label>
          </div>
          <div className="small text-secondary">OpenStreetMap · เส้นทึบ = GPS จริง · เส้นประ = เส้นทางประมาณการ (OSRM)</div>
        </div>
        <div className="col-lg-4">
          <div className="card card-body small mb-3">
            <div className="fw-semibold mb-2">ข้อมูลทริป</div>
            <dl className="row mb-0">
              <dt className="col-5">เริ่ม</dt><dd className="col-7">{dateTime(trip.startTime)}</dd>
              <dt className="col-5">สิ้นสุด</dt><dd className="col-7">{dateTime(trip.endTime)}</dd>
              <dt className="col-5">จุดเริ่มต้น</dt><dd className="col-7">{place(trip.startLocation)}</dd>
              <dt className="col-5">จุดสิ้นสุด</dt><dd className="col-7">{place(trip.endLocation)}</dd>
              <dt className="col-5">รถ</dt><dd className="col-7">{trip.vehicleName} · {trip.licensePlate}</dd>
              <dt className="col-5">วัตถุประสงค์</dt><dd className="col-7">{trip.purpose}</dd>
            </dl>
          </div>
          <div className="card card-body small mb-3">
            <div className="fw-semibold mb-2">คุณภาพข้อมูล GPS</div>
            <div>ทั้งหมด {track.stats.total} จุด · <span className="text-success">ACCEPTED {track.stats.accepted}</span> · <span className="text-danger">REJECTED {track.stats.rejected}</span> · <span className="text-warning">FLAGGED {track.stats.flagged}</span></div>
            <ReasonSummary track={track} />
            {track.gaps.length > 0 ? (
              <>
                <div className="fw-semibold mt-2">ช่วงที่ GPS ขาดหาย (ไม่นับระยะทาง)</div>
                <ul className="mb-0 ps-3">{track.gaps.map((g, i) => <li key={i}>{time(g.from)}–{time(g.to)} ({duration(g.seconds)})</li>)}</ul>
              </>
            ) : track.stats.accepted > 0 && <div className="text-success mt-2">ไม่มีช่วงที่ GPS ขาดหาย</div>}
          </div>
          {checkins.length > 0 && (
            <div className="card card-body small">
              <div className="fw-semibold mb-2">Check-in</div>
              {checkins.map((c) => <div key={c.id}>{time(c.checkedInAt)} · {c.locationName}{c.note ? ` — ${c.note}` : ''}</div>)}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function ReasonSummary({ track }: { track: Track }) {
  const counts = new Map<string, number>();
  for (const p of track.points) if (p.reason) counts.set(p.reason, (counts.get(p.reason) ?? 0) + 1);
  if (!counts.size) return null;
  return <div className="text-secondary">{[...counts].map(([r, n]) => `${REJECTION_REASON[r] ?? r} ${n}`).join(' · ')}</div>;
}
