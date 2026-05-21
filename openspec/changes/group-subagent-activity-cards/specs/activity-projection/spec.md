# Activity Projection Specification

## Purpose

Activity Projection formats subagent status and results for user-facing surfaces while preserving a clean main OpenCode chat.

## Requirements

### Requirement: Clean Chat Guarantee

The system MUST NOT pollute the main OpenCode chat with verbose bg-subagents logs when delivering background task results.

#### Scenario: Delivering a final background result
- GIVEN a completed subagent task
- WHEN `deliverBgResult` delivers the final result
- THEN the system MUST format the delivery as a compact agent delivery
- AND it MUST call the host with `noReply: true`
- AND it MUST NOT include raw verbose logs in the parent chat delivery

### Requirement: Detail Surfaces Retain Logs

The system SHOULD keep detailed logs and task evidence available through task detail surfaces.

#### Scenario: User opens a task detail block
- GIVEN a task has detailed output, logs, or status history
- WHEN the user opens that task from the grouped activity UI
- THEN the system SHOULD present detail through the task menu/dialog path
- AND the main chat SHOULD remain limited to final compact summaries
