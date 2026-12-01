# Security policy

## Reporting a vulnerability

Please do not open a public issue, pull request or discussion for a security problem.

Report it privately through GitHub instead:
[Security and quality > Report a vulnerability](https://github.com/Inveon-Technologies/Jain-distributor/security/advisories/new).
Only the maintainers can see the report.

Include what you found, the steps to reproduce it, and the impact you expect. We aim to acknowledge a
report within 3 working days and to share a fix plan within 10 working days. We will credit you in the
advisory unless you ask us not to.

## Supported versions

Only the latest release on `main`, which is what runs in production, receives security fixes.

## Leaked secrets

If you think a key, password or token for this project has been exposed (in the code, an issue, a log or
a chat), report it the same way. Maintainers should revoke and rotate the credential first, then remove it
from wherever it was exposed. Removing it from git history alone does not make it safe again.

## How this repository is protected

- Every pull request runs gitleaks over the full history, `npm audit`, shellcheck, hadolint and a Trivy
  image scan (see `.github/workflows/ci.yml`).
- CodeQL scans the TypeScript code and the workflows on every pull request and weekly
  (see `.github/workflows/codeql.yml`).
- Dependabot opens weekly update pull requests and raises alerts for vulnerable dependencies.
- GitHub secret scanning with push protection blocks known credential formats from being pushed.
