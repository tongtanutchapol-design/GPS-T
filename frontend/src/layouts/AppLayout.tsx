import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import { useAuth } from '../app/auth';
import { useQueue, useTracker } from '../features/gps/useTracker';

const NAV = [
  { to: '/', icon: 'speedometer2', label: 'Dashboard', end: true },
  { to: '/track', icon: 'geo-alt', label: 'Start Trip' },
  { to: '/trips', icon: 'clock-history', label: 'Trip History' },
  { to: '/expenses', icon: 'receipt', label: 'Expenses' },
  { to: '/reports', icon: 'bar-chart', label: 'Reports' },
  { to: '/vehicles', icon: 'car-front', label: 'Vehicles' },
  { to: '/settings', icon: 'gear', label: 'Settings' },
];

export function StatusChips() {
  const t = useTracker();
  const { stats } = useQueue();
  const pending = (stats?.pendingPoints ?? 0) + (stats?.pendingActions ?? 0);
  const failed = (stats?.failedPoints ?? 0) + (stats?.failedActions ?? 0);
  return (
    <div className="d-flex gap-1 flex-wrap small" aria-live="polite">
      <span className={`badge rounded-pill text-bg-${t.online ? 'success' : 'secondary'}`}>
        <i className={`bi bi-${t.online ? 'wifi' : 'wifi-off'} me-1`} />{t.online ? 'ออนไลน์' : 'ออฟไลน์'}
      </span>
      {t.watching && (
        <span className="badge rounded-pill text-bg-primary"><i className="bi bi-broadcast me-1 pulse" />GPS กำลังบันทึก</span>
      )}
      {pending > 0 && <Link to="/settings" className="badge rounded-pill text-bg-warning text-decoration-none"><i className="bi bi-cloud-upload me-1" />รอซิงก์ {pending}</Link>}
      {failed > 0 && <Link to="/settings" className="badge rounded-pill text-bg-danger text-decoration-none"><i className="bi bi-exclamation-circle me-1" />ซิงก์ล้มเหลว {failed}</Link>}
    </div>
  );
}

export default function AppLayout() {
  const { user, logout } = useAuth();
  const t = useTracker();
  const [more, setMore] = useState(false);

  return (
    <div className="app-shell d-lg-flex">
      <aside className="app-sidebar border-end bg-body d-none d-lg-flex flex-column p-3">
        <Link to="/" className="d-flex align-items-center gap-2 mb-4 text-decoration-none text-body">
          <img src="/icons/favicon.svg" width={32} height={32} alt="" />
          <span className="fw-bold">Mileage Tracker</span>
        </Link>
        <nav className="nav flex-column gap-1">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="nav-link d-flex align-items-center gap-2">
              <i className={`bi bi-${n.icon}`} />{n.label}
            </NavLink>
          ))}
          {user?.role === 'ADMIN' && (
            <NavLink to="/admin" className="nav-link d-flex align-items-center gap-2"><i className="bi bi-shield-lock" />Admin Settings</NavLink>
          )}
        </nav>
        <div className="mt-auto pt-3 border-top">
          <NavLink to="/profile" className="nav-link d-flex align-items-center gap-2"><i className="bi bi-person-circle" />{user?.name}</NavLink>
          <button className="btn btn-link nav-link text-danger d-flex align-items-center gap-2" onClick={logout}><i className="bi bi-box-arrow-right" />ออกจากระบบ</button>
        </div>
      </aside>

      <div className="flex-grow-1 min-w-0">
        <header className="d-flex align-items-center justify-content-between gap-2 px-3 py-2 border-bottom bg-body sticky-top no-print">
          <Link to="/" className="d-lg-none fw-bold text-decoration-none text-body d-flex align-items-center gap-2">
            <img src="/icons/favicon.svg" width={26} height={26} alt="" />Mileage
          </Link>
          <StatusChips />
        </header>
        <main className="app-main container-fluid py-3" style={{ maxWidth: 1200 }}>
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav d-lg-none no-print" aria-label="เมนูหลัก">
        <NavLink to="/" end><i className="bi bi-speedometer2" />Dashboard</NavLink>
        <NavLink to="/trips"><i className="bi bi-clock-history" />History</NavLink>
        <NavLink to="/track" aria-label="Start Trip">
          <span className={`start-btn ${t.watching ? 'recording' : ''}`}><i className={`bi bi-${t.watching ? 'broadcast' : 'play-fill'}`} /></span>
        </NavLink>
        <NavLink to="/expenses"><i className="bi bi-receipt" />Expenses</NavLink>
        <button type="button" onClick={() => setMore(!more)} aria-expanded={more}><i className="bi bi-three-dots" />More</button>
      </nav>
      {more && (
        <div className="d-lg-none position-fixed start-0 end-0 bg-body border-top shadow p-2" style={{ bottom: 'calc(var(--mt-nav-h) + env(safe-area-inset-bottom))', zIndex: 1031 }} onClick={() => setMore(false)}>
          <div className="list-group list-group-flush">
            <Link className="list-group-item list-group-item-action" to="/reports"><i className="bi bi-bar-chart me-2" />Reports</Link>
            <Link className="list-group-item list-group-item-action" to="/vehicles"><i className="bi bi-car-front me-2" />Vehicles</Link>
            <Link className="list-group-item list-group-item-action" to="/settings"><i className="bi bi-gear me-2" />Settings</Link>
            <Link className="list-group-item list-group-item-action" to="/profile"><i className="bi bi-person-circle me-2" />{user?.name}</Link>
            {user?.role === 'ADMIN' && <Link className="list-group-item list-group-item-action" to="/admin"><i className="bi bi-shield-lock me-2" />Admin Settings</Link>}
            <button className="list-group-item list-group-item-action text-danger" onClick={logout}><i className="bi bi-box-arrow-right me-2" />ออกจากระบบ</button>
          </div>
        </div>
      )}
    </div>
  );
}
