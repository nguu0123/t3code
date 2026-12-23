import { useGT, useMessages } from "gt-react";
import { CheckIcon, CopyIcon, SearchIcon } from "lucide-react";
import { useState } from "react";

import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { ScrollArea } from "~/components/ui/scroll-area";

import {
  formatContextTokens,
  type ContextItemDetail,
  type ContextSnapshot,
} from "./contextAnalyzer";
import { ContextCategoryIcon } from "./ContextCategoryIcon";
import type { ContextPalette } from "./contextPalette";

type RawSlotFilter = "all" | "messages" | "tools" | "setup";

export function ContextRawDialog({
  open,
  onOpenChange,
  snapshot,
  palette,
  initialItemId,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly snapshot: ContextSnapshot;
  readonly palette: ContextPalette;
  readonly initialItemId: string | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const [slotFilter, setSlotFilter] = useState<RawSlotFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialItemId);
  const [viewMode, setViewMode] = useState<"preview" | "json">("preview");
  const [copied, setCopied] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredItems = snapshot.rawItems.filter((item) => {
    if (slotFilter !== "all" && item.slot !== slotFilter) return false;
    if (!normalizedQuery) return true;
    return (
      item.label.toLowerCase().includes(normalizedQuery) ||
      item.meta.toLowerCase().includes(normalizedQuery) ||
      item.previewText.toLowerCase().includes(normalizedQuery)
    );
  });

  const activeItem: ContextItemDetail | null =
    filteredItems.find((item) => item.id === (selectedId ?? initialItemId)) ??
    filteredItems[0] ??
    null;

  const activeBody =
    activeItem === null
      ? ""
      : viewMode === "json"
        ? JSON.stringify(activeItem.rawPayload, null, 2)
        : activeItem.previewText;

  function handleCopy() {
    if (!activeBody) return;
    void writeTextToClipboard(activeBody).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="flex h-[min(78vh,680px)] max-w-[min(92vw,960px)] flex-col overflow-hidden">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 pr-8">
            <div className="min-w-0">
              <DialogTitle>{gt`Raw context inspector`}</DialogTitle>
              <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                {gt`${snapshot.rawItems.length} items · ${formatContextTokens(snapshot.activeTok)} total`}
                {snapshot.unattributedTok > 0
                  ? ` · ${gt`${formatContextTokens(snapshot.unattributedTok)} setup & unattributed`}`
                  : ""}
              </p>
            </div>
            <div className="flex items-center gap-1" role="tablist" aria-label={gt`Filter items`}>
              {(
                [
                  ["all", gt`All`],
                  ["messages", gt`Messages`],
                  ["tools", gt`Tools`],
                  ["setup", gt`Setup`],
                ] as const
              ).map(([id, label]) => (
                <Button
                  key={id}
                  size="xs"
                  variant={slotFilter === id ? "secondary" : "ghost"}
                  onClick={() => setSlotFilter(id)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
        </DialogHeader>

        <DialogPanel className="flex min-h-0 flex-1 flex-col" scrollFade={false}>
          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border/60 overflow-hidden rounded-md border border-border/60 sm:grid-cols-[280px_1fr] sm:divide-x sm:divide-y-0">
            <div className="flex min-h-0 flex-col">
              <div className="border-b border-border/50 p-2">
                <InputGroup>
                  <InputGroupAddon align="inline-start">
                    <SearchIcon className="size-3.5" aria-hidden />
                  </InputGroupAddon>
                  <InputGroupInput
                    size="sm"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={gt`Filter context items…`}
                  />
                </InputGroup>
              </div>
              <ScrollArea className="min-h-0 flex-1">
                <div className="flex flex-col p-1.5">
                  {filteredItems.length === 0 ? (
                    <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                      {gt`No matching items`}
                    </p>
                  ) : (
                    filteredItems.map((item) => {
                      const selected = activeItem?.id === item.id;
                      const tone = palette.cats[item.category];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          className={cn(
                            "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors outline-none hover:bg-accent/50 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                            selected && "bg-accent",
                          )}
                        >
                          <ContextCategoryIcon
                            category={item.category}
                            className="size-3.5 shrink-0"
                            color={tone.iconColor}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-foreground">
                              {item.label}
                            </div>
                            <div className="truncate text-3xs text-muted-foreground">
                              {m(tone.label)}
                              {item.turnIndex !== undefined ? ` · #${item.turnIndex}` : ""}
                            </div>
                          </div>
                          <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
                            {formatContextTokens(item.tokens)}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </ScrollArea>
            </div>

            <div className="flex min-h-0 flex-col">
              {activeItem ? (
                <>
                  <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-foreground">
                        {activeItem.label}
                      </div>
                      <div className="truncate text-2xs tabular-nums text-muted-foreground">
                        {gt`${activeItem.meta} · ~${formatContextTokens(activeItem.tokens)} tokens (${activeItem.chars.toLocaleString()} chars)`}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="xs"
                        variant={viewMode === "preview" ? "secondary" : "ghost"}
                        onClick={() => setViewMode("preview")}
                      >
                        {gt`Content`}
                      </Button>
                      <Button
                        size="xs"
                        variant={viewMode === "json" ? "secondary" : "ghost"}
                        onClick={() => setViewMode("json")}
                      >
                        JSON
                      </Button>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={handleCopy}
                        aria-label={gt`Copy content`}
                      >
                        {copied ? (
                          <CheckIcon className="size-3.5" />
                        ) : (
                          <CopyIcon className="size-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                  <ScrollArea className="min-h-0 flex-1">
                    <pre className="p-3 font-mono text-2xs leading-relaxed break-words whitespace-pre-wrap text-foreground/90">
                      {activeBody || gt`(Empty content)`}
                    </pre>
                  </ScrollArea>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                  {gt`Select an item to inspect`}
                </div>
              )}
            </div>
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
