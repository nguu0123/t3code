import type { OrchestrationV2ProviderTurn } from "@t3tools/contracts/orchestrationV2";
import type { ServerSettings } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  computeTurnMetrics,
  formatTokPerSec,
  formatTurnCost,
  resolveModelTokenRates,
} from "./contextPricing";

function dt(iso: string) {
  return DateTime.makeUnsafe(iso);
}

describe("contextPricing", () => {
  it("computes accurate non-double-counted cost, cache savings, and tok/s for Claude, Antigravity, and Codex", () => {
    // Real Claude Opus 5.6 turn shape: inputTokens includes cachedInputTokens + cacheCreationTokens.
    const claudeTurn = {
      id: "t-claude",
      model: "claude-opus-5-6",
      startedAt: dt("2026-12-23T07:03:08.879Z"),
      completedAt: dt("2026-12-23T07:07:00.143Z"),
      tokenUsage: {
        usedTokens: 292_731,
        inputTokens: 292_572,
        cachedInputTokens: 289_040,
        outputTokens: 159,
        updatedAt: "2026-12-23T07:07:00.137Z",
      },
      turnTokenUsage: {
        usageScope: "main_agent",
        inputTokens: 3_018_214,
        cachedInputTokens: 2_955_256,
        cacheCreationTokens: 62_936,
        outputTokens: 12_284,
        reasoningTokens: 3_526,
        models: ["claude-opus-5-6"],
        usageStatus: "complete",
      },
    } as unknown as OrchestrationV2ProviderTurn;

    const claude = computeTurnMetrics(claudeTurn, null, null);
    expect(claude.uncachedInputTokens).toBe(22);
    expect(claude.outputTokens).toBe(12_284);
    expect(claude.outputTokPerSec).toBeCloseTo(12_284 / 231.264, 1);
    // (22*5 + 2_955_256*0.5 + 62_936*6.25 + 12_284*25) / 1e6 ≈ $2.178
    expect(claude.costUsd).toBeCloseTo(2.178, 2);
    expect(claude.cacheSavingsUsd).toBeGreaterThan(10);

    // Real Antigravity Gemini 4 Neon turn (long context >200k tier applies when prompt > 200k)
    const agyTurn = {
      id: "t-agy",
      model: "gemini-4-neon-high",
      startedAt: dt("2026-12-23T07:37:06.109Z"),
      completedAt: dt("2026-12-23T07:38:52.227Z"),
      turnTokenUsage: {
        usageScope: "main_agent",
        inputTokens: 768_413,
        cachedInputTokens: 747_560,
        cacheCreationTokens: 0,
        outputTokens: 5_624,
        reasoningTokens: 3_460,
        models: ["gemini-4-neon-high"],
        usageStatus: "complete",
      },
    } as unknown as OrchestrationV2ProviderTurn;

    const agy = computeTurnMetrics(agyTurn, null, null);
    expect(agy.uncachedInputTokens).toBe(20_853);
    expect(agy.outputTokPerSec).toBeCloseTo(5_624 / 106.118, 1);
    expect(agy.costUsd).toBeGreaterThan(0.25);

    // Real Codex GPT-6.3 Astra turn
    const codexTurn = {
      id: "t-codex",
      model: "gpt-6.3-astra",
      startedAt: dt("2026-12-21T17:15:38.727Z"),
      completedAt: dt("2026-12-21T17:21:03.000Z"),
      tokenUsage: { usedTokens: 247_561, updatedAt: "2026-12-21T17:21:03.137Z" },
      turnTokenUsage: {
        usageScope: "main_agent",
        inputTokens: 7_782_415,
        cachedInputTokens: 7_710_942,
        cacheCreationTokens: 0,
        outputTokens: 14_899,
        reasoningTokens: 1_321,
        models: ["gpt-6.3-astra"],
        usageStatus: "complete",
      },
    } as unknown as OrchestrationV2ProviderTurn;

    const codex = computeTurnMetrics(codexTurn, null, null);
    expect(codex.uncachedInputTokens).toBe(71_473);
    expect(codex.outputTokPerSec).toBeCloseTo(14_899 / 324.273, 1);
    expect(codex.costUsd).toBeCloseTo(2.33, 2);
  });

  it("prefers serverSettings usagePriceOverrides and usageModelAliases over built-in rates", () => {
    const settings = {
      usageModelAliases: { "my-custom-model": "claude-opus-5-6" },
      usagePriceOverrides: {
        "claude-opus-5-6": {
          inputCostPerMillionTokens: 10,
          outputCostPerMillionTokens: 40,
          cacheReadCostPerMillionTokens: 1,
          cacheWriteCostPerMillionTokens: 12,
        },
      },
    } as unknown as ServerSettings;

    const resolved = resolveModelTokenRates("my-custom-model", settings);
    expect(resolved?.source).toBe("override");
    expect(resolved?.rates.inputPerM).toBe(10);
    expect(resolved?.rates.outputPerM).toBe(40);
  });

  it("formats cost and tok/s cleanly", () => {
    expect(formatTurnCost(0.002)).toBe("<$0.01");
    expect(formatTurnCost(0.042)).toBe("$0.042");
    expect(formatTurnCost(2.178)).toBe("$2.18");
    expect(formatTokPerSec(163.64)).toBe("163.6 tok/s");
    expect(formatTokPerSec(1250)).toBe("1.3k tok/s");
  });
});
