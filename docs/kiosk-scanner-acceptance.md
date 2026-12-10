# Kiosk Scanner Acceptance Checklist

## 1. Purpose

This checklist is used to verify that the library barcode scanner and kiosk interface work correctly together.

It covers scanner input, kiosk behaviour, attendance responses, error handling, and the attendance rules.

> **Current status:** Frontend component and API-client tests exist. Physical scanner testing and live attendance testing have not yet been completed. Backend integration is required before the attendance-related checks can pass.

## 2. Test setup

Record the test environment before starting.

| Item                          | Details                |
| ----------------------------- | ---------------------- |
| Test date                     |                        |
| Tester                        |                        |
| Kiosk device                  |                        |
| Operating system              |                        |
| Browser                       |                        |
| Scanner make/model            |                        |
| Scanner configuration         | Keyboard-wedge / Other |
| Application version or commit |                        |
| Backend connected             | Yes / No               |

Use test IDs and test records only. Never use real student or faculty records for development acceptance testing without authorization.

## 3. Scanner input checks

These checks can be performed once the kiosk screen is available in the integrated application.

| No. | Test                                                                              | Expected result                                                        | Status     |
| --- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------- |
| 1   | Open the kiosk screen                                                             | The idle screen appears.                                               | Not tested |
| 2   | Open the kiosk screen                                                             | Barcode input receives focus automatically.                            | Not tested |
| 3   | Scan a valid test barcode                                                         | Scanner text appears in the input field.                               | Not tested |
| 4   | Scan a barcode configured to send Enter                                           | The kiosk submits the scan.                                            | Not tested |
| 5   | Scan a barcode containing leading or trailing spaces, if supported by the scanner | Input is handled according to the barcode format and validation rules. | Not tested |
| 6   | Scan without pressing any additional keyboard key                                 | The scanner's configured scan-ending behaviour works as expected.      | Not tested |
| 7   | Complete a scan and wait for the result to reset                                  | The kiosk returns to its idle state after approximately two seconds.   | Not tested |
| 8   | Complete a scan and immediately prepare another scan                              | The input is ready for the next barcode after reset.                   | Not tested |

## 4. Response display checks

These checks require a working backend service or controlled test responses.

| No. | Test                                                          | Expected result                                                        | Status                                                  |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | Scan a valid active person's ID for entry                     | WELCOME is displayed.                                                  | Blocked: backend integration                            |
| 2   | Scan a valid active person's ID for exit                      | GOODBYE is displayed.                                                  | Blocked: backend integration                            |
| 3   | Scan an unknown ID                                            | INVALID ID is displayed.                                               | Blocked: backend integration                            |
| 4   | Scan an inactive person's ID                                  | INACTIVE ID is displayed.                                              | Blocked: backend integration                            |
| 5   | Repeat an already-recorded action inside its duplicate window | ALREADY LOGGED is displayed.                                           | Blocked: backend integration                            |
| 6   | Cause the API request to fail                                 | SCAN FAILED is displayed.                                              | Frontend failure handling is covered by automated tests |
| 7   | Return an invalid API response                                | The kiosk displays a failure state rather than accepting the response. | API-client validation is covered by automated tests     |
| 8   | Check the displayed person's details                          | Only first name and department are shown.                              | Frontend component test exists                          |

## 5. Attendance mode checks

These checks must be performed after the decision engine is connected to the database-backed attendance service.

### ENTRY_ONLY mode

- [ ] A valid first scan records entry.
- [ ] The screen displays WELCOME for an accepted entry.
- [ ] No exit scan is required.
- [ ] A repeated entry scan within 10 minutes is rejected as ALREADY LOGGED.
- [ ] A scan after the 10-minute duplicate window can be processed according to the attendance rules.
- [ ] The configured end-of-day process closes attendance records that remain open.
- [ ] Automatically closed records are marked as auto-closed.
- [ ] Automatically closed records do not receive a fabricated exit time.
- [ ] Automatically closed records are excluded from visit-duration calculations and counted separately.

### ENTRY_EXIT mode

- [ ] The first valid scan records entry and displays WELCOME.
- [ ] A subsequent valid scan records exit and displays GOODBYE.
- [ ] An exit shortly after entry is allowed.
- [ ] Repeating an entry action within 60 seconds is rejected.
- [ ] Repeating an exit action within 60 seconds is rejected.
- [ ] Duplicate protection is enforced by the database transaction or equivalent concurrency-safe mechanism.

## 6. Reliability and failure checks

- [ ] The kiosk handles an unavailable API without crashing.
- [ ] The kiosk does not display a successful result when the server has not accepted the scan.
- [ ] Repeated submissions while a request is processing do not create multiple requests from the same screen interaction.
- [ ] Concurrent scans for the same person do not create duplicate attendance records.
- [ ] The API does not expose barcode values in application logs.
- [ ] The system handles the expected scanning load, including a test of 50 scans per minute.
- [ ] If offline queue support is implemented, queued scans are retained safely and synchronized without duplicate records after reconnection.

## 7. Physical scanner checks

Perform these checks with the actual scanner and kiosk device.

- [ ] Scanner connects successfully to the kiosk device.
- [ ] Scanner operates in the intended keyboard-wedge mode.
- [ ] Scanner sends the complete barcode without missing characters.
- [ ] Scanner sends the expected Enter key or configured scan terminator.
- [ ] Repeated scans work without manually clicking the input field each time.
- [ ] Scanning works at the expected distance and angle.
- [ ] Printed ID barcodes scan reliably under normal library lighting.
- [ ] Damaged or unreadable barcodes do not produce a false successful attendance result.
- [ ] The kiosk remains usable after multiple consecutive scans.

Record scanner-specific issues:

| Test ID | Observation | Pass / Fail | Notes |
| ------- | ----------- | ----------- | ----- |
|         |             |             |       |
|         |             |             |       |
|         |             |             |       |

## 8. Acceptance decision

The kiosk should not be approved for production until:

1. All required scanner input checks pass on the actual kiosk hardware.
2. All five response outcomes are verified against the integrated backend.
3. Both attendance modes pass their respective attendance checks.
4. Duplicate protection is verified under concurrent requests.
5. Failure handling does not create false successful attendance records.
6. End-of-day closing is verified for ENTRY_ONLY mode.
7. Offline behaviour is tested if offline queue support is included in the release.

**Final result:** Pending

**Tested by:** ____________________

**Reviewed by:** ____________________

**Date:** ____________________

**Notes:** ____________________
