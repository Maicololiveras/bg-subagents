# @maicolextic/bg-subagents-protocol

## 1.0.1

### Patch Changes

- 0b61501: Release v1.0.0: server + TUI production-ready plugin

  See docs/migration-v0.1-to-v1.0.md for upgrade instructions.

  Major changes:

  - New server-side PolicyResolver with per-agent default modes
  - New /task slash commands: policy, list, show, logs, kill, move-bg
  - New TUI layer: sidebar, Ctrl+B/Ctrl+F/down-arrow keybinds, plan-review dialog
  - ./tui subpath export for OpenCode 1.14.23+ TUI plugin loader
  - Zero stdout pollution (centralized file-routing logger)
  - Cross-platform portability (no hardcoded paths)
  - 788 tests green across monorepo (50 protocol + 291 core + 447 opencode)

## 1.0.0

### Major Changes

- 763dbd5: Initial release — v0.1.0.

  - **protocol**: First stable version of the zero-dep contract package (PROTOCOL_VERSION = 1.0.0). Exports TypeScript types, zod schemas, and the PolicyV1 shape.
  - **core**: Runtime package with policy loader + resolver, TaskRegistry, HistoryStore (JSONL + gzip rotation), Picker interface + ClackPicker, BackgroundInvoker + strategy chain, and structured `/task` CLI commands.
  - **opencode**: OpenCode adapter that registers `task_bg` tool, intercepts `task` via the before-hook, steers model output via chat.params, delivers completion via Bus event (primary) + synthetic chat.message fallback (2000ms ack timeout).
