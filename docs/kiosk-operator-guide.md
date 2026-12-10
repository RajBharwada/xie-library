# Kiosk Operator Guide

## 1. Purpose

The kiosk is intended to record library attendance by scanning a student's or faculty member's library ID barcode.

This guide describes the current kiosk interface and the intended attendance workflow.

> **Development status:** The kiosk is under development. The frontend screen and scan decision logic exist, but the database-backed attendance service and complete application integration are not finished. Do not use this version to record official attendance.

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

## 4. Attendance modes

The system is designed to support two administrator-configured modes. Visitors must not choose the mode themselves.

### ENTRY_ONLY

- A valid scan records an entry.
- Visitors do not need to scan again when leaving.
- Repeated entry scans for the same person within 10 minutes are treated as duplicates.
- A scheduled end-of-day process is intended to close attendance records that remain open.

### ENTRY_EXIT

- The first valid scan records entry and displays WELCOME.
- The next valid scan records exit and displays GOODBYE.
- Repeating the same action within 60 seconds is treated as a duplicate.
- A legitimate exit shortly after entry must still be allowed.

**Important:** These rules currently exist in the backend decision logic, but they are not yet connected to a live database-backed attendance service. The end-of-day closing process is also pending.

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

The following items are not yet complete:

- Database-backed student and faculty lookup.
- Database-backed attendance recording and duplicate protection.
- Registration of the kiosk route in the main API application.
- Administrator configuration for the attendance mode.
- Automatic end-of-day attendance closing.
- Offline scan queue and safe synchronization after connectivity returns.
- Physical barcode scanner acceptance testing.
- Full deployment and production verification.

## 8. Support information

For development or operational issues, report:

- Date and approximate time of the issue.
- Kiosk device and browser.
- Whether the scanner typed the barcode into the input field.
- The message displayed by the kiosk.
- Whether the network connection was available.

Do not include actual student or faculty barcode values in issue reports.
