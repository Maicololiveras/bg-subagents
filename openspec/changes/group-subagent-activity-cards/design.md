# Technical Design: Group Subagent Activity Cards

## Architecture

The control TUI already receives `activeTasks()` and renders a live sidebar. This change keeps the `ActiveTask` domain model intact and adds a UI projection layer:

```text
ActiveTask[]
  -> group by agent
  -> AgentTaskGroup[]
  -> sidebar lanes
  -> compact task chips
  -> existing task detail/menu action
```

The first implementation should prefer small pure helpers with tests over embedding all grouping logic directly in JSX.

## Data Projection

Add a helper in the control TUI/task UI layer:

```ts
interface AgentTaskGroup {
  agent: string;
  tasks: ActiveTask[];
  hiddenCount: number;
}
```

Rules:

- newest tasks appear first, matching current `slice(-TASK_CARD_LIMIT).reverse()` behavior;
- tasks are grouped by `task.agent || "unknown"`;
- each group displays up to 5 compact chips;
- extra instances are represented by `hiddenCount` / `+N`.

## Rendering

`SidebarWidget` changes from a flat card list to grouped lanes:

```text
bg-control
 tasks - click/right-click
 [agent-name] x3
   [OK BG 12s #abc] [RUN FG 4s #def] [+1]
 [other-agent] x1
   [ERR BG 38s #ghi]
```

Each chip shows:

- projected status marker;
- mode badge (`BG`/`FG`);
- elapsed time;
- short task id.

Click/right-click on the chip calls the existing `props.onTaskRightClick(task)` path so drill-down behavior reuses the current task menu.

## Thinking / Log Lane Strategy

The sidebar already has an `orchestrator` section. For this change, it acts as the first “thinking / harness notes” lane for bg-subagents-owned activity. It should remain separate from user chat and use compact lines only.

Important boundary: OpenCode-native model thought/tool trace rendering is not controlled by this package. This package MUST keep its own deliveries compact and MAY add follow-up hooks only if OpenCode exposes a supported surface.

## Clean Chat Guarantee

`deliverBgResult()` must keep using compact delivery with `noReply: true`. Tests should protect that behavior.

## Sequence

```mermaid
sequenceDiagram
    participant Host as OpenCode Host
    participant Registry as Task Registry
    participant Sidebar as SidebarWidget
    participant User

    Host->>Registry: session.created / task update
    Registry-->>Sidebar: activeTasks[]
    Sidebar->>Sidebar: projectAgentTaskGroups(activeTasks)
    Sidebar->>User: render agent lanes + task chips
    User->>Sidebar: click task chip
    Sidebar->>User: open existing task menu/detail
```

## Compatibility / Risk

- No host API changes.
- No registry schema changes.
- Main risk is TUI layout overflow; mitigated with max 5 chips per agent and `+N` overflow indicator.
- If JSX flex wrapping is unreliable in OpenTUI, prefer deterministic rows over complex wrapping.
