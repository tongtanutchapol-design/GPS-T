import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, buildQuery } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView, ExpenseBadge, PageHeader, Pagination } from '../../components/ui';
import { EXPENSE_STATUS, date, km, thb } from '../../utils/format';
import type { Expense, ExpenseStatus, Paged } from '../../types';

export default function ExpenseListPage() {
  const [filter, setFilter] = useState({ from: '', to: '', status: '' });
  const [page, setPage] = useState(1);
  const state = useApi((signal) => api.get<Paged<Expense>>('/expenses', { ...filter, page, pageSize: 20 }, signal), [filter, page]);
  const set = (k: keyof typeof filter) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setFilter({ ...filter, [k]: e.target.value }); setPage(1); };

  return (
    <>
      <PageHeader title="Expenses">
        <a className="btn btn-outline-secondary" href={`/api/reports/export${buildQuery({ type: 'expenses', from: filter.from, to: filter.to })}`}><i className="bi bi-download me-1" />CSV</a>
      </PageHeader>
      <div className="alert alert-light border small">อัตรา Personal Car 5.00 บาท/กม. · ยอดเงินคำนวณโดยเซิร์ฟเวอร์จาก Actual KM เท่านั้น · สร้างค่าเบิกได้จากหน้ารายละเอียดทริปที่เสร็จสิ้น</div>
      <div className="row g-2 mb-3 no-print">
        <div className="col-6 col-md-3"><label className="form-label small mb-0" htmlFor="e-from">ตั้งแต่</label><input id="e-from" type="date" className="form-control" value={filter.from} onChange={set('from')} /></div>
        <div className="col-6 col-md-3"><label className="form-label small mb-0" htmlFor="e-to">ถึง</label><input id="e-to" type="date" className="form-control" value={filter.to} onChange={set('to')} /></div>
        <div className="col-12 col-md-3">
          <label className="form-label small mb-0" htmlFor="e-status">สถานะ</label>
          <select id="e-status" className="form-select" value={filter.status} onChange={set('status')}>
            <option value="">ทั้งหมด</option>
            {(Object.keys(EXPENSE_STATUS) as ExpenseStatus[]).map((s) => <option key={s} value={s}>{EXPENSE_STATUS[s].label}</option>)}
          </select>
        </div>
      </div>
      <AsyncView state={state} isEmpty={(d) => d.data.length === 0} empty={<>ยังไม่มีรายการค่าเบิก — <Link to="/trips">เลือกทริปที่เสร็จแล้ว</Link></>}>
        {(d) => (
          <>
            <div className="card">
              <div className="table-responsive">
                <table className="table table-hover align-middle mb-0">
                  <thead><tr><th>ทริป</th><th>วันที่</th><th className="text-end">Actual KM</th><th className="text-end d-none d-md-table-cell">อัตรา/กม.</th><th className="text-end">ยอดเบิก</th><th>สถานะ</th></tr></thead>
                  <tbody>
                    {d.data.map((e) => (
                      <tr key={e.id}>
                        <td><Link to={`/expenses/${e.id}`}>{e.tripNumber}</Link><div className="small text-secondary">{e.vehicleName}</div></td>
                        <td>{date(e.tripStartTime)}</td>
                        <td className="text-end num">{km(e.actualDistanceKm, 3)}</td>
                        <td className="text-end num d-none d-md-table-cell">{thb(e.ratePerKm)}</td>
                        <td className="text-end num fw-semibold">{thb(e.totalAmount)}</td>
                        <td><ExpenseBadge status={e.status} /></td>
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
