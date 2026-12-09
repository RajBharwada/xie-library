# Contributing to XIE Library

## Team ownership

| Member   | Responsibility                                              |
| -------- | ----------------------------------------------------------- |
| Raj      | Authentication, security, administration and infrastructure |
| Pragya   | Database and data engineering                               |
| Mahira   | Kiosk and attendance system                                 |
| Nachiket | Frontend and analytics                                      |

## Development environment

- Visual Studio Code
- Node.js 22.23.2
- npm 10
- Git
- Docker with Compose
- Linux or Windows with WSL2 Ubuntu

Install the recommended workspace extensions in VS Code.

## Initial setup

```bash
git clone https://github.com/RajBharwada/xie-library.git
cd xie-library
npm ci
cp --update=none .env.example .env
```

## Branching policy

Never develop directly on main.

Create a feature branch from the latest main branch:

```bash
git switch main
git pull --ff-only origin main
git switch -c feature/area-task
```

## Commit conventions

Use descriptive commit messages.

- `feat:` New functionality
- `fix:` Bug correction
- `docs:` Documentation
- `refactor:` Code restructuring
- `test:` Automated tests
- `chore:` Maintenance
- `ci:` CI/CD configuration
- `perf:` Performance improvements

## Quality checks

Before opening a pull request:

```bash
npm run build:shared
npm run build:api
npm run lint
npm run format:check
npm test
npm audit
```

Frontend checks will be added once the React foundation is implemented.

## Pull requests

- Target the main branch.
- Request at least one reviewer.
- Ensure all required CI checks pass.
- Resolve review comments.
- Use squash merging.
- Delete the feature branch after merging.

## Security policy

- Never commit environment secrets.
- Never commit real college records.
- Never commit database backups.
- Use synthetic data for development.
- Validate external inputs.
- Use parameterized SQL queries.
- Never bypass authorization checks.
- Report security issues privately to the project team.

## Shared code

Coordinate changes to shared API contracts, database schemas, dependency versions and application entry points with the relevant module owners.

Each contributor is responsible for implementing, testing and documenting their assigned module.

## Code review policy

| Author   | Primary reviewer |
| -------- | ---------------- |
| Raj      | Pragya           |
| Pragya   | Raj              |
| Mahira   | Nachiket         |
| Nachiket | Mahira           |

Every pull request requires at least one independent approval.

Changes involving the following areas require additional
security review by Raj when he is not the author:

- Authentication and authorization
- Session and cookie management
- Database permissions
- Kiosk device authentication
- Sensitive information exposure
- Attendance transaction integrity
- Data import and export
- Infrastructure and deployment
- Dependency security

Security-related changes authored by Raj must receive
independent review from another qualified contributor.

Never merge a pull request with failing required checks.

Changes to shared API contracts must be coordinated
with the affected module owners before merging.
