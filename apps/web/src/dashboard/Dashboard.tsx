import { lazy, Suspense } from 'react';

import './Dashboard.css';

const DevelopmentDashboard = import.meta.env.DEV
  ? lazy(() => import('./dev/DevelopmentDashboard'))
  : null;

export default function Dashboard() {
  if (!import.meta.env.DEV || !DevelopmentDashboard) {
    return (
      <main className="dashboard dashboard-unavailable">
        <div className="dashboard-header">
          <div>
            <h1>Analytics Unavailable</h1>
            <p>
              Library analytics will be available once the production backend integration is
              enabled.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <Suspense fallback={<p>Loading development dashboard...</p>}>
      <DevelopmentDashboard />
    </Suspense>
  );
}
