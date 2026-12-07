# Security Policy

## Supported versions

Only the latest release of MingMing receives security fixes. Older builds may
still work, but they are not supported.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Report it privately through GitHub's private vulnerability reporting:
go to the [Security tab](https://github.com/Grung-khan/MingMing/security) of this
repository and choose **Report a vulnerability**. Maintainers are notified and
can discuss the issue with you privately.

Include:

- The affected version and platform (Windows, Linux, Android, PWA).
- Steps to reproduce, or a proof of concept.
- The impact you believe the issue has.
- Any suggested fix.

You should get an acknowledgement from the maintainers after the report. Once a
fix is released, you will be credited if you want to be.

## Scope

MingMing runs entirely on the user's device. It makes no network calls except
the optional Gemini AI feature (user-supplied API key) and the startup GitHub
Releases update check.

In scope: the app itself, the Rust backend, the database import/open paths, the
PWA/WASM database worker, and the release workflow.

Out of scope: vulnerabilities in third-party content databases or in the
publishers' files that users import.
