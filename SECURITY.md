# Security

This is a small Host-only policy plugin. It has no runtime dependencies, does not open sockets, does not execute child processes, and does not store data on disk. Its only effects are a DSH system-prompt section, in-memory session tracking, and a DSH tool guard.

It is not a sandbox or authorization boundary. It can only reject calls that reach its registered guard by name; an allowed host tool, a script that calls Node APIs directly, a renamed tool, or another backend is governed by DSH's own sandbox and approval policy.

If you find a defect, open a private security advisory at <https://github.com/Dank1ng6667/dsh-team-auto-delegation/security/advisories/new> with the affected version, reproduction steps, and expected vs observed behavior. Public issue reports are also fine when they do not expose secrets or non-public user data.

Do not put real credentials, private chat logs, or personal paths in issues, fixtures, or screenshots.
