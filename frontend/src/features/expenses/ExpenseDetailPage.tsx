import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView, ExpenseBadge, Feedback, PageHeader } from '../../components/ui';
import { dateTime, km, thb } from '../../utils/format';
import type { ExpenseDetail } from '../../types';

const ACTIONS: Record<string, string> = {
  CREATED: 'สร้าง', RECALCULATED: 'คำนวณใหม่ (GPS ส่งมาเพิ่ม)', UPDATED: 'แก้ไข', RECORDED: 'บันทึก', CANCELLED: 'ยกเลิก', REOPENED: 'เปิดใหม่',
  ATTACHMENT_ADDED: 'แนบไฟล์', ATTACHMENT_REMOVED: 'ลบไฟล์แนบ',
};

export default function ExpenseDetailPage() {
  const id = Number(useParams().id);
  const state = useApi((signal) => api.get<ExpenseDetail>(`/expenses/${id}`, undefined, signal), [id]);
  return <AsyncView state={state}>{(e) => <Detail expense={e} onChange={(next) => state.setData(next)} />}</AsyncView>;
}

function Detail({ expense: e, onChange }: { expense: ExpenseDetail; onChange: (e: ExpenseDetail) => void }) {
  const [note, setNote] = useState(e.note ?? '');
  const [msg, setMsg] = useState<{ type: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const run = async (fn: () => Promise<ExpenseDetail>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const next = await fn();
      onChange(next);
      setNote(next.note ?? '');
      setMsg({ type: 'success', text: ok });
    } catch (err) {
      setMsg({ type: 'danger', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const upload = (f: File | undefined) => {
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    void run(() => api.post<ExpenseDetail>(`/expenses/${e.id}/attachments`, fd), 'แนบไฟล์แล้ว').finally(() => { if (file.current) file.current.value = ''; });
  };

  const removeAttachment = (attId: number) => {
    if (!window.confirm('ลบไฟล์แนบนี้?')) return;
    void run(async () => {
      await api.del(`/expenses/${e.id}/attachments/${attId}`);
      return api.get<ExpenseDetail>(`/expenses/${e.id}`);
    }, 'ลบไฟล์แล้ว');
  };

  const tripChanged = e.status === 'RECORDED' && e.tripActualDistanceKm !== null && e.tripActualDistanceKm !== e.actualDistanceKm;

  return (
    <>
      <PageHeader title={`ค่าเบิก #${e.id}`}>
        <ExpenseBadge status={e.status} />
        <button className="btn btn-outline-secondary btn-sm" onClick={() => window.print()}><i className="bi bi-printer" /></button>
      </PageHeader>
      <Feedback msg={msg} />
      {tripChanged && (
        <div className="alert alert-warning small">ระยะทางของทริปเปลี่ยนเป็น {km(e.tripActualDistanceKm, 3)} หลังบันทึก (มี GPS ส่งมาภายหลัง) — ยอดที่บันทึกแล้วคงเดิมตามนโยบาย</div>
      )}
      <div className="row g-3">
        <div className="col-lg-6">
          <div className="card card-body mb-3">
            <div className="text-center mb-3">
              <div className="stat-label">ยอดเบิก</div>
              <div className="display-6 fw-bold num">{thb(e.totalAmount)}</div>
              <div className="text-secondary num">{km(e.actualDistanceKm, 3)} × {thb(e.ratePerKm)}/กม. (อัตรา ณ วันเดินทาง, rate #{e.mileageRateId})</div>
            </div>
            <dl className="row small mb-0">
              <dt className="col-5">ทริป</dt><dd className="col-7"><Link to={`/trips/${e.tripId}`}>{e.tripNumber}</Link></dd>
              <dt className="col-5">วันที่เดินทาง</dt><dd className="col-7">{dateTime(e.tripStartTime)}</dd>
              <dt className="col-5">รถ</dt><dd className="col-7">{e.vehicleName}</dd>
              <dt className="col-5">สกุลเงิน</dt><dd className="col-7">{e.currency}</dd>
              <dt className="col-5">บันทึกเมื่อ</dt><dd className="col-7">{dateTime(e.recordedAt)}</dd>
            </dl>
          </div>
          <div className="card card-body mb-3 no-print">
            <label className="form-label" htmlFor="note">หมายเหตุ</label>
            <textarea id="note" className="form-control mb-2" rows={2} maxLength={500} disabled={e.status !== 'DRAFT'} value={note} onChange={(ev) => setNote(ev.target.value)} />
            <div className="d-flex flex-wrap gap-2">
              {e.status === 'DRAFT' && (
                <>
                  <button className="btn btn-outline-primary" disabled={busy} onClick={() => run(() => api.put<ExpenseDetail>(`/expenses/${e.id}`, { note: note.trim() || null }), 'บันทึกหมายเหตุและอัปเดตระยะทางจากทริปแล้ว')}>บันทึกร่าง</button>
                  <button className="btn btn-success" disabled={busy} onClick={() => window.confirm('ยืนยันบันทึกค่าเบิก? หลังบันทึกจะแก้ไขไม่ได้') && run(() => api.post<ExpenseDetail>(`/expenses/${e.id}/record`), 'บันทึกค่าเบิกแล้ว')}>
                    <i className="bi bi-check2-circle me-1" />บันทึก (Record)
                  </button>
                </>
              )}
              {e.status !== 'CANCELLED' ? (
                <button className="btn btn-outline-danger" disabled={busy} onClick={() => window.confirm('ยกเลิกค่าเบิกนี้?') && run(() => api.post<ExpenseDetail>(`/expenses/${e.id}/cancel`), 'ยกเลิกแล้ว')}>ยกเลิก</button>
              ) : (
                <button className="btn btn-outline-primary" disabled={busy} onClick={() => run(async () => {
                  const r = await api.post<{ id: number }>(`/trips/${e.tripId}/expense`);
                  return api.get<ExpenseDetail>(`/expenses/${r.id}`);
                }, 'เปิดค่าเบิกใหม่เป็นร่างแล้ว')}>เปิดใหม่เป็นร่าง</button>
              )}
            </div>
          </div>
        </div>
        <div className="col-lg-6">
          <div className="card card-body mb-3">
            <div className="fw-semibold mb-2">เอกสารแนบ (ใบเสร็จ)</div>
            {e.attachments.length === 0 && <div className="small text-secondary mb-2">ยังไม่มีไฟล์แนบ</div>}
            <ul className="list-unstyled small mb-2">
              {e.attachments.map((a) => (
                <li key={a.id} className="d-flex align-items-center justify-content-between gap-2 py-1 border-bottom">
                  <a href={`/api/expenses/${e.id}/attachments/${a.id}`}><i className={`bi bi-${a.mimeType === 'application/pdf' ? 'file-earmark-pdf' : 'image'} me-1`} />{a.fileName}</a>
                  <span className="text-secondary text-nowrap">{(a.fileSize / 1024).toFixed(0)} KB
                    {e.status === 'DRAFT' && <button className="btn btn-link btn-sm text-danger p-0 ms-2" aria-label="ลบไฟล์" onClick={() => removeAttachment(a.id)}><i className="bi bi-trash" /></button>}
                  </span>
                </li>
              ))}
            </ul>
            {e.status !== 'CANCELLED' && (
              <div className="no-print">
                <input ref={file} type="file" className="form-control" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy} onChange={(ev) => upload(ev.target.files?.[0])} aria-label="แนบไฟล์" />
                <div className="form-text">JPEG, PNG, WebP หรือ PDF ไม่เกิน 5 MB</div>
              </div>
            )}
          </div>
          <div className="card card-body">
            <div className="fw-semibold mb-2">ประวัติการเปลี่ยนแปลง (Audit Log)</div>
            <ul className="list-unstyled small mb-0">
              {e.auditLogs.map((a) => {
                const v = a.newValue as { totalAmount?: string; actualDistanceKm?: string } | null;
                return (
                  <li key={a.id} className="py-1 border-bottom">
                    <span className="text-secondary">{dateTime(a.createdAt)}</span> · {ACTIONS[a.action] ?? a.action}
                    {v?.totalAmount && <span className="num"> · {km(v.actualDistanceKm, 3)} → {thb(v.totalAmount)}</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
