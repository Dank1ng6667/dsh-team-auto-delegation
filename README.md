# Team delegation guard and effort routing

[![CI](https://github.com/Dank1ng6667/dsh-team-auto-delegation/actions/workflows/ci.yml/badge.svg)](https://github.com/Dank1ng6667/dsh-team-auto-delegation/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) | [简体中文](README.zh-CN.md)

A small Host-only plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Agent Teams.
It adds a team-scoped delegation policy, requires an explicit reasoning effort on native `subagent` calls, and adds a first-delegation gate on eligible native team roots.

> Current compatibility: DSH `^0.3.0-rc.2`, verified against `0.3.0-rc.2`.
> Zero runtime dependencies, no install scripts, no network access, no persistence.
> This is a community project, not an official DeepSeek plugin.

## What it does

Everything below is scoped to a live Agent Teams session. If Agent Teams is off, the plugin registers no effective policy or restrictions.

### 1. Delegation policy

When Agent Teams is enabled, the plugin appends one fixed system-prompt section. It asks members to:

- triage work before solo exploration and delegate self-contained, independently deliverable parts;
- use `low` for clear, simple lookups and checks, `high` for routine multi-step analysis or implementation, and `max` for difficult audits, cross-module root causes, and high-cost reviews;
- run independent parts in parallel where useful, without inventing work or duplicating assignments;
- keep enough control to verify and integrate the results.

The runtime policy, guard feedback, and retirement notice are currently written in **Simplified Chinese**. The English locale file translates plugin listing metadata only.

### 2. Explicit effort on native `subagent`

Inside an Agent Teams session, a native `subagent` tool call must supply all three fields together:

```json
{
  "provider": "<provider id>",
  "model": "<model id>",
  "reasoning_effort": "low | high | max"
}
```

- Only exact lowercase `low`, `high`, or `max` is accepted. `off`, whitespace-padded values, and other names are rejected by this plugin before any child starts.
- `provider` and `model` must be non-empty strings without leading or trailing whitespace.
- On rejection, the error echoes the caller's current readable provider/model, the accepted efforts, and how to retry. No child is created by a rejected call.
- The plugin checks shape only. DSH remains responsible for route authorization, model capability validation, and child creation. This plugin does not expand access or override host policy.
- The policy is model judgment, not a classifier: the plugin does not automatically pick an effort for the model. It makes the model state its choice and checks the value.

### 3. First-delegation gate on eligible native roots

On a Team root that directly exposes native `subagent`, the plugin also prevents the root from starting substantive solo work before it has a successful delegation signal for the current human task.

- While armed, direct calls such as `read`, `grep`, `glob`, `pwsh`, `apply_patch`, web tools, terminal tools, `workflow`, `run_code`, `subagent_fork`, and unknown substantive tools are denied by the guard. The tool body does not run.
- The guard does not replace host approvals or sandbox rules; it returns a corrective tool error so the model can retry appropriately.
- The error tells the model to start a useful `subagent` first and includes the current readable route plus the `low` / `high` / `max` guidance.
- This hard gate applies only to roots. It does not force child agents to spawn recursively; the prompt policy still encourages descendants to delegate when useful.

The guard lets these coordination/planning tools through before delegation:

`ask_user_question`, `list_agents`, `list_subagent_models`, `load_skill`, `send_message`, `skill`, `team_task_create`, `team_task_get`, `team_task_list`, `team_task_update`, `timeline_pull`, `timeline_read`, `timeline_reply`, `timeline_tasks`, `timeline_tree`, `wait_agent`.

#### When the gate unlocks

For one root Session, the requirement is re-armed by a committed human message (`user/message` with `data.source.kind === "user"`).

It is satisfied by:

1. a new member established after that human message, recorded as `subagent/catalog` with a creation time at or after the message; or
2. a successfully delivered `send_message`: the call ID must match a non-error `tool/result`.

A merely attempted message, a failed delivery, a pending call, a model-written claim, or a workflow child started before the latest human message does not unlock the gate.

Automatic completion notices, teammate relays, and the host turns they open do **not** re-arm the gate. The root can continue reading artifacts, validating work, and integrating after children finish. State is kept per live Session in memory, including a lazy one-time reconstruction from committed history when the plugin attaches mid-session.

## Boundaries and non-goals

- **Team-only.** Activation is read live from DSH's Agent Teams service. Turning Team off removes the policy at the next prompt assembly and lets tools pass normally; turning it on applies the rules without a restart.
- **Native eligible roots only for the hard first-step gate.** Eligibility requires the root to be the Team root and to expose native `subagent` directly through DSH's tool registry. PTC roots expose only `run_code` and their scripts can call Node APIs outside named-tool guards. Such roots keep the advisory policy and explicit-effort checks on nested `tools.subagent` calls, but the hard first-step gate is not claimed or enabled there. Custom presets without a directly exposed native `subagent` get the same treatment.
- **`subagent_fork` inherits effort.** It has no route or effort selection parameters, so it is outside the explicit-effort guard. It is not in the first-step allowlist: an eligible root must first establish delegation before using it. Use it for tasks that genuinely need completed conversational history.
- **`workflow` is outside effort enforcement.** Its child-agent hook has no reasoning-effort parameter in this DSH version. On eligible native roots it is not exempt from the first-step gate; once the gate unlocks, its children do not pass through the native `subagent` selection payload. External backends, custom aliases, and direct script or Node API calls do not receive this plugin's guarantees.
- **Model name support is configuration-dependent.** This release recognizes the three effort ids `low`, `high`, `max`. A route with different capability names will require a code or configuration change. `off` is intentionally rejected for team delegation.
- **Not a sandbox.** The plugin creates no filesystem, process, or agent isolation. Team members still share the DSH workspace. It sends no data anywhere and stores nothing on disk.
- **Prerelease host API.** The implementation relies on DSH 0.3.0-rc.2 services and recorded events such as `subagent/catalog`, `tool/call`, `tool/result`, and human message provenance. Recheck compatibility before moving beyond the declared `engines.dsh` range.

## Install

DSH has no centrally operated official plugin marketplace. You can install this bundle through DSH's plugin manager from its GitHub Release tarball (or another distribution source you trust).

### From a GitHub Release tarball

1. In DSH Desktop, open **Plugins → Add plugin** and provide:

   ```text
   https://github.com/Dank1ng6667/dsh-team-auto-delegation/releases/download/v0.1.0/dsh-team-auto-delegation-0.1.0.tgz
   ```

2. Enable **Team delegation guard and effort routing** (`dsh-team-auto-delegation`) if it is not enabled immediately.
3. Open a session's model/reasoning menu and enable **Agent Teams**.

CLI equivalent (replace the profile with your own):

```sh
dsh plugin --profile desktop add https://github.com/Dank1ng6667/dsh-team-auto-delegation/releases/download/v0.1.0/dsh-team-auto-delegation-0.1.0.tgz
```

The package is pure ESM with no native dependencies or lifecycle scripts. Do not install a package from an untrusted mirror; verify the tarball is the one attached to this repository's release.

### From source

```sh
git clone https://github.com/Dank1ng6667/dsh-team-auto-delegation.git
cd dsh-team-auto-delegation
npm test
npm pack
```

Then add the generated `.tgz` or local package directory through DSH's plugin manager.

## Using it

No commands or settings are required. Once Agent Teams is enabled, give the root a normal task. For example:

- A simple self-contained lookup: the policy directs the root to do a first useful delegation with `low`; a direct substantive tool call before that is rejected on eligible roots with a retry hint.
- A routine multi-step implementation or test review: expect `high` on the delegated effort.
- A complex pre-release or cross-module audit: expect `max` and parallel independent reviewers where justified.

The choice belongs to the model. For a task where delegation is genuinely counterproductive, the system prompt permits direct work only in its listed exceptions; the first-step guard still requires an actual delegation or successful teammate message for that human task on an eligible native Team root.

To turn the behavior off, disable Agent Teams for that root Session or disable this plugin. Existing subagent runs and tasks are managed by DSH and are not deleted by uninstalling the plugin.

## Development and testing

Requires Node.js with the built-in `node:test` runner (tested on Node 24). The package has no dependencies to install.

```sh
npm test
```

The 15 tests cover live Team-state reads, unknown or missing callers, all allowed and denied routing inputs, whitespace and non-string edge cases, child and root boundaries, inactive profiles, PTC/program-root opt-out, turn/wake semantics, failed/pending messages, lazy history reconstruction, session isolation, cleanup, and package metadata.

The project uses mocked DSH contexts for unit tests; native host integration is not reproduced by the test suite.

## Publishing and community listing

This repository is the source of truth. DSH's own [plugin index format](https://deepseek-harness.github.io/deepseek-harness/en/guide/plugin-market) allows a self-hosted JSON index; the community `dshmarket` application reads the [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) directory. Listing there is a community PR and review, not an official DeepSeek endorsement.

See [RELEASING.md](RELEASING.md) for the maintainer checklist.

## License

[MIT](LICENSE)
