import { useEffect, useState } from 'react';
import { PageHeader, Feedback } from '../../components/ui';
import { useNow, useQueue, useTracker } from '../gps/useTracker';
import { tracker } from '../gps/tracker';
import { discardFailed, listFailed, makeAllDue, retryFailed, type QueuedAction, type QueuedPoint } from '../gps/queue';
import { getThemePreference, setThemePreference, type ThemePreference } from './theme';
import { PwaLimitations } from './PwaLimitations';
import { ago, dateTime } from '../../utils/format';

export default function SettingsPage() {
  const t = useTracker();
  const { stats, lastSync } = useQueue();
  const now = useNow(5000);
  const [theme, setTheme] = useState<ThemePreference>(getThemePreference());
  const [failed, setFailed] = useState<{ points: QueuedPoint[]; actions: QueuedAction[] }>({ points: [], actions: [] });
  const [msg, setMsg] = useState<{ type: 'success' | 'danger' | 'warning'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const failedCount = (stats?.failedPoints ?? 0) + (stats?.failedActions ?? 0);

  useEffect(() => { void tracker.refreshPermission(); }, []);
  useEffect(() => { void listFailed().then(setFailed); }, [failedCount]);

  const syncNow = async () => {
    await makeAllDue();
    const r = await tracker.syncNow();
    setMsg(r.offline ? { type: 'warning', text: 'ยังออฟไลน์ — ข้อมูลยังอยู่ในเครื่อง' } : r.unauthorized ? { type: 'danger', text: 'กรุณาเข้าสู่ระบบใหม่เพื่อส่งข้อมูล' } : { type: 'success', text: `ส่งแล้ว ${r.sentPoints} จุด, ${r.sentActions} คำสั่ง${r.failed ? `, ล้มเหลว ${r.failed}` : ''}` });
  };

  const testGps = () => {
    setTesting(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setTesting(false); setMsg({ type: 'success', text: `GPS ใช้งานได้: ±${Math.round(p.coords.accuracy)} m` }); void tracker.refreshPermission(); },
      (e) => { setTesting(false); setMsg({ type: 'danger', text: `GPS: ${e.message}` }); void tracker.refreshPermission(); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  return (
    <>
      <PageHeader title="Settings" />
      <Feedback msg={msg} />
      <div className="row g-3">
        <div className="col-lg-6">
          <div className="card card-body mb-3">
            <div className="fw-semibold mb-2">ธีม</div>
            <div className="btn-group" role="group" aria-label="theme">
              {(['light', 'dark', 'auto'] as const).map((p) => (
                <button key={p} className={`btn btn-outline-primary ${theme === p ? 'active' : ''}`} onClick={() => { setTheme(p); setThemePreference(p); }}>
                  {{ light: 'สว่าง', dark: 'มืด', auto: 'ตามระบบ' }[p]}
                </button>
              ))}
            </div>
          </div>

          <div className="card card-body mb-3">
            <div className="fw-semibold mb-2">GPS</div>
            <div className="small mb-2">สิทธิ์ตำแหน่ง: <strong>{{ granted: 'อนุญาต', denied: 'ถูกปฏิเสธ', prompt: 'ยังไม่ได้ถาม', unsupported: 'ไม่รองรับ', unknown: 'ไม่ทราบ (Safari ไม่บอกสถานะ)' }[t.permission]}</strong>
              {' · '}GPS ล่าสุด: {ago(t.lastFix?.at, now)}</div>
            {t.permission === 'denied' && <div className="alert alert-danger small py-2">เปิดสิทธิ์ Location ให้เบราว์เซอร์: iOS → Settings › Privacy › Location Services › Safari Websites; Android → Settings › Apps › Chrome › Permissions</div>}
            <button className="btn btn-outline-primary" disabled={testing} onClick={testGps}>{testing ? 'กำลังทดสอบ…' : 'ทดสอบ GPS'}</button>
          </div>

          <div className="card card-body mb-3">
            <div className="fw-semibold mb-2">การซิงก์ข้อมูล (Offline Queue)</div>
            <dl className="row small mb-2">
              <dt className="col-6">อินเทอร์เน็ต</dt><dd className="col-6">{t.online ? 'ออนไลน์' : 'ออฟไลน์'}</dd>
              <dt className="col-6">จุด GPS รอส่ง</dt><dd className="col-6">{stats?.pendingPoints ?? '–'}</dd>
              <dt className="col-6">คำสั่งรอส่ง</dt><dd className="col-6">{stats?.pendingActions ?? '–'}</dd>
              <dt className="col-6">ล้มเหลว</dt><dd className="col-6 text-danger">{failedCount}</dd>
              <dt className="col-6">ซิงก์สำเร็จล่าสุด</dt><dd className="col-6">{lastSync ? dateTime(new Date(lastSync.at).toISOString()) : '–'}</dd>
            </dl>
            <div className="d-flex gap-2 flex-wrap">
              <button className="btn btn-primary" onClick={syncNow}><i className="bi bi-cloud-upload me-1" />ซิงก์เดี๋ยวนี้</button>
              {failedCount > 0 && (
                <>
                  <button className="btn btn-outline-primary" onClick={async () => { await retryFailed(); await syncNow(); }}>ลองส่งรายการที่ล้มเหลวอีกครั้ง</button>
                  <button className="btn btn-outline-danger" onClick={async () => {
                    if (window.confirm(`ทิ้ง ${failedCount} รายการที่เซิร์ฟเวอร์ปฏิเสธ? ข้อมูลนี้จะหายจากเครื่อง`)) { await discardFailed(); setMsg({ type: 'success', text: 'ทิ้งรายการที่ล้มเหลวแล้ว' }); }
                  }}>ทิ้งรายการที่ล้มเหลว</button>
                </>
              )}
            </div>
            {failedCount > 0 && (
              <ul className="small mt-2 mb-0 ps-3 text-danger">
                {[...new Set([...failed.points, ...failed.actions].map((f) => `ทริป #${f.tripId}: ${f.lastError}`))].slice(0, 10).map((e) => <li key={e}>{e}</li>)}
              </ul>
            )}
          </div>
        </div>
        <div className="col-lg-6">
          <div className="card card-body mb-3 small">
            <div className="fw-semibold mb-2">ติดตั้งเป็นแอป (PWA)</div>
            <div><strong>iPhone (Safari):</strong> ปุ่มแชร์ › "Add to Home Screen"</div>
            <div><strong>Android (Chrome):</strong> เมนู ⋮ › "Install app" / "Add to Home screen"</div>
          </div>
          <PwaLimitations />
        </div>
      </div>
    </>
  );
}
