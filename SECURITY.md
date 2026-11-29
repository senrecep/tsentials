# Security Policy

## Supported versions

Security fixes go to the latest minor version of each major release.

| Version | Supported |
|---------|-----------|
| 4.x     | Yes       |
| < 4.0   | No        |

Fixes ship as patch releases on npm, following semantic versioning.

## Reporting a vulnerability

Do not open a public issue for a vulnerability.

### Preferred: GitHub private security advisory

1. Go to https://github.com/senrecep/tsentials/security/advisories.
2. Click "Report a vulnerability".
3. Include:
   - a description of the issue
   - the affected versions
   - steps to reproduce, if you have them
   - a suggested fix, if you have one

The report stays private until a fix is published.

### Fallback: email

- Send to **me@senrecep.com**.
- Use the subject `[SECURITY] tsentials vulnerability`.
- Include the same details as above.

### What happens next

You get a reply within 48 hours. The maintainer will:

1. confirm receipt
2. confirm or dispute the vulnerability
3. give a timeline for a fix
4. discuss coordinated disclosure where it applies

Please do not disclose the vulnerability publicly until the fix is released and the advisory is published.

## Security updates

- Fixes are released as patch versions. A critical fix may ship outside the normal release cycle.
- Advisories are published on the [GitHub Security tab](https://github.com/senrecep/tsentials/security/advisories) after the release.
- Watch GitHub releases or enable Dependabot alerts to hear about fixes.

## Your responsibilities

tsentials is a utility library. Applications that use it are responsible for:

- Input validation: validate untrusted input at runtime, for example with `tsentials/validation`. TypeScript types are not checked at runtime.
- TypeScript strict mode: enable `strict: true` in your tsconfig.json.
- Error messages: keep secrets and personal data out of error descriptions and metadata. `Err.fromException` copies the exception message and stack trace into metadata.
- Dependencies: keep tsentials and its dependencies up to date.

## Questions

For anything that is not a security issue, open an issue on [GitHub](https://github.com/senrecep/tsentials/issues) or email me@senrecep.com.
