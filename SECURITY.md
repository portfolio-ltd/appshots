# Security policy

AppShots has no server and stores nothing remotely. The studio runs entirely in your browser: captures stay in IndexedDB on your device and are never uploaded. The CLI reads the files you point it at and writes images to disk; it makes no network requests.

## Reporting a vulnerability

Please **don't** open a public issue. Report it privately through [GitHub security advisories](https://github.com/portfolio-ltd/appshots/security/advisories/new). We aim to reply within a week.

Useful details: affected version or commit, steps to reproduce, and impact (for example, a crafted image or `appshots.json` that makes the CLI read or write outside the project folder, or runs script in the studio).
