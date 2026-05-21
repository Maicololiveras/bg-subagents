## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 150 - 300 across artifacts + implementation |
| 400-line budget risk | Low if split as planned |
| User-selected strategy | Forced chained PRs |
| Delivery strategy | PR A artifacts, PR B implementation |
| Decision needed before apply | No |

## Chain Plan

### PR A — SDD Artifacts
- **Goal:** Land proposal/spec/design/tasks for issue #52.
- **Files:**
  - `openspec/changes/group-subagent-activity-cards/proposal.md`
  - `openspec/changes/group-subagent-activity-cards/design.md`
  - `openspec/changes/group-subagent-activity-cards/tasks.md`
  - `openspec/changes/group-subagent-activity-cards/specs/control-tui/spec.md`
  - `openspec/changes/group-subagent-activity-cards/specs/activity-projection/spec.md`
- **Test:** `git diff --check`.

### PR B — Grouped Control TUI Cards

#### 1.1 Add task grouping projection helper
- **Goal:** Create a pure, testable projection from `ActiveTask[]` to grouped agent lanes.
- **Files:**
  - `packages/control-tui/src/task-ui.ts`
  - `packages/control-tui/src/task-ui.test.ts`
- **Details:**
  - Add `projectAgentTaskGroups(tasks, options)`.
  - Preserve newest-first ordering.
  - Group by agent name, falling back to `unknown`.
  - Cap visible instances per agent at 5 and expose `hiddenCount`.
- **Test:** focused Vitest tests for grouping, ordering, overflow, and unknown agent fallback.

#### 1.2 Render grouped lanes in `SidebarWidget`
- **Goal:** Replace the flat sidebar task list with agent lanes and compact task chips.
- **Files:**
  - `packages/control-tui/src/tui.tsx`
- **Details:**
  - Use `projectAgentTaskGroups()` in `SidebarWidget`.
  - Render agent header with total visible/hidden count.
  - Render compact selectable chips per task.
  - Keep click/right-click mapped to `props.onTaskRightClick(task)`.
  - Preserve existing status marker, mode, elapsed, and short task id visibility.
- **Test:** package typecheck/build and manual OpenCode smoke.

#### 1.3 Protect clean-chat delivery
- **Goal:** Ensure bg-subagents final delivery remains compact and does not dump logs into chat.
- **Files:**
  - `packages/control-tui/src/actions.test.ts`
  - `packages/control-tui/src/actions.ts` only if behavior is missing.
- **Details:**
  - Keep or strengthen test coverage that `deliverBgResult()` calls prompt with `noReply: true`.
  - Do not add verbose raw child logs to parent chat.
- **Test:** focused `control-tui` tests.

## Required Gates

- RED/GREEN evidence for new helper tests.
- `pnpm --filter @maicolextic/bg-subagents-control-tui test`
- `pnpm -r run typecheck`
- `pnpm -r run build`
- `git diff --check`
- Manual OpenCode/TUI smoke before merge.

## Notes

OpenCode-native model thought traces are outside the package boundary unless OpenCode exposes a supported hook. This work organizes bg-subagents-owned task/log/thinking surfaces first.
