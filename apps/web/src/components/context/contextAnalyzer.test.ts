import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  analyzeThreadContext,
  computeReconcile,
  formatContextPercent,
  formatContextTokens,
} from "./contextAnalyzer";

function dt(iso: string) {
  return DateTime.makeUnsafe(iso);
}

function makeProjection(
  overrides: Partial<OrchestrationV2ThreadProjection> = {},
): OrchestrationV2ThreadProjection {
  const base = {
    thread: {
      id: "thread-1",
      projectId: "proj-1",
      title: "Test thread",
      modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-6" },
      activeProviderThreadId: "pt-1",
      forkedFrom: null,
    },
    runs: [{ id: "run-1", status: "completed" }],
    attempts: [{ id: "att-1", runId: "run-1" }],
    providerThreads: [
      {
        id: "pt-1",
        driver: "claudeAgent",
        providerInstanceId: "claudeAgent",
        contextUsage: null,
        updatedAt: dt("2026-12-22T20:00:00.000Z"),
      },
    ],
    providerTurns: [],
    turnItems: [],
    visibleTurnItems: [],
    messages: [],
    contextTransfers: [],
    contextHandoffs: [],
    subagents: [],
    ...overrides,
  };
  return base as unknown as OrchestrationV2ThreadProjection;
}

function makeContextWindow(overrides: Partial<ContextWindowSnapshot> = {}): ContextWindowSnapshot {
  return {
    usedTokens: 45_000,
    totalProcessedTokens: null,
    maxTokens: 1_000_000,
    remainingTokens: 955_000,
    usedPercentage: 4.5,
    remainingPercentage: 95.5,
    inputTokens: 44_000,
    cachedInputTokens: 32_000,
    outputTokens: 1_000,
    reasoningOutputTokens: 0,
    lastUsedTokens: null,
    lastInputTokens: null,
    lastCachedInputTokens: null,
    lastOutputTokens: null,
    lastReasoningOutputTokens: null,
    toolUses: null,
    durationMs: null,
    compactsAutomatically: true,
    autoCompactThreshold: 800_000,
    cost: null,
    updatedAt: "2026-12-22T20:05:00.000Z",
    ...overrides,
  };
}

describe("contextAnalyzer", () => {
  it("formats tokens and percentages matching OpenCode conventions", () => {
    expect(formatContextTokens(1_000_000)).toBe("1M");
    expect(formatContextTokens(1_250_000)).toBe("1.25M");
    expect(formatContextTokens(45_000)).toBe("45k");
    expect(formatContextTokens(5_020)).toBe("5.0k");
    expect(formatContextTokens(991)).toBe("991");

    expect(formatContextPercent(0)).toBe("0%");
    expect(formatContextPercent(0.0005)).toBe("<0.1%");
    expect(formatContextPercent(0.004)).toBe("0.4%");
    expect(formatContextPercent(0.463)).toBe("46%");
  });

  it("reconciles measured vs estimated tokens across all regimes", () => {
    expect(computeReconcile(0, 1000).reconcile.kind).toBe("no_request");

    const under = computeReconcile(45_000, 27_000);
    expect(under.reconcile.kind).toBe("under");
    expect(under.unattributedTok).toBe(18_000);
    expect(under.scale).toBe(1);

    const tol = computeReconcile(10_000, 10_400);
    expect(tol.reconcile.kind).toBe("tolerance");
    expect(tol.scale).toBeCloseTo(10_000 / 10_400, 6);

    const drift = computeReconcile(10_000, 11_000);
    expect(drift.reconcile.kind).toBe("drift");

    const mismatch = computeReconcile(10_000, 15_000);
    expect(mismatch.reconcile.kind).toBe("mismatch");
    expect(mismatch.scale).toBe(0);
  });

  it("slices epoch after latest completed compaction and computes cache hits & steps", () => {
    const projection = makeProjection({
      providerTurns: [
        {
          id: "turn-old",
          providerThreadId: "pt-1",
          runAttemptId: "att-1",
          ordinal: 1,
          status: "completed",
          startedAt: dt("2026-12-22T19:00:00.000Z"),
          completedAt: dt("2026-12-22T19:01:00.000Z"),
          tokenUsage: {
            usedTokens: 120_000,
            maxTokens: 1_000_000,
            inputTokens: 118_000,
            cachedInputTokens: 90_000,
            updatedAt: "2026-12-22T19:01:00.000Z",
          },
        },
        {
          id: "turn-1",
          providerThreadId: "pt-1",
          runAttemptId: "att-1",
          ordinal: 2,
          status: "completed",
          startedAt: dt("2026-12-22T20:01:00.000Z"),
          completedAt: dt("2026-12-22T20:02:00.000Z"),
          tokenUsage: {
            usedTokens: 39_000,
            maxTokens: 1_000_000,
            inputTokens: 38_000,
            cachedInputTokens: 20_000,
            updatedAt: "2026-12-22T20:02:00.000Z",
          },
        },
        {
          id: "turn-2",
          providerThreadId: "pt-1",
          runAttemptId: "att-1",
          ordinal: 3,
          status: "completed",
          startedAt: dt("2026-12-22T20:03:00.000Z"),
          completedAt: dt("2026-12-22T20:04:00.000Z"),
          tokenUsage: {
            usedTokens: 45_000,
            maxTokens: 1_000_000,
            inputTokens: 44_000,
            cachedInputTokens: 39_800,
            updatedAt: "2026-12-22T20:04:00.000Z",
          },
        },
      ] as unknown as OrchestrationV2ThreadProjection["providerTurns"],
      turnItems: [
        {
          id: "old-msg",
          type: "user_message",
          ordinal: 1,
          runId: "run-1",
          providerThreadId: "pt-1",
          providerTurnId: "turn-old",
          messageId: "m-old",
          text: "x".repeat(40_000),
          attachments: [],
          updatedAt: dt("2026-12-22T19:00:00.000Z"),
        },
        {
          id: "cmp-1",
          type: "compaction",
          status: "completed",
          ordinal: 2,
          runId: "run-1",
          providerThreadId: "pt-1",
          providerTurnId: "turn-old",
          driver: "claudeAgent",
          beforeTokenCount: 120_000,
          afterTokenCount: 21_000,
          summary: "Checkpoint summary",
          completedAt: dt("2026-12-22T20:00:00.000Z"),
          updatedAt: dt("2026-12-22T20:00:00.000Z"),
        },
        {
          id: "think-1",
          type: "reasoning",
          ordinal: 3,
          runId: "run-1",
          providerThreadId: "pt-1",
          providerTurnId: "turn-1",
          text: "a".repeat(20_000),
          streaming: false,
          updatedAt: dt("2026-12-22T20:01:30.000Z"),
        },
        {
          id: "cmd-1",
          type: "command_execution",
          ordinal: 4,
          runId: "run-1",
          providerThreadId: "pt-1",
          providerTurnId: "turn-2",
          input: "git status",
          output: "M file.ts\n".repeat(490),
          exitCode: 0,
          updatedAt: dt("2026-12-22T20:03:30.000Z"),
        },
      ] as unknown as OrchestrationV2ThreadProjection["turnItems"],
    });

    const snap = analyzeThreadContext({
      projection,
      contextWindow: makeContextWindow(),
      provider: null,
      serverSettings: null,
      modelLabel: "claude-opus-5-6",
    });

    expect(snap.compacted).toBe(true);
    expect(snap.measured).toBe(45_000);
    expect(snap.usagePct).toBe(5);
    expect(snap.compactionTrigger).toBe(800_000);
    // Pre-compaction message must be excluded; checkpoint = 21k, reasoning = 5k, shell ~1.4k.
    const checkpoint = snap.buckets.find((b) => b.id === "compaction");
    const reasoning = snap.buckets.find((b) => b.id === "reasoning");
    const shell = snap.buckets.find((b) => b.id === "shell");
    expect(checkpoint?.displayTok).toBe(21_000);
    expect(reasoning?.displayTok).toBe(5_000);
    expect(shell?.displayTok).toBeGreaterThan(1_000);
    expect(snap.buckets.find((b) => b.id === "chat")).toBeUndefined();
    expect(snap.unattributedTok).toBeGreaterThan(15_000);

    // Temporal steps only include post-compaction turns (#1: 39k, #2: 45k, delta +6k).
    expect(snap.steps).toHaveLength(2);
    expect(snap.steps[0]!.prompt).toBe(39_000);
    expect(snap.steps[1]!.prompt).toBe(45_000);
    expect(snap.steps[1]!.delta).toBe(6_000);
    expect(snap.sessCacheRead).toBe(59_800);
    expect(snap.sessCachePct).toBeCloseTo((59_800 / 82_000) * 100, 2);
  });

  it("handles providers without per-turn tokenUsage (e.g. Antigravity) using thread contextUsage", () => {
    const projection = makeProjection({
      providerThreads: [
        {
          id: "pt-1",
          driver: "antigravity",
          providerInstanceId: "antigravity",
          contextUsage: { usedTokens: 157_767, maxTokens: 1_048_576 },
          updatedAt: dt("2026-12-22T20:05:00.000Z"),
        },
      ] as unknown as OrchestrationV2ThreadProjection["providerThreads"],
      providerTurns: [
        {
          id: "turn-1",
          providerThreadId: "pt-1",
          runAttemptId: "att-1",
          ordinal: 1,
          status: "completed",
          startedAt: dt("2026-12-22T20:01:00.000Z"),
          completedAt: dt("2026-12-22T20:02:00.000Z"),
          turnTokenUsage: {
            usageScope: "main_agent",
            inputTokens: 23_776,
            cachedInputTokens: 0,
            outputTokens: 687,
            reasoningTokens: 557,
            usageStatus: "partial",
          },
        },
      ] as unknown as OrchestrationV2ThreadProjection["providerTurns"],
      turnItems: [
        {
          id: "tool-1",
          type: "dynamic_tool",
          ordinal: 1,
          runId: "run-1",
          providerThreadId: "pt-1",
          providerTurnId: "turn-1",
          toolName: "mcp_t3-code_tool_search",
          input: { query: "theme" },
          output: { tools: ["t3_theme_read"] },
          updatedAt: dt("2026-12-22T20:01:30.000Z"),
        },
      ] as unknown as OrchestrationV2ThreadProjection["turnItems"],
    });

    const snap = analyzeThreadContext({
      projection,
      contextWindow: makeContextWindow({
        usedTokens: 157_767,
        maxTokens: 1_048_576,
        usedPercentage: 15.04,
        autoCompactThreshold: null,
      }),
      provider: null,
      serverSettings: null,
      modelLabel: "gemini-4-neon",
    });

    expect(snap.measured).toBe(157_767);
    expect(snap.usagePct).toBe(15);
    expect(snap.steps).toHaveLength(1);
    expect(snap.steps[0]!.prompt).toBe(157_767);
    expect(snap.setupBuckets.some((b) => b.id === "mcp")).toBe(true);
    // Fallback compaction trigger is 85% of 1,048,576.
    expect(snap.compactionTrigger).toBe(1_048_576 - Math.round(1_048_576 * 0.15));
  });
});
