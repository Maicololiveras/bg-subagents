/**
 * @maicolextic/bg-subagents-control-tui — TUI entry point (v0.6)
 *
 * Active control panel for subagent delegation:
 *   - Ctrl+P → "Edit agent policies…" → 2-step DialogSelect cycle (BG/FG/Default)
 *   - Ctrl+Shift+P → direct shortcut to the policy editor dialog
 *   - Ctrl+P → ACTIVE TASKS (live, dynamic) — move FG→BG, kill, view
 *   - Sidebar widget: shows active tasks live + policy state
 *   - Persistence via api.kv + ~/.config/bg-subagents/policy.jsonc (server bridge)
 *   - Server plugin steers the LLM via tool.definition hook (task ↔ task_bg)
 *
 * Mid-flight FG→BG conversion:
 *   1. orchestrator calls native `task` tool → child session created
 *   2. TUI plugin detects via session.created event → tracks as running
 *   3. user opens Ctrl+P, picks "Move <agent> to BG"
 *   4. abort child → orchestrator's task call returns → parent UNBLOCKS
 *   5. spawn new child + promptAsync → true BG dispatch
 *   6. on session.idle → deliver to parent via prompt({noReply})
 *
 * Net: orchestrator's blocking delegation is converted into async dispatch
 * mid-flight, without touching server-side hooks.
 */

import type { TuiPlugin, TuiPluginApi } from "@opencode-ai/plugin/tui";
import { createLogger } from "@maicolextic/bg-subagents-core";
import { createSignal, createMemo, For, Show, onCleanup } from "solid-js";
import { AGENTS, AGENTS_BY_CATEGORY } from "./agents.js";
import {
  writePolicyFile,
  readPolicyFile,
  POLICY_PATH,
  type Mode,
} from "./policy-writer.js";
import {
  createTaskRegistry,
  subscribeToSessionEvents,
  type ActiveTask,
} from "./events.js";
import { moveTaskToBg, killTask, deliverBgResult, projectedActionEnabled } from "./actions.js";
import {
  markAutoFlipParent,
  shouldAutoFlipTask,
} from "./auto-flip.js";
import {
  createCodexStatusMonitor,
  formatCodexStatusLines,
  type CodexStatusSnapshot,
} from "./codex-status.js";
import {
  PROJECTED_STATUS_MARKER,
  formatTaskDetailRows,
  formatTaskElapsed,
  projectAgentTaskGroups,
  projectTaskActivityCards,
  shortTaskId,
} from "./task-ui.js";
import { projectTaskActivityVms, projectTaskStatus } from "./activity-projection.js";
import {
  createOrchestratorActivityRegistry,
  formatOrchestratorActivityLines,
  subscribeToOrchestratorActivity,
} from "./orchestrator-activity.js";

const PLUGIN_ID = "bg-subagents-control-tui";
const SIDEBAR_ORDER = 80;
const KV_KEY_PREFIX = "bg-subagents.policy";

const logger = createLogger("control-tui:boot");

const MODES = ["bg", "fg", "default"] as const;

const MODE_LABEL: Record<Mode, string> = {
  bg: "Background",
  fg: "Foreground (blocking)",
  default: "Default (per agent)",
};

const MODE_ICON: Record<Mode, string> = {
  bg: "BG",
  fg: "FG",
  default: "DF",
};

const MODE_COLOR: Record<Mode, string> = {
  bg: "#38bdf8",
  fg: "#fb923c",
  default: "#a3a3a3",
};

const STATUS_COLOR: Record<ActiveTask["status"], string> = {
  queued: "#a3a3a3",
  running: "#f59e0b",
  done: "#22c55e",
  error: "#ef4444",
  cancelled: "#a3a3a3",
  "bg-detached": "#38bdf8",
};

const ACTIVITY_CARD_COLOR = {
  thinking: "#a78bfa",
  tool: "#38bdf8",
  message: "#22c55e",
  event: "#a3a3a3",
} as const;

const TASK_CARD_LIMIT = 8;

// ---------------------------------------------------------------------------
// Sidebar widget
// ---------------------------------------------------------------------------

interface WidgetProps {
  policies: () => Record<string, Mode>;
  activeTasks: () => readonly ActiveTask[];
  codexStatus: () => CodexStatusSnapshot | undefined;
  orchestratorLines: () => readonly string[];
  onTaskRightClick: (task: ActiveTask) => void;
  sessionID?: string | undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  api: any;
}

interface SessionTokens {
  input: number;
  output: number;
  reasoning: number;
  cache_read: number;
  cache_write: number;
  cost: number;
}

function sumSessionTokens(messages: readonly unknown[] | undefined): SessionTokens {
  const totals: SessionTokens = {
    input: 0,
    output: 0,
    reasoning: 0,
    cache_read: 0,
    cache_write: 0,
    cost: 0,
  };
  if (!Array.isArray(messages)) return totals;
  for (const m of messages) {
    const info = (m as { info?: { role?: string; tokens?: { input?: number; output?: number; reasoning?: number; cache?: { read?: number; write?: number } }; cost?: number } })?.info;
    if (info?.role !== "assistant") continue;
    const t = info.tokens;
    if (!t) continue;
    totals.input += t.input ?? 0;
    totals.output += t.output ?? 0;
    totals.reasoning += t.reasoning ?? 0;
    totals.cache_read += t.cache?.read ?? 0;
    totals.cache_write += t.cache?.write ?? 0;
    totals.cost += info.cost ?? 0;
  }
  return totals;
}

function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1000000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1000000).toFixed(2)}M`;
}

function SidebarWidget(props: WidgetProps) {
  // 1-second tick — drives live elapsed counters on every running task.
  // onCleanup ensures the interval stops if the slot unmounts.
  const [now, setNow] = createSignal(Date.now());
  const tickHandle = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(tickHandle));

  const policySummary = createMemo(() => {
    const counts: Record<Mode, number> = { bg: 0, fg: 0, default: 0 };
    for (const agent of AGENTS) {
      const mode = props.policies()[agent.name] ?? "default";
      counts[mode]++;
    }
    return counts;
  });

  const taskGroups = createMemo(() =>
    projectAgentTaskGroups(props.activeTasks(), {
      maxVisibleTasks: TASK_CARD_LIMIT,
      maxTasksPerAgent: 5,
    }),
  );

  // Token usage — read from api.state.session.messages(sessionID).
  // Depends on now() so we re-fetch every second; this is cheap for a sidebar
  // and guarantees freshness even if the state accessor isn't Solid-reactive.
  const tokenStats = createMemo<SessionTokens>(() => {
    now(); // subscribe to tick for periodic refresh
    const sid = props.sessionID;
    if (!sid) return { input: 0, output: 0, reasoning: 0, cache_read: 0, cache_write: 0, cost: 0 };
    try {
      const msgs = props.api?.state?.session?.messages?.(sid);
      return sumSessionTokens(msgs);
    } catch {
      return { input: 0, output: 0, reasoning: 0, cache_read: 0, cache_write: 0, cost: 0 };
    }
  });

  return (
    <box flexDirection="column" padding={1} borderStyle="single">
      <text bold fg="#e5e7eb">bg-control</text>

      {/* Active tasks (live tracking) — right-click for context menu */}
      <Show when={taskGroups().length > 0}>
        <text dim>tasks - grouped; click/right-click block</text>
        <For each={taskGroups()}>
          {(group) => (
            <box flexDirection="column" borderStyle="single" paddingX={1}>
              <text>
                <span bold>{group.agent}</span>{" "}
                <span dim>x{group.totalCount}</span>
              </text>
              <box flexDirection="row" gap={1}>
                <For each={group.tasks}>
                  {(task) => {
                    const projected = () => projectTaskActivityVms([task], now())[0];
                    const badge = () => projected()?.box.badge ?? "FG";
                    const status = () => projected()?.status ?? task.status;
                    return (
                      <box
                        flexDirection="column"
                        borderStyle="single"
                        paddingX={1}
                        onMouseDown={(e: { button: number; preventDefault?: () => void }) => {
                          // Right button (2) opens context menu; left click is safe in the sidebar.
                          if (e.button === 2 || e.button === 0) {
                            e.preventDefault?.();
                            props.onTaskRightClick(task);
                          }
                        }}
                      >
                        <text>
                          <span fg={STATUS_COLOR[task.status]}>{PROJECTED_STATUS_MARKER[status()]}</span>{" "}
                          <span fg={badge() === "BG" ? MODE_COLOR.bg : MODE_COLOR.fg}>{badge()}</span>
                        </text>
                        <text dim>{formatTaskElapsed(task, now())}</text>
                        <text dim>#{shortTaskId(task)}</text>
                      </box>
                    );
                  }}
                </For>
                <Show when={group.hiddenCount > 0}>
                  <box borderStyle="single" paddingX={1}>
                    <text dim>+{group.hiddenCount}</text>
                  </box>
                </Show>
              </box>
            </box>
          )}
        </For>
      </Show>

      <Show when={props.orchestratorLines().length > 0}>
        <text dim>orchestrator</text>
        <For each={props.orchestratorLines()}>
          {(line) => <text dim>{line}</text>}
        </For>
      </Show>

      {/* Policy summary */}
      <text dim>policy</text>
      <box flexDirection="row" gap={1}>
        <text><span fg={MODE_COLOR.bg}>{MODE_ICON.bg}</span> {policySummary().bg}</text>
        <text><span fg={MODE_COLOR.fg}>{MODE_ICON.fg}</span> {policySummary().fg}</text>
        <text><span fg={MODE_COLOR.default}>{MODE_ICON.default}</span> {policySummary().default}</text>
      </box>

      {/* Token usage — live, focused on output (what the model produced) */}
      <Show when={props.sessionID}>
        <text dim>tokens (out / in)</text>
        <box flexDirection="row" gap={1}>
          <text>out {formatTokens(tokenStats().output)}</text>
          <text dim>in {formatTokens(tokenStats().input)}</text>
        </box>
        <Show when={tokenStats().reasoning > 0}>
          <text dim>reasoning {formatTokens(tokenStats().reasoning)}</text>
        </Show>
        <Show when={tokenStats().cache_read + tokenStats().cache_write > 0}>
          <text dim>
            cache r:{formatTokens(tokenStats().cache_read)} w:{formatTokens(tokenStats().cache_write)}
          </text>
        </Show>
      </Show>

      {/* Codex status — rendered from monitor snapshot only; never shells from UI render. */}
      <text dim>codex</text>
      <For each={formatCodexStatusLines(props.codexStatus())}>
        {(line) => <text>{line}</text>}
      </For>

      <text dim>ctrl+p -&gt; "bg-control"</text>
    </box>
  );
}

// ---------------------------------------------------------------------------
// TUI plugin function
// ---------------------------------------------------------------------------

const Tui: TuiPlugin = async (api: TuiPluginApi) => {
  logger.info("control-tui v0.6 boot starting", { plugin_id: PLUGIN_ID });

  // ---------------------------------------------------------------------------
  // 1. Hydrate default policies (Ctrl+P configurable)
  // ---------------------------------------------------------------------------
  const fromFile = readPolicyFile();
  const initial: Record<string, Mode> = {};
  for (const agent of AGENTS) {
    const fileMode = fromFile[agent.name];
    if (fileMode) {
      initial[agent.name] = fileMode;
    } else {
      const stored = (api as { kv?: { get?: (key: string) => unknown } }).kv?.get?.(
        `${KV_KEY_PREFIX}.${agent.name}`,
      );
      initial[agent.name] =
        stored === "bg" || stored === "fg" || stored === "default"
          ? stored
          : "default";
    }
  }
  const [policies, setPolicies] = createSignal(initial);
  const [codexStatus, setCodexStatus] = createSignal<CodexStatusSnapshot>();

  try {
    writePolicyFile(initial);
  } catch (err) {
    logger.warn("policy file write failed", { error: String(err) });
  }

  // ---------------------------------------------------------------------------
  // 2. Live task registry (Ctrl+M area)
  // ---------------------------------------------------------------------------
  const registry = createTaskRegistry();
  const orchestratorActivity = createOrchestratorActivityRegistry();

  // Subscribe to OpenCode session events
  const actionLogger = {
    info: (msg: string, fields?: Record<string, unknown>) =>
      logger.info(msg, fields),
    warn: (msg: string, fields?: Record<string, unknown>) =>
      logger.warn(msg, fields),
    error: (msg: string, fields?: Record<string, unknown>) =>
      logger.error(msg, fields),
  };

  const codexStatusMonitor = createCodexStatusMonitor({
    onSnapshot: setCodexStatus,
    logger: actionLogger,
  });
  codexStatusMonitor.start();

  // Anti-loop tracking: parents whose tasks we recently auto-flipped.
  // Without this, the new BG child we create also fires session.created → would
  // trigger auto-flip again → infinite loop (observed: 53 cascading completions).
  const recentlyFlippedParents = new Map<string, number>();

  const disposeEvents = subscribeToSessionEvents({
    api,
    registry,
    logger: actionLogger,
    onChildCreated: async (task) => {
      // AUTO-FLIP: when the orchestrator delegates to a BG-policy agent via
      // the synchronous `task` tool, immediately convert it to async by
      // aborting + respawning with task_bg. Plugin-side deterministic — does
      // NOT depend on the LLM choosing task_bg.
      const decision = shouldAutoFlipTask(task, policies(), recentlyFlippedParents);
      if (decision.reason === "not-bg-policy") {
        logger.info("auto-flip: agent not BG-policy, skipping", {
          agent: task.agent,
          mode: policies()[task.agent] ?? "default",
        });
        return;
      }

      const parentID = task.parentSessionID;
      // Anti-loop guard: skip if this parent was auto-flipped recently. This
      // blocks the cascade where moveTaskToBg's own session.create fires again.
      if (!decision.shouldFlip) {
        logger.info("auto-flip: skipping (parent recently flipped)", {
          agent: task.agent,
          parent: parentID,
          ms_since_last: decision.msSinceLastFlip,
        });
        return;
      }

      logger.info("auto-flip: agent is BG-policy, scheduling move-to-BG", {
        agent: task.agent,
        child: task.childSessionID,
      });
      // ~2s gives the orchestrator time to inject the prompt as the child's
      // first user message. Then moveTaskToBg can recover it via session.messages.
      setTimeout(() => {
        // Mark parent BEFORE calling moveTaskToBg so the respawned child's
        // session.created event sees the recent-flip mark and is skipped.
        markAutoFlipParent(task, recentlyFlippedParents);
        void moveTaskToBg({ api, registry, logger: actionLogger }, task).then(
          (result) => {
            if (!result.ok) {
              logger.warn("auto-flip: moveTaskToBg failed", {
                agent: task.agent,
                error: result.error,
              });
              // Allow retry on next delegation if we failed
              if (parentID) recentlyFlippedParents.delete(parentID);
            } else {
              logger.info("auto-flip: success — orchestrator unblocked", {
                agent: task.agent,
                new_child: result.newChildID,
              });
            }
          },
        );
      }, 2000);
    },
    onChildIdle: async (task) => {
      // Only auto-deliver for BG-detached tasks (we own the dispatch)
      if (task.status === "bg-detached" || task.newChildSessionID) {
        await deliverBgResult({ api, registry, logger: actionLogger }, task);
      }
    },
  });
  const disposeOrchestratorActivity = subscribeToOrchestratorActivity({
    api,
    registry: orchestratorActivity,
    taskRegistry: registry,
  });

  // ---------------------------------------------------------------------------
  // 3. Policy setters (Ctrl+P actions)
  // ---------------------------------------------------------------------------
  const setAgentPolicy = (agentName: string, mode: Mode) => {
    const next = { ...policies(), [agentName]: mode };
    setPolicies(next);
    (api as { kv?: { set?: (k: string, v: string) => void } }).kv?.set?.(
      `${KV_KEY_PREFIX}.${agentName}`,
      mode,
    );
    try {
      writePolicyFile(next);
    } catch (err) {
      logger.warn("policy file write failed", { error: String(err) });
    }
    api.ui?.toast?.({
      variant: "info",
      title: "bg-control",
      message: `${agentName} -> ${MODE_LABEL[mode]}`,
    });
  };

  // ---------------------------------------------------------------------------
  // 3b. Policy Editor — interactive 2-step dialog (DialogSelect cycle)
  //
  //     Step 1: pick agent (20 entries with category + current mode shown)
  //     Step 2: pick mode for selected agent (BG / FG / Default)
  //     Step 3: persist + toast + reopen step 1 (so user can edit several)
  //
  //     Esc cancels at any step; dialog.clear() resets.
  // ---------------------------------------------------------------------------
  const openPolicyEditor = () => {
    const dialog = (api.ui as { dialog?: { replace: (r: () => unknown, onClose?: () => void) => void; clear: () => void } }).dialog;
    const DialogSelect = (api.ui as { DialogSelect?: (p: unknown) => unknown }).DialogSelect;
    if (!dialog || !DialogSelect) {
      api.ui?.toast?.({
        variant: "warning",
        title: "bg-control",
        message: "DialogSelect not available - fallback to command palette entries",
      });
      return;
    }

    const renderModeStep = (agentName: string) => {
      const currentMode = policies()[agentName] ?? "default";
      logger.info("policy editor: opening mode step", { agentName, currentMode });
      const options = MODES.map((mode) => ({
        title: `${currentMode === mode ? "* " : "  "}${MODE_ICON[mode]} ${MODE_LABEL[mode]}`,
        value: mode as string,
        description:
          mode === "bg"
            ? "Auto-dispatch via task_bg - orchestrator never blocks"
            : mode === "fg"
              ? "Block parent in task tool - synchronous result"
              : "Use OpenCode default behavior (no policy override)",
      }));

      dialog.replace(
        () =>
          DialogSelect({
            title: `Policy for "${agentName}"`,
            options,
            onSelect: (opt: { value: string }) => {
              logger.info("policy editor: mode picked", {
                agentName,
                mode: opt.value,
              });
              setAgentPolicy(agentName, opt.value as Mode);
              // Loop back to agent picker so user can keep editing.
              // Only Esc closes the editor entirely.
              renderAgentStep();
            },
          }),
        () => {
          logger.info("policy editor: mode step closed (esc)");
        },
      );
    };

    const renderAgentStep = () => {
      logger.info("policy editor: opening agent step");
      const options = AGENTS.map((agent) => {
        const mode = policies()[agent.name] ?? "default";
        return {
          title: `${MODE_ICON[mode]} ${agent.name}`,
          value: agent.name,
            description: `${MODE_LABEL[mode]} | ${agent.description ?? agent.category}`,
          category: agent.category,
        };
      });

      dialog.replace(
        () =>
          DialogSelect({
            title: "bg-control | Edit agent policy",
            options,
            onSelect: (opt: { value: string }) => {
              logger.info("policy editor: agent picked", { agent: opt.value });
              renderModeStep(opt.value);
            },
          }),
        () => {
          logger.info("policy editor: agent step closed (esc)");
        },
      );
    };

    renderAgentStep();
  };

  // ---------------------------------------------------------------------------
  // 3c. Task Context Menu — opened by right-click on a task line in the sidebar
  //
  //     Options depend on task.status:
  //       running       → Move to BG · Kill · Dismiss
  //       bg-detached   → Kill · Dismiss   (already async, can't move)
  //       done / error  → Dismiss          (just clears from registry)
  //
  //     Esc cancels.
  // ---------------------------------------------------------------------------
  const openTaskMenu = (task: ActiveTask) => {
    const dialog = (api.ui as { dialog?: { replace: (r: () => unknown, onClose?: () => void) => void; clear: () => void } }).dialog;
    const DialogSelect = (api.ui as { DialogSelect?: (p: unknown) => unknown }).DialogSelect;
    if (!dialog || !DialogSelect) {
      api.ui?.toast?.({
        variant: "warning",
        title: "bg-control",
        message: "Context menu unavailable — use Ctrl+P to manage this task",
      });
      return;
    }

    const ctx = { api, registry, logger: actionLogger };
    interface MenuAction {
      action: "view-details" | "move-bg" | "kill" | "dismiss" | "back" | "close";
      title: string;
      description: string;
    }

    const taskActions = (): MenuAction[] => {
      const next: MenuAction[] = [
        {
          action: "view-details",
          title: "View details / Ver detalle",
          description: "Open the compact task detail panel without dumping logs into chat",
        },
      ];

      if (projectedActionEnabled(task, "move-to-BG")) {
        next.push({
          action: "move-bg",
          title: "FG -> BG  Move to Background",
          description: "Abort + respawn so orchestrator unblocks immediately",
        });
      }
      if (projectedActionEnabled(task, "kill")) {
        next.push({
          action: "kill",
          title: "X  Kill task",
          description: "Abort the child session - no replacement",
        });
      }
      const projectedStatus = projectTaskStatus(task);
      const dismissTitle = (projectedStatus === "stale" || projectedStatus === "maybe-unknown")
        ? "-  Dismiss stale card (does not abort)"
        : "-  Dismiss from sidebar";
      next.push({
        action: "dismiss",
        title: dismissTitle,
        description: (projectedStatus === "stale" || projectedStatus === "maybe-unknown")
          ? "Hide this warning row only (does not abort child execution)"
          : "Remove this entry from the active list (does not abort)",
      });
      return next;
    };

    const actions: MenuAction[] = [];
    actions.push(...taskActions());

    const runAction = (action: MenuAction["action"]) => {
      dialog.clear();
      if (action === "view-details") {
        openTaskDetails();
      } else if (action === "move-bg") {
        const liveTask = registry.getTask(task.childSessionID) ?? task;
        if (!projectedActionEnabled(liveTask, "move-to-BG")) {
          api.ui?.toast?.({
            variant: "warning",
            title: "bg-control",
            message: "Move to BG no longer available for this task state",
          });
          return;
        }
        void moveTaskToBg(ctx, liveTask).then((r) => {
          if (!r.ok) {
            api.ui?.toast?.({
              variant: "error",
              title: "bg-control",
              message: `Move to BG failed: ${r.error}`,
            });
          }
        });
      } else if (action === "kill") {
        const liveTask = registry.getTask(task.childSessionID) ?? task;
        if (!projectedActionEnabled(liveTask, "kill")) {
          api.ui?.toast?.({
            variant: "warning",
            title: "bg-control",
            message: "Kill no longer available for this task state",
          });
          return;
        }
        void killTask(ctx, liveTask);
      } else if (action === "dismiss") {
        registry.removeTask(task.childSessionID);
      }
    };

    const openTaskDetails = () => {
      const detail = projectTaskActivityVms([task])[0]?.detail;
      const detailOptions: MenuAction[] = (detail?.rows ?? []).map((row) => ({
        action: "close",
        title: row.label,
        description: row.value,
      }));
      if (detail?.reference) {
        detailOptions.push({
          action: "close",
          title: "Reference",
          description: detail.reference,
        });
      }

      detailOptions.push(...taskActions().filter((a) => a.action !== "view-details"));
      detailOptions.push({
        action: "back",
        title: "Back / Volver",
        description: "Return to task actions",
      });

      dialog.replace(
        () =>
          DialogSelect({
            title: `bg-control | ${task.agent} details`,
            options: detailOptions.map((a) => ({
              title: a.title,
              value: a.action,
              description: a.description,
            })),
            onSelect: (opt: { value: string }) => {
              if (opt.value === "back") {
                openTaskMenu(task);
              } else if (opt.value === "close") {
                dialog.clear();
              } else {
                runAction(opt.value as MenuAction["action"]);
              }
            },
          }),
        () => {
          logger.info("task details: closed (esc)");
        },
      );
    };

    logger.info("task menu: opening", {
      agent: task.agent,
      status: task.status,
      actions: actions.length,
    });

    dialog.replace(
      () =>
        DialogSelect({
          title: `${task.agent} | ${formatTaskElapsed(task)} | ${task.status}`,
          options: actions.map((a) => ({
            title: a.title,
            value: a.action,
            description: a.description,
          })),
          onSelect: (opt: { value: string }) => {
            logger.info("task menu: action picked", {
              agent: task.agent,
              action: opt.value,
            });
            runAction(opt.value as MenuAction["action"]);
          },
        }),
      () => {
        logger.info("task menu: closed (esc)");
      },
    );
  };

  const openTaskOverlay = (initialTask: ActiveTask) => {
    const dialog = (api.ui as { dialog?: { replace: (r: () => unknown, onClose?: () => void) => void; clear: () => void; setSize?: (size: "medium" | "large" | "xlarge") => void } }).dialog;
    const Dialog = (api.ui as { Dialog?: (p: unknown) => unknown }).Dialog;
    if (!dialog || !Dialog) {
      openTaskMenu(initialTask);
      return;
    }

    const [selectedID, setSelectedID] = createSignal(initialTask.childSessionID);
    const [overlayNow, setOverlayNow] = createSignal(Date.now());
    const overlayTick = setInterval(() => setOverlayNow(Date.now()), 1000);
    const closeOverlay = () => {
      clearInterval(overlayTick);
      dialog.clear();
    };
    dialog.setSize?.("xlarge");

    const selectedTask = () => {
      const tasks = registry.tasks();
      return tasks.find((task) => task.childSessionID === selectedID()) ?? initialTask;
    };
    const groups = () => projectAgentTaskGroups(registry.tasks(), {
      maxVisibleTasks: 20,
      maxTasksPerAgent: 5,
    });
    const activityCards = () => {
      overlayNow();
      const task = selectedTask();
      const childSessionID = task.newChildSessionID ?? task.childSessionID;
      try {
        const messages = (api as { state?: { session?: { messages?: (sessionID: string) => readonly unknown[] } } })
          .state?.session?.messages?.(childSessionID);
        return projectTaskActivityCards(messages, task.progressEvents ?? [], { maxCards: 8 });
      } catch {
        return projectTaskActivityCards(undefined, task.progressEvents ?? [], { maxCards: 8 });
      }
    };

    dialog.replace(
      () =>
        Dialog({
          size: "xlarge",
          onClose: closeOverlay,
          children: (
            <box flexDirection="column" padding={1}>
              <text bold fg="#e5e7eb">bg-control | agent activity</text>
              <text dim>click a block to inspect; actions stay inside this panel</text>

              <For each={groups()}>
                {(group) => (
                  <box flexDirection="column" borderStyle="single" paddingX={1}>
                    <text>
                      <span bold>{group.agent}</span>{" "}
                      <span dim>x{group.totalCount}</span>
                    </text>
                    <box flexDirection="row" gap={1}>
                      <For each={group.tasks}>
                        {(task) => {
                          const projected = () => projectTaskActivityVms([task], Date.now())[0];
                          const isSelected = () => selectedID() === task.childSessionID;
                          const badge = () => projected()?.box.badge ?? "FG";
                          const status = () => projected()?.status ?? task.status;
                          return (
                            <box
                              flexDirection="column"
                              borderStyle="single"
                              paddingX={1}
                              onMouseDown={(e: { button: number; preventDefault?: () => void }) => {
                                if (e.button === 0 || e.button === 2) {
                                  e.preventDefault?.();
                                  setSelectedID(task.childSessionID);
                                }
                              }}
                            >
                              <text>
                                <span fg={isSelected() ? "#facc15" : STATUS_COLOR[task.status]}>{PROJECTED_STATUS_MARKER[status()]}</span>{" "}
                                <span fg={badge() === "BG" ? MODE_COLOR.bg : MODE_COLOR.fg}>{badge()}</span>
                              </text>
                              <text dim>{formatTaskElapsed(task, Date.now())}</text>
                              <text dim>#{shortTaskId(task)}</text>
                            </box>
                          );
                        }}
                      </For>
                      <Show when={group.hiddenCount > 0}>
                        <box borderStyle="single" paddingX={1}>
                          <text dim>+{group.hiddenCount}</text>
                        </box>
                      </Show>
                    </box>
                  </box>
                )}
              </For>

              <box flexDirection="column" borderStyle="single" paddingX={1}>
                <text bold fg="#e5e7eb">selected: {selectedTask().agent}</text>
                <For each={formatTaskDetailRows(selectedTask(), overlayNow())}>
                  {(row) => (
                    <text>
                      <span fg="#93c5fd">{row.title}</span>{" "}
                      <span dim>{row.description}</span>
                    </text>
                  )}
                </For>
              </box>

              <box flexDirection="column" borderStyle="single" paddingX={1}>
                <text bold fg="#e5e7eb">activity cards | thinking / tools / events</text>
                <Show when={activityCards().length > 0} fallback={<text dim>No child activity captured yet.</text>}>
                  <For each={activityCards()}>
                    {(card) => (
                      <box flexDirection="column" borderStyle="single" paddingX={1}>
                        <text>
                          <span fg={ACTIVITY_CARD_COLOR[card.kind]}>{card.kind.toUpperCase()}</span>{" "}
                          <span bold>{card.title}</span>{" "}
                          <Show when={card.status}><span dim>[{card.status}]</span></Show>
                        </text>
                        <text dim>{card.description}</text>
                      </box>
                    )}
                  </For>
                </Show>
                <text dim>Cards read child session messages when OpenCode exposes them; otherwise they fall back to task events.</text>
              </box>
            </box>
          ),
        }),
      () => {
        clearInterval(overlayTick);
        logger.info("task overlay: closed (esc)");
      },
    );
  };

  const applyToAll = (mode: Mode, label: string) => {
    const next: Record<string, Mode> = {};
    for (const agent of AGENTS) {
      next[agent.name] = mode;
      (api as { kv?: { set?: (k: string, v: string) => void } }).kv?.set?.(
        `${KV_KEY_PREFIX}.${agent.name}`,
        mode,
      );
    }
    setPolicies(next);
    try {
      writePolicyFile(next);
    } catch (err) {
      logger.warn("batch file write failed", { error: String(err) });
    }
    api.ui?.toast?.({
      variant: "success",
      title: "bg-control",
      message: label,
    });
  };

  // ---------------------------------------------------------------------------
  // 4. Sidebar slot
  // ---------------------------------------------------------------------------
  api.slots.register({
    order: SIDEBAR_ORDER,
    slots: {
      sidebar_content(slotProps: { session_id?: string }) {
        return (
          <SidebarWidget
            policies={policies}
            activeTasks={registry.tasks}
            codexStatus={codexStatus}
            orchestratorLines={() => formatOrchestratorActivityLines(orchestratorActivity.snippets())}
            onTaskRightClick={openTaskOverlay}
            sessionID={slotProps?.session_id}
            api={api}
          />
        );
      },
    },
  } as never);

  // ---------------------------------------------------------------------------
  // 5. Command palette — STATIC (policies) + DYNAMIC (active tasks)
  // ---------------------------------------------------------------------------
  const commandDispose = api.command.register(() => {
    const cmds: Array<{
      title: string;
      value: string;
      description?: string;
      category: string;
      keybind?: string;
      onSelect: () => void;
    }> = [];

    // === ACTIVE TASKS (dynamic, generated from registry) ===
    const tasks = registry.tasks().filter((t) => t.status === "running");
    for (const task of tasks) {
      const elapsedSec = Math.floor((Date.now() - task.started) / 1000);
      const desc = task.description ?? "Active subagent task";

      if (projectedActionEnabled(task, "move-to-BG")) {
        cmds.push({
          title: `FG -> BG Move "${task.agent}" to BG (${elapsedSec}s elapsed)`,
          value: `bg-control.task.move-bg.${task.childSessionID}`,
          description: `Abort and respawn in true background - orchestrator unblocks. ${desc}`,
          category: "bg-control / Active Tasks (Ctrl+M)",
          onSelect: () => {
            void moveTaskToBg(
              { api, registry, logger: actionLogger },
              task,
            ).then((result) => {
              if (!result.ok) {
                api.ui?.toast?.({
                  variant: "error",
                  title: "bg-control",
                  message: `Move to BG failed: ${result.error}`,
                });
              }
            });
          },
        });
      }

      if (projectedActionEnabled(task, "kill")) {
        cmds.push({
          title: `X Kill "${task.agent}" (${elapsedSec}s elapsed)`,
          value: `bg-control.task.kill.${task.childSessionID}`,
          description: `Abort the child session - no replacement. ${desc}`,
          category: "bg-control / Active Tasks (Ctrl+M)",
          onSelect: () => {
            void killTask({ api, registry, logger: actionLogger }, task);
          },
        });
      }
    }

    // Helper: open task list info if no tasks are running
    if (tasks.length === 0) {
      cmds.push({
        title: "No active subagent tasks",
        value: "bg-control.task.empty",
        description:
          "When the orchestrator delegates tasks, they will appear here for live management.",
        category: "bg-control / Active Tasks (Ctrl+M)",
        onSelect: () => {
          api.ui?.toast?.({
            variant: "info",
            title: "bg-control",
            message:
              "No active tasks - delegate via orchestrator first, then come back here",
          });
        },
      });
    }

    // === Policy Editor — single entry that opens DialogSelect cycle ===
    cmds.push({
      title: "Edit agent policies... (interactive)",
      value: "bg-control.policy.edit",
      description:
        "Open a 2-step dialog to set BG/FG/Default per agent - replaces 60+ palette entries with one filterable picker",
      category: "bg-control / Policy editor",
      keybind: "ctrl+shift+p",
      onSelect: () => openPolicyEditor(),
    });

    // === STATIC: Batch ops ===
    for (const category of Object.keys(AGENTS_BY_CATEGORY)) {
      for (const mode of MODES) {
        cmds.push({
          title: `${MODE_ICON[mode]} ALL ${category} -> ${MODE_LABEL[mode]}`,
          value: `bg-control.batch.${category}.${mode}`,
          description: `Apply ${mode} to all ${category} agents`,
          category: "bg-control / Batch by category",
          onSelect: () => {
            const targets = AGENTS_BY_CATEGORY[category] ?? [];
            const next = { ...policies() };
            for (const agent of targets) {
              next[agent.name] = mode;
              (api as { kv?: { set?: (k: string, v: string) => void } }).kv?.set?.(
                `${KV_KEY_PREFIX}.${agent.name}`,
                mode,
              );
            }
            setPolicies(next);
            try {
              writePolicyFile(next);
            } catch (err) {
              logger.warn("category file write failed", { error: String(err) });
            }
            api.ui?.toast?.({
              variant: "success",
              title: "bg-control",
              message: `${category} agents -> ${MODE_LABEL[mode]}`,
            });
          },
        });
      }
    }

    cmds.push({
      title: "BG ALL agents -> BG",
      value: "bg-control.all.bg",
      description: "All agents run in background mode",
      category: "bg-control / Global batch",
      onSelect: () => applyToAll("bg", "All agents -> BG"),
    });
    cmds.push({
      title: "FG ALL agents -> FG",
      value: "bg-control.all.fg",
      description: "All agents run in foreground (blocking) mode",
      category: "bg-control / Global batch",
      onSelect: () => applyToAll("fg", "All agents -> FG"),
    });
    cmds.push({
      title: "-- Reset ALL -> Default",
      value: "bg-control.reset",
      description: "Clear all policy overrides",
      category: "bg-control / Global batch",
      onSelect: () => applyToAll("default", "All agents reset to default"),
    });
    cmds.push({
      title: "Show policy file path",
      value: "bg-control.show-path",
      description: "Display the policy.jsonc path for manual edit",
      category: "bg-control / Info",
      onSelect: () => {
        api.ui?.toast?.({
          variant: "info",
          title: "Policy file",
          message: POLICY_PATH,
        });
      },
    });

    return cmds;
  });

  logger.info("control-tui v0.6 command palette registered", {
    static_commands:
      1 /* policy editor */ +
      Object.keys(AGENTS_BY_CATEGORY).length * MODES.length +
      4 /* global batch + path */,
    dynamic_active_tasks: "computed at palette open",
    policy_editor: "ctrl+shift+p / DialogSelect 2-step cycle",
  });

  // ---------------------------------------------------------------------------
  // 6. Lifecycle cleanup
  // ---------------------------------------------------------------------------
  api.lifecycle.onDispose(() => {
    codexStatusMonitor.stop();
    disposeEvents();
    disposeOrchestratorActivity();
    commandDispose?.();
    logger.info("control-tui v0.6 disposed");
  });

  logger.info("control-tui v0.6 boot complete");
};

export default {
  id: PLUGIN_ID,
  tui: Tui,
};
