import type { OrchestrationV2ProviderTurn } from "@t3tools/contracts/orchestrationV2";
import type { ServerSettings, UsageModelPriceOverride } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";

export interface ModelTokenRates {
  readonly inputPerM: number;
  readonly outputPerM: number;
  readonly cacheReadPerM: number;
  readonly cacheWritePerM: number;
  readonly longContextThreshold?: number;
  readonly longInputPerM?: number;
  readonly longOutputPerM?: number;
  readonly longCacheReadPerM?: number;
  readonly longCacheWritePerM?: number;
}

export interface ResolvedModelRates {
  readonly rates: ModelTokenRates;
  readonly source: "override" | "builtin";
}

export interface TurnUsageMetrics {
  readonly model: string | null;
  readonly inputTokens: number;
  readonly uncachedInputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheCreationTokens: number;
  readonly outputTokens: number;
  readonly reasoningTokens: number;
  readonly totalTokens: number;
  readonly durationMs: number | null;
  readonly outputTokPerSec: number | null;
  readonly costUsd: number | null;
  readonly cacheSavingsUsd: number;
  readonly costSource: "override" | "builtin" | "unpriced";
  readonly hasBilledUsage: boolean;
}

interface BuiltinRateRule {
  readonly pattern: RegExp;
  readonly rates: ModelTokenRates;
}

// Curated first-party API list rates (USD per 1M tokens). User overrides in
// serverSettings.usagePriceOverrides always take precedence.
const BUILTIN_MODEL_RATES: ReadonlyArray<BuiltinRateRule> = [
  // Anthropic Claude Opus 4.5 / 4.6 / 5.x
  {
    pattern: /claude[-_.]?opus[-_.]?(5|4[._-][5-9])/i,
    rates: {
      inputPerM: 5,
      outputPerM: 25,
      cacheReadPerM: 0.5,
      cacheWritePerM: 6.25,
    },
  },
  // Anthropic Claude Opus 4 / 4.1
  {
    pattern: /claude[-_.]?opus[-_.]?4/i,
    rates: {
      inputPerM: 15,
      outputPerM: 75,
      cacheReadPerM: 1.5,
      cacheWritePerM: 18.75,
    },
  },
  // Anthropic Claude Sonnet 4.x / 5.x (with >200k tier)
  {
    pattern: /claude[-_.]?sonnet/i,
    rates: {
      inputPerM: 3,
      outputPerM: 15,
      cacheReadPerM: 0.3,
      cacheWritePerM: 3.75,
      longContextThreshold: 200_000,
      longInputPerM: 6,
      longOutputPerM: 22.5,
      longCacheReadPerM: 0.6,
      longCacheWritePerM: 7.5,
    },
  },
  // Anthropic Claude Haiku 4.5+
  {
    pattern: /claude[-_.]?haiku[-_.]?(4|5)/i,
    rates: {
      inputPerM: 1,
      outputPerM: 5,
      cacheReadPerM: 0.1,
      cacheWritePerM: 1.25,
    },
  },
  // Anthropic Claude Haiku 3.5
  {
    pattern: /claude[-_.]?haiku/i,
    rates: {
      inputPerM: 0.8,
      outputPerM: 4,
      cacheReadPerM: 0.08,
      cacheWritePerM: 1,
    },
  },
  // OpenAI / Codex GPT-5.4 / GPT-6.x mini/nano first so more specific rules win
  {
    pattern: /gpt[-_.]?[56](\.\d+)?[-_.]?nano/i,
    rates: {
      inputPerM: 0.05,
      outputPerM: 0.4,
      cacheReadPerM: 0.005,
      cacheWritePerM: 0.05,
    },
  },
  {
    pattern: /gpt[-_.]?[56](\.\d+)?[-_.]?mini/i,
    rates: {
      inputPerM: 0.25,
      outputPerM: 2,
      cacheReadPerM: 0.025,
      cacheWritePerM: 0.25,
    },
  },
  {
    pattern: /gpt[-_.]?(6|5\.4)/i,
    rates: {
      inputPerM: 2.5,
      outputPerM: 15,
      cacheReadPerM: 0.25,
      cacheWritePerM: 2.5,
    },
  },
  {
    pattern: /gpt[-_.]?5\.[23]/i,
    rates: {
      inputPerM: 1.75,
      outputPerM: 14,
      cacheReadPerM: 0.175,
      cacheWritePerM: 1.75,
    },
  },
  {
    pattern: /gpt[-_.]?5/i,
    rates: {
      inputPerM: 1.25,
      outputPerM: 10,
      cacheReadPerM: 0.125,
      cacheWritePerM: 1.25,
    },
  },
  {
    pattern: /\bo4[-_.]?mini\b/i,
    rates: {
      inputPerM: 1.1,
      outputPerM: 4.4,
      cacheReadPerM: 0.275,
      cacheWritePerM: 1.1,
    },
  },
  {
    pattern: /\bo3\b/i,
    rates: {
      inputPerM: 2,
      outputPerM: 8,
      cacheReadPerM: 0.5,
      cacheWritePerM: 2,
    },
  },
  // Google Gemini / Antigravity
  {
    pattern: /gemini[-_.]?.*flash[-_.]?lite/i,
    rates: {
      inputPerM: 0.1,
      outputPerM: 0.4,
      cacheReadPerM: 0.01,
      cacheWritePerM: 0.1,
    },
  },
  {
    pattern: /gemini[-_.]?(4[-_.]?carbon|helium|[23](\.\d+)?[-_.]?flash)/i,
    rates: {
      inputPerM: 0.3,
      outputPerM: 2.5,
      cacheReadPerM: 0.03,
      cacheWritePerM: 0.3,
    },
  },
  {
    pattern: /gemini[-_.]?(4[-_.]?(neon|hydrogen)|[23](\.\d+)?[-_.]?pro)/i,
    rates: {
      inputPerM: 1.25,
      outputPerM: 10,
      cacheReadPerM: 0.125,
      cacheWritePerM: 1.25,
      longContextThreshold: 200_000,
      longInputPerM: 2.5,
      longOutputPerM: 15,
      longCacheReadPerM: 0.25,
      longCacheWritePerM: 2.5,
    },
  },
  // DeepSeek
  {
    pattern: /deepseek/i,
    rates: {
      inputPerM: 0.28,
      outputPerM: 0.42,
      cacheReadPerM: 0.028,
      cacheWritePerM: 0.28,
    },
  },
  // xAI Grok
  {
    pattern: /grok/i,
    rates: {
      inputPerM: 3,
      outputPerM: 15,
      cacheReadPerM: 0.75,
      cacheWritePerM: 3,
    },
  },
];

function overrideToRates(override: UsageModelPriceOverride): ModelTokenRates {
  return {
    inputPerM: override.inputCostPerMillionTokens,
    outputPerM: override.outputCostPerMillionTokens,
    cacheReadPerM: override.cacheReadCostPerMillionTokens ?? override.inputCostPerMillionTokens,
    cacheWritePerM: override.cacheWriteCostPerMillionTokens ?? override.inputCostPerMillionTokens,
  };
}

function findOverride(
  model: string,
  overrides: Readonly<Record<string, UsageModelPriceOverride>> | undefined,
): UsageModelPriceOverride | null {
  if (!overrides) return null;
  if (Object.hasOwn(overrides, model)) return overrides[model]!;
  const lower = model.toLowerCase();
  for (const [key, value] of Object.entries(overrides)) {
    if (key.trim().toLowerCase() === lower) return value;
  }
  return null;
}

export function resolveModelTokenRates(
  model: string | null | undefined,
  serverSettings: ServerSettings | null | undefined,
): ResolvedModelRates | null {
  const raw = model?.trim();
  if (!raw) return null;

  const aliases = serverSettings?.usageModelAliases;
  const aliased = aliases && Object.hasOwn(aliases, raw) ? aliases[raw]!.trim() : raw;
  const candidates = aliased !== raw ? [raw, aliased] : [raw];

  for (const candidate of candidates) {
    const override = findOverride(candidate, serverSettings?.usagePriceOverrides);
    if (override !== null) {
      return { rates: overrideToRates(override), source: "override" };
    }
  }

  for (const candidate of candidates) {
    for (const rule of BUILTIN_MODEL_RATES) {
      if (rule.pattern.test(candidate)) {
        return { rates: rule.rates, source: "builtin" };
      }
    }
  }

  return null;
}

export function calculateTokenCost(
  usage: {
    readonly uncachedInputTokens: number;
    readonly cachedInputTokens: number;
    readonly cacheCreationTokens: number;
    readonly outputTokens: number;
    readonly promptTokensForTier?: number;
  },
  resolved: ResolvedModelRates | null,
): { readonly costUsd: number | null; readonly cacheSavingsUsd: number } {
  if (resolved === null) {
    return { costUsd: null, cacheSavingsUsd: 0 };
  }
  const { rates } = resolved;
  const promptForTier =
    usage.promptTokensForTier ??
    usage.uncachedInputTokens + usage.cachedInputTokens + usage.cacheCreationTokens;
  const useLong =
    rates.longContextThreshold !== undefined && promptForTier > rates.longContextThreshold;

  const inputPerM = useLong ? (rates.longInputPerM ?? rates.inputPerM) : rates.inputPerM;
  const outputPerM = useLong ? (rates.longOutputPerM ?? rates.outputPerM) : rates.outputPerM;
  const cacheReadPerM = useLong
    ? (rates.longCacheReadPerM ?? rates.cacheReadPerM)
    : rates.cacheReadPerM;
  const cacheWritePerM = useLong
    ? (rates.longCacheWritePerM ?? rates.cacheWritePerM)
    : rates.cacheWritePerM;

  const costUsd =
    (usage.uncachedInputTokens * inputPerM +
      usage.cachedInputTokens * cacheReadPerM +
      usage.cacheCreationTokens * cacheWritePerM +
      usage.outputTokens * outputPerM) /
    1_000_000;

  const cacheSavingsUsd =
    (usage.cachedInputTokens * Math.max(0, inputPerM - cacheReadPerM)) / 1_000_000;

  return { costUsd, cacheSavingsUsd };
}

export function computeTurnMetrics(
  turn: OrchestrationV2ProviderTurn,
  fallbackModel: string | null,
  serverSettings: ServerSettings | null | undefined,
): TurnUsageMetrics {
  const ttu = turn.turnTokenUsage;
  const tu = turn.tokenUsage;
  const model = turn.model ?? ttu?.models?.[0] ?? fallbackModel;

  const ttuIn = ttu?.inputTokens ?? 0;
  const ttuOut = ttu?.outputTokens ?? 0;
  const useTtu = ttu !== undefined && (ttuIn > 0 || ttuOut > 0);
  const inputTokens = useTtu ? ttuIn : (tu?.inputTokens ?? 0);
  const cachedInputTokens = useTtu
    ? Math.min(inputTokens, ttu.cachedInputTokens ?? 0)
    : Math.min(inputTokens, tu?.cachedInputTokens ?? 0);
  const cacheCreationTokens = useTtu
    ? Math.min(Math.max(0, inputTokens - cachedInputTokens), ttu.cacheCreationTokens ?? 0)
    : 0;
  const uncachedInputTokens = Math.max(0, inputTokens - cachedInputTokens - cacheCreationTokens);
  // Reasoning tokens are already included in outputTokens; never double-count.
  const outputTokens = useTtu ? ttuOut : (tu?.outputTokens ?? 0);
  const reasoningTokens = useTtu ? (ttu.reasoningTokens ?? 0) : (tu?.reasoningOutputTokens ?? 0);
  const totalTokens = inputTokens + outputTokens;

  const durationMs =
    turn.startedAt !== null && turn.completedAt !== null
      ? Math.max(
          0,
          DateTime.toEpochMillis(turn.completedAt) - DateTime.toEpochMillis(turn.startedAt),
        )
      : null;

  const outputTokPerSec =
    durationMs !== null && durationMs >= 200 && outputTokens > 0
      ? outputTokens / (durationMs / 1000)
      : null;

  const resolved = resolveModelTokenRates(model, serverSettings);
  const promptTokensForTier = tu?.usedTokens ?? inputTokens;
  const hasBilledUsage = totalTokens > 0;
  const { costUsd, cacheSavingsUsd } = hasBilledUsage
    ? calculateTokenCost(
        {
          uncachedInputTokens,
          cachedInputTokens,
          cacheCreationTokens,
          outputTokens,
          promptTokensForTier,
        },
        resolved,
      )
    : { costUsd: null, cacheSavingsUsd: 0 };

  return {
    model,
    inputTokens,
    uncachedInputTokens,
    cachedInputTokens,
    cacheCreationTokens,
    outputTokens,
    reasoningTokens,
    totalTokens,
    durationMs,
    outputTokPerSec,
    costUsd,
    cacheSavingsUsd,
    costSource: costUsd === null ? "unpriced" : (resolved?.source ?? "unpriced"),
    hasBilledUsage,
  };
}

export function formatTurnCost(costUsd: number): string {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return "$0.00";
  if (costUsd < 0.005) return "<$0.01";
  if (costUsd < 0.1) return `$${costUsd.toFixed(3)}`;
  if (costUsd < 100) return `$${costUsd.toFixed(2)}`;
  return `$${costUsd.toFixed(1)}`;
}

export function formatTokPerSec(tokPerSec: number): string {
  if (!Number.isFinite(tokPerSec) || tokPerSec <= 0) return "";
  if (tokPerSec >= 1000) return `${(tokPerSec / 1000).toFixed(1)}k tok/s`;
  return `${tokPerSec.toFixed(1)} tok/s`;
}
