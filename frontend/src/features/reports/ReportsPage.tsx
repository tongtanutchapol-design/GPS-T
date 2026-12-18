import { useState } from 'react';
import { api, buildQuery } from '../../services/api';
import { useApi } from '../../hooks/useApi';
import { AsyncView, ExpenseBadge, PageHeader } from '../../components/ui';
import { BarChart } from '../../components/BarChart';
import { TripFilters, emptyFilter, type TripFilter } from '../trips/TripHistoryPage';
import { date, km, thb } from '../../utils/format';
import type { ExpenseStatus, PeriodReport } from '../../types';

type Tab = 'daily' | 'weekly' | 'monthly' | 'yearly';
const TABS: { key: Tab; label: string; type: 'day' | 'week' | 'month' | 'year' }[] = [
  { key: 'daily', label: 'รายวัน', type: 'day' },
  { key: 'weekly', label: 'รายสัปดาห์', type: 'week' },
  { key: 'monthly', label: 'รายเดือน', type: 'month' },
  { key: 'yearly', label: 'รายปี', type: 'year' },
];

/** Week label from its Monday (YYYY-MM-DD): "14 ธ.ค. – 20 ธ.ค. 2569". */
function weekRange(monday: string) {
  const mon = new Date(`${monday}T00:00:00+07:00`);
  const sun = new Date(mon.getTime() + 6 * 86_400_000);
  return `${mon.toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' })} – ${date(sun.toISOString())}`;
}

interface VehicleRow { vehicleId: number; vehicleName: string; licensePlate: string; trips: number; distanceKm: string; expenseAmount: string }
interface ExpenseRow { status: ExpenseStatus; expenses: number; distanceKm: string; amount: string }

export default function ReportsPage() {
  const [tab, setTab] = useState<Tab>('weekly'); // reimbursement is summarised every 7 days
  const [filter, setFilter] = useState<TripFilter>({ ...emptyFilter, from: `${new Date().getFullYear()}-01-01` });
  const q = { from: filter.from, to: filter.to, vehicleId: filter.vehicleId, status: filter.status };
  const period = useApi((signal) => api.get<PeriodReport>(`/reports/${tab}`, q, signal), [tab, filter]);
  const vehicles = useApi((signal) => api.get<{ vehicles: VehicleRow[] }>('/reports/mileage', q, signal), [filter]);
  const expenses = useApi((signal) => api.get<{ byStatus: ExpenseRow[] }>('/reports/expense', q, signal), [filter]);
  const type = TABS.find((t) => t.key === tab)!.type;

  return (
    <>
      <PageHeader title="Reports">
        <div className="dropdown">
          <a className="btn btn-outline-secondary" href={`/api/reports/export${buildQuery({ type, ...q })}`}><i className="bi bi-download me-1" />CSV {TABS.find((t) => t.key === tab)!.label}</a>
        </div>
        <a className="btn btn-outline-secondary" href={`/api/reports/export${buildQuery({ type: 'trips', ...q })}`}><i className="bi bi-download me-1" />CSV ทริป</a>
        <a className="btn btn-outline-secondary" href={`/api/reports/export${buildQuery({ type: 'expenses', from: q.from, to: q.to, vehicleId: q.vehicleId })}`}><i className="bi bi-download me-1" />CSV ค่าเบิก</a>
        <button className="btn btn-outline-secondary" onClick={() => window.print()}><i className="bi bi-printer me-1" />พิมพ์</button>
      </PageHeader>
      <div className="d-none d-print-block mb-2 small">ช่วง {filter.from || 'เริ่มต้น'} ถึง {filter.to || 'ปัจจุบัน'}</div>
      <TripFilters value={filter} onChange={setFilter} showSearch={false} />

      <ul className="nav nav-pills mb-3 no-print">
        {TABS.map((t) => (
          <li className="nav-item" key={t.key}><button className={`nav-link ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>{t.label}</button></li>
        ))}
      </ul>

      <AsyncView state={period}>
        {(r) => (
          <div className="row g-3 mb-3">
            <div className="col-lg-6">
              <div className="card card-body h-100">
                <BarChart title={`ระยะทาง (Actual KM) ${TABS.find((t) => t.key === tab)!.label}`} unit="km"
                  bars={r.rows.map((x) => ({ key: x.period, label: x.period.slice(type === 'day' || type === 'week' ? 5 : 0), value: Number(x.distanceKm), display: km(x.distanceKm) }))} />
              </div>
            </div>
            <div className="col-lg-6">
              <div className="card card-body h-100">
                <BarChart title={`ค่าเบิก ${TABS.find((t) => t.key === tab)!.label}`} unit="THB"
                  bars={r.rows.map((x) => ({ key: x.period, label: x.period.slice(type === 'day' || type === 'week' ? 5 : 0), value: Number(x.expenseAmount), display: thb(x.expenseAmount) }))} />
              </div>
            </div>
            <div className="col-12">
              <div className="card">
                <div className="table-responsive">
                  <table className="table table-sm mb-0 align-middle">
                    <thead><tr><th>ช่วง</th><th className="text-end">เที่ยว</th><th className="text-end">Actual KM</th><th className="text-end">ค่าเบิก (ไม่รวมยกเลิก)</th><th className="text-end">บันทึกแล้ว</th></tr></thead>
                    <tbody>
                      {r.rows.length === 0 && <tr><td colSpan={5} className="text-center text-secondary py-3">ไม่มีข้อมูลในช่วงนี้</td></tr>}
                      {r.rows.map((x) => (
                        <tr key={x.period}><td>{type === 'week' ? weekRange(x.period) : x.period}</td><td className="text-end num">{x.trips}</td><td className="text-end num">{km(x.distanceKm, 3)}</td><td className="text-end num">{thb(x.expenseAmount)}</td><td className="text-end num">{thb(x.recordedAmount)}</td></tr>
                      ))}
                    </tbody>
                    <tfoot className="fw-semibold"><tr><td>รวม</td><td className="text-end num">{r.totals.trips}</td><td className="text-end num">{km(r.totals.distanceKm, 3)}</td><td className="text-end num">{thb(r.totals.expenseAmount)}</td><td className="text-end num">{thb(r.totals.recordedAmount)}</td></tr></tfoot>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}
      </AsyncView>

      <div className="row g-3">
        <div className="col-lg-7">
          <div className="card">
            <div className="card-header bg-transparent fw-semibold">สรุปตามรถ (Vehicle Summary)</div>
            <AsyncView state={vehicles} isEmpty={(d) => d.vehicles.length === 0} empty="ไม่มีข้อมูล">
              {(d) => (
                <div className="table-responsive">
                  <table className="table table-sm mb-0">
                    <thead><tr><th>รถ</th><th className="text-end">เที่ยว</th><th className="text-end">Actual KM</th><th className="text-end">ค่าเบิก</th></tr></thead>
                    <tbody>{d.vehicles.map((v) => <tr key={v.vehicleId}><td>{v.vehicleName} <span className="text-secondary small">{v.licensePlate}</span></td><td className="text-end num">{v.trips}</td><td className="text-end num">{km(v.distanceKm)}</td><td className="text-end num">{thb(v.expenseAmount)}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </AsyncView>
          </div>
        </div>
        <div className="col-lg-5">
          <div className="card">
            <div className="card-header bg-transparent fw-semibold">สรุปค่าเบิก (Expense Summary)</div>
            <AsyncView state={expenses} isEmpty={(d) => d.byStatus.length === 0} empty="ไม่มีรายการค่าเบิก">
              {(d) => (
                <table className="table table-sm mb-0">
                  <thead><tr><th>สถานะ</th><th className="text-end">รายการ</th><th className="text-end">KM</th><th className="text-end">ยอด</th></tr></thead>
                  <tbody>{d.byStatus.map((s) => <tr key={s.status}><td><ExpenseBadge status={s.status} /></td><td className="text-end num">{s.expenses}</td><td className="text-end num">{km(s.distanceKm)}</td><td className="text-end num">{thb(s.amount)}</td></tr>)}</tbody>
                </table>
              )}
            </AsyncView>
          </div>
        </div>
      </div>
    </>
  );
}
