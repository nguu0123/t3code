import { msg, useGT, useMessages } from "gt-react";
import { KeyboardIcon, RotateCcwIcon, SearchIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import { ScrollArea } from "~/components/ui/scroll-area";
import { cn } from "~/lib/utils";

import {
  DEFAULT_NVIM_CONFIG,
  NVIM_BINDING_DEFINITIONS,
  formatNvimChord,
  type NvimActionCategory,
  type NvimActionId,
  type NvimLeaderKey,
  type NvimStoredConfig,
} from "./nvimConfig";

const CATEGORY_ORDER: ReadonlyArray<{
  readonly id: NvimActionCategory;
  readonly title: string;
}> = [
  { id: "modes", title: msg("Modes") },
  { id: "motions", title: msg("Scroll, turns & search") },
  { id: "panes", title: msg("Panes (vim-tmux-navigator)") },
  { id: "tabs", title: msg("Tabs & threads") },
  { id: "leader", title: msg("Leader chords") },
  { id: "navigation", title: msg("Palette, hints & help") },
];

const LEADER_OPTIONS: ReadonlyArray<{ readonly key: NvimLeaderKey; readonly label: string }> = [
  { key: " ", label: "Space" },
  { key: ",", label: "," },
  { key: "\\", label: "\\" },
];

export function NvimHelpDialog({
  open,
  onOpenChange,
  config,
  onChangeConfig,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly config: NvimStoredConfig;
  readonly onChangeConfig: (next: NvimStoredConfig) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<NvimActionId | null>(null);
  const [draftChord, setDraftChord] = useState("");

  const query = search.trim().toLowerCase();
  const overrideCount = Object.keys(config.overrides).length;

  const startEditing = (id: NvimActionId, currentRaw: string) => {
    setEditingId(id);
    setDraftChord(currentRaw);
  };

  const commitEdit = (id: NvimActionId) => {
    const cleaned = draftChord.trim();
    const nextOverrides = { ...config.overrides };
    if (cleaned === "") {
      nextOverrides[id] = null;
    } else {
      nextOverrides[id] = cleaned;
    }
    onChangeConfig({ ...config, overrides: nextOverrides });
    setEditingId(null);
    setDraftChord("");
  };

  const resetOne = (id: NvimActionId) => {
    const nextOverrides = { ...config.overrides };
    delete nextOverrides[id];
    onChangeConfig({ ...config, overrides: nextOverrides });
    if (editingId === id) {
      setEditingId(null);
      setDraftChord("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-2xl" data-nvim-ui="true">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <DialogTitle>
              <span className="inline-flex items-center gap-2">
                <KeyboardIcon className="size-4 text-muted-foreground" aria-hidden />
                {gt`Neovim navigation & keymaps`}
              </span>
            </DialogTitle>
            <Button
              size="xs"
              variant={config.enabled ? "secondary" : "outline"}
              onClick={() => onChangeConfig({ ...config, enabled: !config.enabled })}
            >
              {config.enabled ? gt`Enabled` : gt`Paused`}
            </Button>
          </div>
          <DialogDescription>
            {gt`Press Esc in the composer for Normal mode, i or a for Insert mode, and Space (or your leader) to open the Which-Key menu. Click any keymap to customize it.`}
          </DialogDescription>
        </DialogHeader>

        <DialogPanel>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground">{gt`Leader`}</span>
                <div className="inline-flex items-center rounded-lg border border-border/60 bg-muted/45 p-0.5">
                  {LEADER_OPTIONS.map((opt) => {
                    const active = config.leader === opt.key;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => onChangeConfig({ ...config, leader: opt.key })}
                        className={cn(
                          "h-6 cursor-pointer rounded-md px-2 font-mono text-2xs transition-colors outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                          active
                            ? "bg-background font-medium text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex min-w-44 flex-1 items-center justify-end gap-2">
                <div className="w-52">
                  <InputGroup>
                    <InputGroupAddon align="inline-start">
                      <SearchIcon className="size-3.5 text-muted-foreground" aria-hidden />
                    </InputGroupAddon>
                    <InputGroupInput
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder={gt`Filter keymaps…`}
                      aria-label={gt`Filter keymaps`}
                    />
                  </InputGroup>
                </div>
                {overrideCount > 0 ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      onChangeConfig({
                        ...DEFAULT_NVIM_CONFIG,
                        enabled: config.enabled,
                        leader: config.leader,
                      })
                    }
                  >
                    <RotateCcwIcon className="size-3" aria-hidden />
                    {gt`Reset`}
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-border/70 bg-card/45">
              <ScrollArea className="h-96">
                <div className="flex flex-col divide-y divide-border/50">
                  {CATEGORY_ORDER.map((cat) => {
                    const defs = NVIM_BINDING_DEFINITIONS.filter((def) => {
                      if (def.category !== cat.id) return false;
                      if (!query) return true;
                      const labelText = m(def.label).toLowerCase();
                      const chordsText = def.defaultChords.join(" ").toLowerCase();
                      return labelText.includes(query) || chordsText.includes(query);
                    });
                    if (defs.length === 0) return null;

                    return (
                      <div key={cat.id} className="flex flex-col py-2">
                        <div className="px-3 pb-1 text-2xs font-medium text-muted-foreground">
                          {m(cat.title)}
                        </div>
                        {defs.map((def) => {
                          const hasOverride = Object.hasOwn(config.overrides, def.id);
                          const overrideVal = hasOverride ? config.overrides[def.id] : undefined;
                          const rawChords =
                            hasOverride && (overrideVal === null || overrideVal === "")
                              ? []
                              : hasOverride && typeof overrideVal === "string"
                                ? overrideVal
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean)
                                : def.defaultChords;
                          const editSeed = rawChords.join(", ");
                          const isEditing = editingId === def.id;

                          return (
                            <div
                              key={def.id}
                              className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs hover:bg-accent/35"
                            >
                              <span className="min-w-0 flex-1 truncate text-foreground">
                                {m(def.label)}
                              </span>

                              {isEditing ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={draftChord}
                                    onChange={(event) => setDraftChord(event.target.value)}
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter") {
                                        event.preventDefault();
                                        commitEdit(def.id);
                                      } else if (event.key === "Escape") {
                                        event.preventDefault();
                                        setEditingId(null);
                                      }
                                    }}
                                    placeholder={gt`e.g. <leader> c (blank disables)`}
                                    className="h-6 w-44 rounded-md border border-border bg-background px-2 font-mono text-2xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                                    autoFocus
                                  />
                                  <Button
                                    size="xs"
                                    variant="secondary"
                                    onClick={() => commitEdit(def.id)}
                                  >
                                    {gt`Save`}
                                  </Button>
                                </div>
                              ) : (
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => startEditing(def.id, editSeed)}
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/60 bg-muted/45 px-1.5 py-0.5 font-mono text-2xs text-foreground/90 transition-colors hover:bg-accent focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                                    aria-label={gt`Edit binding for ${m(def.label)}`}
                                  >
                                    {rawChords.length === 0
                                      ? gt`Disabled`
                                      : rawChords
                                          .map((chord) => formatNvimChord(chord, config.leader))
                                          .join(" / ")}
                                  </button>
                                  {hasOverride ? (
                                    <button
                                      type="button"
                                      onClick={() => resetOne(def.id)}
                                      className="cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                      aria-label={gt`Reset binding`}
                                    >
                                      <RotateCcwIcon className="size-3" aria-hidden />
                                    </button>
                                  ) : null}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>
          </div>
        </DialogPanel>

        <DialogFooter>
          <p className="mr-auto text-2xs text-muted-foreground">
            {gt`Tokens: <leader>, C-d, A-h, g g, [ t. Separate alternates with commas.`}
          </p>
          <Button size="xs" variant="secondary" onClick={() => onOpenChange(false)}>
            {gt`Close`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
