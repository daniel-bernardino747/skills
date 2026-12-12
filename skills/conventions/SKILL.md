---
name: conventions
description: Shared rules every repo follows for its issue tracker, deliverable spine, handoff PRs, triage labels, domain docs and team roles. Load it when a skill says to publish to or fetch from the issue tracker, link a spine, open a handoff PR, apply a triage label or read the domain docs, or when a repo's docs/agents/*.md points here.
---

# Conventions

The rules live here, once. Each repo keeps only its own values in `docs/agents/`:
which tracker it uses, its label overrides, its domain layout and who plays each role.

## How to use this

1. Read the repo's `docs/agents/<topic>.md`. Its first line declares the version it was
   written against, e.g. `conventions: issue-tracker@v1`.
2. Read the reference below for that topic, and apply the repo's values on top of it.
   Where the repo file lists an exception, the exception wins.
3. If the repo file is missing, tell the user to run `/setup-skills`. If its declared
   version is older than the current one below, proceed with the current rules and say
   in one line that the repo's `docs/agents/` is behind.

## Topics and current versions

| Topic | Version | Reference | What the repo file holds |
|---|---|---|---|
| `issue-tracker` | v1 | [GitHub](./issue-tracker-github.md), [GitLab](./issue-tracker-gitlab.md), [local](./issue-tracker-local.md) | `tracker`, `prs-as-requests`, exceptions |
| `triage-labels` | v1 | [triage-labels.md](./triage-labels.md) | label overrides only |
| `domain` | v1 | [domain.md](./domain.md) | `layout`: single-context or multi-context |
| `team` | v1 | [team.md](./team.md) | one handle per role |

Bump a topic's version when its rules change in a way a repo file would need to
follow (a renamed field, a new required value). A wording fix is not a bump.

Derivado de mattpocock/skills@setup-matt-pocock-skills (MIT)
