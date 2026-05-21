# @maicolextic/bg-subagents-opencode

## 1.0.0

### Major Changes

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

- Updated dependencies [8f5c158]
- Updated dependencies [0c9f5cd]
- Updated dependencies [0b61501]
  - @maicolextic/bg-subagents-core@0.2.0
  - @maicolextic/bg-subagents-protocol@1.0.1

## 0.1.4

### Patch Changes

- Updated dependencies [03e3d1a]
  - @maicolextic/bg-subagents-core@0.1.1

## 0.1.3

### Patch Changes

- fe75509: Fix workspace:_ deps in published packages. `npm publish` (used by `changeset publish` for OIDC Trusted Publishing support) does not transform `workspace:_`protocol, and`pnpm publish` does not support OIDC auth. Solution: transform workspace deps to concrete versions via script before publishing. v0.1.1 and v0.1.2 on npm are broken — this republishes as 0.1.3 with fully resolved deps.

## 0.1.2

### Patch Changes

- 83c3479: Fix publish: `workspace:*` deps were being uploaded to npm literally (via `npm publish` under `changeset publish`), causing `npm install` to fail with `EUNSUPPORTEDPROTOCOL`. Switch release workflow to `pnpm publish` (pnpm >= 10.8), which transforms `workspace:*` to concrete versions AND supports OIDC Trusted Publishing.

  v0.1.1 on npm is broken (do not install) — this patch republishes as 0.1.2 with fixed dep resolution.

## 0.1.1

### Patch Changes

- 4023861: Add unified skill doc and upstream announcement drafts (docs only). Validates CI auto-publish flow with provenance.

## 0.1.0

### Minor Changes

- 763dbd5: Initial release — v0.1.0.

  - **protocol**: First stable version of the zero-dep contract package (PROTOCOL_VERSION = 1.0.0). Exports TypeScript types, zod schemas, and the PolicyV1 shape.
  - **core**: Runtime package with policy loader + resolver, TaskRegistry, HistoryStore (JSONL + gzip rotation), Picker interface + ClackPicker, BackgroundInvoker + strategy chain, and structured `/task` CLI commands.
  - **opencode**: OpenCode adapter that registers `task_bg` tool, intercepts `task` via the before-hook, steers model output via chat.params, delivers completion via Bus event (primary) + synthetic chat.message fallback (2000ms ack timeout).

### Patch Changes

- Updated dependencies [763dbd5]
  - @maicolextic/bg-subagents-protocol@1.0.0
  - @maicolextic/bg-subagents-core@0.1.0
