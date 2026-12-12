# Team

The roles a handoff can target. The handles live per repo, in `docs/agents/team.md`; skills read them to know **who to assign
a handoff PR to** — when discovery finishes, `/to-business-rules` hands off to the
`design` and `dev` handles. One indirection file, same posture as the issue
tracker: the skills see the team only through here, so growing the team
or moving to another tracker never touches a skill.

## Roles

| Role | Who / notes |
|---|---|
| `discovery` | Runs `/to-business-rules`, owns `docs/discovery/`. |
| `design` | Runs the Product design branch — `/establish-design-system`, `/prototype`. |
| `dev` | Runs the technical branch and build — `/assess-capabilities`, `/implement`. |

A repo adds rows for any other role a handoff targets (QA, a second designer). A role with
no handle yet in the repo's `team.md`: leave `@{handle}` and the skill will ask before assigning, rather
than guess.

## How skills use this

- **Handoff PR** (see `issue-tracker-github.md` › *Deliverable spine and
  handoff PRs*): the producing skill assigns the *next* role's handle from the repo and
  @mentions them.
- **One person, many hats?** Point several roles at the same handle. The handoff
  still opens a PR and ticks the spine — the record survives even when the bell
  rings for you.
