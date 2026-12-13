# Kiosk Scanner Acceptance Checklist

## 1. Purpose

This checklist is used to verify that the library barcode scanner and kiosk interface work correctly together.

It covers scanner input, kiosk behaviour, attendance responses, error handling, and the attendance rules.

> **Current status:** Frontend, API-client, offline queue, and synchronization worker tests exist. Physical scanner testing and live database-backed attendance testing have not yet been completed. Production synchronization remains disabled pending authentication and backend integration.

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

- [ ] A valid scan records entry.
- [ ] The screen displays WELCOME for an accepted entry.
- [ ] No exit scan is required.
- [ ] Automatic closure is not applied to ENTRY_ONLY visits.
- [ ] A repeated scan within the configured duplicate window is rejected, regardless of the previous attendance action.
- [ ] The default duplicate window is 600 seconds.
- [ ] The configured duplicate window is restricted to 1–86400 seconds.

### ENTRY_EXIT mode

- [ ] The first valid scan records entry and displays WELCOME.
- [ ] A subsequent valid scan records exit and displays GOODBYE.
- [ ] Duplicate protection applies regardless of the previous attendance action.
- [ ] The default duplicate window is 60 seconds.
- [ ] The configured duplicate window is restricted to 1–86400 seconds.
- [ ] Under the proposed policy, an exit within the duplicate window after entry is rejected. Verify this only after librarian approval.
- [ ] Automatic closure applies exclusively to eligible open ENTRY_EXIT visits.
- [ ] Automatically closed visits have `auto_closed=true`.
- [ ] Automatically closed visits retain `exit_at=NULL`.
- [ ] Automatically closed visits are excluded from duration calculations.
- [ ] Duplicate protection is enforced through a concurrency-safe mechanism.

## 6. Reliability and failure checks

- [ ] The kiosk handles an unavailable API without crashing.
- [ ] The kiosk does not display a successful result when the server has not accepted the scan.
- [ ] Repeated submissions while a request is processing do not create multiple requests from the same screen interaction.
- [ ] Concurrent scans for the same person do not create duplicate attendance records.
- [ ] The API does not expose barcode values in application logs.
- [ ] The system handles the expected scanning load, including a test of 50 scans per minute.
- [ ] A scan is persisted in the offline queue before its first network transmission.
- [ ] Restoring network connectivity updates the kiosk online status but does not automatically start synchronization.
- [ ] Submitting a subsequent scan while online can trigger synchronization of eligible pending scans using the current interim lexicographic timestamp ordering; precision-safe chronological ordering remains pending canonical shared-comparator integration.
- [ ] The scan ID and original timestamp remain unchanged across retries.
- [ ] Precision-safe ordering is verified for timestamps with variable fractional-second precision after canonical shared-comparator integration.
- [ ] Authentication-blocked scans prevent further synchronization until authentication is restored.
- [ ] Synchronization is coordinated across browser tabs.
- [ ] API requests use a bounded timeout.
- [ ] Ambiguous network failures preserve the original queued request.
- [ ] Queued requests are validated against the complete shared request schema.
- [ ] Stored error information is sanitized and bounded.
- [ ] Queued scans are retained safely and can be retried without changing their identity.
- [ ] Production synchronization remains disabled until authenticated backend integration is approved.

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
5. ENTRY_ONLY visits are not automatically closed.
6. Automatic closure is verified exclusively for eligible ENTRY_EXIT visits.
7. Automatically closed visits preserve `exit_at=NULL` and are excluded from duration calculations.
8. Offline queue ordering, persistence, retry, timeout, and authentication-blocking behaviour pass their regression tests.
9. Cross-tab synchronization coordination is verified.
10. Production authentication, credential provisioning, and authenticated synchronization are verified.

**Final result:** Pending

**Tested by:** ____________________

**Reviewed by:** ____________________

**Date:** ____________________

**Notes:** ____________________
