# XIE Library Shared Contracts

Package: `@xie-library/shared`

## Purpose

This package provides the canonical runtime validation schemas,
TypeScript types, domain constants and reporting utilities used
by the XIE Library Attendance System.

It establishes consistent data contracts between the API,
kiosk frontend, administrative dashboard and other consumers.

The package does not implement authentication, database
transactions, HTTP routes or browser persistence.

## Canonical documentation

See the [Shared API Contract Reference](../../docs/api/shared-contracts.md)
for the public schema inventory, validation rules, contextual
contracts, security requirements and runtime limitations.

The executable TypeScript and Zod schemas remain authoritative
for validation behavior.

## Package structure

| Module            | Responsibility                                        |
| ----------------- | ----------------------------------------------------- |
| `src/auth/`       | Staff authentication and roles                        |
| `src/common/`     | Identifiers, dates, domain values, errors and filters |
| `src/people/`     | Person search and profile contracts                   |
| `src/attendance/` | Attendance records and visit queries                  |
| `src/analytics/`  | Reporting and aggregation contracts                   |
| `src/settings/`   | Operational settings contracts                        |
| `src/kiosk/`      | Scan, device identity and credential contracts        |
| `src/index.ts`    | Public package entry point                            |
| `tests/`          | Contract and integration verification                 |

## Build

Run the following command from the repository root:

```bash
npm run build:shared
```

The package exposes its compiled public entry point.
Rebuild the package after changing shared source definitions.

Generated build output must not be edited manually.

## Importing contracts

Import public schemas and types through the package entry point.

```ts
import { KioskScanRequestSchema, type KioskScanRequest } from '@xie-library/shared';
```

Do not import internal validation helpers directly.

Do not create incompatible application-specific copies of
canonical shared schemas.

## Runtime validation

TypeScript types do not validate untrusted runtime input.

Use the appropriate schema to validate data received from HTTP
requests, responses, browser storage or other external sources.

```ts
function parseScan(input: unknown): KioskScanRequest {
  return KioskScanRequestSchema.parse(input);
}
```

Use `safeParse` when validation failures must be handled without
throwing a validation exception.

```ts
const result = KioskScanRequestSchema.safeParse(input);

if (result.success) {
  const validatedRequest = result.data;
}
```

Consumers must use validated output rather than the original
untrusted input.

Validation errors must be translated into appropriate application
errors without exposing sensitive input.

## Contextual validation

Contextual exchange schemas validate relationships between
requests, queries, parameters and responses.

For example:

```ts
import { KioskScanExchangeSchema } from '@xie-library/shared';

const result = KioskScanExchangeSchema.safeParse({
  request,
  response,
});
```

This example assumes request and response values are available
from the consuming application.

Exchange schemas are validation envelopes, not additional HTTP
request or response wrappers.

Contextual validation does not replace authentication,
authorization or database verification.

## Shared conventions

- Event timestamps use UTC.
- Reporting calendar dates use `Asia/Kolkata`.
- Visit identifiers remain decimal strings.
- Scan request identifiers use UUID version 4.
- Device identities use the shared UUID representation.
- Attendance domain values use their canonical lowercase forms.
- Kiosk compatibility values retain their documented uppercase forms.
- Historical attendance attributes must not be replaced with current
  person profile attributes during reporting.
- Required nullable fields must be supplied explicitly.
- Consumers must preserve the documented normalization rules.

## Security and privacy

Shared contracts establish data representation boundaries.

They do not establish that a caller is authenticated or authorized.

Device identity must originate from trusted server context.

Raw device credentials and credential hashes must not appear in
public device identity or profile responses.

Device credentials must not be embedded in kiosk scan request bodies.

Invalid and inactive kiosk identifiers must not disclose person
information.

Offline queue ownership must use a stable device UUID rather
than the current credential.

See the [Security Architecture](../../docs/security.md) for
project-wide security requirements.

## Testing

Run shared package tests from the repository root:

```bash
npm test -- packages/shared/tests
```

Run kiosk-specific tests:

```bash
npm test -- packages/shared/tests/kiosk
```

Run public export and cross-contract integration tests:

```bash
npm test -- packages/shared/tests/integration
```

Run the complete repository quality gates:

```bash
npm run build:shared
npm run typecheck
npm run lint
npm run format:check
npm test
```

Use synthetic fixtures. Do not include real college records,
production credentials or other sensitive information.

## Verification baseline

At the completion of Step 183, the verified baseline was:

| Metric                      | Count |
| --------------------------- | ----: |
| Public runtime exports      |   128 |
| Public validation schemas   |   110 |
| Contextual exchange schemas |    14 |
| Shared package test files   |    30 |
| Shared package tests        |  4501 |
| Repository test files       |    55 |
| Repository tests            |  5027 |

These counts describe a historical verification baseline,
not a permanent limit on package growth.

Passing shared tests does not establish production readiness.

## Changing a contract

Before changing a public contract:

1. Identify affected consumers.
2. Inspect the existing canonical schema.
3. Confirm the intended domain and security requirements.
4. Assess backward compatibility.
5. Update the schema and inferred types together.
6. Add appropriate positive, negative and boundary tests.
7. Add contextual and privacy tests where applicable.
8. Verify public exports and affected consumers.
9. Update the canonical contract reference.
10. Run the repository quality gates.
11. Obtain the required independent review.

Coordinate changes with affected module owners.

Do not introduce database or application behavior changes
implicitly through shared contract modifications.

## Related documentation

- [Shared API Contract Reference](../../docs/api/shared-contracts.md)
- [Security Architecture](../../docs/security.md)
- [Contribution Policy](../../CONTRIBUTING.md)
- [Project README](../../README.md)
