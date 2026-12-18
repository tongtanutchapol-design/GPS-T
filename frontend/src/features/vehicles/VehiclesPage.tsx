import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView, Feedback, PageHeader } from '../../components/ui';
import type { Paged, Vehicle } from '../../types';

const blank = { vehicleName: '', licensePlate: '', isActive: true };

export default function VehiclesPage() {
  const state = useApi((signal) => api.get<Paged<Vehicle>>('/vehicles', { pageSize: 100 }, signal), []);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [form, setForm] = useState(blank);
  const [msg, setMsg] = useState<{ type: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const open = (v?: Vehicle) => {
    setEditing(v ? v.id : 'new');
    setForm(v ? { vehicleName: v.vehicleName, licensePlate: v.licensePlate, isActive: v.isActive } : blank);
    setMsg(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...form, vehicleType: 'PERSONAL_CAR' };
      if (editing === 'new') await api.post('/vehicles', body);
      else await api.put(`/vehicles/${editing}`, body);
      setEditing(null);
      setMsg({ type: 'success', text: 'บันทึกข้อมูลรถแล้ว' });
      state.reload();
    } catch (err) {
      setMsg({ type: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (v: Vehicle) => {
    if (!window.confirm(`ลบ ${v.vehicleName}? ทริปเดิมยังคงอยู่`)) return;
    try {
      await api.del(`/vehicles/${v.id}`);
      setMsg({ type: 'success', text: 'ลบรถแล้ว' });
      state.reload();
    } catch (err) {
      setMsg({ type: 'danger', text: errorMessage(err) });
    }
  };

  const formCard = (
    <form className="card card-body mb-3" onSubmit={save}>
      <div className="fw-semibold mb-2">{editing === 'new' ? 'เพิ่มรถ' : 'แก้ไขรถ'}</div>
      <div className="row g-2">
        <div className="col-md-5"><label className="form-label" htmlFor="vname">ชื่อรถ</label><input id="vname" className="form-control" required maxLength={100} value={form.vehicleName} onChange={(e) => setForm({ ...form, vehicleName: e.target.value })} placeholder="เช่น Honda City" /></div>
        <div className="col-md-4"><label className="form-label" htmlFor="vplate">ทะเบียน</label><input id="vplate" className="form-control" required maxLength={30} value={form.licensePlate} onChange={(e) => setForm({ ...form, licensePlate: e.target.value })} placeholder="กข 1234 กรุงเทพฯ" /></div>
        <div className="col-md-3"><label className="form-label">ประเภท</label><input className="form-control" value="Personal Car" disabled /></div>
      </div>
      <div className="form-check form-switch my-2">
        <input id="vactive" type="checkbox" className="form-check-input" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
        <label className="form-check-label" htmlFor="vactive">ใช้งาน (เลือกได้ตอนเริ่มทริป)</label>
      </div>
      <div className="d-flex gap-2">
        <button className="btn btn-primary" disabled={busy || !form.vehicleName.trim() || !form.licensePlate.trim()}>บันทึก</button>
        <button type="button" className="btn btn-outline-secondary" onClick={() => setEditing(null)}>ยกเลิก</button>
      </div>
    </form>
  );

  return (
    <>
      <PageHeader title="Vehicles">
        <button className="btn btn-primary" onClick={() => open()}><i className="bi bi-plus-lg me-1" />เพิ่มรถ</button>
      </PageHeader>
      <Feedback msg={msg} />
      {editing !== null && formCard}
      <AsyncView state={state} isEmpty={(d) => d.data.length === 0} empty="ยังไม่มีรถ — เพิ่มรถก่อนเริ่มทริปแรก">
        {(d) => (
          <div className="row g-3">
            {d.data.map((v) => (
              <div className="col-md-6 col-xl-4" key={v.id}>
                <div className="card card-body h-100">
                  <div className="d-flex justify-content-between align-items-start">
                    <div>
                      <div className="fw-semibold"><i className="bi bi-car-front me-1" />{v.vehicleName}</div>
                      <div className="text-secondary">{v.licensePlate} · Personal Car</div>
                    </div>
                    <span className={`badge text-bg-${v.isActive ? 'success' : 'secondary'}`}>{v.isActive ? 'ใช้งาน' : 'ปิดใช้งาน'}</span>
                  </div>
                  <div className="d-flex gap-2 mt-3">
                    <button className="btn btn-outline-primary btn-sm" onClick={() => open(v)}>แก้ไข</button>
                    <button className="btn btn-outline-danger btn-sm" onClick={() => remove(v)}>ลบ</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </AsyncView>
    </>
  );
}
