import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";

import { cn } from "~/lib/utils";

import {
  formatContextBytes,
  formatContextPercent,
  formatContextTokens,
  type ContextBucket,
  type ContextItemDetail,
  type ContextSnapshot,
} from "./contextAnalyzer";
import { ContextCategoryIcon } from "./ContextCategoryIcon";
import { bucketDisplayLabel, focusMatchesCategory, hatchBackgroundStyle } from "./ContextCharts";
import { SMALL_CATEGORY_KEY, type ContextCategoryId, type ContextPalette } from "./contextPalette";

export function ContextLedgerSection({
  title,
  subtotal,
  isEstimated,
  snapshot,
  palette,
  smallSet,
  buckets,
  innerWidth,
  includeFooterRows,
  selectedCat,
  hoveredCat,
  showAllCats,
  onHover,
  onToggleSelect,
  onShowMore,
  onInspectItem,
}: {
  readonly title: string;
  readonly subtotal: number;
  readonly isEstimated: boolean;
  readonly snapshot: ContextSnapshot;
  readonly palette: ContextPalette;
  readonly smallSet: ReadonlySet<ContextCategoryId>;
  readonly buckets: ReadonlyArray<ContextBucket>;
  readonly innerWidth: number;
  readonly includeFooterRows: boolean;
  readonly selectedCat: string | null;
  readonly hoveredCat: string | null;
  readonly showAllCats: Readonly<Record<string, boolean>>;
  readonly onHover: (catId: string, entered: boolean) => void;
  readonly onToggleSelect: (catId: string) => void;
  readonly onShowMore: (catId: string) => void;
  readonly onInspectItem: (item: ContextItemDetail) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const wide = innerWidth >= 420;
  const barW = Math.max(44, Math.min(116, Math.round(innerWidth * (wide ? 0.22 : 0.16))));
  const focus = hoveredCat ?? selectedCat;
  const suppressed = snapshot.reconcile.kind === "mismatch";
  const denom = Math.max(1, snapshot.activeTok);
  const hasOtherRow =
    includeFooterRows &&
    snapshot.reconcile.kind === "under" &&
    snapshot.unattributedTok >= Math.max(400, denom * 0.015);
  const hatchBg = hatchBackgroundStyle(palette);

  const displaySubtotal = subtotal + (hasOtherRow ? snapshot.unattributedTok : 0);

  if (buckets.length === 0 && !hasOtherRow) {
    return null;
  }

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex h-5 items-center justify-between">
        <h3 className="text-xs text-muted-foreground">{title}</h3>
        <span className="text-2xs tabular-nums text-muted-foreground/75">
          {isEstimated ? "~" : ""}
          {formatContextTokens(displaySubtotal)}
        </span>
      </div>

      <div className="overflow-hidden rounded-md border border-border/70 bg-background">
        {buckets.map((bucket, idx) => {
          const isSel = selectedCat === bucket.id;
          const isSelGroup = selectedCat === SMALL_CATEGORY_KEY && smallSet.has(bucket.id);
          const isFocus = focusMatchesCategory(focus, bucket.id, smallSet);
          const isDim = focus !== null && !isFocus;
          const dimAlpha = !isDim ? 1 : hoveredCat !== null ? 0.68 : 0.52;
          const tone = palette.cats[bucket.id];
          const ratio = suppressed ? 0 : Math.max(0, Math.min(1, bucket.displayTok / denom));
          const fw = Math.round(ratio * barW);
          const canOpen = bucket.items.length > 0;
          const label = bucketDisplayLabel(bucket, palette, snapshot.media.hasNonImage, m);

          let hint: string | null = null;
          if (wide) {
            if (bucket.id === "media" && snapshot.media.count > 0) {
              hint =
                snapshot.media.bytes > 0
                  ? `${snapshot.media.count} · ${formatContextBytes(snapshot.media.bytes)}`
                  : `${snapshot.media.count}`;
            } else if (bucket.inTok + bucket.outTok > 0 && bucket.inTok > 0 && bucket.outTok > 0) {
              const inPct = Math.round((bucket.inTok / (bucket.inTok + bucket.outTok)) * 100);
              hint = gt`${inPct}% in`;
            }
          }

          const showAll = showAllCats[bucket.id] === true;
          const visibleItems = showAll ? bucket.items : bucket.items.slice(0, 8);
          const extraCount = Math.max(0, bucket.items.length - visibleItems.length);

          return (
            <div key={bucket.id} className={cn(idx > 0 && "border-t border-border/50")}>
              <button
                type="button"
                disabled={!canOpen}
                aria-expanded={canOpen ? isSel : undefined}
                onMouseEnter={() => onHover(bucket.id, true)}
                onMouseLeave={() => onHover(bucket.id, false)}
                onClick={() => {
                  if (canOpen) onToggleSelect(bucket.id);
                }}
                className={cn(
                  "flex h-7 w-full items-center gap-2 px-3 text-left transition-colors outline-none focus-visible:bg-accent/60",
                  canOpen ? "cursor-pointer hover:bg-accent/50" : "cursor-default",
                  isSel || isSelGroup ? "bg-muted/50" : isFocus ? "bg-accent/40" : "bg-transparent",
                )}
              >
                <ContextCategoryIcon
                  category={bucket.id}
                  className="size-3.25 shrink-0"
                  color={isFocus ? palette.textStrongHex : tone.iconHex}
                  opacity={dimAlpha}
                />
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate text-xs leading-4 tracking-tight text-foreground",
                    (isSel || isSelGroup) && "font-medium",
                  )}
                  style={{ opacity: dimAlpha }}
                >
                  {label}
                </span>
                {hint ? (
                  <span
                    className="shrink-0 text-2xs tabular-nums text-muted-foreground/70"
                    style={{ opacity: dimAlpha }}
                  >
                    {hint}
                  </span>
                ) : null}
                {!suppressed ? (
                  <span
                    className="relative h-0.75 shrink-0 overflow-hidden rounded-full bg-muted-foreground/20"
                    style={{ width: barW }}
                    aria-hidden
                  >
                    {fw > 0 ? (
                      <span
                        className="absolute inset-y-0 left-0 rounded-full"
                        style={{
                          width: Math.min(barW, Math.max(2, fw)),
                          backgroundColor: isFocus ? palette.textStrongHex : tone.dotHex,
                          opacity: dimAlpha,
                        }}
                      />
                    ) : null}
                  </span>
                ) : null}
                <span
                  className="w-10.5 shrink-0 text-right text-xs leading-4 font-medium tabular-nums text-foreground"
                  style={{ opacity: dimAlpha }}
                >
                  {formatContextTokens(
                    snapshot.measured > 0 && !suppressed ? bucket.displayTok : bucket.estTok,
                  )}
                </span>
                <span
                  className="w-9.5 shrink-0 text-right text-2xs leading-4 tabular-nums text-muted-foreground/75"
                  style={{ opacity: dimAlpha }}
                >
                  {suppressed ? "-" : formatContextPercent(bucket.shareUsed)}
                </span>
              </button>

              {isSel && canOpen ? (
                <div className="bg-muted/35 py-1">
                  {visibleItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onInspectItem(item)}
                      className="group flex h-6.25 w-full cursor-pointer items-center gap-2 pr-3 pl-8.25 text-left transition-colors hover:bg-accent/50 focus-visible:bg-accent/60 focus-visible:outline-none"
                    >
                      <span className="min-w-0 flex-1 truncate text-xs text-foreground/90">
                        {item.label}
                      </span>
                      <ChevronRightIcon
                        className="size-3 shrink-0 text-muted-foreground/60 opacity-0 transition-opacity group-hover:opacity-100"
                        aria-hidden
                      />
                      <span className="w-10.5 shrink-0 text-right text-2xs tabular-nums text-muted-foreground">
                        {formatContextTokens(item.tokens)}
                      </span>
                    </button>
                  ))}
                  {extraCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => onShowMore(bucket.id)}
                      className="flex h-6 w-full cursor-pointer items-center pr-3 pl-8.25 text-2xs tabular-nums text-muted-foreground/80 hover:bg-accent/40 hover:text-foreground"
                    >
                      {gt`Show ${extraCount} more`}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}

        {hasOtherRow ? (
          <div className={cn(buckets.length > 0 && "border-t border-border/70")}>
            <button
              type="button"
              aria-expanded={selectedCat === "unattributed"}
              onMouseEnter={() => onHover("unattributed", true)}
              onMouseLeave={() => onHover("unattributed", false)}
              onClick={() => onToggleSelect("unattributed")}
              className={cn(
                "flex h-7.5 w-full cursor-pointer items-center gap-2 px-3 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:bg-accent/60",
                selectedCat === "unattributed"
                  ? "bg-muted/50"
                  : hoveredCat === "unattributed"
                    ? "bg-accent/40"
                    : "bg-transparent",
              )}
            >
              <ContextCategoryIcon
                category="unattributed"
                className="size-3.25 shrink-0"
                color={
                  selectedCat === "unattributed" ? palette.textStrongHex : palette.textMutedHex
                }
                opacity={focus !== null && focus !== "unattributed" ? 0.52 : 1}
              />
              <span
                className="min-w-0 flex-1 truncate text-xs leading-4 tracking-tight text-muted-foreground"
                style={{ opacity: focus !== null && focus !== "unattributed" ? 0.52 : 1 }}
              >
                {gt`System, tools & unattributed`}
              </span>
              <span
                className="relative h-0.75 shrink-0 overflow-hidden rounded-full bg-muted-foreground/20"
                style={{ width: barW }}
                aria-hidden
              >
                <span
                  className="absolute inset-y-0 left-0 rounded-full"
                  style={{
                    width: Math.min(
                      barW,
                      Math.max(2, Math.round((snapshot.unattributedTok / denom) * barW)),
                    ),
                    backgroundImage: hatchBg,
                    backgroundColor: palette.layer3Hex,
                    opacity: focus !== null && focus !== "unattributed" ? 0.52 : 1,
                  }}
                />
              </span>
              <span
                className="w-10.5 shrink-0 text-right text-xs leading-4 tabular-nums text-muted-foreground"
                style={{ opacity: focus !== null && focus !== "unattributed" ? 0.52 : 1 }}
              >
                {formatContextTokens(snapshot.unattributedTok)}
              </span>
              <span
                className="w-9.5 shrink-0 text-right text-2xs leading-4 tabular-nums text-muted-foreground/75"
                style={{ opacity: focus !== null && focus !== "unattributed" ? 0.52 : 1 }}
              >
                {formatContextPercent(snapshot.unattributedTok / denom)}
              </span>
            </button>

            {selectedCat === "unattributed" ? (
              <div className="flex flex-col gap-1.5 bg-muted/35 py-2 pr-3 pl-8.25 text-2xs leading-relaxed text-muted-foreground">
                <p>
                  {gt`Tokens billed in the provider prompt that are not exposed verbatim to the web client: system prompt, AGENTS.md rules, tool catalogs, MCP schemas, and clipped tool outputs.`}
                </p>
                {snapshot.setupSummary.mcpServerNames.length > 0 ? (
                  <p className="text-foreground/80">
                    {gt`Enabled MCP servers (${snapshot.setupSummary.mcpServerNames.length}): ${snapshot.setupSummary.mcpServerNames.join(", ")}`}
                  </p>
                ) : null}
                {snapshot.setupSummary.skillNames.length > 0 ? (
                  <p className="text-foreground/80">
                    {gt`Loaded skills (${snapshot.setupSummary.skillNames.length}): ${snapshot.setupSummary.skillNames.slice(0, 8).join(", ")}${snapshot.setupSummary.skillNames.length > 8 ? ` +${snapshot.setupSummary.skillNames.length - 8}` : ""}`}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
