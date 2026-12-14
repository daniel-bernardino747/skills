---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

Before anything else, check the ticket's blockers. A ticket with an open blocker is not on the frontier: stop, list each open blocker (number, title), and do not start. On GitHub, list the open ones with `gh api repos/{owner}/{repo}/issues/<n>/dependencies/blocked_by --jq '.[] | select(.state=="open") | "#\(.number) \(.title)"'`. Without native dependencies, check every issue in the body's "Blocked by" section is closed. Proceed only when the user explicitly overrides.

Use /tdd where possible, at pre-agreed seams.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Tests never hard-code a calendar date that the code compares with today (validity, deadlines, trials, "more than N days ago"). Such a test passes on the day it is written and breaks once that date drifts into the past. Derive the date from now (`today + 7 days`) or inject a clock the code already accepts. A fixed date is fine only when the code under test never looks at the current date (formatting, parsing).

Once done, use /code-review to review the work.

Before the first commit, if you're on the default branch, create `ticket/<n>-<slug>` off an up-to-date default branch and switch to it. Never commit to the default branch, even if a spec or ticket says to.

Commit to that branch at red-green-refactor granularity — one commit per TDD step, never one commit per feature:

1. `test: <behavior>` — the failing test only (red).
2. `feat: <behavior>` — the minimal code that makes it pass (green).
3. `refactor: <what>` — cleanup with tests still green (skip if nothing to refactor).

Repeat per slice. Never batch multiple behaviors into one commit. Fixes prompted by /code-review go in their own commits.

Then prove it on screen. If the repo has a `docs/feature-map.md` and a `control` script in `package.json`, run `npm run control` (the repo's `control` skill explains it). It walks, in a real browser, every mapped flow the diff touched. A failing flow blocks the PR like a failing test: fix the code, or, if the change was intended, update the flow and its feature-map section in the same commit and say why in the PR. "Nenhum fluxo do feature map foi tocado" is a pass. If the flow can't run (Docker off for a backend change), say so in the PR instead of skipping silently.

Log every objective failure you hit along the way: CI red after a push, the control run failing a flow, or a /code-review finding that a lint rule would have caught. One line per occurrence, with a short kebab-case key naming the kind of failure and a link that proves it:

```bash
node C:/Users/dannk/Code/skills/scripts/falha.mjs registrar --repo <repo> --tarefa "#<n> <title>" --chave <kind-of-failure> --o-que "<one sentence, in Portuguese>" --prova <run, PR or comment URL>
```

Check the keys already in use first (`node C:/Users/dannk/Code/skills/scripts/falha.mjs listar`) and reuse the one that names the same failure. If the script says the key has now appeared twice, put it in the PR body: "a falha `<key>` repetiu, vira regra?". The user decides. Don't log product decisions or flaky infrastructure (a hung `gh`, a network blip).

The script prints the occurrence number (`registrada #<id>`). Once you fix it, record how, pointing at the commit (or the PR, once it exists):

```bash
node C:/Users/dannk/Code/skills/scripts/falha.mjs corrigir --id <id> --como "<what changed, one sentence in Portuguese>" --link <commit or PR URL>
```

Every piece of work lands as a PR. When the review fixes are in and lint, typecheck, the full suite and the control run pass, push the branch and open a PR against the default branch. Its body starts with `Part of #<spine>`, which links the deliverable spine (see the `conventions` skill, issue-tracker), and `Closes #<n>`. Then wait for CI. Merge only if the repo's own instructions say to, and use a rebase merge (never squash) so the red-green-refactor commits survive.

Derivado de mattpocock/skills@implement (MIT)
