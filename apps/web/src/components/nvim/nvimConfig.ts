import { msg } from "gt-react";

export type NvimMode = "normal" | "insert" | "hints";
export type NvimPane = "sidebar" | "chat" | "rightPanel" | "terminal";
export type NvimLeaderKey = " " | "," | "\\";

export type NvimActionCategory = "modes" | "motions" | "panes" | "tabs" | "leader" | "navigation";

export type NvimActionId =
  | "mode.insert"
  | "mode.toggleEnabled"
  | "scroll.down"
  | "scroll.up"
  | "scroll.halfDown"
  | "scroll.halfUp"
  | "scroll.top"
  | "scroll.bottom"
  | "turn.prev"
  | "turn.next"
  | "chat.find"
  | "find.next"
  | "find.prev"
  | "pane.left"
  | "pane.right"
  | "pane.down"
  | "pane.up"
  | "pane.previous"
  | "rightPanel.tabPrev"
  | "rightPanel.tabNext"
  | "rightPanel.openFiles"
  | "rightPanel.openContext"
  | "rightPanel.toggleDiff"
  | "rightPanel.toggle"
  | "rightPanel.close"
  | "rightPanel.toggleMaximized"
  | "palette.open"
  | "filePicker.open"
  | "projectSearch.open"
  | "sidebar.toggle"
  | "terminal.toggle"
  | "modelPicker.toggle"
  | "thread.new"
  | "thread.prev"
  | "thread.next"
  | "thread.stop"
  | "usage.open"
  | "theme.select"
  | "hints.start"
  | "help.open";

export interface NvimBindingDefinition {
  readonly id: NvimActionId;
  readonly category: NvimActionCategory;
  readonly label: string;
  readonly shortLabel: string;
  /** Space-separated normalized key tokens, e.g. `<leader> f f`, `g g`, `C-d`, `j`. */
  readonly defaultChords: ReadonlyArray<string>;
}

export interface NvimStoredConfig {
  readonly enabled: boolean;
  readonly leader: NvimLeaderKey;
  /** Map from action ID to custom chord string (empty/null disables the binding). */
  readonly overrides: Readonly<Partial<Record<NvimActionId, string | null>>>;
}

export const NVIM_STORAGE_KEY = "t3code:nvim-mode:v1";

export const DEFAULT_NVIM_CONFIG: NvimStoredConfig = {
  enabled: true,
  leader: " ",
  overrides: {},
};

export const NVIM_BINDING_DEFINITIONS: ReadonlyArray<NvimBindingDefinition> = [
  // Modes
  {
    id: "mode.insert",
    category: "modes",
    label: msg("Enter Insert mode (focus composer)"),
    shortLabel: msg("Insert"),
    defaultChords: ["i", "a"],
  },
  {
    id: "mode.toggleEnabled",
    category: "modes",
    label: msg("Pause or resume Neovim mode"),
    shortLabel: msg("Toggle Nvim"),
    defaultChords: ["<leader> V"],
  },

  // Motions & Search
  {
    id: "scroll.down",
    category: "motions",
    label: msg("Scroll down / next list row"),
    shortLabel: msg("Down"),
    defaultChords: ["j"],
  },
  {
    id: "scroll.up",
    category: "motions",
    label: msg("Scroll up / previous list row"),
    shortLabel: msg("Up"),
    defaultChords: ["k"],
  },
  {
    id: "scroll.halfDown",
    category: "motions",
    label: msg("Scroll half-page down"),
    shortLabel: msg("Half down"),
    defaultChords: ["C-d"],
  },
  {
    id: "scroll.halfUp",
    category: "motions",
    label: msg("Scroll half-page up"),
    shortLabel: msg("Half up"),
    defaultChords: ["C-u"],
  },
  {
    id: "scroll.top",
    category: "motions",
    label: msg("Jump to top"),
    shortLabel: msg("Top"),
    defaultChords: ["g g"],
  },
  {
    id: "scroll.bottom",
    category: "motions",
    label: msg("Jump to bottom"),
    shortLabel: msg("Bottom"),
    defaultChords: ["G"],
  },
  {
    id: "turn.prev",
    category: "motions",
    label: msg("Previous turn"),
    shortLabel: msg("Prev turn"),
    defaultChords: ["[ t", "{"],
  },
  {
    id: "turn.next",
    category: "motions",
    label: msg("Next turn"),
    shortLabel: msg("Next turn"),
    defaultChords: ["] t", "}"],
  },
  {
    id: "chat.find",
    category: "motions",
    label: msg("Find in thread"),
    shortLabel: msg("Find"),
    defaultChords: ["/"],
  },
  {
    id: "find.next",
    category: "motions",
    label: msg("Next search match"),
    shortLabel: msg("Next match"),
    defaultChords: ["n"],
  },
  {
    id: "find.prev",
    category: "motions",
    label: msg("Previous search match"),
    shortLabel: msg("Prev match"),
    defaultChords: ["N"],
  },

  // Panes (vim-tmux-navigator)
  {
    id: "pane.left",
    category: "panes",
    label: msg("Focus pane left (Sidebar / Chat / Panel)"),
    shortLabel: msg("Pane left"),
    defaultChords: ["C-h"],
  },
  {
    id: "pane.right",
    category: "panes",
    label: msg("Focus pane right (Sidebar / Chat / Panel)"),
    shortLabel: msg("Pane right"),
    defaultChords: ["C-l"],
  },
  {
    id: "pane.down",
    category: "panes",
    label: msg("Focus pane down (Terminal)"),
    shortLabel: msg("Pane down"),
    defaultChords: ["C-j"],
  },
  {
    id: "pane.up",
    category: "panes",
    label: msg("Focus pane up (Chat)"),
    shortLabel: msg("Pane up"),
    defaultChords: ["C-k"],
  },
  {
    id: "pane.previous",
    category: "panes",
    label: msg("Jump to previous pane"),
    shortLabel: msg("Prev pane"),
    defaultChords: ["C-\\"],
  },

  // Right Panel Tabs & Threads
  {
    id: "rightPanel.tabPrev",
    category: "tabs",
    label: msg("Previous right-panel tab"),
    shortLabel: msg("Prev tab"),
    defaultChords: ["H", "g T"],
  },
  {
    id: "rightPanel.tabNext",
    category: "tabs",
    label: msg("Next right-panel tab"),
    shortLabel: msg("Next tab"),
    defaultChords: ["L", "g t"],
  },
  {
    id: "thread.prev",
    category: "tabs",
    label: msg("Previous thread"),
    shortLabel: msg("Prev thread"),
    defaultChords: ["<leader> ["],
  },
  {
    id: "thread.next",
    category: "tabs",
    label: msg("Next thread"),
    shortLabel: msg("Next thread"),
    defaultChords: ["<leader> ]"],
  },
  {
    id: "rightPanel.openFiles",
    category: "tabs",
    label: msg("Open Files tab (Oil)"),
    shortLabel: msg("Files"),
    defaultChords: ["-"],
  },

  // Leader Chords (LazyVim style)
  {
    id: "filePicker.open",
    category: "leader",
    label: msg("Find files"),
    shortLabel: msg("Files"),
    defaultChords: ["<leader> <leader>", "<leader> f f"],
  },
  {
    id: "projectSearch.open",
    category: "leader",
    label: msg("Search project text (grep)"),
    shortLabel: msg("Grep"),
    defaultChords: ["<leader> /", "<leader> s g"],
  },
  {
    id: "sidebar.toggle",
    category: "leader",
    label: msg("Toggle sidebar"),
    shortLabel: msg("Sidebar"),
    defaultChords: ["<leader> e"],
  },
  {
    id: "rightPanel.toggleDiff",
    category: "leader",
    label: msg("Toggle Diff tab"),
    shortLabel: msg("Diff"),
    defaultChords: ["<leader> d", "<leader> g d"],
  },
  {
    id: "rightPanel.openContext",
    category: "leader",
    label: msg("Open Context tab"),
    shortLabel: msg("Context"),
    defaultChords: ["<leader> c"],
  },
  {
    id: "terminal.toggle",
    category: "leader",
    label: msg("Toggle terminal"),
    shortLabel: msg("Terminal"),
    defaultChords: ["<leader> t"],
  },
  {
    id: "modelPicker.toggle",
    category: "leader",
    label: msg("Switch model"),
    shortLabel: msg("Model"),
    defaultChords: ["<leader> m"],
  },
  {
    id: "thread.new",
    category: "leader",
    label: msg("New thread"),
    shortLabel: msg("New thread"),
    defaultChords: ["<leader> n"],
  },
  {
    id: "rightPanel.close",
    category: "leader",
    label: msg("Close active panel tab"),
    shortLabel: msg("Close tab"),
    defaultChords: ["<leader> q", "<leader> b d"],
  },
  {
    id: "rightPanel.toggle",
    category: "leader",
    label: msg("Toggle right panel"),
    shortLabel: msg("Panel"),
    defaultChords: ["<leader> b b"],
  },
  {
    id: "rightPanel.toggleMaximized",
    category: "leader",
    label: msg("Maximize or restore right panel"),
    shortLabel: msg("Zoom panel"),
    defaultChords: ["<leader> z"],
  },
  {
    id: "usage.open",
    category: "leader",
    label: msg("Open Usage dashboard"),
    shortLabel: msg("Usage"),
    defaultChords: ["<leader> u"],
  },
  {
    id: "theme.select",
    category: "leader",
    label: msg("Switch color theme"),
    shortLabel: msg("Theme"),
    defaultChords: ["<leader> t h"],
  },
  {
    id: "thread.stop",
    category: "leader",
    label: msg("Stop running agent"),
    shortLabel: msg("Stop agent"),
    defaultChords: ["<leader> x"],
  },

  // Navigation & Discovery
  {
    id: "palette.open",
    category: "navigation",
    label: msg("Open Command Palette"),
    shortLabel: msg("Commands"),
    defaultChords: [":"],
  },
  {
    id: "hints.start",
    category: "navigation",
    label: msg("Click any visible element (hint mode)"),
    shortLabel: msg("Click hints"),
    defaultChords: ["f"],
  },
  {
    id: "help.open",
    category: "navigation",
    label: msg("Open Neovim keymaps & customizer"),
    shortLabel: msg("Keymaps"),
    defaultChords: ["?"],
  },
];

export const NVIM_BINDING_BY_ID: ReadonlyMap<NvimActionId, NvimBindingDefinition> = new Map(
  NVIM_BINDING_DEFINITIONS.map((def) => [def.id, def]),
);

/** Converts a KeyboardEvent into a canonical Neovim token (e.g. `C-d`, `g`, `Space`, `:` or null for pure modifiers). */
export function keyboardEventToNvimToken(event: KeyboardEvent): string | null {
  const { key, ctrlKey, metaKey, altKey } = event;
  if (
    key === "Shift" ||
    key === "Control" ||
    key === "Alt" ||
    key === "Meta" ||
    key === "CapsLock" ||
    key === "Dead"
  ) {
    return null;
  }
  // Ignore Cmd/Meta combos so OS/browser shortcuts stay intact.
  if (metaKey) return null;

  const base = key === " " ? "Space" : key;
  if (ctrlKey && !altKey) {
    return `C-${base.length === 1 ? base.toLowerCase() : base}`;
  }
  if (altKey && !ctrlKey) {
    return `A-${base.length === 1 ? base.toLowerCase() : base}`;
  }
  if (ctrlKey && altKey) {
    return `C-A-${base.length === 1 ? base.toLowerCase() : base}`;
  }
  return base;
}

export function leaderToToken(leader: NvimLeaderKey): string {
  return leader === " " ? "Space" : leader;
}

export function formatNvimToken(token: string, leader: NvimLeaderKey): string {
  if (token === "<leader>" || token === leaderToToken(leader)) {
    return leader === " " ? "SPC" : leader;
  }
  if (token === "Space") return "SPC";
  return token;
}

export function formatNvimChord(chord: string, leader: NvimLeaderKey): string {
  return chord
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => formatNvimToken(tok, leader))
    .join(" ");
}

export function parseChordTokens(chord: string, leader: NvimLeaderKey): ReadonlyArray<string> {
  const leaderTok = leaderToToken(leader);
  return chord
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => (tok === "<leader>" || tok.toLowerCase() === "spc" ? leaderTok : tok));
}

export interface ResolvedNvimBinding {
  readonly actionId: NvimActionId;
  readonly tokens: ReadonlyArray<string>;
  readonly displayChord: string;
  readonly def: NvimBindingDefinition;
}

const resolvedBindingsCache = new WeakMap<NvimStoredConfig, ReadonlyArray<ResolvedNvimBinding>>();

export function resolveNvimBindings(config: NvimStoredConfig): ReadonlyArray<ResolvedNvimBinding> {
  const cached = resolvedBindingsCache.get(config);
  if (cached !== undefined) return cached;
  const resolved: ResolvedNvimBinding[] = [];
  for (const def of NVIM_BINDING_DEFINITIONS) {
    const hasOverride = Object.hasOwn(config.overrides, def.id);
    const override = hasOverride ? config.overrides[def.id] : undefined;
    const rawChords =
      hasOverride && (override === null || override === "")
        ? []
        : hasOverride && typeof override === "string"
          ? override
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : def.defaultChords;

    for (const raw of rawChords) {
      const tokens = parseChordTokens(raw, config.leader);
      if (tokens.length === 0) continue;
      resolved.push({
        actionId: def.id,
        tokens,
        displayChord: formatNvimChord(raw, config.leader),
        def,
      });
    }
  }
  resolvedBindingsCache.set(config, resolved);
  return resolved;
}

export type ChordMatchResult =
  | { readonly kind: "exact"; readonly binding: ResolvedNvimBinding }
  | {
      readonly kind: "prefix";
      readonly candidates: ReadonlyArray<{
        readonly nextToken: string;
        readonly label: string;
        readonly isGroup: boolean;
        readonly actionId: NvimActionId;
      }>;
      /** Exact match that also has longer continuations (e.g. `<leader> t` vs `<leader> t h`). */
      readonly exactFallback: ResolvedNvimBinding | null;
    }
  | { readonly kind: "none" };

export function matchNvimChord(
  sequence: ReadonlyArray<string>,
  bindings: ReadonlyArray<ResolvedNvimBinding>,
): ChordMatchResult {
  if (sequence.length === 0) return { kind: "none" };
  let exact: ResolvedNvimBinding | null = null;
  const nextByToken = new Map<
    string,
    {
      readonly nextToken: string;
      readonly label: string;
      readonly isGroup: boolean;
      readonly actionId: NvimActionId;
    }
  >();

  for (const binding of bindings) {
    if (binding.tokens.length < sequence.length) continue;
    let matchesPrefix = true;
    for (let i = 0; i < sequence.length; i += 1) {
      if (binding.tokens[i] !== sequence[i]) {
        matchesPrefix = false;
        break;
      }
    }
    if (!matchesPrefix) continue;
    if (binding.tokens.length === sequence.length) {
      if (exact === null) exact = binding;
    } else {
      const nextToken = binding.tokens[sequence.length]!;
      const remaining = binding.tokens.length - sequence.length;
      const existing = nextByToken.get(nextToken);
      if (!existing) {
        nextByToken.set(nextToken, {
          nextToken,
          label: remaining > 1 ? `+${binding.def.shortLabel}` : binding.def.shortLabel,
          isGroup: remaining > 1,
          actionId: binding.actionId,
        });
      } else if (!existing.isGroup && remaining > 1) {
        nextByToken.set(nextToken, {
          ...existing,
          label: `${existing.label} / +more`,
          isGroup: true,
        });
      }
    }
  }

  if (nextByToken.size > 0) {
    return {
      kind: "prefix",
      candidates: Array.from(nextByToken.values()).sort((a, b) =>
        a.nextToken.localeCompare(b.nextToken),
      ),
      exactFallback: exact,
    };
  }
  if (exact !== null) {
    return { kind: "exact", binding: exact };
  }
  return { kind: "none" };
}

let cachedConfig: NvimStoredConfig | null = null;
const configListeners = new Set<() => void>();

export function readNvimConfig(): NvimStoredConfig {
  if (cachedConfig !== null) return cachedConfig;
  if (typeof window === "undefined") return DEFAULT_NVIM_CONFIG;
  try {
    const raw = window.localStorage.getItem(NVIM_STORAGE_KEY);
    if (!raw) {
      cachedConfig = DEFAULT_NVIM_CONFIG;
      return cachedConfig;
    }
    const parsed = JSON.parse(raw) as Partial<NvimStoredConfig>;
    const leader: NvimLeaderKey =
      parsed.leader === "," || parsed.leader === "\\" || parsed.leader === " "
        ? parsed.leader
        : DEFAULT_NVIM_CONFIG.leader;
    const overrides =
      parsed.overrides && typeof parsed.overrides === "object"
        ? (parsed.overrides as NvimStoredConfig["overrides"])
        : {};
    cachedConfig = {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_NVIM_CONFIG.enabled,
      leader,
      overrides,
    };
    return cachedConfig;
  } catch {
    cachedConfig = DEFAULT_NVIM_CONFIG;
    return cachedConfig;
  }
}

export function writeNvimConfig(next: NvimStoredConfig): void {
  cachedConfig = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(NVIM_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / private mode failures.
    }
  }
  for (const listener of configListeners) listener();
}

export function subscribeNvimConfig(listener: () => void): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

export function isNvimModeEnabled(): boolean {
  return readNvimConfig().enabled;
}
