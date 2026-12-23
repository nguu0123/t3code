import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { useGT, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

import {
  formatContextPercent,
  formatContextTokens,
  type ContextBucket,
  type ContextSnapshot,
} from "./contextAnalyzer";
import { ContextCategoryIcon } from "./ContextCategoryIcon";
import {
  SETUP_CATEGORY_SET,
  SMALL_CATEGORY_KEY,
  type ContextCategoryId,
  type ContextPalette,
} from "./contextPalette";
import { formatTokPerSec, formatTurnCost } from "./contextPricing";
import {
  layoutTreemapWithTrailing,
  type TreemapInputItem,
  type TreemapNode,
} from "./treemapLayout";

export type ContextTimeMode = "added" | "total" | "cache";

export function focusMatchesCategory(
  focus: string | null,
  catId: ContextCategoryId,
  smallSet: ReadonlySet<ContextCategoryId>,
): boolean {
  if (!focus) return false;
  return focus === SMALL_CATEGORY_KEY ? smallSet.has(catId) : focus === catId;
}

export const CONTEXT_HATCH_BG =
  "repeating-linear-gradient(-45deg, transparent 0 4px, color-mix(in oklab, var(--muted-foreground) 16%, transparent) 4px 5px)";

const CONTEXT_DOT_GRID_BG =
  "radial-gradient(color-mix(in oklab, var(--muted-foreground) 22%, transparent) 1px, transparent 1px)";

const CONTEXT_TILE_SHEEN_BG =
  "linear-gradient(to bottom, color-mix(in oklab, var(--foreground) 5%, transparent) 0%, transparent 55%)";

export function ContextShareBar({
  snapshot,
  palette,
  smallSet,
  focusKey,
  isHovering,
}: {
  readonly snapshot: ContextSnapshot;
  readonly palette: ContextPalette;
  readonly smallSet: ReadonlySet<ContextCategoryId>;
  readonly focusKey: string | null;
  readonly isHovering: boolean;
}) {
  const gt = useGT();
  const suppressed = snapshot.reconcile.kind === "mismatch";
  const railDenom =
    snapshot.limit !== null && snapshot.limit > 0
      ? Math.max(snapshot.limit, snapshot.activeTok)
      : Math.max(1, snapshot.activeTok);

  if (suppressed || snapshot.activeTok <= 0) {
    return <div className="h-1.5 w-full rounded-full bg-muted/60" aria-hidden />;
  }

  const segments: Array<{ readonly cat: ContextCategoryId; readonly value: number }> = [];
  let shownSum = 0;
  for (const bucket of snapshot.buckets) {
    if (bucket.displayTok > 0 && bucket.displayTok / railDenom >= 0.0025) {
      segments.push({ cat: bucket.id, value: bucket.displayTok });
      shownSum += bucket.displayTok;
    }
  }
  if (snapshot.unattributedTok > 0 && snapshot.unattributedTok / railDenom >= 0.0025) {
    segments.push({ cat: "unattributed", value: snapshot.unattributedTok });
    shownSum += snapshot.unattributedTok;
  }
  const remFree = Math.max(0, railDenom - shownSum);
  const hasNotch =
    snapshot.compactionTrigger !== null &&
    snapshot.compactionTrigger > 0 &&
    snapshot.compactionTrigger < railDenom;
  const notchPct = hasNotch ? (snapshot.compactionTrigger! / railDenom) * 100 : 0;

  const bar = (
    <div className="relative flex h-3 w-full items-center">
      <div className="flex h-1.5 w-full items-center gap-0.5 overflow-hidden rounded-full bg-muted-foreground/15">
        {segments.map((seg) => {
          const hi = focusMatchesCategory(focusKey, seg.cat, smallSet);
          const dim = focusKey !== null && !hi;
          const tone = palette.cats[seg.cat];
          const fillColor =
            seg.cat === "unattributed"
              ? "color-mix(in oklab, var(--muted-foreground) 42%, var(--card))"
              : hi
                ? palette.textStrong
                : tone.dotColor;
          const opacity = dim ? (isHovering ? 0.35 : 0.25) : hi ? 1 : 0.92;
          return (
            <span
              key={seg.cat}
              className="h-full min-w-0.5 rounded-xs transition-opacity duration-150 first:rounded-l-full last:rounded-r-full"
              style={{
                flexGrow: seg.value,
                flexBasis: 0,
                backgroundColor: fillColor,
                opacity,
              }}
            />
          );
        })}
        {remFree > 0 ? <span style={{ flexGrow: remFree, flexBasis: 0 }} /> : null}
      </div>
      {hasNotch ? (
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 bottom-0 w-px -translate-x-1/2 rounded-full bg-foreground/75"
          style={{ left: `${notchPct}%` }}
        />
      ) : null}
    </div>
  );

  if (!hasNotch || snapshot.compactionTrigger === null) {
    return bar;
  }

  return (
    <Tooltip>
      <TooltipTrigger render={<div className="w-full" />}>{bar}</TooltipTrigger>
      <TooltipPopup side="bottom">
        {gt`Auto-compacts near ${formatContextTokens(snapshot.compactionTrigger)}`}
      </TooltipPopup>
    </Tooltip>
  );
}

interface TreemapTileData {
  readonly id: string;
  readonly cat: ContextCategoryId | typeof SMALL_CATEGORY_KEY;
  readonly styleCat: ContextCategoryId;
  readonly label: string;
  readonly value: number;
  readonly share: number;
  readonly isSmall: boolean;
  readonly isOther: boolean;
}

export function ContextTreemap({
  snapshot,
  palette,
  smallSet,
  innerWidth,
  selectedCat,
  hoveredCat,
  onHover,
  onToggleSelect,
}: {
  readonly snapshot: ContextSnapshot;
  readonly palette: ContextPalette;
  readonly smallSet: ReadonlySet<ContextCategoryId>;
  readonly innerWidth: number;
  readonly selectedCat: string | null;
  readonly hoveredCat: string | null;
  readonly onHover: (catId: string, entered: boolean) => void;
  readonly onToggleSelect: (catId: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const focus = hoveredCat ?? selectedCat;
  const mapDenom = Math.max(1, snapshot.activeTok);
  const pfx = snapshot.isEstimated ? "~" : "";

  const knownItems: Array<TreemapInputItem<TreemapTileData>> = [];
  let smallSum = 0;
  let smallAllSetup = true;

  for (const bucket of snapshot.buckets) {
    if (bucket.displayTok <= 0) continue;
    if (bucket.displayTok / mapDenom < 0.018) {
      smallSum += bucket.displayTok;
      if (!SETUP_CATEGORY_SET.has(bucket.id)) smallAllSetup = false;
      continue;
    }
    const tone = palette.cats[bucket.id];
    const label = m(tone.shortLabel);
    knownItems.push({
      id: `c-${bucket.id}`,
      value: bucket.displayTok,
      data: {
        id: `c-${bucket.id}`,
        cat: bucket.id,
        styleCat: bucket.id,
        label,
        value: bucket.displayTok,
        share: bucket.shareUsed,
        isSmall: false,
        isOther: false,
      },
    });
  }

  if (smallSum > 0 && smallSum / mapDenom >= 0.008) {
    knownItems.push({
      id: "c-small",
      value: smallSum,
      data: {
        id: "c-small",
        cat: SMALL_CATEGORY_KEY,
        styleCat: "system",
        label: smallAllSetup ? gt`Setup` : gt`Other`,
        value: smallSum,
        share: smallSum / mapDenom,
        isSmall: true,
        isOther: false,
      },
    });
  }

  const trailingItem: TreemapInputItem<TreemapTileData> | null =
    snapshot.unattributedTok > 0 && snapshot.unattributedTok / mapDenom >= 0.015
      ? {
          id: "c-unattributed",
          value: snapshot.unattributedTok,
          data: {
            id: "c-unattributed",
            cat: "unattributed",
            styleCat: "unattributed",
            label: gt`System & overhead`,
            value: snapshot.unattributedTok,
            share: snapshot.unattributedTok / mapDenom,
            isSmall: false,
            isOther: true,
          },
        }
      : null;

  const root = layoutTreemapWithTrailing(knownItems, trailingItem);
  const mapW = Math.max(200, innerWidth - 10);
  const mapH = innerWidth >= 460 ? 104 : 94;

  function renderNode(
    node: TreemapNode<TreemapTileData>,
    parentDir: "row" | "col" | null,
    path: string,
  ) {
    if (node.kind === "split") {
      return (
        <div
          key={path}
          className={cn(
            "flex min-h-0 min-w-0",
            node.dir === "row" ? "flex-row" : "flex-col",
            parentDir === "row" ? "h-full" : parentDir === "col" ? "w-full" : "h-full w-full",
          )}
          style={parentDir ? { flexGrow: node.flexGrow, flexBasis: 0 } : undefined}
        >
          {node.children.map((child, idx) => renderNode(child, node.dir, `${path}-${idx}`))}
        </div>
      );
    }

    const tile = node.item.data;
    const tone = palette.cats[tile.styleCat];
    const estW = Math.max(2, node.rw * mapW);
    const estH = Math.max(2, node.rh * mapH);
    const rw = Math.max(2, estW - 2);
    const rh = Math.max(2, estH - 2);
    const needW = Math.ceil(tile.label.length * 6.8) + 30;
    const showName = rw >= needW && rh >= 24;
    const showVal = rw >= 48 && rh >= 42;
    const tall = rw >= 90 && rh >= 56;
    const showCompactIcon = !showName && rw >= 20 && rh >= 20;
    const showCompactPct = showCompactIcon && rw >= 44 && rh >= 56;

    const isPinned =
      selectedCat !== null &&
      (tile.isSmall
        ? selectedCat === SMALL_CATEGORY_KEY || smallSet.has(selectedCat as ContextCategoryId)
        : selectedCat === tile.cat);
    const isFocused =
      focus !== null &&
      (tile.isSmall
        ? focus === SMALL_CATEGORY_KEY || smallSet.has(focus as ContextCategoryId)
        : focus === tile.cat);
    const isDim = focus !== null && !isFocused;
    const dimKind = !isDim ? 0 : hoveredCat !== null ? 2 : 1;
    const dimAlpha = dimKind === 2 ? 0.62 : dimKind === 1 ? 0.42 : 1;
    const fillColor =
      dimKind === 2 ? tone.tileDimHoverBg : dimKind === 1 ? tone.tileDimSelBg : tone.tileBg;

    const pctText = `${pfx}${formatContextPercent(tile.share)}`;
    const tokText = `${pfx}${formatContextTokens(tile.value)}`;

    return (
      <Tooltip key={tile.id}>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={`${tile.label} ${tokText} (${pctText})`}
              aria-pressed={isPinned}
              className={cn(
                "group relative min-h-0 min-w-0 cursor-pointer p-0.5 text-left outline-none focus-visible:z-10 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                parentDir === "row" ? "h-full" : parentDir === "col" ? "w-full" : "h-full w-full",
              )}
              style={parentDir ? { flexGrow: node.flexGrow, flexBasis: 0 } : undefined}
              onMouseEnter={() => onHover(tile.cat, true)}
              onMouseLeave={() => onHover(tile.cat, false)}
              onClick={() => onToggleSelect(tile.cat)}
            />
          }
        >
          <span
            className={cn(
              "relative block h-full w-full overflow-hidden rounded-md border transition-colors duration-150",
              isPinned
                ? "border-foreground/45"
                : isFocused
                  ? "border-foreground/30"
                  : "border-border/75 hover:border-foreground/25",
            )}
            style={{
              backgroundColor: fillColor,
              backgroundImage: tile.isOther ? CONTEXT_HATCH_BG : CONTEXT_TILE_SHEEN_BG,
            }}
          >
            {showCompactIcon ? (
              showCompactPct ? (
                <span className="flex h-full w-full flex-col justify-between px-1.5 py-1.5">
                  <ContextCategoryIcon
                    category={tile.styleCat}
                    className="size-3 shrink-0"
                    color={tile.isOther ? palette.textMuted : tone.iconColor}
                    opacity={dimAlpha}
                  />
                  <span
                    className={cn(
                      "truncate text-xs leading-3.5 font-medium tracking-tight tabular-nums",
                      tile.isOther ? "text-muted-foreground" : "text-foreground",
                    )}
                    style={{ opacity: dimAlpha }}
                  >
                    {pctText}
                  </span>
                </span>
              ) : (
                <span className="flex h-full w-full items-center justify-center">
                  <ContextCategoryIcon
                    category={tile.styleCat}
                    className="size-3.5 shrink-0"
                    color={tile.isOther ? palette.textMuted : tone.iconColor}
                    opacity={dimAlpha}
                  />
                </span>
              )
            ) : null}

            {showName ? (
              <span
                className={cn(
                  "flex h-full w-full flex-col overflow-hidden",
                  tall ? "justify-between px-2.5 py-2" : "justify-start gap-0.5 px-1.5 py-1",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <ContextCategoryIcon
                    category={tile.styleCat}
                    className="size-3 shrink-0"
                    color={tile.isOther ? palette.textMuted : tone.iconColor}
                    opacity={dimAlpha}
                  />
                  <span
                    className="truncate text-2xs leading-3.5 font-medium tracking-tight text-foreground"
                    style={{ opacity: dimAlpha }}
                  >
                    {tile.label}
                  </span>
                </span>
                {showVal ? (
                  <span className="flex min-w-0 items-baseline gap-1.5">
                    <span
                      className={cn(
                        "truncate tabular-nums",
                        tall
                          ? "text-sm leading-4 font-medium tracking-tight text-foreground"
                          : "text-2xs leading-3.25 text-muted-foreground",
                      )}
                      style={{ opacity: dimAlpha }}
                    >
                      {pctText}
                    </span>
                    {tall ? (
                      <span
                        className="truncate text-3xs leading-3.5 tabular-nums text-muted-foreground/80"
                        style={{ opacity: dimAlpha }}
                      >
                        {tokText}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </span>
            ) : null}
          </span>
        </TooltipTrigger>
        <TooltipPopup side="top">
          <div className="flex flex-col gap-0.5 text-xs">
            <span className="font-medium text-foreground">
              {tile.label} · {tokText} ({pctText})
            </span>
            <span className="text-muted-foreground">
              {isPinned ? gt`Click to clear filter` : gt`Click to filter and inspect`}
            </span>
          </div>
        </TooltipPopup>
      </Tooltip>
    );
  }

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium text-muted-foreground">{gt`Context used`}</h3>
      </div>
      <div className="w-full rounded-xl border border-border/70 bg-card/55 p-1">
        <div className="w-full" style={{ height: mapH }}>
          {root ? renderNode(root, null, "tm") : null}
        </div>
      </div>
    </section>
  );
}

interface AddedBin {
  readonly key: string;
  readonly tot: number;
  readonly bh: number;
  readonly catId: ContextCategoryId;
  readonly catSet: ReadonlySet<ContextCategoryId>;
  readonly hasSmall: boolean;
  readonly label: string;
}

export function ContextTemporalChart({
  snapshot,
  palette,
  smallSet,
  innerWidth,
  mode,
  focusKey,
  onModeChange,
}: {
  readonly snapshot: ContextSnapshot;
  readonly palette: ContextPalette;
  readonly smallSet: ReadonlySet<ContextCategoryId>;
  readonly innerWidth: number;
  readonly mode: ContextTimeMode;
  readonly focusKey: string | null;
  readonly onModeChange: (mode: ContextTimeMode) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const steps = snapshot.steps;
  const n = steps.length;
  const chartH = 48;
  const padT = 4;
  const padB = 2;
  const innerH = chartH - padT - padB;
  const maxCols = innerWidth >= 500 ? 44 : innerWidth >= 360 ? 32 : 24;
  const cols = Math.max(1, Math.min(maxCols, n));

  const firstIdx = n > 0 ? steps[0]!.index : 1;
  const lastIdx = n > 0 ? steps[n - 1]!.index : 0;
  const leftAddedText = n > 0 ? `#${firstIdx} · ${formatContextTokens(steps[0]!.prompt)}` : "";
  const rightAddedText = n > 0 ? `#${lastIdx} · ${formatContextTokens(steps[n - 1]!.prompt)}` : "";

  const sectionTitle =
    mode === "added"
      ? gt`Added over time`
      : mode === "total"
        ? gt`Total context`
        : gt`Cache hit rate`;

  const addedBins: AddedBin[] = [];
  let addedPeak = 1;
  let addedPeakIdx = 0;

  if (mode === "added" && n > 0) {
    const rawBins: Array<{
      key: string;
      tot: number;
      catId: ContextCategoryId;
      catSet: Set<ContextCategoryId>;
      hasSmall: boolean;
      label: string;
    }> = [];
    for (let b = 0; b < cols; b += 1) {
      const s0 = Math.floor((b / cols) * n);
      const s1 = Math.min(n, Math.max(s0 + 1, Math.floor(((b + 1) / cols) * n)));
      const catSums = new Map<ContextCategoryId, number>();
      const catSet = new Set<ContextCategoryId>();
      let hasSmall = false;
      let sumPos = 0;
      for (let i = s0; i < s1; i += 1) {
        const st = steps[i]!;
        const isStart = i === 0 && st.index === 1;
        const add = Math.max(0, isStart ? st.prompt : st.delta);
        sumPos += add;
        const cat = st.primaryCat;
        catSums.set(cat, (catSums.get(cat) ?? 0) + (add || 1));
        catSet.add(cat);
        if (smallSet.has(cat)) hasSmall = true;
        for (const c of st.categories) {
          catSet.add(c);
          if (smallSet.has(c)) hasSmall = true;
        }
      }
      let bestCat: ContextCategoryId = "chat";
      let bestVal = -1;
      for (const [k, v] of catSums.entries()) {
        if (v > bestVal) {
          bestVal = v;
          bestCat = k;
        }
      }
      const baseLabel =
        s1 - s0 === 1
          ? `#${steps[s0]!.index} (+${formatContextTokens(sumPos)})`
          : `#${steps[s0]!.index}–#${steps[s1 - 1]!.index} (+${formatContextTokens(sumPos)})`;
      const extraParts: string[] = [];
      if (s1 - s0 === 1) {
        const st = steps[s0]!;
        if (st.outputTokens > 0) extraParts.push(`${formatContextTokens(st.outputTokens)} out`);
        if (st.durationMs !== null && st.durationMs > 0) {
          extraParts.push(formatDuration(st.durationMs, m));
        }
        if (st.outputTokPerSec !== null) extraParts.push(formatTokPerSec(st.outputTokPerSec));
        if (st.costUsd !== null && st.costUsd > 0) extraParts.push(formatTurnCost(st.costUsd));
      }
      const label = extraParts.length > 0 ? `${baseLabel} · ${extraParts.join(" · ")}` : baseLabel;
      rawBins.push({
        key: `add-${steps[s0]!.index}-${steps[s1 - 1]!.index}`,
        tot: sumPos,
        catId: bestCat,
        catSet,
        hasSmall,
        label,
      });
    }

    let restPeak = 0;
    let restIdx = 0;
    for (let b = cols >= 4 ? 1 : 0; b < cols; b += 1) {
      if (rawBins[b]!.tot > restPeak) {
        restPeak = rawBins[b]!.tot;
        restIdx = b;
      }
    }
    if (restPeak > 0) {
      addedPeak = restPeak;
      addedPeakIdx = restIdx;
    } else {
      addedPeak = Math.max(1, rawBins[0]!.tot);
      addedPeakIdx = 0;
    }

    for (let b = 0; b < cols; b += 1) {
      const rb = rawBins[b]!;
      const bh =
        rb.tot > 0 ? Math.max(3, Math.min(innerH, Math.round((rb.tot / addedPeak) * innerH))) : 0;
      addedBins.push({ ...rb, bh });
    }
  }

  const cacheBins: Array<{
    readonly key: string;
    readonly pct: number;
    readonly isMiss: boolean;
    readonly isFirst: boolean;
    readonly label: string;
  }> = [];
  if (mode === "cache" && n > 0) {
    for (let b = 0; b < cols; b += 1) {
      const s0 = Math.floor((b / cols) * n);
      const s1 = Math.min(n, Math.max(s0 + 1, Math.floor(((b + 1) / cols) * n)));
      let sumRead = 0;
      let sumInput = 0;
      let hadMiss = false;
      for (let i = s0; i < s1; i += 1) {
        const st = steps[i]!;
        sumRead += st.cacheRead;
        sumInput += st.inputTokens;
        if (i > 0 && st.inputTokens > 0 && st.cacheRead / st.inputTokens < 0.5) {
          hadMiss = true;
        }
      }
      const pct = sumInput > 0 ? Math.max(0, Math.min(1, sumRead / sumInput)) : 0;
      const pctInt = Math.round(pct * 100);
      cacheBins.push({
        key: `cache-${steps[s0]!.index}-${steps[s1 - 1]!.index}`,
        pct,
        isMiss: hadMiss && pct < 0.65,
        isFirst: b === 0,
        label: `#${steps[s0]!.index} · ${pctInt}% cached`,
      });
    }
  }

  let totalCurve: {
    readonly segments: ReadonlyArray<{
      readonly areaPoints: string;
      readonly linePoints: string;
    }>;
    readonly dividers: ReadonlyArray<number>;
    readonly triggerY: number | null;
    readonly endPoint: { readonly x: number; readonly y: number } | null;
  } | null = null;

  if (mode === "total" && n > 0) {
    const w = 480;
    const h = chartH;
    const padL = 2;
    const padR = 5;
    const tPadT = 6;
    const tPadB = 3;
    const pw = w - padL - padR;
    const ph = h - tPadT - tPadB;
    let peak = 1;
    for (const st of steps) {
      if (st.prompt > peak) peak = st.prompt;
    }
    let yMax = peak * 1.16;
    if (snapshot.limit !== null && snapshot.limit > 0 && peak >= snapshot.limit * 0.35) {
      yMax = Math.max(snapshot.limit, peak * 1.04);
    }
    const yNum = (tok: number) => tPadT + ph - (Math.max(0, Math.min(yMax, tok)) / yMax) * ph;
    const xNum = (i: number) => (n <= 1 ? padL + pw * 0.5 : padL + (i / (n - 1)) * pw);
    const baseY = tPadT + ph;

    const triggerY =
      snapshot.compactionTrigger !== null &&
      snapshot.compactionTrigger > 0 &&
      snapshot.compactionTrigger <= yMax
        ? yNum(snapshot.compactionTrigger)
        : null;

    const segments: Array<{ readonly areaPoints: string; readonly linePoints: string }> = [];
    const dividers: number[] = [];

    const flushSegment = (a: number, b: number) => {
      if (b <= a) return;
      const pts: string[] = [];
      for (let i = a; i <= b; i += 1) {
        pts.push(`${xNum(i).toFixed(1)},${yNum(steps[i]!.prompt).toFixed(1)}`);
      }
      segments.push({
        areaPoints: `${xNum(a).toFixed(1)},${baseY.toFixed(1)} ${pts.join(" ")} ${xNum(b).toFixed(1)},${baseY.toFixed(1)}`,
        linePoints: pts.join(" "),
      });
    };

    if (n > 1) {
      let segStart = 0;
      for (let i = 1; i < n; i += 1) {
        if (steps[i]!.modelSwitched || steps[i]!.afterCompaction) {
          flushSegment(segStart, i - 1);
          dividers.push((xNum(i - 1) + xNum(i)) * 0.5);
          segStart = i;
        }
      }
      flushSegment(segStart, n - 1);
    }

    totalCurve = {
      segments,
      dividers,
      triggerY,
      endPoint: { x: xNum(n - 1), y: yNum(steps[n - 1]!.prompt) },
    };
  }

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{sectionTitle}</h3>
        <div
          className="inline-flex items-center rounded-lg border border-border/60 bg-muted/45 p-0.5"
          role="tablist"
          aria-label={gt`Chart view`}
        >
          {(
            [
              ["added", gt`Added`],
              ["total", gt`Total`],
              ["cache", gt`Cache`],
            ] as const
          ).map(([id, label]) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onModeChange(id)}
                className={cn(
                  "h-5 cursor-pointer rounded-md px-2 text-2xs leading-none transition-colors outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                  active
                    ? "bg-background font-medium text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-card/55 px-3 pt-2.5 pb-2">
        <div
          className="relative w-full overflow-hidden rounded-md"
          style={{
            height: chartH,
            backgroundImage: CONTEXT_DOT_GRID_BG,
            backgroundSize: "6px 6px",
          }}
        >
          {mode === "added" ? (
            <div
              className="absolute inset-x-0 flex items-end gap-0.5"
              style={{ top: padT, bottom: padB }}
            >
              {addedBins.map((bin, idx) => {
                if (bin.tot <= 0) {
                  return (
                    <span
                      key={bin.key}
                      className="h-px min-w-0.5 flex-1 bg-muted-foreground/25"
                      style={{ maxWidth: 28 }}
                    />
                  );
                }
                const isPeak = idx === addedPeakIdx;
                const isHi =
                  focusKey !== null &&
                  (focusKey === SMALL_CATEGORY_KEY
                    ? bin.hasSmall || smallSet.has(bin.catId)
                    : bin.catSet.has(focusKey as ContextCategoryId) || bin.catId === focusKey);
                const isDim = focusKey !== null && !isHi;
                const tone = palette.cats[bin.catId];
                const barFill = isHi ? palette.textStrong : tone.dotColor;
                const opacity = isDim ? 0.28 : isHi || isPeak ? 0.96 : 0.78;
                return (
                  <Tooltip key={bin.key}>
                    <TooltipTrigger
                      render={
                        <span
                          className="min-w-0.5 flex-1 rounded-xs transition-opacity duration-150"
                          style={{
                            maxWidth: 28,
                            height: bin.bh,
                            backgroundColor: barFill,
                            opacity,
                          }}
                        />
                      }
                    />
                    <TooltipPopup side="top">{bin.label}</TooltipPopup>
                  </Tooltip>
                );
              })}
            </div>
          ) : null}

          {mode === "cache" ? (
            <div
              className="absolute inset-x-0 flex items-end gap-0.5"
              style={{ top: padT, bottom: padB }}
            >
              {cacheBins.map((bin) => {
                const height = bin.pct <= 0.01 ? 2 : Math.max(3, Math.round(bin.pct * innerH));
                const fill =
                  bin.pct <= 0.01
                    ? bin.isFirst
                      ? "color-mix(in oklab, var(--muted-foreground) 40%, var(--card))"
                      : palette.warningColor
                    : bin.isMiss
                      ? palette.warningColor
                      : "color-mix(in oklab, var(--foreground) 72%, var(--muted-foreground))";
                const opacity =
                  bin.pct <= 0.01
                    ? bin.isFirst
                      ? 0.65
                      : 0.85
                    : bin.isMiss
                      ? 0.85
                      : bin.pct >= 0.9
                        ? 0.9
                        : 0.65;
                return (
                  <Tooltip key={bin.key}>
                    <TooltipTrigger
                      render={
                        <span
                          className="min-w-0.5 flex-1 rounded-xs transition-opacity duration-150"
                          style={{
                            maxWidth: 28,
                            height,
                            backgroundColor: fill,
                            opacity,
                          }}
                        />
                      }
                    />
                    <TooltipPopup side="top">{bin.label}</TooltipPopup>
                  </Tooltip>
                );
              })}
            </div>
          ) : null}

          {mode === "total" && totalCurve ? (
            <svg
              viewBox={`0 0 480 ${chartH}`}
              preserveAspectRatio="none"
              className="h-full w-full text-foreground"
              aria-hidden
            >
              <defs>
                <linearGradient id="t3-ctx-total-area" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
              </defs>
              {totalCurve.triggerY !== null ? (
                <line
                  x1={2}
                  y1={totalCurve.triggerY}
                  x2={475}
                  y2={totalCurve.triggerY}
                  stroke="currentColor"
                  strokeWidth={0.75}
                  strokeDasharray="3,4"
                  opacity={0.45}
                />
              ) : null}
              {totalCurve.dividers.map((bx) => (
                <line
                  key={`div-${bx}`}
                  x1={bx}
                  y1={6}
                  x2={bx}
                  y2={chartH - 3}
                  stroke="currentColor"
                  strokeWidth={0.75}
                  strokeDasharray="2,2"
                  opacity={0.45}
                />
              ))}
              {totalCurve.segments.map((seg) => (
                <g key={seg.linePoints}>
                  <polygon points={seg.areaPoints} fill="url(#t3-ctx-total-area)" />
                  <polyline
                    points={seg.linePoints}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </g>
              ))}
              {totalCurve.endPoint ? (
                <circle
                  cx={totalCurve.endPoint.x}
                  cy={totalCurve.endPoint.y}
                  r={2.8}
                  fill="currentColor"
                />
              ) : null}
            </svg>
          ) : null}
        </div>

        <div className="flex items-center justify-between text-3xs leading-3 tabular-nums">
          {mode === "cache" ? (
            <>
              <span className="text-muted-foreground/75">0–100%</span>
              <span className="text-muted-foreground/75">
                {snapshot.cacheMissCount > 0
                  ? `${snapshot.sessCachePctText} · ${gt`${snapshot.cacheMissCount} miss`}`
                  : snapshot.sessCachePctText}
              </span>
              <span className="text-muted-foreground">{gt`Last ${snapshot.lastCachePct}%`}</span>
            </>
          ) : mode === "total" ? (
            <>
              <span className="text-muted-foreground/75">{leftAddedText}</span>
              <span className="text-muted-foreground/75">
                {snapshot.compactionTrigger !== null
                  ? gt`Compact at ${formatContextTokens(snapshot.compactionTrigger)}`
                  : ""}
              </span>
              <span className="text-muted-foreground">{rightAddedText}</span>
            </>
          ) : (
            <>
              <span className="text-muted-foreground/75">{leftAddedText}</span>
              <span className="text-muted-foreground/75">
                {n > 1 ? gt`peak +${formatContextTokens(addedPeak)}` : ""}
              </span>
              <span className="text-muted-foreground">{rightAddedText}</span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function bucketDisplayLabel(
  bucket: ContextBucket,
  palette: ContextPalette,
  mediaHasNonImage: boolean,
  resolve: ReturnType<typeof useMessages>,
): string {
  if (bucket.id === "media" && mediaHasNonImage) {
    return resolve("Media");
  }
  return resolve(palette.cats[bucket.id].label);
}
