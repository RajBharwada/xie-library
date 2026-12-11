import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from './components/AppLayout';
import AnalyticsPage from './dashboard/Dashboard';
import NotFound from './components/NotFound';
import ManualEntryDashboard from './dashboard/ManualEntryDashboard';

const appRoutes = [
  { path: '/login', title: 'Login' },
  { path: '/login/verify', title: 'Verify Login' },
  { path: '/login/totp', title: 'Two-Factor Authentication' },
  { path: '/kiosk', title: 'Library Kiosk' },
  { path: '/dashboard', title: 'Dashboard' },
  { path: '/analytics', title: 'Analytics' },
  { path: '/people', title: 'People' },
  { path: '/admin', title: 'Administration' },
  { path: '/admin/settings', title: 'Settings' },
  { path: '/admin/staff', title: 'Staff Management' },
  { path: '/admin/devices', title: 'Device Management' },
  { path: '/admin/audit', title: 'Audit Logs' },
  { path: '/403', title: 'Access Denied' },
];

function PlaceholderPage({ title }: { title: string }) {
  return (
    <section>
      <h1>{title}</h1>
      <p>This page is under development.</p>
    </section>
  );
}

const layoutRoutes = [
  '/dashboard',
  '/analytics',
  '/people',
  '/admin',
  '/admin/settings',
  '/admin/staff',
  '/admin/devices',
  '/admin/audit',
];

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />

        <Route element={<AppLayout />}>
          {appRoutes
            .filter((route) => layoutRoutes.includes(route.path))
            .map((route) => (
              <Route
                key={route.path}
                path={route.path}
                element={
                  route.path === '/analytics' ? (
                    <AnalyticsPage />
                  ) : route.path === '/dashboard' ? (
                    <ManualEntryDashboard />
                  ) : (
                    <PlaceholderPage title={route.title} />
                  )
                }
              />
            ))}
        </Route>

        {appRoutes
          .filter((route) => !layoutRoutes.includes(route.path))
          .map((route) => (
            <Route
              key={route.path}
              path={route.path}
              element={<PlaceholderPage title={route.title} />}
            />
          ))}

        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  );
}
