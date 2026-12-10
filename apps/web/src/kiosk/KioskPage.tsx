import './KioskPage.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KioskScanResponse } from '@xie-library/shared';
import { scanLibraryId } from './kioskApi';

type ScreenState =
  | { status: 'IDLE' }
  | { status: 'PROCESSING' }
  | { status: 'ERROR' }
  | { status: KioskScanResponse['outcome']; response: KioskScanResponse };

export function KioskPage() {
  const [barcode, setBarcode] = useState('');
  const [screen, setScreen] = useState<ScreenState>({ status: 'IDLE' });
  const inputRef = useRef<HTMLInputElement>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSubmittingRef = useRef(false);

  const resetScreen = useCallback(() => {
    isSubmittingRef.current = false;
    resetTimerRef.current = null;
    setScreen({ status: 'IDLE' });
    setBarcode('');
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (screen.status === 'IDLE') {
      inputRef.current?.focus();
    }
  }, [screen.status]);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  function scheduleReset() {
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
    }

    resetTimerRef.current = setTimeout(resetScreen, 2000);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmittingRef.current || screen.status !== 'IDLE') return;

    isSubmittingRef.current = true;

    const scannedBarcode = barcode.trim();

    if (!scannedBarcode) {
      setScreen({ status: 'ERROR' });
      scheduleReset();
      return;
    }

    setScreen({ status: 'PROCESSING' });
    setBarcode('');

    try {
      const response = await scanLibraryId(scannedBarcode);
      setScreen({ status: response.outcome, response });
      scheduleReset();
    } catch {
      setScreen({ status: 'ERROR' });
      scheduleReset();
    }
  }

  const isResult = screen.status !== 'IDLE'
    && screen.status !== 'PROCESSING'
    && screen.status !== 'ERROR';

  const person =
    isResult && screen.response.outcome !== 'INVALID_ID'
      ? screen.response.person
      : undefined;

  return (
    <main className="kiosk-page">
      <header className="kiosk-header">
        <h1>XIE Library</h1>
        <p>Attendance Management System</p>
      </header>

      <section className="kiosk-scan-panel">
        {screen.status === 'IDLE' && (
          <>
            <div className="kiosk-icon" aria-hidden="true">▤</div>
            <h2>Scan Your Library ID</h2>
            <p className="kiosk-instruction">
              Place your library ID under the barcode scanner.
            </p>
          </>
        )}

        {screen.status === 'PROCESSING' && (
          <>
            <div className="kiosk-icon">⏳</div>
            <h2>Processing Scan...</h2>
            <p className="kiosk-instruction">Please wait.</p>
          </>
        )}

        {screen.status === 'WELCOME' && (
          <>
            <div className="kiosk-result-icon success">✓</div>
            <h2>WELCOME!</h2>
            <p>Entry recorded successfully.</p>
          </>
        )}

        {screen.status === 'GOODBYE' && (
          <>
            <div className="kiosk-result-icon success">✓</div>
            <h2>GOODBYE!</h2>
            <p>Exit recorded successfully.</p>
          </>
        )}

        {screen.status === 'INVALID_ID' && (
          <>
            <div className="kiosk-result-icon failure">✕</div>
            <h2>INVALID ID</h2>
            <p>This barcode is not recognized.</p>
          </>
        )}

        {screen.status === 'INACTIVE_ID' && (
          <>
            <div className="kiosk-result-icon warning">!</div>
            <h2>INACTIVE ID</h2>
            <p>This library ID is inactive.</p>
          </>
        )}

        {screen.status === 'ALREADY_LOGGED' && (
          <>
            <div className="kiosk-result-icon warning">!</div>
            <h2>ALREADY LOGGED</h2>
            <p>This scan was already recorded.</p>
          </>
        )}

        {screen.status === 'ERROR' && (
          <>
            <div className="kiosk-result-icon failure">✕</div>
            <h2>SCAN FAILED</h2>
            <p>Unable to process the scan. Please try again.</p>
          </>
        )}

        {person && (
          <div className="kiosk-person-details">
            <h3>{person.firstName}</h3>
            <p>{person.department}</p>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <label htmlFor="barcode-input">Library ID Barcode</label>
          <input
            ref={inputRef}
            id="barcode-input"
            type="text"
            value={barcode}
            onChange={(event) => setBarcode(event.target.value)}
            placeholder="Waiting for scanner..."
            autoComplete="off"
            autoFocus
            disabled={screen.status === 'PROCESSING' || isResult}
          />
          <button
            type="submit"
            disabled={screen.status === 'PROCESSING' || isResult}
          >
            Submit Scan
          </button>
        </form>

        <p className="kiosk-status" aria-live="polite">
          {screen.status === 'IDLE' && 'Waiting for barcode scan...'}
          {screen.status === 'PROCESSING' && 'Contacting attendance server...'}
          {isResult && 'Returning to scanner shortly...'}
          {screen.status === 'ERROR' && 'Please scan again.'}
        </p>
      </section>

      <footer className="kiosk-footer">
        XIE Library Attendance System
      </footer>
    </main>
  );
}
