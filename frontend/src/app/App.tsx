import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes, Navigate } from 'react-router-dom';
import { AuthProvider, RequireAuth } from './auth';
import AppLayout from '../layouts/AppLayout';
import { Loading } from '../components/ui';
import { LoginPage, RegisterPage } from '../features/auth/AuthPages';

const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage'));
const TrackingPage = lazy(() => import('../features/trips/TrackingPage'));
const TripHistoryPage = lazy(() => import('../features/trips/TripHistoryPage'));
const TripDetailPage = lazy(() => import('../features/trips/TripDetailPage'));
const TripMapPage = lazy(() => import('../features/trips/TripMapPage'));
const ExpenseListPage = lazy(() => import('../features/expenses/ExpenseListPage'));
const ExpenseDetailPage = lazy(() => import('../features/expenses/ExpenseDetailPage'));
const ReportsPage = lazy(() => import('../features/reports/ReportsPage'));
const VehiclesPage = lazy(() => import('../features/vehicles/VehiclesPage'));
const ProfilePage = lazy(() => import('../features/auth/ProfilePage'));
const SettingsPage = lazy(() => import('../features/settings/SettingsPage'));
const AdminSettingsPage = lazy(() => import('../features/settings/AdminSettingsPage'));

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
              <Route index element={<DashboardPage />} />
              <Route path="track" element={<TrackingPage />} />
              <Route path="trips" element={<TripHistoryPage />} />
              <Route path="trips/:id" element={<TripDetailPage />} />
              <Route path="trips/:id/map" element={<TripMapPage />} />
              <Route path="expenses" element={<ExpenseListPage />} />
              <Route path="expenses/:id" element={<ExpenseDetailPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="vehicles" element={<VehiclesPage />} />
              <Route path="profile" element={<ProfilePage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="admin" element={<RequireAuth admin><AdminSettingsPage /></RequireAuth>} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}
