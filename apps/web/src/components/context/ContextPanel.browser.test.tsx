import "~/index.css";

import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import type { ContextSnapshot } from "./contextAnalyzer";
import { ContextPanelView } from "./ContextPanel";

const SAMPLE_SNAPSHOT: ContextSnapshot = {
  threadId: "thread-context-test",
  measured: 45_000,
  estTotal: 27_000,
  activeTok: 45_000,
  isEstimated: false,
  limit: 1_000_000,
  usagePct: 5,
  overflow: false,
  compactionTrigger: 800_000,
  compacted: true,
  reconcile: { kind: "under", residualTok: 18_000, residualPct: 40 },
  unattributedTok: 18_000,
  buckets: [
    {
      id: "compaction",
      estTok: 21_000,
      displayTok: 21_000,
      shareUsed: 21_000 / 45_000,
      count: 1,
      inTok: 0,
      outTok: 0,
      items: [
        {
          id: "cmp-1",
          category: "compaction",
          slot: "messages",
          label: "Compaction checkpoint",
          meta: "Compacted from 120k",
          tokens: 21_000,
          chars: 84_000,
          previewText: "Summary of prior 24 turns before compaction.",
          rawPayload: { type: "compaction", afterTokenCount: 21_000 },
        },
      ],
    },
    {
      id: "reasoning",
      estTok: 5_000,
      displayTok: 5_000,
      shareUsed: 5_000 / 45_000,
      count: 1,
      inTok: 0,
      outTok: 0,
      items: [
        {
          id: "think-1",
          category: "reasoning",
          slot: "messages",
          label: "Planning context panel architecture",
          meta: "thinking",
          tokens: 5_000,
          chars: 20_000,
          previewText: "Full reasoning trace...",
          rawPayload: { type: "reasoning" },
        },
      ],
    },
    {
      id: "shell",
      estTok: 1_000,
      displayTok: 1_000,
      shareUsed: 1_000 / 45_000,
      count: 1,
      inTok: 200,
      outTok: 800,
      items: [
        {
          id: "cmd-1",
          category: "shell",
          slot: "tools",
          label: "git status",
          meta: "shell · exit 0",
          tokens: 1_000,
          chars: 3_500,
          inTok: 200,
          outTok: 800,
          previewText: "$ git status\nOn branch feat/context-inspector-ui",
          rawPayload: { type: "command_execution", input: "git status" },
        },
      ],
    },
  ],
  sessionBuckets: [
    {
      id: "compaction",
      estTok: 21_000,
      displayTok: 21_000,
      shareUsed: 21_000 / 45_000,
      count: 1,
      inTok: 0,
      outTok: 0,
      items: [
        {
          id: "cmp-1",
          category: "compaction",
          slot: "messages",
          label: "Compaction checkpoint",
          meta: "Compacted from 120k",
          tokens: 21_000,
          chars: 84_000,
          previewText: "Summary of prior 24 turns before compaction.",
          rawPayload: { type: "compaction", afterTokenCount: 21_000 },
        },
      ],
    },
    {
      id: "reasoning",
      estTok: 5_000,
      displayTok: 5_000,
      shareUsed: 5_000 / 45_000,
      count: 1,
      inTok: 0,
      outTok: 0,
      items: [
        {
          id: "think-1",
          category: "reasoning",
          slot: "messages",
          label: "Planning context panel architecture",
          meta: "thinking",
          tokens: 5_000,
          chars: 20_000,
          previewText: "Full reasoning trace...",
          rawPayload: { type: "reasoning" },
        },
      ],
    },
    {
      id: "shell",
      estTok: 1_000,
      displayTok: 1_000,
      shareUsed: 1_000 / 45_000,
      count: 1,
      inTok: 200,
      outTok: 800,
      items: [
        {
          id: "cmd-1",
          category: "shell",
          slot: "tools",
          label: "git status",
          meta: "shell · exit 0",
          tokens: 1_000,
          chars: 3_500,
          inTok: 200,
          outTok: 800,
          previewText: "$ git status\nOn branch feat/context-inspector-ui",
          rawPayload: { type: "command_execution", input: "git status" },
        },
      ],
    },
  ],
  setupBuckets: [],
  sessionSum: 27_000,
  setupSum: 0,
  steps: [
    {
      index: 1,
      label: "Turn #1",
      prompt: 39_000,
      delta: 39_000,
      inputTokens: 38_000,
      cacheRead: 25_000,
      cacheWrite: 0,
      outputTokens: 1_200,
      reasoningTokens: 400,
      durationMs: 24_000,
      outputTokPerSec: 50,
      costUsd: 0.11,
      cachePct: 66,
      primaryCat: "compaction",
      categories: new Set(["compaction"]),
      measured: true,
      afterCompaction: true,
      modelSwitched: false,
      model: "claude-opus-5-6",
    },
    {
      index: 2,
      label: "Turn #2",
      prompt: 45_000,
      delta: 6_000,
      inputTokens: 44_000,
      cacheRead: 34_800,
      cacheWrite: 0,
      outputTokens: 2_400,
      reasoningTokens: 800,
      durationMs: 40_000,
      outputTokPerSec: 60,
      costUsd: 0.14,
      cachePct: 79,
      primaryCat: "reasoning",
      categories: new Set(["reasoning", "shell"]),
      measured: true,
      afterCompaction: false,
      modelSwitched: false,
      model: "claude-opus-5-6",
    },
  ],
  rawItems: [
    {
      id: "cmp-1",
      category: "compaction",
      slot: "messages",
      label: "Compaction checkpoint",
      meta: "Compacted from 120k",
      tokens: 21_000,
      chars: 84_000,
      previewText: "Summary of prior 24 turns before compaction.",
      rawPayload: { type: "compaction", afterTokenCount: 21_000 },
    },
    {
      id: "cmd-1",
      category: "shell",
      slot: "tools",
      label: "git status",
      meta: "shell · exit 0",
      tokens: 1_000,
      chars: 3_500,
      inTok: 200,
      outTok: 800,
      previewText: "$ git status\nOn branch feat/context-inspector-ui",
      rawPayload: { type: "command_execution", input: "git status" },
    },
  ],
  media: { count: 0, bytes: 0, hasNonImage: false },
  setupSummary: {
    mcpServerNames: ["grafana", "atlassian"],
    skillNames: ["be-ambitious"],
    providerLabel: "Claude",
    modelLabel: "claude-opus-5-6",
  },
  sessCacheRead: 59_800,
  sessCacheFresh: 22_200,
  sessCacheWrite: 0,
  sessCachePct: 72.93,
  sessCachePctText: "72.93%",
  lastCachePct: 79,
  cacheStepCount: 2,
  cacheMissCount: 0,
  hasCacheData: true,
  promptCacheExpiresAt: null,
  sessionUsage: {
    totalTokens: 85_600,
    inputTokens: 82_000,
    uncachedInputTokens: 22_200,
    cachedInputTokens: 59_800,
    cacheCreationTokens: 0,
    outputTokens: 3_600,
    reasoningTokens: 1_200,
    durationMs: 64_000,
    outputTokPerSec: 56.25,
    costUsd: 0.25,
    cacheSavingsUsd: 0.27,
    costSource: "builtin",
    cappedItemCount: 0,
  },
  updatedAt: "2026-12-22T20:05:00.000Z",
};

describe("ContextPanelView", () => {
  it("renders summary, treemap, temporal tabs, ledger drilldown, and Raw modal", async () => {
    render(
      <div className="h-[720px] w-[390px]">
        <ContextPanelView snapshot={SAMPLE_SNAPSHOT} theme="dark" />
      </div>,
    );

    await expect.element(page.getByText("5%")).toBeVisible();
    await expect.element(page.getByText("45k / 1M")).toBeVisible();
    await expect.element(page.getByText("Cache hit 72.93%")).toBeVisible();
    await expect.element(page.getByText("86k tok · 56.3 tok/s · $0.25")).toBeVisible();
    await expect.element(page.getByText("claude-opus-5-6")).not.toBeInTheDocument();
    await expect.element(page.getByText("Context used")).toBeVisible();
    await expect.element(page.getByText("Added over time")).toBeVisible();

    // Switch temporal modes: Total -> Cache -> Added.
    await userEvent.click(page.getByRole("tab", { name: "Total" }));
    await expect.element(page.getByText("Total context")).toBeVisible();
    await userEvent.click(page.getByRole("tab", { name: "Cache" }));
    await expect.element(page.getByText("Cache hit rate")).toBeVisible();
    await userEvent.click(page.getByRole("tab", { name: "Added" }));
    await expect.element(page.getByText("Added over time")).toBeVisible();

    // Click Checkpoint treemap tile -> pins filter & expands inline ledger drilldown.
    const checkpointTile = page.getByRole("button", { name: "Checkpoint 21k (47%)" });
    await userEvent.click(checkpointTile);
    await expect.element(checkpointTile).toHaveAttribute("aria-pressed", "true");
    await expect.element(page.getByText("Compaction checkpoint")).toBeVisible();

    await userEvent.click(page.getByText("Compaction checkpoint"));
    await expect.element(page.getByText("Raw context inspector")).toBeVisible();
    await expect
      .element(page.getByText("Summary of prior 24 turns before compaction."))
      .toBeVisible();
  });
});
