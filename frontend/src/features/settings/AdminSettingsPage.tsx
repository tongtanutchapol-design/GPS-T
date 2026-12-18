import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView, Feedback, PageHeader } from '../../components/ui';
import { resetConfig } from '../../app/config';
import { dateTime, thb } from '../../utils/format';
import type { Rate } from '../../types';

interface Setting { key: string; value: string; description: string | null; updatedAt: string }

const LABELS: Record<string, string> = {
  gps_min_accuracy_m: 'Minimum Accuracy (m)',
  gps_min_distance_m: 'Minimum Distance (m)',
  gps_max_speed_kmh: 'Maximum Speed (km/h)',
  gps_max_gap_seconds: 'Maximum GPS Gap (s)',
  trip_interrupt_after_seconds: 'ถือว่า INTERRUPTED หลังไม่มีสัญญาณ (s)',
  gps_retention_days: 'เก็บจุด GPS (วัน, 0 = ตลอดไป)',
  registration_enabled: 'เปิดรับสมัครสมาชิก',
};

export default function AdminSettingsPage() {
  const state = useApi((signal) => api.get<{ settings: Setting[]; rates: Rate[] }>('/admin/settings', undefined, signal), []);
  const [values, setValues] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ type: 'success' | 'danger'; text: string } | null>(null);
  const [rate, setRate] = useState({ ratePerKm: '', effectiveFrom: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.data) setValues(Object.fromEntries(state.data.settings.map((s) => [s.key, s.value])));
  }, [state.data]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put('/admin/settings', values);
      resetConfig();
      setMsg({ type: 'success', text: 'บันทึกการตั้งค่าแล้ว (มีผลกับการตรวจสอบ GPS ครั้งถัดไป)' });
      state.reload();
    } catch (err) {
      setMsg({ type: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const addRate = async (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm(`ตั้งอัตราใหม่ ${rate.ratePerKm} บาท/กม.? ค่าเบิกเดิมจะคงอัตราเดิม`)) return;
    setBusy(true);
    try {
      await api.post('/admin/mileage-rates', { vehicleType: 'PERSONAL_CAR', ratePerKm: rate.ratePerKm, effectiveFrom: new Date(`${rate.effectiveFrom}T00:00:00+07:00`).toISOString() });
      resetConfig();
      setRate({ ratePerKm: '', effectiveFrom: '' });
      setMsg({ type: 'success', text: 'เพิ่มอัตราใหม่แล้ว' });
      state.reload();
    } catch (err) {
      setMsg({ type: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Admin Settings" />
      <Feedback msg={msg} />
      <AsyncView state={state}>
        {(d) => (
          <div className="row g-3">
            <div className="col-lg-6">
              <form className="card card-body" onSubmit={save}>
                <div className="fw-semibold mb-2">GPS Validation และระบบ</div>
                {d.settings.map((s) => (
                  <div className="mb-2" key={s.key}>
                    <label className="form-label mb-0 small fw-semibold" htmlFor={s.key}>{LABELS[s.key] ?? s.key}</label>
                    {s.key === 'registration_enabled' ? (
                      <select id={s.key} className="form-select" value={values[s.key] ?? ''} onChange={(e) => setValues({ ...values, [s.key]: e.target.value })}>
                        <option value="false">ปิด</option><option value="true">เปิด</option>
                      </select>
                    ) : (
                      <input id={s.key} type="number" step="any" min={0} className="form-control" value={values[s.key] ?? ''} onChange={(e) => setValues({ ...values, [s.key]: e.target.value })} />
                    )}
                    <div className="form-text">{s.description}</div>
                  </div>
                ))}
                <button className="btn btn-primary mt-2" disabled={busy}>บันทึก</button>
              </form>
            </div>
            <div className="col-lg-6">
              <div className="card card-body">
                <div className="fw-semibold mb-2">อัตราค่าเบิก (Mileage Rates)</div>
                <table className="table table-sm small">
                  <thead><tr><th>#</th><th>อัตรา/กม.</th><th>มีผลตั้งแต่</th><th>ถึง</th></tr></thead>
                  <tbody>
                    {d.rates.map((r) => (
                      <tr key={r.id} className={r.effectiveTo ? 'text-secondary' : 'fw-semibold'}>
                        <td>{r.id}</td><td className="num">{thb(r.ratePerKm)}</td><td>{dateTime(r.effectiveFrom)}</td><td>{r.effectiveTo ? dateTime(r.effectiveTo) : 'ปัจจุบัน'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <form className="row g-2 align-items-end" onSubmit={addRate}>
                  <div className="col-5"><label className="form-label small mb-0" htmlFor="rate">อัตราใหม่ (บาท/กม.)</label><input id="rate" className="form-control" inputMode="decimal" pattern="\d{1,6}(\.\d{1,2})?" required value={rate.ratePerKm} onChange={(e) => setRate({ ...rate, ratePerKm: e.target.value })} /></div>
                  <div className="col-7"><label className="form-label small mb-0" htmlFor="eff">มีผลตั้งแต่ (ทริปที่เริ่มหลังวันนี้)</label><input id="eff" type="date" className="form-control" required value={rate.effectiveFrom} onChange={(e) => setRate({ ...rate, effectiveFrom: e.target.value })} /></div>
                  <div className="col-12"><button className="btn btn-outline-primary" disabled={busy}>เพิ่มอัตราใหม่</button></div>
                </form>
                <div className="form-text">ค่าเบิกที่สร้างแล้วเก็บอัตรา ณ วันเดินทางไว้ (Rate Snapshot) และจะไม่ถูกแก้ย้อนหลัง</div>
              </div>
            </div>
          </div>
        )}
      </AsyncView>
    </>
  );
}
