import type { ReactNode } from 'react';
import { errorMessage } from '../services/api';
import { EXPENSE_STATUS, TRIP_STATUS } from '../utils/format';
import type { ExpenseStatus, TripStatus } from '../types';

export function Loading({ label = 'กำลังโหลด…' }: { label?: string }) {
  return (
    <div className="d-flex align-items-center gap-2 text-secondary py-4 justify-content-center" role="status">
      <span className="spinner-border spinner-border-sm" aria-hidden="true" />
      {label}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="alert alert-danger d-flex align-items-center justify-content-between gap-2" role="alert">
      <span><i className="bi bi-exclamation-triangle me-2" />{errorMessage(error)}</span>
      {onRetry && <button className="btn btn-sm btn-outline-danger" onClick={onRetry}>ลองใหม่</button>}
    </div>
  );
}

export function Empty({ icon = 'inbox', children }: { icon?: string; children: ReactNode }) {
  return (
    <div className="text-center text-secondary py-5">
      <i className={`bi bi-${icon} fs-1 d-block mb-2`} aria-hidden="true" />
      {children}
    </div>
  );
}

/** Loading / error / empty / content, in one place. */
export function AsyncView<T>({ state, empty, isEmpty, children }: {
  state: { data: T | null; error: unknown; loading: boolean; reload: () => void };
  empty?: ReactNode;
  isEmpty?: (d: T) => boolean;
  children: (d: T) => ReactNode;
}) {
  if (state.error) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (state.loading && state.data === null) return <Loading />;
  if (state.data === null) return null;
  if (empty && isEmpty?.(state.data)) return <Empty>{empty}</Empty>;
  return <>{children(state.data)}</>;
}

export function TripBadge({ status }: { status: TripStatus }) {
  const s = TRIP_STATUS[status];
  return <span className={`badge text-bg-${s.color}`}>{s.label}</span>;
}

export function ExpenseBadge({ status }: { status: ExpenseStatus }) {
  const s = EXPENSE_STATUS[status];
  return <span className={`badge text-bg-${s.color}`}>{s.label}</span>;
}

export function StatCard({ label, value, icon, hint, tone = 'primary' }: { label: string; value: ReactNode; icon: string; hint?: ReactNode; tone?: string }) {
  return (
    <div className="card h-100">
      <div className="card-body d-flex gap-3 align-items-start">
        <div className={`rounded-3 bg-${tone} bg-opacity-10 text-${tone} d-flex align-items-center justify-content-center flex-shrink-0`} style={{ width: 44, height: 44 }}>
          <i className={`bi bi-${icon} fs-5`} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="stat-label">{label}</div>
          <div className="stat-value text-truncate">{value}</div>
          {hint && <div className="small text-secondary">{hint}</div>}
        </div>
      </div>
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
      <h1 className="h4 mb-0">{title}</h1>
      {children && <div className="d-flex align-items-center gap-2 flex-wrap no-print">{children}</div>}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="d-flex align-items-center justify-content-between mt-3 no-print" aria-label="pagination">
      <button className="btn btn-outline-secondary btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <i className="bi bi-chevron-left" /> ก่อนหน้า
      </button>
      <span className="small text-secondary">หน้า {page} / {pages} ({total} รายการ)</span>
      <button className="btn btn-outline-secondary btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        ถัดไป <i className="bi bi-chevron-right" />
      </button>
    </nav>
  );
}

/** Inline success/error feedback for actions. */
export function Feedback({ msg }: { msg: { type: 'success' | 'danger' | 'warning'; text: string } | null }) {
  if (!msg) return null;
  return <div className={`alert alert-${msg.type} py-2`} role={msg.type === 'danger' ? 'alert' : 'status'}>{msg.text}</div>;
}
