import { lazy, Suspense } from 'react';

import './ManualEntryDashboard.css';

const DevelopmentManualEntryDashboard = import.meta.env.DEV
  ? lazy(() => import('./dev/DevelopmentManualEntryDashboard'))
  : null;

export default function ManualEntryDashboard() {
  if (!import.meta.env.DEV || !DevelopmentManualEntryDashboard) {
    return (
      <main className="manual-dashboard manual-dashboard-unavailable">
        <div className="manual-dashboard-header">
          <div>
            <h1>Manual Entry Unavailable</h1>
            <p>
              Attendance entry is currently unavailable until the production backend integration is
              enabled.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <Suspense fallback={<p>Loading development manual-entry dashboard...</p>}>
      <DevelopmentManualEntryDashboard />
    </Suspense>
  );
}
