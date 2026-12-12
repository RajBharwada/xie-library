import { useState } from 'react';
import { Plus, Search, Clock } from 'lucide-react';

import '../ManualEntryDashboard.css';

import { getDemoDashboardData } from './demoDataAdapter';
import type { PersonType } from '../data/types';

type EntryFilter = 'All' | PersonType;

interface ManualEntryRecord {
  id: string;
  enteredIdentifier: string;
  personId: string;
  name: string;
  personType: PersonType;
  department: string;
  appendedAt: string;
}

export default function DevelopmentManualEntryDashboard() {
  const [identifier, setIdentifier] = useState('');
  const [entries, setEntries] = useState<ManualEntryRecord[]>([]);
  const [filter, setFilter] = useState<EntryFilter>('All');
  const [error, setError] = useState('');

  const { people } = getDemoDashboardData();

  function handleAppend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const enteredValue = identifier.trim();

    if (!enteredValue) {
      setError('Please enter a Student ID, Faculty ID or barcode.');
      return;
    }

    const person = people.find(
      (item) => item.institutionalId === enteredValue || item.barcode === enteredValue,
    );

    if (!person) {
      setError('No matching student or faculty record was found.');
      return;
    }

    const newEntry: ManualEntryRecord = {
      id: `${Date.now()}-${entries.length}`,
      enteredIdentifier: enteredValue,
      personId: person.id,
      name: person.name,
      personType: person.personType,
      department: person.department,
      appendedAt: new Date().toLocaleString(),
    };

    setEntries((currentEntries) => [newEntry, ...currentEntries]);
    setIdentifier('');
    setError('');
  }

  const filteredEntries = entries.filter(
    (entry) => filter === 'All' || entry.personType === filter,
  );

  return (
    <div className="manual-dashboard">
      <div className="manual-dashboard-header">
        <div>
          <h1>Dashboard</h1>
          <p>Manually record library entries when barcode scanning is unavailable.</p>
        </div>
      </div>

      <div className="demo-warning" role="status">
        DEMO MODE - All records created here are temporary synthetic records. They are not actual
        attendance and are not saved to the backend.
      </div>

      <section className="manual-entry-card">
        <div className="manual-section-heading">
          <div className="manual-heading-icon">
            <Plus size={21} />
          </div>

          <div>
            <h2>Append Library Entry</h2>
            <p>Enter a Student ID, Faculty ID or barcode.</p>
          </div>
        </div>

        <form onSubmit={handleAppend} className="manual-entry-form">
          <label htmlFor="person-identifier">Student / Faculty ID or Barcode</label>

          <div className="manual-entry-input-group">
            <input
              id="person-identifier"
              type="text"
              value={identifier}
              onChange={(event) => {
                setIdentifier(event.target.value);
                setError('');
              }}
              placeholder="Enter ID or barcode"
              autoComplete="off"
            />

            <button type="submit">
              <Plus size={18} />
              Append
            </button>
          </div>

          {error && (
            <p className="manual-entry-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </section>

      <section className="manual-entry-list-card">
        <div className="manual-list-header">
          <div>
            <h2>Temporary Demo Entries</h2>
            <p>{filteredEntries.length} temporary records displayed</p>
          </div>

          <div className="manual-filter">
            <label htmlFor="entry-type-filter">Filter:</label>
            <select
              id="entry-type-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value as EntryFilter)}
            >
              <option value="All">All</option>
              <option value="Student">Students</option>
              <option value="Faculty">Faculty</option>
            </select>
          </div>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="manual-empty-state">
            <Search size={30} />
            <p>No demo entries to display.</p>
            <span>Temporary entries will appear here after you append an ID.</span>
          </div>
        ) : (
          <div className="manual-table-wrapper">
            <table className="manual-entry-table">
              <thead>
                <tr>
                  <th>Entered ID / Barcode</th>
                  <th>Name</th>
                  <th>Person Type</th>
                  <th>Department</th>
                  <th>Entry Time</th>
                </tr>
              </thead>

              <tbody>
                {filteredEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.enteredIdentifier}</td>
                    <td>{entry.name}</td>
                    <td>
                      <span
                        className={`person-type-badge ${
                          entry.personType === 'Student' ? 'student-badge' : 'faculty-badge'
                        }`}
                      >
                        {entry.personType}
                      </span>
                    </td>
                    <td>{entry.department}</td>
                    <td>
                      <span className="entry-time">
                        <Clock size={14} />
                        {entry.appendedAt}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
