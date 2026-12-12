import { useState } from 'react';
import { Users, UserRound, GraduationCap, BriefcaseBusiness } from 'lucide-react';

import '../Dashboard.css';

import SummaryCard from '../components/SummaryCard';
import LibraryEntryFilters from '../components/LibraryEntryFilters';

import { getDemoDashboardData } from './demoDataAdapter';
import { calculateLibraryEntrySummary } from '../data/analytics';
import { filterLibraryEntries } from '../data/filters';
import type { DashboardFilters } from '../data/types';

const initialFilters: DashboardFilters = {
  startDate: '',
  endDate: '',
  department: 'All',
  personType: 'All',
};

export default function DevelopmentDashboard() {
  const [filters, setFilters] = useState<DashboardFilters>(initialFilters);

  const { people, entries } = getDemoDashboardData();

  const filteredEntries = filterLibraryEntries(entries, people, filters);

  const summary = calculateLibraryEntrySummary(filteredEntries, people);

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div>
          <h1>Library Dashboard</h1>
          <p>Library entry activity and usage overview</p>
        </div>
      </div>

      <div className="demo-warning">
        DEMO DATA - These are synthetic records, not actual attendance.
      </div>

      <section className="dashboard-summary">
        <SummaryCard
          title="Total Entries"
          value={summary.totalEntries}
          icon={<Users size={24} />}
          description="Recorded demo entry scans"
        />

        <SummaryCard
          title="Unique Visitors"
          value={summary.uniqueVisitors}
          icon={<UserRound size={24} />}
          description="Distinct people with a demo entry"
        />

        <SummaryCard
          title="Student Entries"
          value={summary.studentEntries}
          icon={<GraduationCap size={24} />}
          description="Demo entry scans by students"
        />

        <SummaryCard
          title="Faculty Entries"
          value={summary.facultyEntries}
          icon={<BriefcaseBusiness size={24} />}
          description="Demo entry scans by faculty"
        />
      </section>

      <LibraryEntryFilters filters={filters} onFiltersChange={setFilters} />

      <section className="dashboard-charts">
        {/* Library analytics charts will be added here */}
      </section>
    </div>
  );
}
