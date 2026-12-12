# Triage Labels

The skills speak in terms of five canonical triage roles. By default each label string equals its role name. A repo that uses other strings lists only the overrides in its `docs/agents/triage-labels.md`.

| Role                       | Default label        | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the repo's override if it has one, otherwise the default from this table.
