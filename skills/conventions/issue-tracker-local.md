# Issue tracker: Local Markdown

Issues and specs (you may know a spec as a PRD) live as markdown files in `.scratch/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The spec is `.scratch/<feature-slug>/spec.md`
- Implementation issues are one file per ticket at `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` — never a single combined tickets file
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<feature-slug>/` (creating the directory if
needed), then record it under the deliverable **spine** file (see *Deliverable
spine and handoff* below).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/<effort>/map.md` — the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.

## Deliverable spine and handoff

Local markdown has no PRs and no remote to notify, so the spine degrades to an
**index file** and the handoff to a written note — the arc's traceability survives
even where the notification can't. (This tracker is for solo repos without a
remote; if the project has distinct people handing work off, prefer the GitHub or
GitLab tracker, where the handoff actually rings a bell.)

- **Spine file**: `.scratch/<deliverable>/spine.md`, opened by `/to-business-rules`
  when discovery starts. It holds the phase checklist — Discovery · Design system ·
  Capabilities · Protótipo · Validação · Spec & tickets · Build — and a running
  list of the artifacts each phase produced (path + one line of what it decided).
- **Each phase** appends its artifact to the spine's list and ticks its box instead
  of opening a PR. The narrative that would live in a PR body goes in the spine
  entry: *what this phase decided, what it left open.*
- **Handoff**: since there's no assignee, write a `→ próximo: <role>` line under the
  ticked phase so the trail names who was meant to pick it up. `docs/agents/team.md`
  still records who that is.
