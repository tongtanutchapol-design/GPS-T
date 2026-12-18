import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Polyline } from 'react-leaflet';
import { api, ApiError, errorMessage } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { useConfig } from '../../app/config';
import { Feedback, Loading, PageHeader, TripBadge } from '../../components/ui';
import { BaseMap, CurrentPosition, Follow, LocateButton } from '../../components/maps';
import { nativeGps, tracker } from '../gps/tracker';
import { enqueueAction, pendingActionsForTrip, queueEvents, unsyncedPointsForTrip, type TripActionType } from '../gps/queue';
import { useNow, useQueue, useTracker } from '../gps/useTracker';
import { PwaLimitations } from '../settings/PwaLimitations';
import { ago, duration, km, thb, dateTime } from '../../utils/format';
import type { Paged, RouteEstimate, Track, Trip, TripStatus, Vehicle } from '../../types';

const CACHE_KEY = 'mt_active_trip'; // last known active trip, so the screen works offline

const STATUS_AFTER: Record<TripActionType, TripStatus> = { pause: 'PAUSED', resume: 'RECORDING', stop: 'COMPLETED', cancel: 'CANCELLED' };

export default function TrackingPage() {
  const active = useApi(async (signal) => {
    try {
      const r = await api.get<{ trip: Trip | null }>('/trips/active', undefined, signal);
      if (r.trip) localStorage.setItem(CACHE_KEY, JSON.stringify(r.trip));
      else localStorage.removeItem(CACHE_KEY);
      return { trip: r.trip, fetchedAt: Date.now(), offline: false };
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        const cached = localStorage.getItem(CACHE_KEY);
        return { trip: cached ? (JSON.parse(cached) as Trip) : null, fetchedAt: 0, offline: true };
      }
      throw err;
    }
  }, []);

  // Keep the server view fresh while recording (distance, status changes from other devices).
  const { reload } = active;
  useEffect(() => {
    const id = setInterval(() => { if (navigator.onLine && document.visibilityState === 'visible') reload(); }, 30_000);
    return () => clearInterval(id);
  }, [reload]);

  if (active.loading && !active.data) return <Loading />;
  if (active.error) return <Feedback msg={{ type: 'danger', text: errorMessage(active.error) }} />;
  const data = active.data!;
  return data.trip ? (
    <ActiveTrip trip={data.trip} fetchedAt={data.fetchedAt} offline={data.offline} reload={active.reload} />
  ) : (
    <StartTrip onStarted={active.reload} offline={data.offline} />
  );
}

function StartTrip({ onStarted, offline }: { onStarted: () => void; offline: boolean }) {
  const vehicles = useApi((signal) => api.get<Paged<Vehicle>>('/vehicles', { pageSize: 100 }, signal), []);
  const t = useTracker();
  const [vehicleId, setVehicleId] = useState<number | ''>('');
  const [purpose, setPurpose] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usable = vehicles.data?.data.filter((v) => v.isActive) ?? [];

  useEffect(() => { void tracker.refreshPermission(); }, []);
  useEffect(() => { if (vehicleId === '' && usable.length) setVehicleId(usable[0].id); }, [usable, vehicleId]);

  const start = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const trip = await api.post<Trip>('/trips/start', { vehicleId, purpose: purpose.trim() || 'Expense' });
      localStorage.setItem(CACHE_KEY, JSON.stringify(trip));
      await tracker.start(trip.id);
      onStarted();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACTIVE_TRIP_EXISTS') onStarted();
      else setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Start Trip" />
      <div className="row g-3">
        <div className="col-lg-6">
          <form className="card card-body" onSubmit={start}>
            <Feedback msg={error ? { type: 'danger', text: error } : null} />
            {offline && <div className="alert alert-warning">ออฟไลน์อยู่: การเริ่มทริปต้องเชื่อมต่ออินเทอร์เน็ต (ระหว่างทริปออฟไลน์ได้)</div>}
            {t.permission === 'denied' && <div className="alert alert-danger">ไม่ได้รับสิทธิ์ใช้ตำแหน่ง — เปิด Location ให้เบราว์เซอร์/แอปในการตั้งค่าเครื่อง</div>}
            {vehicles.loading ? <Loading /> : usable.length === 0 ? (
              <div className="alert alert-info mb-3">ยังไม่มีรถ — <Link to="/vehicles">เพิ่มรถก่อนเริ่มทริป</Link></div>
            ) : (
              <div className="mb-3">
                <label className="form-label" htmlFor="vehicle">รถ (Personal Car)</label>
                <select id="vehicle" className="form-select" value={vehicleId} onChange={(e) => setVehicleId(Number(e.target.value))}>
                  {usable.map((v) => <option key={v.id} value={v.id}>{v.vehicleName} · {v.licensePlate}</option>)}
                </select>
              </div>
            )}
            <div className="mb-3">
              <label className="form-label" htmlFor="purpose">วัตถุประสงค์</label>
              <input id="purpose" className="form-control" placeholder="Expense — เช่น พบลูกค้า บริษัท ABC" maxLength={255} value={purpose} onChange={(e) => setPurpose(e.target.value)} />
            </div>
            <button className="btn btn-primary btn-lg w-100" disabled={busy || offline || !vehicleId || t.permission === 'unsupported'}>
              {busy ? <span className="spinner-border spinner-border-sm me-2" /> : <i className="bi bi-play-fill me-2" />}เริ่มบันทึกการเดินทาง
            </button>
            <div className="small text-secondary mt-2">ระยะทางจริง (Actual KM) คำนวณจากจุด GPS ที่ผ่านการตรวจสอบโดยเซิร์ฟเวอร์เท่านั้น · อัตรา 5.00 บาท/กม.</div>
          </form>
        </div>
        <div className="col-lg-6"><PwaLimitations /></div>
      </div>
    </>
  );
}

function ActiveTrip({ trip, fetchedAt, offline, reload }: { trip: Trip; fetchedAt: number; offline: boolean; reload: () => void }) {
  const t = useTracker();
  const { stats, lastSync } = useQueue();
  const config = useConfig();
  const now = useNow();
  const navigate = useNavigate();
  const [unsynced, setUnsynced] = useState(0);
  const [queued, setQueued] = useState<{ type: TripActionType; at: string }[]>([]);
  const [msg, setMsg] = useState<{ type: 'success' | 'danger' | 'warning'; text: string } | null>(null);
  const [estimate, setEstimate] = useState<RouteEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [checkin, setCheckin] = useState(false);
  const track = useApi((signal) => (navigator.onLine ? api.get<Track>(`/trips/${trip.id}/track`, undefined, signal) : Promise.resolve(null)), [trip.id, fetchedAt]);

  useEffect(() => {
    const refresh = async () => {
      setUnsynced(await unsyncedPointsForTrip(trip.id));
      setQueued(await pendingActionsForTrip(trip.id));
    };
    void refresh();
    queueEvents.addEventListener('change', refresh);
    return () => queueEvents.removeEventListener('change', refresh);
  }, [trip.id]);

  // Status as the user sees it: the server's, then any actions still waiting in the offline queue.
  const lastQueued = queued[queued.length - 1];
  const status: TripStatus = lastQueued ? STATUS_AFTER[lastQueued.type] : trip.status;
  const pausedAt = status === 'PAUSED' ? (lastQueued?.type === 'pause' ? lastQueued.at : trip.pausedAt) : null;
  const elapsed = (now - Date.parse(trip.startTime)) / 1000 - trip.pausedSeconds - (pausedAt ? (now - Date.parse(pausedAt)) / 1000 : 0);
  const synced = lastSync?.trips[trip.id];
  const actualKm = synced && lastSync && lastSync.at > fetchedAt ? synced.actualDistanceKm : trip.actualDistanceKm;
  const rate = config?.currentRate?.ratePerKm;
  const needsRecovery = !t.watching && (status === 'RECORDING' || status === 'INTERRUPTED');
  const fix = t.lastFix;
  const position: [number, number] | null = fix ? [fix.latitude, fix.longitude] : null;
  const accuracyOk = fix ? fix.accuracy <= (config?.gps.minAccuracyM ?? 30) : false;

  const act = async (type: TripActionType) => {
    if ((type === 'stop' || type === 'cancel') && !window.confirm(type === 'stop' ? 'จบทริปนี้?' : 'ยกเลิกทริปนี้? ระยะทางจะไม่ถูกนำไปเบิก')) return;
    setMsg(null);
    if (type === 'resume') await tracker.start(trip.id);
    else await tracker.stop();
    if (type !== 'resume' || status !== 'RECORDING') await enqueueAction(trip.id, type);
    const r = await tracker.syncNow();
    if (r.offline) {
      setMsg({ type: 'warning', text: 'ออฟไลน์: บันทึกคำสั่งไว้ในเครื่องแล้ว จะส่งให้เซิร์ฟเวอร์เมื่อกลับมาออนไลน์' });
      return;
    }
    if (type === 'stop' || type === 'cancel') {
      localStorage.removeItem(CACHE_KEY);
      navigate(`/trips/${trip.id}`);
    } else reload();
  };

  const estimateRoute = async () => {
    setEstimating(true);
    try {
      setEstimate(await api.post<RouteEstimate>(`/trips/${trip.id}/route-estimate`));
    } catch (err) {
      setMsg({ type: 'warning', text: `ประมาณระยะทางไม่ได้: ${errorMessage(err)} — ไม่กระทบการบันทึก GPS` });
    } finally {
      setEstimating(false);
    }
  };

  const serverTrack = track.data?.points.filter((p) => p.status === 'ACCEPTED').map((p) => [p.latitude, p.longitude] as [number, number]) ?? [];

  return (
    <>
      <PageHeader title={`ทริป ${trip.tripNumber}`}>
        <TripBadge status={status} />
      </PageHeader>
      <Feedback msg={msg} />

      {needsRecovery && (
        <div className="alert alert-warning">
          <div className="fw-semibold"><i className="bi bi-exclamation-triangle me-1" />GPS ไม่ได้บันทึกบนอุปกรณ์นี้</div>
          <div className="small mb-2">
            แอปถูกปิด/รีโหลด หรือเบราว์เซอร์หยุดทำงานระหว่างทริป{trip.lastPointAt ? ` (จุดล่าสุด ${dateTime(trip.lastPointAt)})` : ''}.
            ช่วงที่ไม่มี GPS จะ<strong>ไม่ถูกนับ</strong>เป็นระยะทาง
          </div>
          <div className="d-flex gap-2 flex-wrap">
            <button className="btn btn-success" onClick={() => act('resume')}><i className="bi bi-play-fill me-1" />ติดตามต่อ</button>
            <button className="btn btn-outline-danger" onClick={() => act('stop')}><i className="bi bi-stop-fill me-1" />จบทริป</button>
          </div>
        </div>
      )}
      {offline && <div className="alert alert-secondary small">ออฟไลน์ — แสดงข้อมูลล่าสุดที่บันทึกไว้ในเครื่อง; จุด GPS ยังถูกเก็บในเครื่องตามปกติ</div>}
      {t.error && <div className="alert alert-danger small"><i className="bi bi-geo-alt me-1" />{t.error}</div>}

      <div className="row g-3">
        <div className="col-lg-7 order-lg-2">
          <BaseMap center={position ?? (trip.startLocation ? [trip.startLocation.latitude, trip.startLocation.longitude] : undefined)} zoom={16}>
            <LocateButton />
            {serverTrack.length > 1 && <Polyline positions={serverTrack} pathOptions={{ color: '#2563EB', weight: 4 }} />}
            {position && <><CurrentPosition position={position} accuracy={fix?.accuracy} /><Follow position={position} /></>}
          </BaseMap>
          <div className="small text-secondary mt-1">เส้นสีน้ำเงิน = จุดที่เซิร์ฟเวอร์ยืนยันแล้ว (อัปเดตทุก 30 วินาที)</div>
        </div>

        <div className="col-lg-5 order-lg-1">
          <div className="card card-body mb-3">
            <div className="row g-3 text-center">
              <div className="col-6">
                <div className="stat-label">Actual Distance</div>
                <div className="stat-value text-primary">{km(actualKm, 3)}</div>
                <div className="small text-secondary">ยืนยันโดยเซิร์ฟเวอร์{unsynced ? ` · รอส่ง ${unsynced} จุด` : ''}</div>
              </div>
              <div className="col-6">
                <div className="stat-label">ระยะเวลา</div>
                <div className="stat-value num">{duration(Math.max(0, elapsed))}</div>
                <div className="small text-secondary">ไม่รวมช่วงพัก</div>
              </div>
              <div className="col-6">
                <div className="stat-label">Estimated Distance (OSRM)</div>
                <div className="stat-value text-secondary">{estimate ? km(estimate.estimatedDistanceKm) : trip.estimatedDistanceKm ? km(trip.estimatedDistanceKm) : '–'}</div>
                <button className="btn btn-link btn-sm p-0" disabled={estimating || !config?.routingEnabled || offline} onClick={estimateRoute}>
                  {config && !config.routingEnabled ? 'ไม่ได้ตั้งค่า OSRM' : estimating ? 'กำลังคำนวณ…' : 'คำนวณเส้นทางถนน'}
                </button>
              </div>
              <div className="col-6">
                <div className="stat-label">ค่าเบิกโดยประมาณ</div>
                <div className="stat-value">{rate ? thb((Number(actualKm) * Number(rate)).toFixed(2)) : '–'}</div>
                <div className="small text-secondary">Actual × {rate ?? '–'} ฿ · ยอดจริงคำนวณที่เซิร์ฟเวอร์</div>
              </div>
            </div>
            <div className="small text-secondary border-top mt-3 pt-2">Estimated (OSRM) ใช้อ้างอิงเท่านั้น ไม่ใช้คำนวณค่าเบิก</div>
          </div>

          <div className="card card-body mb-3 small">
            <div className="d-flex justify-content-between"><span>GPS</span>
              <span className={t.watching ? 'text-success' : 'text-secondary'}>{t.watching ? <><i className="bi bi-broadcast pulse me-1" />กำลังบันทึก</> : 'ไม่ได้บันทึก'}</span></div>
            <div className="d-flex justify-content-between"><span>สิทธิ์ตำแหน่ง</span><span>{{ granted: 'อนุญาต', denied: 'ถูกปฏิเสธ', prompt: 'ยังไม่ได้ถาม', unsupported: 'ไม่รองรับ', unknown: 'ไม่ทราบ' }[t.permission]}</span></div>
            <div className="d-flex justify-content-between"><span>ตำแหน่งปัจจุบัน</span><span className="num">{fix ? `${fix.latitude.toFixed(5)}, ${fix.longitude.toFixed(5)}` : '–'}</span></div>
            <div className="d-flex justify-content-between"><span>ความแม่นยำ</span>
              <span className={fix ? (accuracyOk ? 'text-success' : 'text-danger') : ''}>{fix ? `±${Math.round(fix.accuracy)} m ${accuracyOk ? '' : '(ต่ำเกินไป ไม่นับ)'}` : '–'}</span></div>
            <div className="d-flex justify-content-between"><span>GPS อัปเดตล่าสุด</span><span>{ago(fix?.at, now)}</span></div>
            <div className="d-flex justify-content-between"><span>ซิงก์ล่าสุด</span><span>{ago(lastSync?.at, now)}</span></div>
            <div className="d-flex justify-content-between"><span>คิวรอส่ง</span>
              <span>{stats ? `${stats.pendingPoints} จุด · ${stats.pendingActions} คำสั่ง` : '–'}{stats && stats.failedPoints + stats.failedActions > 0 && <Link to="/settings" className="text-danger ms-1">ล้มเหลว {stats.failedPoints + stats.failedActions}</Link>}</span></div>
            {nativeGps
              ? <div className="d-flex justify-content-between"><span>ปิดหน้าจอระหว่างบันทึก</span><span className="text-success">ได้ (แอป Android)</span></div>
              : <div className="d-flex justify-content-between"><span>หน้าจอค้าง (Wake Lock)</span><span>{t.wakeLock ? 'เปิด' : 'ไม่รองรับ/ปิด'}</span></div>}
            {queued.length > 0 && <div className="text-warning mt-1">รอส่งคำสั่ง: {queued.map((q) => q.type).join(' → ')}</div>}
          </div>

          <div className="d-grid gap-2 mb-3">
            {status === 'PAUSED' ? (
              <button className="btn btn-success btn-lg" onClick={() => act('resume')}><i className="bi bi-play-fill me-1" />Resume</button>
            ) : (
              <button className="btn btn-warning btn-lg" disabled={!t.watching} onClick={() => act('pause')}><i className="bi bi-pause-fill me-1" />Pause</button>
            )}
            <button className="btn btn-danger btn-lg" onClick={() => act('stop')}><i className="bi bi-stop-fill me-1" />Stop Trip</button>
            <div className="d-flex gap-2">
              <button className="btn btn-outline-primary flex-grow-1" disabled={!fix || offline} onClick={() => setCheckin(!checkin)}><i className="bi bi-pin-map me-1" />Check-in</button>
              <button className="btn btn-outline-secondary flex-grow-1" onClick={() => act('cancel')}>ยกเลิกทริป</button>
            </div>
          </div>
          {checkin && fix && <CheckinForm tripId={trip.id} fix={fix} onDone={(text) => { setCheckin(false); setMsg({ type: 'success', text }); }} />}
          <div className="small text-secondary">เริ่ม {dateTime(trip.startTime)} · {trip.vehicleName} · {trip.purpose}</div>
        </div>
      </div>
    </>
  );
}

function CheckinForm({ tripId, fix, onDone }: { tripId: number; fix: { latitude: number; longitude: number; accuracy: number }; onDone: (msg: string) => void }) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/checkins', { tripId, locationName: name, latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy, note: note || undefined });
      onDone(`Check-in "${name}" แล้ว`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card card-body mb-3" onSubmit={submit}>
      <Feedback msg={error ? { type: 'danger', text: error } : null} />
      <label className="form-label" htmlFor="cname">สถานที่</label>
      <input id="cname" className="form-control mb-2" required maxLength={255} value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น สำนักงานลูกค้า" />
      <label className="form-label" htmlFor="cnote">หมายเหตุ</label>
      <textarea id="cnote" className="form-control mb-2" maxLength={1000} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="small text-secondary mb-2">พิกัด {fix.latitude.toFixed(5)}, {fix.longitude.toFixed(5)} (±{Math.round(fix.accuracy)} m)</div>
      <button className="btn btn-primary" disabled={busy || !name.trim()}>บันทึก Check-in</button>
    </form>
  );
}
