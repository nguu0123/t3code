import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import {
  deriveLatestContextWindowSnapshot,
  keptProviderTurns,
  latestProviderTurnTokenUsage,
} from "@t3tools/client-runtime/state/context-window";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { useGT, useMessages } from "gt-react";
import { DownloadIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useTheme } from "~/hooks/useTheme";
import { observeResize } from "~/lib/observeResize";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { useProject, useThreadProjection } from "~/state/entities";
import { orchestrationEnvironment } from "~/state/orchestration";
import { useEnvironmentQuery } from "~/state/query";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

import {
  analyzeThreadContext,
  computeSmallCategorySet,
  formatContextTokens,
  mergeContextProjections,
  type ContextItemDetail,
  type ContextSnapshot,
} from "./contextAnalyzer";
import { ContextRingGlyph } from "./ContextCategoryIcon";
import {
  ContextShareBar,
  ContextTemporalChart,
  ContextTreemap,
  type ContextTimeMode,
} from "./ContextCharts";
import { ContextLedgerSection } from "./ContextLedger";
import { resolveContextPalette } from "./contextPalette";
import { formatTokPerSec, formatTurnCost } from "./contextPricing";
import { ContextRawDialog } from "./ContextRawDialog";

const HOVER_LEAVE_MS = 115;

function downloadContextSnapshotJson(snapshot: ContextSnapshot, ownerWindow: Window) {
  const payload = {
    exportedAt: new Date().toISOString(),
    threadId: snapshot.threadId,
    measuredTokens: snapshot.measured,
    estimatedTokens: snapshot.estTotal,
    activeTokens: snapshot.activeTok,
    limitTokens: snapshot.limit,
    usagePercent: snapshot.usagePct,
    compactionTrigger: snapshot.compactionTrigger,
    compacted: snapshot.compacted,
    reconcile: snapshot.reconcile,
    unattributedTokens: snapshot.unattributedTok,
    cache: {
      sessionHitPercent: Number(snapshot.sessCachePct.toFixed(2)),
      lastHitPercent: snapshot.lastCachePct,
      readTokens: snapshot.sessCacheRead,
      freshTokens: snapshot.sessCacheFresh,
      writeTokens: snapshot.sessCacheWrite,
      stepCount: snapshot.cacheStepCount,
      missCount: snapshot.cacheMissCount,
      expiresAt: snapshot.promptCacheExpiresAt,
    },
    setup: snapshot.setupSummary,
    sessionUsage: snapshot.sessionUsage,
    buckets: snapshot.buckets.map((bucket) => ({
      id: bucket.id,
      estimatedTokens: bucket.estTok,
      displayTokens: bucket.displayTok,
      shareUsed: bucket.shareUsed,
      count: bucket.count,
      items: bucket.items.map((item) => ({
        id: item.id,
        label: item.label,
        meta: item.meta,
        tokens: item.tokens,
        chars: item.chars,
        turnIndex: item.turnIndex,
      })),
    })),
    steps: snapshot.steps.map((step) => ({
      index: step.index,
      prompt: step.prompt,
      delta: step.delta,
      inputTokens: step.inputTokens,
      cacheRead: step.cacheRead,
      cacheWrite: step.cacheWrite,
      cachePct: step.cachePct,
      primaryCat: step.primaryCat,
      measured: step.measured,
      model: step.model,
    })),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = ownerWindow.document.createElement("a");
  anchor.href = url;
  anchor.download = `context-${snapshot.threadId.slice(0, 8)}.json`;
  ownerWindow.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  ownerWindow.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ContextPanelView({
  snapshot,
  theme,
  loadingFullHistory = false,
  onRefreshFullHistory,
}: {
  readonly snapshot: ContextSnapshot;
  readonly theme: "light" | "dark";
  readonly loadingFullHistory?: boolean;
  readonly onRefreshFullHistory?: (() => void) | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const ownerWindow = useOwnerWindow();
  const containerRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const [panelWidth, setPanelWidth] = useState(420);
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);
  const [timeMode, setTimeMode] = useState<ContextTimeMode>("added");
  const [showAllCats, setShowAllCats] = useState<Record<string, boolean>>({});
  const [rawOpen, setRawOpen] = useState(false);
  const [rawInitialItemId, setRawInitialItemId] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to container ResizeObserver to adapt treemap label density
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setPanelWidth(el.clientWidth || 420);
    return observeResize(el, (entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      if (next > 0) setPanelWidth(next);
    });
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears pending hover leave timeout on unmount
  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        ownerWindow.clearTimeout(hoverTimerRef.current);
      }
    };
  }, [ownerWindow]);

  const palette = resolveContextPalette(theme);
  const smallSet = computeSmallCategorySet(snapshot.buckets, snapshot.activeTok);
  const padX = panelWidth < 360 ? 14 : 18;
  const innerWidth = Math.max(210, panelWidth - padX * 2);
  const focusKey = hoveredCat ?? selectedCat;
  const suppressed = snapshot.reconcile.kind === "mismatch";
  const prefix = snapshot.isEstimated ? "~" : "";

  const cacheActive = timeMode === "cache";
  const cacheLow = snapshot.cacheStepCount >= 3 && snapshot.sessCachePct < 50;
  const inlineCache = snapshot.hasCacheData && innerWidth >= 420;
  const stackCache = snapshot.hasCacheData && !inlineCache;
  const narrowTok = innerWidth < 260;

  const tokLabel =
    snapshot.limit !== null
      ? narrowTok
        ? `${prefix}${formatContextTokens(snapshot.activeTok)}`
        : `${prefix}${formatContextTokens(snapshot.activeTok)} / ${formatContextTokens(snapshot.limit)}`
      : "";

  const handleHover = (catId: string, entered: boolean) => {
    if (hoverTimerRef.current !== null) {
      ownerWindow.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (entered) {
      setHoveredCat(catId);
    } else {
      hoverTimerRef.current = ownerWindow.setTimeout(() => {
        setHoveredCat((current) => (current === catId ? null : current));
        hoverTimerRef.current = null;
      }, HOVER_LEAVE_MS);
    }
  };

  const handleToggleSelect = (catId: string) => {
    setSelectedCat((current) => (current === catId ? null : catId));
  };

  const handleShowMore = (catId: string) => {
    setShowAllCats((current) => ({ ...current, [catId]: true }));
  };

  const handleInspectItem = (item: ContextItemDetail) => {
    setRawInitialItemId(item.id);
    setRawOpen(true);
  };

  const handleOpenRaw = () => {
    setRawInitialItemId(null);
    setRawOpen(true);
  };

  const cacheButton = (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            onClick={() => setTimeMode(cacheActive ? "added" : "cache")}
            className={cn(
              "inline-flex cursor-pointer items-center rounded-md border px-1.5 py-0.5 text-2xs tabular-nums transition-colors outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
              cacheLow
                ? "border-warning/40 bg-warning-surface/50 text-warning-foreground"
                : cacheActive
                  ? "border-border bg-accent font-medium text-foreground"
                  : "border-border/60 bg-muted/45 text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          />
        }
      >
        {gt`Cache hit ${snapshot.sessCachePctText}`}
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        <div className="flex flex-col gap-0.5 text-xs">
          <span className="font-medium text-foreground">
            {snapshot.compacted
              ? gt`Since compaction · ${snapshot.cacheStepCount} turns`
              : gt`Session cache · ${snapshot.cacheStepCount} turns`}
          </span>
          <span className="tabular-nums text-muted-foreground">
            {gt`Read ${snapshot.sessCacheRead.toLocaleString()} · Fresh ${snapshot.sessCacheFresh.toLocaleString()}`}
            {snapshot.sessCacheWrite > 0
              ? ` · ${gt`Write ${formatContextTokens(snapshot.sessCacheWrite)}`}`
              : ""}
          </span>
          <span className="tabular-nums text-muted-foreground">
            {snapshot.cacheMissCount > 0
              ? gt`Last turn ${snapshot.lastCachePct}% · ${snapshot.cacheMissCount} cache miss`
              : gt`Last turn ${snapshot.lastCachePct}%`}
          </span>
        </div>
      </TooltipPopup>
    </Tooltip>
  );

  const hasContent = snapshot.activeTok > 0 || snapshot.buckets.length > 0;
  const showSetupCard =
    snapshot.setupBuckets.length > 0 ||
    (snapshot.reconcile.kind === "under" &&
      snapshot.unattributedTok >= Math.max(400, snapshot.activeTok * 0.015));

  return (
    <div ref={containerRef} className="flex h-full min-h-0 flex-col bg-background">
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-3.5 pt-3 pb-6" style={{ paddingInline: padX }}>
          {/* 1. SUMMARY CARD + STACKED WINDOW RAIL */}
          <header className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-card/55 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 overflow-hidden">
                <ContextRingGlyph percentage={snapshot.usagePct} size={18} strokeWidth={2.2} />
                <span className="text-base leading-5 font-semibold tracking-tight tabular-nums text-foreground">
                  {snapshot.usagePct !== null
                    ? `${prefix}${snapshot.usagePct}%`
                    : `${prefix}${formatContextTokens(snapshot.activeTok)}`}
                </span>
                {tokLabel ? (
                  <span className="truncate text-xs leading-4 tabular-nums text-muted-foreground">
                    {tokLabel}
                  </span>
                ) : null}
                {inlineCache ? cacheButton : null}
                {snapshot.overflow ? (
                  <span className="shrink-0 rounded-md bg-error-surface px-1.5 py-0.5 text-2xs font-medium text-error-foreground">
                    {gt`Over limit`}
                  </span>
                ) : null}
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                {loadingFullHistory ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={<span className="inline-flex size-6 items-center justify-center" />}
                    >
                      <Spinner size="xs" />
                    </TooltipTrigger>
                    <TooltipPopup side="bottom">{gt`Loading full turn history…`}</TooltipPopup>
                  </Tooltip>
                ) : onRefreshFullHistory ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt`Refresh full context history`}
                          onClick={onRefreshFullHistory}
                        />
                      }
                    >
                      <RefreshCwIcon className="size-3.5" />
                    </TooltipTrigger>
                    <TooltipPopup side="bottom">{gt`Refresh full history`}</TooltipPopup>
                  </Tooltip>
                ) : null}
                <Button
                  size="xs"
                  variant={rawOpen ? "secondary" : "ghost"}
                  onClick={handleOpenRaw}
                  disabled={!hasContent}
                >
                  {gt`Raw`}
                </Button>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt`Export context JSON`}
                        disabled={!hasContent}
                        onClick={() => downloadContextSnapshotJson(snapshot, ownerWindow)}
                      />
                    }
                  >
                    <DownloadIcon className="size-3.5" />
                  </TooltipTrigger>
                  <TooltipPopup side="bottom">{gt`Export JSON`}</TooltipPopup>
                </Tooltip>
              </div>
            </div>

            <ContextShareBar
              snapshot={snapshot}
              palette={palette}
              smallSet={smallSet}
              focusKey={focusKey}
              isHovering={hoveredCat !== null}
            />

            {(() => {
              const u = snapshot.sessionUsage;
              const stats: string[] = [];
              if (u.totalTokens > 0) {
                stats.push(`${formatContextTokens(u.totalTokens)} tok`);
              }
              if (u.outputTokPerSec !== null) {
                stats.push(formatTokPerSec(u.outputTokPerSec));
              }
              if (u.costUsd !== null && u.costUsd > 0) {
                stats.push(formatTurnCost(u.costUsd));
              }
              if (!stackCache && stats.length === 0) return null;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {stackCache ? cacheButton : <span />}
                  {stats.length > 0 ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span className="truncate text-2xs tabular-nums text-muted-foreground" />
                        }
                      >
                        {stats.join(" · ")}
                      </TooltipTrigger>
                      <TooltipPopup side="bottom">
                        <div className="flex flex-col gap-0.5 text-xs tabular-nums">
                          <span className="font-medium text-foreground">
                            {gt`Session usage (${formatContextTokens(u.totalTokens)} total)`}
                          </span>
                          <span className="text-muted-foreground">
                            {gt`In ${formatContextTokens(u.inputTokens)} · Cached ${formatContextTokens(u.cachedInputTokens)} · Out ${formatContextTokens(u.outputTokens)}`}
                            {u.reasoningTokens > 0
                              ? ` (${formatContextTokens(u.reasoningTokens)} ${gt`reasoning`})`
                              : ""}
                          </span>
                          {u.cacheCreationTokens > 0 ? (
                            <span className="text-muted-foreground">
                              {gt`Cache write ${formatContextTokens(u.cacheCreationTokens)}`}
                            </span>
                          ) : null}
                          {u.durationMs > 0 || u.outputTokPerSec !== null ? (
                            <span className="text-muted-foreground">
                              {[
                                u.durationMs > 0 ? formatDuration(u.durationMs, m) : null,
                                u.outputTokPerSec !== null
                                  ? formatTokPerSec(u.outputTokPerSec)
                                  : null,
                              ]
                                .filter((p): p is string => p !== null)
                                .join(" · ")}
                            </span>
                          ) : null}
                          {u.costUsd !== null ? (
                            <span className="text-muted-foreground">
                              {u.costSource === "override"
                                ? gt`Cost ${formatTurnCost(u.costUsd)}`
                                : gt`Est. cost ${formatTurnCost(u.costUsd)}`}
                              {u.cacheSavingsUsd >= 0.005
                                ? ` · ${gt`Saved ${formatTurnCost(u.cacheSavingsUsd)} via cache`}`
                                : ""}
                            </span>
                          ) : null}
                        </div>
                      </TooltipPopup>
                    </Tooltip>
                  ) : null}
                </div>
              );
            })()}
          </header>

          {/* 2. EMPTY / CONTENT */}
          {!hasContent ? (
            <div className="flex flex-col items-center justify-center gap-1 rounded-xl border border-border/60 bg-card/40 px-4 py-8 text-center">
              <p className="text-xs font-medium text-foreground">{gt`No context usage yet`}</p>
              <p className="text-xs text-muted-foreground">
                {gt`Send a message to inspect token distribution, cache hits, and turn growth.`}
              </p>
            </div>
          ) : (
            <>
              {!suppressed && snapshot.activeTok > 0 ? (
                <ContextTreemap
                  snapshot={snapshot}
                  palette={palette}
                  smallSet={smallSet}
                  innerWidth={innerWidth}
                  selectedCat={selectedCat}
                  hoveredCat={hoveredCat}
                  onHover={handleHover}
                  onToggleSelect={handleToggleSelect}
                />
              ) : null}

              {suppressed && snapshot.reconcile.kind === "mismatch" ? (
                <div className="rounded-xl border border-warning/40 bg-warning-surface/40 px-3 py-2 text-2xs text-warning-foreground">
                  {gt`Visible turn estimates exceed reported prompt tokens by ${snapshot.reconcile.overPct}%. Showing raw estimates below.`}
                </div>
              ) : null}

              {snapshot.reconcile.kind === "drift" ? (
                <p className="text-2xs text-muted-foreground/80">
                  {gt`Visible item estimates exceeded provider total by ${snapshot.reconcile.overPct}%; normalized to reported prompt size.`}
                </p>
              ) : null}

              {snapshot.steps.length > 0 ? (
                <ContextTemporalChart
                  snapshot={snapshot}
                  palette={palette}
                  smallSet={smallSet}
                  innerWidth={innerWidth}
                  mode={timeMode}
                  focusKey={focusKey}
                  onModeChange={setTimeMode}
                />
              ) : null}

              {snapshot.sessionBuckets.length > 0 ? (
                <ContextLedgerSection
                  title={gt`Session`}
                  subtotal={snapshot.sessionSum}
                  isEstimated={snapshot.isEstimated}
                  snapshot={snapshot}
                  palette={palette}
                  smallSet={smallSet}
                  buckets={snapshot.sessionBuckets}
                  innerWidth={innerWidth}
                  includeFooterRows={!showSetupCard}
                  selectedCat={selectedCat}
                  hoveredCat={hoveredCat}
                  showAllCats={showAllCats}
                  onHover={handleHover}
                  onToggleSelect={handleToggleSelect}
                  onShowMore={handleShowMore}
                  onInspectItem={handleInspectItem}
                />
              ) : null}

              {showSetupCard ? (
                <ContextLedgerSection
                  title={gt`Setup & rules`}
                  subtotal={snapshot.setupSum}
                  isEstimated={snapshot.isEstimated}
                  snapshot={snapshot}
                  palette={palette}
                  smallSet={smallSet}
                  buckets={snapshot.setupBuckets}
                  innerWidth={innerWidth}
                  includeFooterRows
                  selectedCat={selectedCat}
                  hoveredCat={hoveredCat}
                  showAllCats={showAllCats}
                  onHover={handleHover}
                  onToggleSelect={handleToggleSelect}
                  onShowMore={handleShowMore}
                  onInspectItem={handleInspectItem}
                />
              ) : null}
            </>
          )}
        </div>
      </ScrollArea>

      <ContextRawDialog
        open={rawOpen}
        onOpenChange={setRawOpen}
        snapshot={snapshot}
        palette={palette}
        initialItemId={rawInitialItemId}
      />
    </div>
  );
}

export function ThreadContextPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const { resolvedTheme } = useTheme();
  const envThread = useThreadProjection(threadRef);
  const liveProjection = envThread?.projection ?? null;

  const project = useProject(
    liveProjection
      ? scopeProjectRef(threadRef.environmentId, liveProjection.thread.projectId)
      : null,
  );
  const liveCwd = liveProjection?.thread.worktreePath ?? project?.workspaceRoot ?? null;

  // Fetch the uncompacted full thread snapshot on demand while the Context tab is open,
  // hydrate stripped turn-item outputs via getTurnItem, and read workspace rule files.
  const fullSnapshotQuery = useEnvironmentQuery(
    orchestrationEnvironment.fullThreadSnapshot({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId, cwd: liveCwd },
    }),
  );

  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(threadRef.environmentId));
  const rawProviders =
    useAtomValue(serverEnvironment.providersValueAtom(threadRef.environmentId)) ??
    EMPTY_SERVER_PROVIDERS;

  const fullProjection = fullSnapshotQuery.data?.projection ?? null;
  const ruleFiles = fullSnapshotQuery.data?.ruleFiles;
  const projection = liveProjection
    ? mergeContextProjections(fullProjection, liveProjection)
    : fullProjection;

  if (projection === null) {
    return (
      <div className="flex h-full items-center justify-center gap-2 p-6 text-xs text-muted-foreground">
        <Spinner size="sm" />
        <span>{gt`Loading thread context…`}</span>
      </div>
    );
  }

  const cwd = projection.thread.worktreePath ?? project?.workspaceRoot ?? null;
  const providers = resolveProvidersForCwd(rawProviders, cwd);
  const activeProviderThread =
    (projection.thread.activeProviderThreadId
      ? projection.providerThreads.find((pt) => pt.id === projection.thread.activeProviderThreadId)
      : undefined) ??
    projection.providerThreads.at(-1) ??
    null;

  const provider =
    providers.find((entry) => entry.instanceId === projection.thread.modelSelection.instanceId) ??
    null;

  const liveUsage = latestProviderTurnTokenUsage(
    keptProviderTurns(projection),
    projection,
    activeProviderThread,
  );
  const contextWindow = deriveLatestContextWindowSnapshot(
    projection.visibleTurnItems,
    liveUsage,
    activeProviderThread,
  );

  const snapshot = analyzeThreadContext({
    projection,
    contextWindow,
    provider,
    serverSettings: serverConfig?.settings ?? null,
    modelLabel: projection.thread.modelSelection.model,
    ...(ruleFiles ? { ruleFiles } : {}),
  });

  return (
    <ContextPanelView
      snapshot={snapshot}
      theme={resolvedTheme}
      loadingFullHistory={fullSnapshotQuery.isPending}
      onRefreshFullHistory={fullSnapshotQuery.refresh}
    />
  );
}
