# Group Subagent Activity Cards

## Summary

Issue #52 asks for the bg-control activity panel to become the primary place for subagent activity, logs, and harness thinking so the main OpenCode chat stays readable.

The change will organize active subagents by agent type, render multiple instances as compact selectable blocks, and preserve drill-down detail for logs/transcripts/status. The main chat should receive only compact final summaries from bg-subagents-owned delivery paths.

## Problem

The current sidebar shows task cards, but the broader user experience can still become noisy:

- multiple subagents appear as separate vertical cards instead of grouped lanes;
- verbose operational notes/logs are harder to inspect in one predictable place;
- users need a clean main chat while still being able to drill into agent details;
- the UI needs a stable “thinking / harness notes” lane for bg-subagents-owned operational activity.

## Proposed Solution

1. Group active tasks by `task.agent` in the control TUI sidebar.
2. Render one lane/card per agent type with a compact row of task chips for 1-5 instances.
3. Let clicking/selecting a chip open the existing task menu/detail path for that specific task.
4. Keep background result delivery compact and `noReply`-based.
5. Represent bg-subagents-owned thinking/harness notes as an ordered lane instead of loose main-chat text.

## Scope

Affected packages:

- `packages/control-tui` — grouped sidebar rendering, task UI helpers/tests, clean delivery tests.
- OpenSpec artifacts under `openspec/changes/group-subagent-activity-cards`.

Out of scope for the first implementation slice:

- modifying OpenCode's native rendering of model thought/tool traces;
- changing the core `ActiveTask` storage model;
- changing OpenCode host compatibility behavior.

If host-native thought/tool traces still appear outside bg-subagents control, that will be tracked as a follow-up OpenCode-host capability gap rather than hidden by brittle hacks.

## Rollback Plan

Rollback is safe and visual-only: revert the control TUI grouping/rendering changes to the flat task-card list. The underlying task registry and delivery model remain unchanged.

## Review Strategy

User-selected strategy: **forced chained PRs**, 400 changed-line review budget.

Planned chain:

1. PR A — OpenSpec proposal/spec/design/tasks only.
2. PR B — control TUI grouping + compact chips.
3. PR C — clean-chat / thinking-lane tests or follow-up refinements if implementation exceeds the budget.

If PR B stays very small, PR C may be skipped, but PR A and PR B remain separate to honor the forced-chain preference.

## Success Criteria

- Active tasks are grouped by agent type.
- Multiple tasks of the same agent appear as compact blocks in that group.
- Selecting a block opens details for that exact task.
- Main chat remains compact for bg-subagents delivery paths.
- Tests cover grouping and clean delivery behavior.
