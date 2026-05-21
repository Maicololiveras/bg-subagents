# Control TUI Specification

## Purpose

The Control TUI provides visual management and status for foreground/background subagent work inside OpenCode without forcing the user to read loose operational logs in the main chat.

## Requirements

### Requirement: Agent Task Grouping

The system MUST group active subagent tasks by agent type in the activity panel sidebar.

#### Scenario: Multiple tasks from different agents
- GIVEN active tasks from different agent types
- WHEN the sidebar renders the task area
- THEN it MUST display a distinct lane/header for each agent type
- AND it MUST render each task under its corresponding agent lane

### Requirement: Compact Subagent Instances

The system MUST display individual task instances for a grouped agent in a compact layout.

#### Scenario: Several instances of the same agent
- GIVEN an agent type with multiple active tasks
- WHEN the agent lane is rendered
- THEN visible tasks MUST be displayed as compact blocks or chips
- AND the lane SHOULD show up to five visible instances
- AND additional instances SHOULD be summarized with a `+N` overflow indicator

### Requirement: Task Interaction

The system MUST allow users to inspect a specific subagent task without polluting the main chat.

#### Scenario: Selecting a subagent block
- GIVEN a rendered subagent block for a specific task
- WHEN the user clicks or right-clicks that block
- THEN the system MUST open the task menu/detail view for that exact task
- AND the detail path MUST provide access to logs, transcript/history, output, and status where available

### Requirement: Thinking And Harness Notes Lane

The system SHOULD keep bg-subagents-owned thinking, orchestration notes, and operational status in a dedicated compact lane.

#### Scenario: Harness produces operational notes
- GIVEN the harness has orchestration/activity notes to display
- WHEN the control sidebar renders
- THEN those notes SHOULD appear in a compact activity/thinking lane
- AND they SHOULD NOT be expanded into verbose main-chat text by bg-subagents delivery code
