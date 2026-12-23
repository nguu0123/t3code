import {
  keptProviderTurns,
  type ContextWindowSnapshot,
} from "@t3tools/client-runtime/state/context-window";
import type { ContextHydratedRuleFile } from "@t3tools/client-runtime/state/orchestration";
import type {
  OrchestrationV2ProviderThread,
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import { msg } from "gt-react";

import { SESSION_CATEGORY_SET, SETUP_CATEGORY_SET, type ContextCategoryId } from "./contextPalette";
import { computeTurnMetrics } from "./contextPricing";

export type ReconcileState =
  | { readonly kind: "no_request" }
  | { readonly kind: "under"; readonly residualTok: number; readonly residualPct: number }
  | { readonly kind: "tolerance"; readonly overPct: number; readonly scale: number }
  | { readonly kind: "drift"; readonly overPct: number; readonly scale: number }
  | { readonly kind: "mismatch"; readonly overPct: number };

export interface ContextItemDetail {
  readonly id: string;
  readonly category: ContextCategoryId;
  readonly slot: "setup" | "tools" | "messages";
  readonly label: string;
  readonly meta: string;
  readonly tokens: number;
  readonly chars: number;
  readonly inTok?: number | undefined;
  readonly outTok?: number | undefined;
  readonly turnIndex?: number | undefined;
  readonly previewText: string;
  readonly rawPayload: unknown;
  readonly omitted?: boolean | undefined;
}

export interface ContextBucket {
  readonly id: ContextCategoryId;
  readonly estTok: number;
  readonly displayTok: number;
  readonly shareUsed: number;
  readonly count: number;
  readonly inTok: number;
  readonly outTok: number;
  readonly items: ReadonlyArray<ContextItemDetail>;
}

export interface ContextStep {
  readonly index: number;
  readonly label: string;
  readonly prompt: number;
  readonly delta: number;
  readonly inputTokens: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly outputTokens: number;
  readonly reasoningTokens: number;
  readonly durationMs: number | null;
  readonly outputTokPerSec: number | null;
  readonly costUsd: number | null;
  readonly cachePct: number | null;
  readonly primaryCat: ContextCategoryId;
  readonly categories: ReadonlySet<ContextCategoryId>;
  readonly measured: boolean;
  readonly afterCompaction: boolean;
  readonly modelSwitched: boolean;
  readonly model: string | null;
}

export interface ContextSessionUsageSummary {
  readonly totalTokens: number;
  readonly inputTokens: number;
  readonly uncachedInputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheCreationTokens: number;
  readonly outputTokens: number;
  readonly reasoningTokens: number;
  readonly durationMs: number;
  readonly outputTokPerSec: number | null;
  readonly costUsd: number | null;
  readonly cacheSavingsUsd: number;
  readonly costSource: "override" | "builtin" | "unpriced";
  readonly cappedItemCount: number;
}

export interface ContextMediaSummary {
  readonly count: number;
  readonly bytes: number;
  readonly hasNonImage: boolean;
}

export interface ContextSetupSummary {
  readonly mcpServerNames: ReadonlyArray<string>;
  readonly skillNames: ReadonlyArray<string>;
  readonly providerLabel: string | null;
  readonly modelLabel: string | null;
}

export interface ContextSnapshot {
  readonly threadId: string;
  readonly measured: number;
  readonly estTotal: number;
  readonly activeTok: number;
  readonly isEstimated: boolean;
  readonly limit: number | null;
  readonly usagePct: number | null;
  readonly overflow: boolean;
  readonly compactionTrigger: number | null;
  readonly compacted: boolean;
  readonly reconcile: ReconcileState;
  readonly unattributedTok: number;
  readonly buckets: ReadonlyArray<ContextBucket>;
  readonly sessionBuckets: ReadonlyArray<ContextBucket>;
  readonly setupBuckets: ReadonlyArray<ContextBucket>;
  readonly sessionSum: number;
  readonly setupSum: number;
  readonly steps: ReadonlyArray<ContextStep>;
  readonly rawItems: ReadonlyArray<ContextItemDetail>;
  readonly media: ContextMediaSummary;
  readonly setupSummary: ContextSetupSummary;
  readonly sessCacheRead: number;
  readonly sessCacheFresh: number;
  readonly sessCacheWrite: number;
  readonly sessCachePct: number;
  readonly sessCachePctText: string;
  readonly lastCachePct: number;
  readonly cacheStepCount: number;
  readonly cacheMissCount: number;
  readonly hasCacheData: boolean;
  readonly promptCacheExpiresAt: string | null;
  readonly sessionUsage: ContextSessionUsageSummary;
  readonly updatedAt: string | null;
}

export interface AnalyzeThreadContextInput {
  readonly projection: OrchestrationV2ThreadProjection;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly provider: ServerProvider | null;
  readonly serverSettings: ServerSettings | null;
  readonly modelLabel: string | null;
  readonly ruleFiles?: ReadonlyArray<ContextHydratedRuleFile>;
}

const READ_TOOL_RE =
  /(^|[._:-\s])(read|read_file|view|view_file|view_file_outline|view_code_item|grep|grep_search|glob|ls|list|list_dir|find|find_by_name|search|cat)(_|$)/i;
const EDIT_TOOL_RE =
  /(^|[._:-\s])(edit|edit_file|write|write_file|write_to_file|patch|apply_patch|replace|multi_replace|create_file|file)(_|$)/i;
const SHELL_TOOL_RE = /(^|[._:-\s])(shell|bash|exec|command|terminal|run_command|sh)(_|$)/i;
const SUBAGENT_TOOL_RE =
  /(^|[._:-\s])(subagent|agent|delegate|delegate_task|task_status|task|spawn)(_|$)/i;
const SKILL_TOOL_RE = /(^|[._:-\s])(skill|skills|read_skill)(_|$)/i;
const MCP_TOOL_RE = /(^mcp[_:-]|^t3[-_.]code\.|^t3[_-]|atlassian|grafana|buildbuddy)/i;
const SKILL_PATH_RE = /(^|[/\\])skills?[/\\]|SKILL\.md$/i;
const RULES_PATH_RE =
  /(^|[/\\])(AGENTS|CLAUDE|GEMINI|CURSORRULES|CODING_STANDARDS)\.md$|(?:^|[/\\])\.cursorrules$|(?:^|[/\\])copilot-instructions\.md$/i;
const IMAGE_MIME_RE = /^image\//i;
const NON_IMAGE_EXT_RE = /\.(pdf|mp3|wav|m4a|ogg|flac|mp4|webm|mov)$/i;
const DETAIL_CAP_WARN_CHARS = 240_000;

function itemRichnessScore(item: OrchestrationV2TurnItem): number {
  let score = 0;
  if ("text" in item && typeof item.text === "string") score += item.text.length;
  if ("output" in item) {
    if (typeof item.output === "string") score += item.output.length;
    else if (item.output !== undefined && item.output !== null) score += 200;
  }
  if ("result" in item && typeof item.result === "string") score += item.result.length;
  if ("diffStr" in item && typeof item.diffStr === "string") score += item.diffStr.length;
  if ("outputOmitted" in item && item.outputOmitted === true) score -= 10_000;
  if ("textOmitted" in item && item.textOmitted === true) score -= 10_000;
  if ("resultOmitted" in item && item.resultOmitted === true) score -= 10_000;
  return score;
}

/**
 * Merges a full uncompacted `threadSnapshot` projection with the live bounded projection
 * so we get complete historical tool outputs/work items AND real-time streaming updates.
 */
export function mergeContextProjections(
  full: OrchestrationV2ThreadProjection | null,
  live: OrchestrationV2ThreadProjection,
): OrchestrationV2ThreadProjection {
  if (full === null) return live;

  const itemById = new Map<string, OrchestrationV2TurnItem>();
  for (const item of full.turnItems) {
    itemById.set(item.id, item);
  }
  for (const item of live.turnItems) {
    const existing = itemById.get(item.id);
    if (!existing || itemRichnessScore(item) >= itemRichnessScore(existing)) {
      itemById.set(item.id, item);
    }
  }

  const turnById = new Map(full.providerTurns.map((turn) => [turn.id, turn] as const));
  for (const turn of live.providerTurns) {
    const existing = turnById.get(turn.id);
    if (!existing || turn.tokenUsage !== undefined || existing.tokenUsage === undefined) {
      turnById.set(turn.id, turn);
    }
  }

  const msgById = new Map(full.messages.map((m) => [m.id, m] as const));
  for (const message of live.messages) {
    const existing = msgById.get(message.id);
    if (!existing || message.text.length >= existing.text.length) {
      msgById.set(message.id, message);
    }
  }

  const runById = new Map(full.runs.map((r) => [r.id, r] as const));
  for (const run of live.runs) {
    runById.set(run.id, run);
  }

  const attemptById = new Map(full.attempts.map((a) => [a.id, a] as const));
  for (const attempt of live.attempts) {
    attemptById.set(attempt.id, attempt);
  }

  const ptById = new Map(full.providerThreads.map((pt) => [pt.id, pt] as const));
  for (const pt of live.providerThreads) {
    ptById.set(pt.id, pt);
  }

  return {
    ...live,
    turnItems: Array.from(itemById.values()),
    providerTurns: Array.from(turnById.values()),
    messages: Array.from(msgById.values()),
    runs: Array.from(runById.values()),
    attempts: Array.from(attemptById.values()),
    providerThreads: Array.from(ptById.values()),
  };
}

export function estimateTokens(chars: number, charsPerToken = 4.0): number {
  if (chars <= 0) return 0;
  return Math.max(1, Math.round(chars / charsPerToken));
}

export function formatContextTokens(n: number): string {
  const abs = Math.abs(n || 0);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000) {
    const v = abs / 1_000_000;
    if (v >= 10 || Math.abs(v - Math.round(v)) < 0.004) return `${sign}${Math.round(v)}M`;
    if (v < 2 && Math.abs(v * 10 - Math.round(v * 10)) >= 0.08) return `${sign}${v.toFixed(2)}M`;
    return `${sign}${v.toFixed(1)}M`;
  }
  if (abs >= 10_000) return `${sign}${Math.round(abs / 1_000)}k`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${Math.round(abs)}`;
}

export function formatContextPercent(ratio: number): string {
  const pct = (ratio || 0) * 100;
  if (pct <= 0) return "0%";
  if (pct < 0.1) return "<0.1%";
  return pct < 1 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

export function formatContextBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes || 0)} B`;
}

function formatCachePct(pct: number): string {
  if (pct <= 0) return "0%";
  if (pct >= 99.95) return "100%";
  return `${pct.toFixed(2)}%`;
}

function compactText(text: string, max = 52): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 1)}\u2026`;
}

function safeJsonString(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2) ?? "";
  } catch {
    return String(value);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringField(record: Record<string, unknown> | null, keys: ReadonlyArray<string>): string {
  if (!record) return "";
  for (const key of keys) {
    const val = record[key];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
  }
  return "";
}

export function computeReconcile(
  measured: number,
  estTotal: number,
): {
  readonly reconcile: ReconcileState;
  readonly scale: number;
  readonly unattributedTok: number;
} {
  if (measured <= 0) {
    return { reconcile: { kind: "no_request" }, scale: 1, unattributedTok: 0 };
  }
  if (estTotal <= measured) {
    const residualTok = measured - estTotal;
    return {
      reconcile: {
        kind: "under",
        residualTok,
        residualPct: Math.round((residualTok / measured) * 100),
      },
      scale: 1,
      unattributedTok: residualTok,
    };
  }
  const over = (estTotal - measured) / measured;
  const overPct = Math.max(1, Math.round(over * 100));
  if (over <= 0.05) {
    return {
      reconcile: { kind: "tolerance", overPct, scale: measured / estTotal },
      scale: measured / estTotal,
      unattributedTok: 0,
    };
  }
  if (over <= 0.15) {
    return {
      reconcile: { kind: "drift", overPct, scale: measured / estTotal },
      scale: measured / estTotal,
      unattributedTok: 0,
    };
  }
  return {
    reconcile: { kind: "mismatch", overPct },
    scale: 0,
    unattributedTok: 0,
  };
}

export function computeSmallCategorySet(
  buckets: ReadonlyArray<ContextBucket>,
  activeTok: number,
): ReadonlySet<ContextCategoryId> {
  const denom = Math.max(1, activeTok);
  const small = new Set<ContextCategoryId>();
  for (const bucket of buckets) {
    if (bucket.displayTok > 0 && bucket.displayTok / denom < 0.018) {
      small.add(bucket.id);
    }
  }
  return small;
}

function classifyDynamicTool(
  toolName: string,
  input: unknown,
  viewedImagePath?: string,
): { readonly category: ContextCategoryId; readonly label: string } {
  const inp = asRecord(input);
  const normalized = toolName.trim();
  const pathVal = stringField(inp, ["Path", "path", "filePath", "file_path"]);
  if (viewedImagePath) {
    return { category: "media", label: compactText(viewedImagePath) };
  }
  if (SKILL_TOOL_RE.test(normalized) || (pathVal && SKILL_PATH_RE.test(pathVal))) {
    const skillName = stringField(inp, ["name", "skill", "id", "Path", "path"]);
    return { category: "skills", label: compactText(skillName || normalized) };
  }
  if (pathVal && RULES_PATH_RE.test(pathVal)) {
    return { category: "rules", label: compactText(pathVal) };
  }
  if (SUBAGENT_TOOL_RE.test(normalized)) {
    const desc = stringField(inp, ["Role", "role", "title", "description", "Prompt", "task"]);
    return { category: "agents", label: compactText(desc || normalized) };
  }
  if (MCP_TOOL_RE.test(normalized)) {
    return { category: "mcp", label: compactText(normalized) };
  }
  if (SHELL_TOOL_RE.test(normalized)) {
    const cmd = stringField(inp, ["CommandLine", "command", "cmd", "toolSummary"]);
    return { category: "shell", label: compactText(cmd || normalized) };
  }
  if (READ_TOOL_RE.test(normalized)) {
    const path = pathVal || stringField(inp, ["pattern", "query", "SearchPath", "DirectoryPath"]);
    return { category: "read", label: compactText(path || normalized) };
  }
  if (EDIT_TOOL_RE.test(normalized)) {
    const path = pathVal || stringField(inp, ["TargetFile", "target_file"]);
    return { category: "files", label: compactText(path || normalized) };
  }
  const summary = stringField(inp, ["toolSummary", "query", "url", "path", "title"]);
  return {
    category: "tools",
    label: compactText(summary ? `${normalized}: ${summary}` : normalized),
  };
}

function estimateAttachmentTokens(
  mimeType: string | undefined,
  sizeBytes: number | undefined,
): { readonly tokens: number; readonly isNonImage: boolean } {
  const mime = mimeType ?? "";
  if (IMAGE_MIME_RE.test(mime)) {
    const bytes = sizeBytes ?? 0;
    // Anthropic/OpenAI tile heuristic when exact pixel dimensions are unavailable.
    const est = bytes > 0 ? Math.max(512, Math.min(2400, Math.round(bytes / 60))) : 1024;
    return { tokens: est, isNonImage: false };
  }
  const nonImage = mime.length > 0 && !IMAGE_MIME_RE.test(mime);
  const bytes = sizeBytes ?? 0;
  return {
    tokens: bytes > 0 ? Math.max(256, Math.min(8000, Math.round(bytes / 12))) : 512,
    isNonImage: nonImage,
  };
}

interface MutBucket {
  estTok: number;
  count: number;
  inTok: number;
  outTok: number;
  items: ContextItemDetail[];
}

function pushBucketItem(
  bucketsMap: Map<ContextCategoryId, MutBucket>,
  rawItems: ContextItemDetail[],
  item: ContextItemDetail,
): void {
  if (item.tokens <= 0 && item.chars <= 0) return;
  let bucket = bucketsMap.get(item.category);
  if (!bucket) {
    bucket = { estTok: 0, count: 0, inTok: 0, outTok: 0, items: [] };
    bucketsMap.set(item.category, bucket);
  }
  bucket.estTok += item.tokens;
  bucket.count += 1;
  bucket.inTok += item.inTok ?? 0;
  bucket.outTok += item.outTok ?? 0;
  bucket.items.push(item);
  rawItems.push(item);
}

function getActiveProviderThread(
  projection: OrchestrationV2ThreadProjection,
): OrchestrationV2ProviderThread | null {
  const activeId = projection.thread.activeProviderThreadId;
  if (activeId) {
    const found = projection.providerThreads.find((pt) => pt.id === activeId);
    if (found) return found;
  }
  return projection.providerThreads.at(-1) ?? null;
}

function itemBelongsToActiveProviderThread(
  item: OrchestrationV2TurnItem,
  activeProviderThreadId: string | null,
): boolean {
  if (activeProviderThreadId === null || item.providerThreadId === null) return true;
  return item.providerThreadId === activeProviderThreadId;
}

export function analyzeThreadContext(input: AnalyzeThreadContextInput): ContextSnapshot {
  const { projection, contextWindow, provider, serverSettings, modelLabel, ruleFiles } = input;
  const activeProviderThread = getActiveProviderThread(projection);
  const activeProviderThreadId = activeProviderThread?.id ?? null;

  const rolledBackRunIds = new Set(
    projection.runs.filter((run) => run.status === "rolled_back").map((run) => run.id),
  );

  // Full turnItems (including non-visible work items when present) filtered for rolled-back runs.
  const allActiveItems = projection.turnItems
    .filter(
      (item) =>
        (item.runId === null || !rolledBackRunIds.has(item.runId)) &&
        itemBelongsToActiveProviderThread(item, activeProviderThreadId),
    )
    .toSorted((a, b) => a.ordinal - b.ordinal);

  // Identify the latest completed compaction or handoff checkpoint boundary.
  let epochStartIndex = 0;
  let compacted = false;
  let compactionItem: Extract<OrchestrationV2TurnItem, { readonly type: "compaction" }> | null =
    null;
  let compactionBoundaryMs = 0;

  for (let i = allActiveItems.length - 1; i >= 0; i -= 1) {
    const item = allActiveItems[i]!;
    if (item.type === "compaction" && item.status === "completed") {
      epochStartIndex = i + 1;
      compacted = true;
      compactionItem = item;
      compactionBoundaryMs = DateTime.toEpochMillis(item.completedAt ?? item.updatedAt);
      break;
    }
  }

  const epochItems = allActiveItems.slice(epochStartIndex);

  // Map turn IDs / run IDs to 1-based step indices for cross-highlighting.
  const keptTurns = keptProviderTurns(projection)
    .filter(
      (turn) => activeProviderThreadId === null || turn.providerThreadId === activeProviderThreadId,
    )
    .toSorted((a, b) => a.ordinal - b.ordinal);

  const epochTurns = compacted
    ? keptTurns.filter((turn) => {
        const ts = turn.completedAt ?? turn.startedAt;
        return ts === null || DateTime.toEpochMillis(ts) >= compactionBoundaryMs;
      })
    : keptTurns;

  const turnIdToStep = new Map<string, number>();
  const runAttemptToRun = new Map<string, string>();
  for (const attempt of projection.attempts) {
    runAttemptToRun.set(attempt.id, attempt.runId);
  }
  const runIdToStep = new Map<string, number>();
  epochTurns.forEach((turn, idx) => {
    const stepNumber = idx + 1;
    turnIdToStep.set(turn.id, stepNumber);
    if (turn.runAttemptId) {
      const runId = runAttemptToRun.get(turn.runAttemptId);
      if (runId && !runIdToStep.has(runId)) {
        runIdToStep.set(runId, stepNumber);
      }
    }
  });

  const bucketsMap = new Map<ContextCategoryId, MutBucket>();
  const rawItems: ContextItemDetail[] = [];
  const stepCatTokens = new Map<number, Map<ContextCategoryId, number>>();
  const stepEstDelta = new Map<number, number>();

  function recordStepCategory(stepIdx: number | undefined, cat: ContextCategoryId, tokens: number) {
    if (stepIdx === undefined || tokens <= 0) return;
    let map = stepCatTokens.get(stepIdx);
    if (!map) {
      map = new Map<ContextCategoryId, number>();
      stepCatTokens.set(stepIdx, map);
    }
    map.set(cat, (map.get(cat) ?? 0) + tokens);
    stepEstDelta.set(stepIdx, (stepEstDelta.get(stepIdx) ?? 0) + tokens);
  }

  // Record compaction checkpoint as its own bucket when compacted.
  if (compactionItem !== null) {
    const summaryText = compactionItem.summary ?? "";
    const checkpointTok =
      compactionItem.afterTokenCount !== undefined && compactionItem.afterTokenCount > 0
        ? compactionItem.afterTokenCount
        : Math.max(1, estimateTokens(summaryText.length, 4.0));
    pushBucketItem(bucketsMap, rawItems, {
      id: `compaction:${compactionItem.id}`,
      category: "compaction",
      slot: "messages",
      label: msg("Compaction checkpoint"),
      meta:
        compactionItem.beforeTokenCount !== undefined
          ? `compacted_from=${formatContextTokens(compactionItem.beforeTokenCount)}`
          : "compaction",
      tokens: checkpointTok,
      chars: summaryText.length,
      previewText:
        summaryText ||
        (compactionItem.beforeTokenCount !== undefined
          ? `${compactionItem.beforeTokenCount.toLocaleString()} -> ${checkpointTok.toLocaleString()}`
          : checkpointTok.toLocaleString()),
      rawPayload: compactionItem,
    });
  }

  // Track media summary across attachments and viewed images.
  let mediaCount = 0;
  let mediaBytes = 0;
  let mediaHasNonImage = false;

  // Build message text lookup from projection.messages in case turnItem text was deduplicated.
  const messageTextById = new Map<string, string>();
  for (const message of projection.messages) {
    messageTextById.set(message.id, message.text);
  }

  for (const item of epochItems) {
    const stepIdx =
      (item.providerTurnId ? turnIdToStep.get(item.providerTurnId) : undefined) ??
      (item.runId ? runIdToStep.get(item.runId) : undefined);

    switch (item.type) {
      case "user_message": {
        const text = item.text.length > 0 ? item.text : (messageTextById.get(item.messageId) ?? "");
        const chars = text.length;
        const tokens = estimateTokens(chars, 4.0);
        if (tokens > 0) {
          pushBucketItem(bucketsMap, rawItems, {
            id: item.id,
            category: "chat",
            slot: "messages",
            label: compactText(text || msg("User message")),
            meta: "user",
            tokens,
            chars,
            turnIndex: stepIdx,
            previewText: text,
            rawPayload: item,
          });
          recordStepCategory(stepIdx, "chat", tokens);
        }
        for (let ai = 0; ai < item.attachments.length; ai += 1) {
          const att = item.attachments[ai]!;
          const sizeBytes =
            "sizeBytes" in att && typeof att.sizeBytes === "number" ? att.sizeBytes : 0;
          const mimeType =
            "mimeType" in att && typeof att.mimeType === "string" ? att.mimeType : "";
          const name =
            "name" in att && typeof att.name === "string" ? att.name : `attachment-${ai + 1}`;
          const { tokens: attTok, isNonImage } = estimateAttachmentTokens(mimeType, sizeBytes);
          mediaCount += 1;
          mediaBytes += sizeBytes;
          if (isNonImage || NON_IMAGE_EXT_RE.test(name)) mediaHasNonImage = true;
          pushBucketItem(bucketsMap, rawItems, {
            id: `${item.id}:att:${ai}`,
            category: "media",
            slot: "messages",
            label: compactText(name),
            meta: mimeType || "attachment",
            tokens: attTok,
            chars: sizeBytes,
            turnIndex: stepIdx,
            previewText: `${name}${mimeType ? ` (${mimeType})` : ""}${sizeBytes > 0 ? ` \u00b7 ${formatContextBytes(sizeBytes)}` : ""}`,
            rawPayload: att,
          });
          recordStepCategory(stepIdx, "media", attTok);
        }
        break;
      }

      case "assistant_message": {
        const text = item.text.length > 0 ? item.text : (messageTextById.get(item.messageId) ?? "");
        const chars = text.length;
        const tokens = estimateTokens(chars, 4.0);
        if (tokens > 0) {
          pushBucketItem(bucketsMap, rawItems, {
            id: item.id,
            category: "chat",
            slot: "messages",
            label: compactText(text || msg("Assistant message")),
            meta: "assistant",
            tokens,
            chars,
            turnIndex: stepIdx,
            previewText: text,
            rawPayload: item,
          });
          recordStepCategory(stepIdx, "chat", tokens);
        }
        break;
      }

      case "reasoning": {
        const text = item.text;
        const chars = text.length;
        const tokens = estimateTokens(chars, 4.0);
        if (tokens > 0 || item.textOmitted) {
          pushBucketItem(bucketsMap, rawItems, {
            id: item.id,
            category: "reasoning",
            slot: "messages",
            label: compactText(text || msg("Thinking")),
            meta: item.textOmitted ? "reasoning (preview)" : "reasoning",
            tokens: Math.max(1, tokens),
            chars,
            turnIndex: stepIdx,
            previewText: text || msg("Thinking text omitted from preview."),
            rawPayload: item,
            omitted: Boolean(item.textOmitted),
          });
          recordStepCategory(stepIdx, "reasoning", Math.max(1, tokens));
        }
        break;
      }

      case "command_execution": {
        const cmdText = item.input;
        const outText = item.output ?? "";
        const inTok = estimateTokens(cmdText.length, 3.5);
        const outTok = estimateTokens(outText.length, 3.5);
        const tokens = Math.max(1, inTok + outTok);
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category: "shell",
          slot: "tools",
          label: compactText(item.description || cmdText || "shell"),
          meta:
            item.exitCode !== undefined
              ? `shell \u00b7 exit ${item.exitCode}${item.outputOmitted ? " \u00b7 output clipped" : ""}`
              : item.outputOmitted
                ? "shell \u00b7 output clipped"
                : "shell",
          tokens,
          chars: cmdText.length + outText.length,
          inTok,
          outTok,
          turnIndex: stepIdx,
          previewText: outText ? `$ ${cmdText}\n\n${outText}` : `$ ${cmdText}`,
          rawPayload: item,
          omitted: Boolean(item.outputOmitted),
        });
        recordStepCategory(stepIdx, "shell", tokens);
        break;
      }

      case "file_change": {
        const body = item.diffStr ?? `${item.oldStr ?? ""}${item.newStr ?? ""}`;
        const chars = item.fileName.length + body.length;
        const tokens = Math.max(1, estimateTokens(chars, 3.5));
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category: "files",
          slot: "tools",
          label: compactText(item.fileName),
          meta:
            item.additions !== undefined || item.deletions !== undefined
              ? `file edit (+${item.additions ?? 0} / -${item.deletions ?? 0})`
              : "file edit",
          tokens,
          chars,
          turnIndex: stepIdx,
          previewText: body || item.fileName,
          rawPayload: item,
        });
        recordStepCategory(stepIdx, "files", tokens);
        break;
      }

      case "file_search": {
        const resultsJson = item.results ? safeJsonString(item.results) : "";
        const chars = (item.pattern?.length ?? 0) + resultsJson.length;
        const tokens = Math.max(1, estimateTokens(chars, 3.5));
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category: "files",
          slot: "tools",
          label: compactText(item.pattern || "file search"),
          meta: item.results ? `file search (${item.results.length} hits)` : "file search",
          tokens,
          chars,
          turnIndex: stepIdx,
          previewText: resultsJson || item.pattern || "",
          rawPayload: item,
        });
        recordStepCategory(stepIdx, "files", tokens);
        break;
      }

      case "web_search": {
        const patterns = item.patterns?.join(", ") ?? "";
        const resultsJson = item.results ? safeJsonString(item.results) : "";
        const chars = patterns.length + resultsJson.length;
        const tokens = Math.max(1, estimateTokens(chars, 3.5));
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category: "tools",
          slot: "tools",
          label: compactText(patterns || "web search"),
          meta: "web search",
          tokens,
          chars,
          turnIndex: stepIdx,
          previewText: resultsJson || patterns,
          rawPayload: item,
        });
        recordStepCategory(stepIdx, "tools", tokens);
        break;
      }

      case "subagent": {
        const promptText = item.prompt;
        const resultText = item.result ?? "";
        const inTok = estimateTokens(promptText.length, 4.0);
        const outTok = estimateTokens(resultText.length, 4.0);
        const tokens = Math.max(1, inTok + outTok);
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category: "agents",
          slot: "tools",
          label: compactText(promptText || `Subagent (${item.driver})`),
          meta: `subagent \u00b7 ${item.driver}`,
          tokens,
          chars: promptText.length + resultText.length,
          inTok,
          outTok,
          turnIndex: stepIdx,
          previewText: resultText ? `${promptText}\n\n---\n\n${resultText}` : promptText,
          rawPayload: item,
          omitted: Boolean(item.promptOmitted || item.resultOmitted),
        });
        recordStepCategory(stepIdx, "agents", tokens);
        break;
      }

      case "dynamic_tool": {
        const name = item.toolName ?? "tool";
        const { category, label } = classifyDynamicTool(name, item.input, item.viewedImagePath);
        const inputStr = safeJsonString(item.input);
        const outputStr = safeJsonString(item.output);
        const inTok = estimateTokens(name.length + inputStr.length, 3.5);
        const outTok = estimateTokens(outputStr.length, 3.5);
        const tokens = Math.max(1, inTok + outTok);
        if (item.viewedImagePath) {
          mediaCount += 1;
        }
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category,
          slot: "tools",
          label,
          meta: item.outputOmitted ? `${name} \u00b7 output clipped` : name,
          tokens,
          chars: name.length + inputStr.length + outputStr.length,
          inTok,
          outTok,
          turnIndex: stepIdx,
          previewText: outputStr ? `${inputStr}\n\n${outputStr}` : inputStr,
          rawPayload: item,
          omitted: Boolean(item.outputOmitted),
        });
        recordStepCategory(stepIdx, category, tokens);
        break;
      }

      case "proposed_plan": {
        const chars = item.markdown.length;
        const tokens = Math.max(1, estimateTokens(chars, 4.0));
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category: "chat",
          slot: "messages",
          label: msg("Proposed plan"),
          meta: "plan",
          tokens,
          chars,
          turnIndex: stepIdx,
          previewText: item.markdown,
          rawPayload: item,
        });
        recordStepCategory(stepIdx, "chat", tokens);
        break;
      }

      case "todo_list": {
        const json = safeJsonString(item.steps);
        const tokens = Math.max(1, estimateTokens(json.length, 4.0));
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category: "chat",
          slot: "messages",
          label: `${msg("Tasks")} (${item.steps.length})`,
          meta: "todo_list",
          tokens,
          chars: json.length,
          turnIndex: stepIdx,
          previewText: json,
          rawPayload: item,
        });
        recordStepCategory(stepIdx, "chat", tokens);
        break;
      }

      case "handoff": {
        const summaryText = item.summary ?? "";
        const tokens = Math.max(1, estimateTokens(summaryText.length, 4.0));
        pushBucketItem(bucketsMap, rawItems, {
          id: item.id,
          category: "compaction",
          slot: "messages",
          label: `${msg("Handoff")} (${item.strategy})`,
          meta: "handoff",
          tokens,
          chars: summaryText.length,
          turnIndex: stepIdx,
          previewText: summaryText || item.strategy,
          rawPayload: item,
        });
        recordStepCategory(stepIdx, "compaction", tokens);
        break;
      }

      case "system_notice":
      case "notification": {
        const text =
          item.type === "system_notice" ? item.message : `${item.title} ${item.detail ?? ""}`;
        const tokens = estimateTokens(text.length, 4.0);
        if (tokens > 0) {
          pushBucketItem(bucketsMap, rawItems, {
            id: item.id,
            category: "notices",
            slot: "messages",
            label: compactText(text),
            meta: item.type === "system_notice" ? "system notice" : "notification",
            tokens,
            chars: text.length,
            turnIndex: stepIdx,
            previewText: text,
            rawPayload: item,
          });
          recordStepCategory(stepIdx, "notices", tokens);
        }
        break;
      }

      case "error": {
        const text = item.failure.message;
        const tokens = estimateTokens(text.length, 4.0);
        if (tokens > 0) {
          pushBucketItem(bucketsMap, rawItems, {
            id: item.id,
            category: "notices",
            slot: "messages",
            label: compactText(text),
            meta: "error",
            tokens,
            chars: text.length,
            turnIndex: stepIdx,
            previewText: text,
            rawPayload: item,
          });
          recordStepCategory(stepIdx, "notices", tokens);
        }
        break;
      }

      default:
        break;
    }
  }

  // Extract configured MCP servers & provider skills for Setup visibility.
  const mcpServerNames: string[] = [];
  if (serverSettings?.mcpServers) {
    for (const [name, config] of Object.entries(serverSettings.mcpServers)) {
      if (config && typeof config === "object" && "enabled" in config && config.enabled) {
        mcpServerNames.push(name);
      }
    }
  }
  const enabledSkills = (provider?.skills ?? []).filter(
    (skill) => Boolean(skill.name) && skill.enabled,
  );
  const skillNames = enabledSkills.map((skill) => skill.name);

  // Authoritative measured total & limit from T3 Code's ContextWindowSnapshot.
  const measured = contextWindow && contextWindow.usedTokens > 0 ? contextWindow.usedTokens : 0;
  const rawMax = contextWindow?.maxTokens ?? null;
  const limit: number | null = rawMax !== null && rawMax > 0 ? rawMax : null;

  // Attribute workspace rule files (AGENTS.md, CLAUDE.md, GEMINI.md, etc.) into Setup -> Rules
  // when they were not already counted via an explicit file read in the current epoch.
  if (ruleFiles && ruleFiles.length > 0) {
    const existingRuleLabels = new Set(
      (bucketsMap.get("rules")?.items ?? []).map((it) => it.label.toLowerCase()),
    );
    let runningEst = Array.from(bucketsMap.values()).reduce((sum, b) => sum + b.estTok, 0);
    for (const ruleFile of ruleFiles) {
      const baseName = ruleFile.path.split(/[\\/]/).at(-1)?.toLowerCase() ?? ruleFile.path;
      const alreadyCounted = Array.from(existingRuleLabels).some((lbl) => lbl.includes(baseName));
      if (alreadyCounted) continue;
      const chars = ruleFile.contents.length;
      const tokens = estimateTokens(chars, 3.8);
      if (tokens <= 0) continue;
      if (measured > 0 && runningEst + tokens > measured) continue;
      pushBucketItem(bucketsMap, rawItems, {
        id: `setup:rule:${ruleFile.path}`,
        category: "rules",
        slot: "setup",
        label: ruleFile.path,
        meta: ruleFile.truncated ? "workspace rules (truncated)" : "workspace rules",
        tokens,
        chars,
        previewText: ruleFile.contents,
        rawPayload: {
          path: ruleFile.path,
          byteLength: ruleFile.byteLength,
          truncated: ruleFile.truncated,
        },
      });
      runningEst += tokens;
    }
  }

  // Attribute each enabled provider skill's catalog metadata individually into Setup -> Skills
  // when prompt headroom allows, so users can inspect every loaded skill across Claude, Codex,
  // and Antigravity.
  if (enabledSkills.length > 0) {
    const skillEntries = enabledSkills.map((skill) => {
      const desc = skill.description ?? "";
      const pathStr = skill.path ?? "";
      const chars = skill.name.length + desc.length + pathStr.length + 16;
      return {
        skill,
        chars,
        tokens: estimateTokens(chars, 3.5),
        previewText: [skill.name, pathStr, desc].filter(Boolean).join("\n"),
      };
    });
    const totalSkillCatalogTok = skillEntries.reduce((sum, entry) => sum + entry.tokens, 0);
    const preCatalogEst = Array.from(bucketsMap.values()).reduce((sum, b) => sum + b.estTok, 0);
    if (
      totalSkillCatalogTok > 0 &&
      (measured <= 0 || preCatalogEst + totalSkillCatalogTok <= measured)
    ) {
      for (const entry of skillEntries) {
        pushBucketItem(bucketsMap, rawItems, {
          id: `setup:skill:${entry.skill.name}`,
          category: "skills",
          slot: "setup",
          label: entry.skill.name,
          meta: "skill catalog",
          tokens: entry.tokens,
          chars: entry.chars,
          previewText: entry.previewText,
          rawPayload: entry.skill,
        });
      }
    }
  }

  // When a completed compaction omitted afterTokenCount and summary text (e.g. Claude native
  // compaction), infer its baseline from the previous recorded compaction if headroom allows.
  if (
    compactionItem !== null &&
    compactionItem.afterTokenCount === undefined &&
    (compactionItem.summary?.length ?? 0) === 0
  ) {
    const prevWithCount = allActiveItems.findLast(
      (it) =>
        it.type === "compaction" &&
        it.id !== compactionItem.id &&
        it.afterTokenCount !== undefined &&
        it.afterTokenCount > 0,
    );
    const currentEst = Array.from(bucketsMap.values()).reduce((sum, b) => sum + b.estTok, 0);
    const headroom = measured > 0 ? Math.max(0, measured - currentEst) : 0;
    const firstTurnMeasured = epochTurns[0]?.tokenUsage?.usedTokens ?? 0;
    const fallbackCheckpoint =
      prevWithCount && prevWithCount.type === "compaction" && prevWithCount.afterTokenCount
        ? Math.min(prevWithCount.afterTokenCount, headroom)
        : firstTurnMeasured > 0 && headroom > 0
          ? Math.min(Math.round(firstTurnMeasured * 0.5), headroom)
          : 0;
    if (fallbackCheckpoint > 100) {
      const compBucket = bucketsMap.get("compaction");
      if (compBucket && compBucket.items.length > 0) {
        const delta = fallbackCheckpoint - compBucket.estTok;
        if (delta > 0) {
          compBucket.estTok = fallbackCheckpoint;
          const firstItem = compBucket.items[0]!;
          const updatedItem: ContextItemDetail = {
            ...firstItem,
            tokens: fallbackCheckpoint,
            meta: "compaction (inferred)",
          };
          compBucket.items[0] = updatedItem;
          const rawIdx = rawItems.findIndex((r) => r.id === firstItem.id);
          if (rawIdx >= 0) rawItems[rawIdx] = updatedItem;
        }
      }
    }
  }

  let estTotal = 0;
  for (const bucket of bucketsMap.values()) {
    estTotal += bucket.estTok;
  }

  const { reconcile, scale, unattributedTok } = computeReconcile(measured, estTotal);
  const activeTok = measured > 0 ? measured : estTotal;
  const isEstimated = measured <= 0 && estTotal > 0;
  const usedDenom = Math.max(1, activeTok);

  const buckets: ContextBucket[] = [];
  for (const [id, mut] of bucketsMap.entries()) {
    if (mut.estTok <= 0) continue;
    const displayTok =
      reconcile.kind === "mismatch"
        ? 0
        : measured > 0
          ? Math.round(mut.estTok * scale)
          : mut.estTok;
    const shareUsed =
      (measured > 0 && reconcile.kind !== "mismatch" ? displayTok : mut.estTok) / usedDenom;
    const sortedItems = mut.items.toSorted((a, b) => b.tokens - a.tokens);
    buckets.push({
      id,
      estTok: mut.estTok,
      displayTok,
      shareUsed,
      count: mut.count,
      inTok: mut.inTok,
      outTok: mut.outTok,
      items: sortedItems,
    });
  }

  buckets.sort((a, b) => b.displayTok - a.displayTok || b.estTok - a.estTok);

  const useDisp = measured > 0 && reconcile.kind !== "mismatch";
  const sessionBuckets: ContextBucket[] = [];
  const setupBuckets: ContextBucket[] = [];
  let sessionSum = 0;
  let setupSum = 0;

  for (const bucket of buckets) {
    const tok = useDisp ? bucket.displayTok : bucket.estTok;
    if (SESSION_CATEGORY_SET.has(bucket.id)) {
      sessionBuckets.push(bucket);
      sessionSum += tok;
    } else if (SETUP_CATEGORY_SET.has(bucket.id)) {
      setupBuckets.push(bucket);
      setupSum += tok;
    }
  }

  // Build temporal steps & cache metrics across epoch turns.
  const steps: ContextStep[] = [];
  let prevPrompt = 0;
  let prevModel: string | null = null;
  let sessCacheRead = 0;
  let sessCacheFresh = 0;
  let sessCacheWrite = 0;
  let lastCachePct = 0;
  let cacheStepCount = 0;
  let cacheMissCount = 0;
  let promptCacheExpiresAt: string | null = null;

  const estStepsTotal = Array.from(stepEstDelta.values()).reduce((sum, v) => sum + v, 0);
  let cumulativeEst = compactionItem?.afterTokenCount ?? 0;

  for (let i = 0; i < epochTurns.length; i += 1) {
    const turn = epochTurns[i]!;
    const stepNum = i + 1;
    const tu = turn.tokenUsage;
    const ttu = turn.turnTokenUsage;

    if (tu?.promptCacheExpiresAt) {
      promptCacheExpiresAt = tu.promptCacheExpiresAt;
    }

    const estDelta = stepEstDelta.get(stepNum) ?? 0;
    cumulativeEst += estDelta;

    const hasMeasuredPrompt = tu !== undefined && tu.usedTokens > 0;
    let prompt: number;
    if (hasMeasuredPrompt) {
      prompt = tu.usedTokens;
    } else if (i === epochTurns.length - 1 && measured > 0) {
      prompt = measured;
    } else if (measured > 0 && estStepsTotal > 0) {
      const base = compactionItem?.afterTokenCount ?? 0;
      const growth = Math.max(0, measured - base);
      const frac = Math.min(1, Math.max(0, (cumulativeEst - base) / estStepsTotal));
      prompt = Math.round(base + growth * frac);
    } else {
      prompt = Math.max(prevPrompt, cumulativeEst);
    }

    const delta = i === 0 ? prompt : Math.max(0, prompt - prevPrompt);

    // Cache stats: prefer per-turn tokenUsage when inputTokens is reported, fall back to turnTokenUsage.
    const tuInput = tu?.inputTokens ?? 0;
    const ttuInput = ttu?.inputTokens ?? 0;
    const cacheInput = tuInput > 0 ? tuInput : ttuInput > 0 ? ttuInput : 0;
    const cacheRead =
      tuInput > 0
        ? Math.min(cacheInput, tu?.cachedInputTokens ?? 0)
        : ttuInput > 0
          ? Math.min(cacheInput, ttu?.cachedInputTokens ?? 0)
          : 0;
    const cacheWrite = ttu?.cacheCreationTokens ?? 0;

    let stepCachePct: number | null = null;
    if (cacheInput > 0) {
      const ratio = Math.max(0, Math.min(1, cacheRead / cacheInput));
      stepCachePct = Math.round(ratio * 100);
      sessCacheRead += cacheRead;
      sessCacheFresh += Math.max(0, cacheInput - cacheRead);
      sessCacheWrite += cacheWrite;
      lastCachePct = stepCachePct;
      cacheStepCount += 1;
      if (i > 0 && ratio < 0.5) {
        cacheMissCount += 1;
      }
    }

    const catMap = stepCatTokens.get(stepNum);
    let primaryCat: ContextCategoryId = i === 0 ? (compacted ? "compaction" : "system") : "chat";
    let bestCatTok = -1;
    const categories = new Set<ContextCategoryId>();
    if (catMap) {
      for (const [cat, tok] of catMap.entries()) {
        categories.add(cat);
        if (tok > bestCatTok) {
          bestCatTok = tok;
          primaryCat = cat;
        }
      }
    }
    if (i === 0 && compacted) {
      categories.add("compaction");
    }

    const turnMetrics = computeTurnMetrics(turn, modelLabel, serverSettings);
    const turnModel = turnMetrics.model;
    const modelSwitched =
      i > 0 && turnModel !== null && prevModel !== null && turnModel !== prevModel;

    steps.push({
      index: stepNum,
      label: `#${stepNum}`,
      prompt,
      delta,
      inputTokens: cacheInput,
      cacheRead,
      cacheWrite,
      outputTokens: turnMetrics.outputTokens,
      reasoningTokens: turnMetrics.reasoningTokens,
      durationMs: turnMetrics.durationMs,
      outputTokPerSec: turnMetrics.outputTokPerSec,
      costUsd: turnMetrics.costUsd,
      cachePct: stepCachePct,
      primaryCat,
      categories,
      measured: hasMeasuredPrompt,
      afterCompaction: i === 0 && compacted,
      modelSwitched,
      model: turnModel,
    });

    prevPrompt = prompt;
    if (turnModel !== null) prevModel = turnModel;
  }

  // If no provider turns exist yet but we have measured usage or items, emit a single step so the strip isn't blank.
  if (steps.length === 0 && activeTok > 0) {
    const primaryCat: ContextCategoryId = buckets[0]?.id ?? "system";
    steps.push({
      index: 1,
      label: "#1",
      prompt: activeTok,
      delta: activeTok,
      inputTokens: contextWindow?.inputTokens ?? 0,
      cacheRead: contextWindow?.cachedInputTokens ?? 0,
      cacheWrite: 0,
      outputTokens: contextWindow?.outputTokens ?? 0,
      reasoningTokens: contextWindow?.reasoningOutputTokens ?? 0,
      durationMs: contextWindow?.durationMs ?? null,
      outputTokPerSec:
        contextWindow?.durationMs &&
        contextWindow.durationMs >= 200 &&
        (contextWindow.outputTokens ?? 0) > 0
          ? (contextWindow.outputTokens ?? 0) / (contextWindow.durationMs / 1000)
          : null,
      costUsd: null,
      cachePct:
        contextWindow?.inputTokens && contextWindow.inputTokens > 0
          ? Math.round(
              (Math.min(contextWindow.inputTokens, contextWindow.cachedInputTokens ?? 0) /
                contextWindow.inputTokens) *
                100,
            )
          : null,
      primaryCat,
      categories: new Set(buckets.map((b) => b.id)),
      measured: measured > 0,
      afterCompaction: compacted,
      modelSwitched: false,
      model: modelLabel,
    });
  }

  // Aggregate cumulative billed tokens, cost, cache savings, and output throughput across all kept turns.
  let sessionInputTokens = 0;
  let sessionUncachedInputTokens = 0;
  let sessionCachedInputTokens = 0;
  let sessionCacheCreationTokens = 0;
  let sessionOutputTokens = 0;
  let sessionReasoningTokens = 0;
  let sessionDurationMs = 0;
  let timedOutputTokens = 0;
  let sessionCostTotal = 0;
  let hasAnyCost = false;
  let sessionCacheSavingsUsd = 0;
  let hasOverrideCost = false;

  for (const turn of keptTurns) {
    const m = computeTurnMetrics(turn, modelLabel, serverSettings);
    sessionInputTokens += m.inputTokens;
    sessionUncachedInputTokens += m.uncachedInputTokens;
    sessionCachedInputTokens += m.cachedInputTokens;
    sessionCacheCreationTokens += m.cacheCreationTokens;
    sessionOutputTokens += m.outputTokens;
    sessionReasoningTokens += m.reasoningTokens;
    if (m.durationMs !== null && m.durationMs > 0) {
      sessionDurationMs += m.durationMs;
      if (m.outputTokens > 0) timedOutputTokens += m.outputTokens;
    }
    if (m.costUsd !== null) {
      sessionCostTotal += m.costUsd;
      hasAnyCost = true;
      sessionCacheSavingsUsd += m.cacheSavingsUsd;
      if (m.costSource === "override") hasOverrideCost = true;
    }
  }

  const cappedItemCount = rawItems.filter(
    (item) =>
      item.chars >= DETAIL_CAP_WARN_CHARS || item.previewText.includes("Tool result is too large"),
  ).length;

  const sessionUsage: ContextSessionUsageSummary = {
    totalTokens: sessionInputTokens + sessionOutputTokens,
    inputTokens: sessionInputTokens,
    uncachedInputTokens: sessionUncachedInputTokens,
    cachedInputTokens: sessionCachedInputTokens,
    cacheCreationTokens: sessionCacheCreationTokens,
    outputTokens: sessionOutputTokens,
    reasoningTokens: sessionReasoningTokens,
    durationMs: sessionDurationMs,
    outputTokPerSec:
      sessionDurationMs >= 200 && timedOutputTokens > 0
        ? timedOutputTokens / (sessionDurationMs / 1000)
        : null,
    costUsd: hasAnyCost ? sessionCostTotal : null,
    cacheSavingsUsd: sessionCacheSavingsUsd,
    costSource: !hasAnyCost ? "unpriced" : hasOverrideCost ? "override" : "builtin",
    cappedItemCount,
  };

  const totalCacheInput = sessCacheRead + sessCacheFresh;
  const sessCachePct = totalCacheInput > 0 ? (sessCacheRead / totalCacheInput) * 100 : 0;
  const hasCacheData = measured > 0 && (cacheStepCount > 0 || sessCacheRead > 0);

  const usagePct =
    limit !== null && limit > 0 && activeTok > 0 ? Math.round((activeTok / limit) * 100) : null;
  const overflow = limit !== null && limit > 0 && activeTok > limit;

  const explicitTrigger = contextWindow?.autoCompactThreshold ?? null;
  const compactionTrigger =
    explicitTrigger !== null && explicitTrigger > 0
      ? explicitTrigger
      : limit !== null && limit > 0
        ? Math.max(1, limit - Math.max(16_000, Math.round(limit * 0.15)))
        : null;

  return {
    threadId: projection.thread.id,
    measured,
    estTotal,
    activeTok,
    isEstimated,
    limit,
    usagePct,
    overflow,
    compactionTrigger,
    compacted,
    reconcile,
    unattributedTok,
    buckets,
    sessionBuckets,
    setupBuckets,
    sessionSum,
    setupSum,
    steps,
    rawItems,
    media: {
      count: mediaCount,
      bytes: mediaBytes,
      hasNonImage: mediaHasNonImage,
    },
    setupSummary: {
      mcpServerNames,
      skillNames,
      providerLabel: provider?.displayName ?? provider?.driver ?? null,
      modelLabel,
    },
    sessCacheRead,
    sessCacheFresh,
    sessCacheWrite,
    sessCachePct,
    sessCachePctText: formatCachePct(sessCachePct),
    lastCachePct,
    cacheStepCount,
    cacheMissCount,
    hasCacheData,
    promptCacheExpiresAt,
    sessionUsage,
    updatedAt: contextWindow?.updatedAt ?? null,
  };
}
