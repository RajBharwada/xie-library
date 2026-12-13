# Kiosk Operator Guide

## 1. Purpose

The kiosk is intended to record library attendance by scanning a student's or faculty member's library ID barcode.

This guide describes the current kiosk interface and the intended attendance workflow.

> **Development status:** The kiosk React component, API client, offline queue, and synchronization worker have been implemented and tested independently. However, the integrated `/kiosk` route is currently a placeholder. Database-backed attendance, production kiosk authentication, credential provisioning, production route registration, and authenticated production synchronization remain pending. Do not use this version to record official attendance.

## 2. Kiosk screen

The kiosk screen is designed for a keyboard-wedge barcode scanner. Such a scanner types the barcode into the focused input field and sends Enter after the scan.

The screen currently supports these states:

| Screen state   | Meaning                                                |
| -------------- | ------------------------------------------------------ |
| Idle           | Waiting for a barcode                                  |
| Processing     | Sending the scanned barcode to the API                 |
| WELCOME        | Entry was accepted                                     |
| GOODBYE        | Exit was accepted                                      |
| INVALID ID     | The barcode was not found                              |
| INACTIVE ID    | The person exists but is inactive                      |
| ALREADY LOGGED | The same attendance action was recently recorded       |
| SCAN FAILED    | The API request failed or returned an invalid response |

When a successful response contains person details, the screen displays only the person's first name and department.

The screen is designed to return to its idle state after approximately two seconds.

## 3. Basic scanning procedure

Once the kiosk is connected to a working application and attendance service:

1. Keep the kiosk screen open.
2. Make sure the barcode input field is focused.
3. Ask the visitor to present their library ID barcode.
4. Scan the barcode using the connected scanner.
5. Wait for the result displayed on the screen.
6. If the screen displays WELCOME or GOODBYE, follow the configured attendance mode.
7. If an error or warning appears, do not assume attendance was recorded. Follow the institution's manual attendance procedure until the issue is resolved.

### Offline scanning and synchronization

When the kiosk component is available:

1. A submitted scan is saved to the browser's local IndexedDB queue before network transmission.
2. If the browser is offline, the screen displays `OFFLINE — SCAN SAVED`.
3. This message confirms local storage only. It does not confirm attendance.
4. Restoring the internet connection does not automatically start synchronization.
5. A subsequent scan while online can trigger the synchronization worker to process eligible pending scans.
6. The in-flight guard attempts to prevent older scans from being overtaken, but currently relies on lexicographic timestamp comparison. Variable fractional-second precision can make this differ from chronological order; precision-safe ordering is pending canonical shared-comparator integration.
7. Authentication failures block further synchronization until credentials are restored.
8. Do not clear browser storage or delete the kiosk's local data while scans are pending.

If a scan remains pending, contact the project administrator. Do not assume it has been recorded by the attendance service.

## 4. Attendance modes

The system supports two administrator-configured modes. Visitors must not choose the mode themselves.

### ENTRY_ONLY

- A valid scan records an entry.
- Visitors do not need to scan again when leaving.
- Repeated scans are checked against the last successful attendance-changing action, regardless of its previous action.
- The default duplicate window is 600 seconds (10 minutes).
- The duplicate window is configurable from 1 to 86400 seconds.
- ENTRY_ONLY visits do not require exit scans.
- Automatic closure does not apply to ENTRY_ONLY visits.

### ENTRY_EXIT

- The first valid scan records entry and displays WELCOME.
- A subsequent valid scan records exit and displays GOODBYE, subject to duplicate protection.
- Duplicate protection applies regardless of the previous attendance action.
- The default duplicate window is 60 seconds.
- The duplicate window is configurable from 1 to 86400 seconds.
- Under the proposed policy, an exit scan within the duplicate window after entry is rejected. This policy remains subject to librarian approval.

### Automatic closure

Automatic closure applies exclusively to open ENTRY_EXIT visits.

When an eligible visit is automatically closed:

- `auto_closed` is set to `true`.
- `exit_at` remains `NULL`.
- The visit is excluded from duration calculations.
- The original attendance history is preserved.

Automatic closure is a separate backend responsibility and is not implemented by the kiosk decision engine.

**Important:** These rules describe the agreed attendance behaviour. Database-backed persistence, production authentication, and automatic closure are still pending integration.

## 5. Handling messages

| Message        | Operator response                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------- |
| WELCOME        | Entry accepted by the connected service.                                                            |
| GOODBYE        | Exit accepted by the connected service.                                                             |
| INVALID ID     | Ask the visitor to check their ID or contact the library administrator.                             |
| INACTIVE ID    | Refer the visitor to the library administrator.                                                     |
| ALREADY LOGGED | Avoid repeatedly scanning. Check the attendance record once the administrative system is available. |
| SCAN FAILED    | Check the kiosk's network and application status. Do not assume the scan was saved.                 |

## 6. Important operating precautions

- Do not share or display barcode values unnecessarily.
- Do not manually alter attendance records without authorization.
- Do not repeatedly scan an ID when the kiosk is processing a request.
- Do not treat a displayed result as an official record until the backend integration has been tested.
- If the kiosk stops responding, report the issue to the project administrator.
- Use the institution's approved manual attendance process if the kiosk is unavailable.

## 7. Features still pending

The following production capabilities are not yet complete:

- Database-backed student and faculty lookup.
- Database-backed attendance recording and concurrency-safe duplicate protection.
- Registration of the kiosk route in the main API application.
- Production kiosk authentication and credential provisioning.
- Administrator configuration connected to persistent settings.
- Automatic closure of eligible ENTRY_EXIT visits.
- Authenticated production synchronization of queued scans.
- Physical barcode scanner acceptance testing.
- Full deployment and production verification.

The offline queue and synchronization worker have been implemented and tested independently. Their implementation does not mean production synchronization is enabled.

## 8. Support information

For development or operational issues, report:

- Date and approximate time of the issue.
- Kiosk device and browser.
- Whether the scanner typed the barcode into the input field.
- The message displayed by the kiosk.
- Whether the network connection was available.

Do not include actual student or faculty barcode values in issue reports.

For offline or synchronization issues, also report:

- Whether the scan was displayed as locally saved.
- Whether the browser was offline at the time.
- Whether connectivity was subsequently restored.
- Whether the pending scan count was displayed.

Never include device tokens or authentication credentials in issue reports.
