import { describe, expect, it } from "vitest";

import type { ActiveTask } from "./events.js";
import { projectTaskActivityVms } from "./activity-projection.js";
import {
  formatTaskCardLines,
  formatTaskDetailRows,
  projectAgentTaskGroups,
  projectTaskActivityCards,
  shortTaskId,
  taskLatestSignal,
  truncateForUi,
} from "./task-ui.js";

const baseTask: ActiveTask = {
  childSessionID: "child-session-123456789",
  parentSessionID: "parent-1",
  agent: "sdd-apply",
  started: 1_000,
  status: "running",
  mode: "BG",
  latestEvent: "reading files",
  detailRef: "child session/logs: child-session-123456789",
};

describe("control-tui task UI labels", () => {
  it("groups newest tasks by agent for compact activity lanes", () => {
    const groups = projectAgentTaskGroups([
      { ...baseTask, childSessionID: "old-build", agent: "build", started: 1_000 },
      { ...baseTask, childSessionID: "review-1", agent: "reviewer", started: 2_000 },
      { ...baseTask, childSessionID: "new-build", agent: "build", started: 3_000 },
    ], { maxVisibleTasks: 8, maxTasksPerAgent: 5 });

    expect(groups.map((group) => group.agent)).toEqual(["build", "reviewer"]);
    expect(groups[0]?.tasks.map((task) => task.childSessionID)).toEqual(["new-build", "old-build"]);
    expect(groups[0]?.totalCount).toBe(2);
    expect(groups[0]?.hiddenCount).toBe(0);
  });

  it("caps visible grouped tasks and reports hidden overflow", () => {
    const tasks = Array.from({ length: 7 }, (_, index): ActiveTask => ({
      ...baseTask,
      childSessionID: `build-${index}`,
      agent: "build",
      started: index,
    }));

    const [group] = projectAgentTaskGroups(tasks, { maxVisibleTasks: 8, maxTasksPerAgent: 5 });

    expect(group?.tasks.map((task) => task.childSessionID)).toEqual(["build-6", "build-5", "build-4", "build-3", "build-2"]);
    expect(group?.totalCount).toBe(7);
    expect(group?.hiddenCount).toBe(2);
  });

  it("falls back to an unknown lane for missing agent names", () => {
    const [group] = projectAgentTaskGroups([
      { ...baseTask, childSessionID: "missing-agent", agent: "" },
    ]);

    expect(group?.agent).toBe("unknown");
    expect(group?.tasks[0]?.childSessionID).toBe("missing-agent");
  });

  it("projects FG and BG tasks into the same activity VM contract", () => {
    const fgTask: ActiveTask = {
      ...baseTask,
      childSessionID: "fg-1",
      mode: "FG",
      status: "running",
      latestEvent: "blocking",
    };
    const bgTask: ActiveTask = {
      ...baseTask,
      childSessionID: "bg-1",
      mode: "BG",
      status: "running",
      latestEvent: "background",
    };

    const [fgVm, bgVm] = projectTaskActivityVms([fgTask, bgTask], 66_000);
    expect(fgVm?.box.badge).toBe("FG");
    expect(fgVm?.box.blocking).toBe(true);
    expect(bgVm?.box.badge).toBe("BG");
    expect(bgVm?.box.blocking).toBe(false);
    expect(fgVm?.detail.rows.some((row) => row.label === "Mode")).toBe(true);
    expect(bgVm?.detail.rows.some((row) => row.label === "Mode")).toBe(true);
  });

  it("formats stable Windows-safe task card lines", () => {
    expect(formatTaskCardLines(baseTask, 66_000)).toEqual({
      header: "RUN sdd-apply | BG | 1m05",
      meta: "#child-se | running",
      latest: "reading files",
    });
  });

  it("shows a foreground running task in both card and detail state", () => {
    const fgTask: ActiveTask = {
      ...baseTask,
      mode: "FG",
      childSessionID: "fg-child-123456789",
      status: "running",
      latestEvent: "planning implementation",
      detailRef: "child session/logs: fg-child-123456789",
    };

    expect(formatTaskCardLines(fgTask, 66_000)).toEqual({
      header: "RUN sdd-apply | FG | 1m05",
      meta: "#fg-child | running",
      latest: "planning implementation",
    });

    const rows = formatTaskDetailRows(fgTask, 66_000);
    expect(rows[0]).toEqual({
      title: "Task: fg-child-123456789",
      description: "Agent sdd-apply | FG | running | 1m05",
    });
    expect(rows.find((row) => row.title === "Logs / history reference")?.description)
      .toBe("child session/logs: fg-child-123456789");
  });

  it("prefers the replacement child id for moved BG tasks", () => {
    expect(shortTaskId({ ...baseTask, newChildSessionID: "bg-child-987654321" })).toBe("bg-child");
  });

  it("uses ASCII truncation and fallback text", () => {
    expect(truncateForUi(undefined, 20)).toBe("-");
    expect(truncateForUi(`line 1\n${"x".repeat(120)}`, 32)).toBe("line 1 xxxxxxxxxxxxxxxxxxxxxx...");
  });

  it("keeps latest event compact for cards", () => {
    const latest = taskLatestSignal({ ...baseTask, latestEvent: `working ${"detail ".repeat(40)}` });

    expect(latest).toContain("working");
    expect(latest.length).toBeLessThanOrEqual(72);
    expect(latest.endsWith("...")).toBe(true);
  });

  it("formats detail rows without dumping full prompt or logs", () => {
    const rows = formatTaskDetailRows({
      ...baseTask,
      prompt: `Implement cards ${"details ".repeat(80)}`,
      progressEvents: ["session created", "reading", `raw ${"stdout ".repeat(80)}`],
      summary: `Completed ${"with detail ".repeat(40)}`,
    }, 11_000);

    expect(rows[0]).toEqual({
      title: "Task: child-session-123456789",
      description: "Agent sdd-apply | BG | running | 10s",
    });
    expect(rows.find((row) => row.title === "Prompt / description")?.description.length).toBeLessThanOrEqual(220);
    expect(rows.find((row) => row.title === "Recent events")?.description).toContain("session created | reading | raw stdout");
    expect(rows.find((row) => row.title === "Recent events")?.description).not.toContain("stdout stdout stdout stdout stdout stdout stdout stdout stdout stdout stdout stdout stdout stdout stdout stdout");
    expect(rows.find((row) => row.title === "Result preview")?.description.length).toBeLessThanOrEqual(160);
    expect(rows.find((row) => row.title === "Logs / history reference")?.description).toBe("child session/logs: child-session-123456789");
  });

  it("shows STALE marker and last-seen metadata", () => {
    const staleTask: ActiveTask = {
      ...baseTask,
      updatedAt: 1_000,
      started: 1_000,
      status: "running",
    };
    const card = formatTaskCardLines(staleTask, 700_000);
    expect(card.header.startsWith("STALE ")).toBe(true);
    expect(card.meta).toContain("stale");

    const rows = formatTaskDetailRows(staleTask, 700_000);
    expect(rows.find((row) => row.title === "Last seen")?.description).toBe("11m39 ago");
  });

  it("shows ? marker for maybe-unknown rows", () => {
    const unknownTask: ActiveTask = {
      ...baseTask,
      mode: undefined,
      newChildSessionID: "replacement-1",
      status: "running",
    };
    const card = formatTaskCardLines(unknownTask, 66_000);
    expect(card.header.startsWith("? ")).toBe(true);
    expect(card.meta).toContain("maybe-unknown");
  });

  it("labels errored task result previews honestly", () => {
    const rows = formatTaskDetailRows({
      ...baseTask,
      status: "error",
      errorMessage: "boom",
    });

    expect(rows.find((row) => row.title === "Error preview")?.description).toBe("boom");
  });

  it("projects thinking and tool message parts into activity cards", () => {
    const cards = projectTaskActivityCards([
      {
        role: "assistant",
        parts: [
          { type: "reasoning", text: "I need to inspect the package scripts before running anything." },
          { type: "tool", tool: "Bash", state: { status: "completed", input: { command: "pnpm test" } } },
          { type: "text", text: "Done." },
        ],
      },
    ]);

    expect(cards.map((card) => card.kind)).toEqual(["message", "tool", "thinking"]);
    expect(cards[1]?.title).toBe("Tool: Bash");
    expect(cards[1]?.status).toBe("completed");
    expect(cards[2]?.description).toContain("inspect the package scripts");
  });

  it("falls back to recent progress events when message parts are unavailable", () => {
    const cards = projectTaskActivityCards(undefined, ["session created", "progress update"]);

    expect(cards).toEqual([
      { kind: "event", title: "Event", description: "progress update" },
      { kind: "event", title: "Event", description: "session created" },
    ]);
  });

});
