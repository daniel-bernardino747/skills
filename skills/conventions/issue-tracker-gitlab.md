# Issue tracker: GitLab

Issues and PRDs live as GitLab issues in the repo's own tracker. Use the [`glab`](https://gitlab.com/gitlab-org/cli) CLI for all operations.

## Conventions

- **Create an issue**: `glab issue create --title "..." --description "..."`. Use a heredoc for multi-line descriptions. Pass `--description -` to open an editor.
- **Read an issue**: `glab issue view <number> --comments`. Use `-F json` for machine-readable output.
- **List issues**: `glab issue list -F json` with appropriate `--label` filters.
- **Comment on an issue**: `glab issue note <number> --message "..."`. GitLab calls comments "notes".
- **Apply / remove labels**: `glab issue update <number> --label "..."` / `--unlabel "..."`. Multiple labels can be comma-separated or by repeating the flag.
- **Close**: `glab issue close <number>`. `glab issue close` does not accept a closing comment, so post the explanation first with `glab issue note <number> --message "..."`, then close.
- **Merge requests**: GitLab calls PRs "merge requests". Use `glab mr create`, `glab mr view`, `glab mr note`, etc. — the same shape as `gh pr ...` with `mr` in place of `pr` and `note`/`--message` in place of `comment`/`--body`.

Infer the repo from `git remote -v` — `glab` does this automatically when run inside a clone.

## Merge requests as a triage surface

Whether this applies is a per-repo flag: `prs-as-requests` in the repo's `docs/agents/issue-tracker.md` (default `no`). `/triage` reads it.

When set to `yes`, MRs run through the same labels and states as issues, using the `glab mr` equivalents:

- **Read an MR**: `glab mr view <number> --comments` and `glab mr diff <number>` for the diff.
- **List external MRs for triage**: `glab mr list -F json`, then keep only MRs whose author is not a project member/owner (a contributor's MR, not a maintainer's in-flight work).
- **Comment / label / close**: `glab mr note`, `glab mr update --label`/`--unlabel`, `glab mr close`.

Unlike GitHub, GitLab numbers issues and MRs separately, so `#42` is unambiguous once you know which surface the maintainer means.

## When a skill says "publish to the issue tracker"

Create a GitLab issue, then link it to the deliverable **spine** — the issue that
carries this deliverable through the whole arc (see *Deliverable spine and handoff
MRs* below). Published tickets link to the spine (`/blocked_by` or a `Part of #<spine>`
line); a published spec references it with `Part of #<spine>` in its description.

## When a skill says "fetch the relevant ticket"

Run `glab issue view <number> --comments`.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `glab issue create --label wayfinder:map`. (On GitLab tiers with native epics, an epic may hold the map instead; a labelled issue works everywhere.)
- **Child ticket**: an issue carrying `Part of #<map>` at the top of its description and labels `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: GitLab's **native blocking link** — the canonical, UI-visible representation. Add it with the `/blocked_by #<n>` quick action, posted as a note (`glab issue note <child> --message "/blocked_by #<blocker>"`). Native blocking links are a Premium/Ultimate feature; on the free tier (or where unavailable) fall back to a `Blocked by: #<n>, #<n>` line at the top of the description. A ticket is unblocked when every blocker is closed.
- **Frontier query**: `glab issue list -F json` scoped to the map's children, drop any with an open blocker — a native `blocked_by` link to an open issue (`glab api projects/:id/issues/:iid/links`), or an open issue in the `Blocked by` line — or an assignee; first in map order wins.
- **Claim**: `glab issue update <n> --assignee @me` — the session's first write.
- **Resolve**: `glab issue note <n> --message "<answer>"`, then `glab issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.

## Deliverable spine and handoff MRs

Same model as the GitHub tracker, with `glab` in place of `gh` and **merge
requests** in place of PRs. The **spine** is the one issue per deliverable the
whole arc hangs off; anyone downstream opens it and walks back through the linked
MRs.

- **Open the spine** (once per deliverable, by `/to-business-rules`):
  `glab issue create --label spine --title "<deliverable>" --description "<checklist>"`.
  The deliverable is an *area* (`agendamento`), same boundary as
  `docs/discovery/<area>.md`. Group deliverables under a GitLab milestone named for
  the project.
- **Body** — the phase checklist (Discovery · Design system · Capabilities ·
  Protótipo · Validação · Spec & tickets · Build), each box ticked as its MR merges.
- **Handoff MR**: branch `<phase>/<area>`, commit the artifact, then
  `glab mr create` with `Part of #<spine>` and a narrative description (what the
  phase decided, what it left open). On a **handoff** (a transition that changes who
  works next) assign the next role's handle from `docs/agents/team.md`
  (`glab mr update <n> --assignee <handle>`) and @mention them; within-branch MRs
  link the spine but assign no one. Review is available, not a gate — merging is the
  "pode começar" signal. **Confirm with the user before creating the MR or
  assigning anyone.**
- **Build phase**: `/to-spec`, `/to-tickets`, `/implement` reference the spine like
  any other — spec and tickets link to it, the code MR carries `Part of #<spine>`.
