# Changelog

## 0.1.0 — 2026-12-17

Initial public release.

- Adds a fixed delegation and reasoning-effort policy only in Agent Teams sessions.
- Requires explicit `provider`, `model`, and exact `low`, `high`, or `max` effort on native `subagent` calls in a team tree.
- Blocks substantive calls on eligible native team roots until the current human task has a successful delegation signal.
- Ignores failed or unresolved teammate message attempts and preserves delegation state across automatic settlement wakes.
- Leaves the host's subagent execution, routing, permissions, task board, and model validation unchanged.
