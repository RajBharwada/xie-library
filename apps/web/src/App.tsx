import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';

const appRoutes = [
  { path: '/login', title: 'Login' },
  { path: '/login/verify', title: 'Verify Login' },
  { path: '/login/totp', title: 'Two-Factor Authentication' },
  { path: '/kiosk', title: 'Library Kiosk' },
  { path: '/dashboard', title: 'Dashboard' },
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
    <main>
      <h1>{title}</h1>
      <p>This page is under development.</p>
      <nav>
        {appRoutes.map((route) => (
          <Link key={route.path} to={route.path}>
            {route.title}
          </Link>
        ))}
      </nav>
    </main>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {appRoutes.map((route) => (
          <Route
            key={route.path}
            path={route.path}
            element={<PlaceholderPage title={route.title} />}
          />
        ))}
        <Route path="*" element={<PlaceholderPage title="Page Not Found" />} />
      </Routes>
    </BrowserRouter>
  );
}
