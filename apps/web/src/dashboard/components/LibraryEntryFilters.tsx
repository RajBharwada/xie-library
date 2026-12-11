import type { DashboardFilters } from '../data/types';

interface LibraryEntryFiltersProps {
  filters: DashboardFilters;
  onFiltersChange: (filters: DashboardFilters) => void;
}

export default function LibraryEntryFilters({
  filters,
  onFiltersChange,
}: LibraryEntryFiltersProps) {
  const updateFilter = (key: keyof DashboardFilters, value: string) => {
    onFiltersChange({
      ...filters,
      [key]: value,
    });
  };

  const resetFilters = () => {
    onFiltersChange({
      startDate: '',
      endDate: '',
      department: 'All',
      personType: 'All',
    });
  };

  return (
    <section className="library-entry-filters">
      <div className="filters-header">
        <div>
          <h2>Library Entry Filters</h2>
          <p>Filter library visits by date, department, and person type</p>
        </div>

        <button type="button" onClick={resetFilters} className="reset-filters">
          Reset Filters
        </button>
      </div>

      <div className="filters-grid">
        <label className="filter-field">
          <span>Start Date</span>
          <input
            type="date"
            value={filters.startDate}
            max={filters.endDate || undefined}
            onChange={(event) => updateFilter('startDate', event.target.value)}
          />
        </label>

        <label className="filter-field">
          <span>End Date</span>
          <input
            type="date"
            value={filters.endDate}
            min={filters.startDate || undefined}
            onChange={(event) => updateFilter('endDate', event.target.value)}
          />
        </label>

        <label className="filter-field">
          <span>Department</span>
          <select
            value={filters.department}
            onChange={(event) => updateFilter('department', event.target.value)}
          >
            <option value="All">All</option>
            <option value="Computer Engineering">Computer Engineering (CE)</option>
            <option value="Computer Science and Engineering">
              Computer Science and Engineering (CSE)
            </option>
            <option value="Information Technology">Information Technology (IT)</option>
            <option value="Electronics and Computer Engineering">
              Electronics and Computer Engineering (ECE)
            </option>
          </select>
        </label>

        <label className="filter-field">
          <span>Person Type</span>
          <select
            value={filters.personType}
            onChange={(event) => updateFilter('personType', event.target.value)}
          >
            <option value="All">Everyone</option>
            <option value="Student">Students</option>
            <option value="Faculty">Faculty</option>
          </select>
        </label>
      </div>
    </section>
  );
}
