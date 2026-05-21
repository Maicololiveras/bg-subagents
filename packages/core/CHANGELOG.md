# @maicolextic/bg-subagents-core

## 0.2.0

### Minor Changes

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

### Patch Changes

- 8f5c158: Add centralized logger with file routing and zero-stdout guarantee (internal)

  Phase 7.5 zero-pollution constraint: `createLogger(namespace)` now routes all
  diagnostic output to `~/.opencode/logs/bg-subagents.log` (POSIX) or
  `%APPDATA%\opencode\logs\bg-subagents.log` (Windows). stdout is reserved for
  user-visible markdown cards only. `BG_SUBAGENTS_LOG_FILE` env var overrides
  the default path. `BG_SUBAGENTS_DEBUG=true` additionally mirrors to stderr.
  `debug()` is a strict no-op when `BG_SUBAGENTS_DEBUG` is unset.

- 0c9f5cd: Add `TaskRegistry.markDelivered(id)` for delivery dedupe. Returns `true` on
  first call for a given id and `false` on subsequent calls — enables primary
  and fallback delivery channels to race safely without double-posting task
  completion messages to the main chat. Internal use by the opencode adapter's
  v14 delivery coordinator.
- Updated dependencies [0b61501]
  - @maicolextic/bg-subagents-protocol@1.0.1

## 0.1.1

### Patch Changes

- 03e3d1a: Republish core with `workspace:*` deps transformed to concrete versions. v0.1.0 on npm was published manually before the release workflow fix (PR #14) and still ships `workspace:*` literal in its package.json, breaking every consumer's `npm install`. This patch (v0.1.1) fixes that.

## 0.1.0

### Minor Changes

- 763dbd5: Initial release — v0.1.0.

  - **protocol**: First stable version of the zero-dep contract package (PROTOCOL_VERSION = 1.0.0). Exports TypeScript types, zod schemas, and the PolicyV1 shape.
  - **core**: Runtime package with policy loader + resolver, TaskRegistry, HistoryStore (JSONL + gzip rotation), Picker interface + ClackPicker, BackgroundInvoker + strategy chain, and structured `/task` CLI commands.
  - **opencode**: OpenCode adapter that registers `task_bg` tool, intercepts `task` via the before-hook, steers model output via chat.params, delivers completion via Bus event (primary) + synthetic chat.message fallback (2000ms ack timeout).

### Patch Changes

- Updated dependencies [763dbd5]
  - @maicolextic/bg-subagents-protocol@1.0.0
