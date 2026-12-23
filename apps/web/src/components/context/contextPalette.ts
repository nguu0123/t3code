import { msg } from "gt-react";

export type ContextCategoryId =
  | "compaction"
  | "reasoning"
  | "shell"
  | "read"
  | "files"
  | "agents"
  | "tools"
  | "media"
  | "chat"
  | "notices"
  | "skills"
  | "rules"
  | "mcp"
  | "system"
  | "unattributed";

export const SESSION_CATEGORY_IDS: ReadonlyArray<ContextCategoryId> = [
  "compaction",
  "reasoning",
  "shell",
  "read",
  "files",
  "agents",
  "tools",
  "media",
  "chat",
  "notices",
];

export const SETUP_CATEGORY_IDS: ReadonlyArray<ContextCategoryId> = [
  "skills",
  "rules",
  "mcp",
  "system",
];

export const SESSION_CATEGORY_SET: ReadonlySet<ContextCategoryId> = new Set(SESSION_CATEGORY_IDS);
export const SETUP_CATEGORY_SET: ReadonlySet<ContextCategoryId> = new Set(SETUP_CATEGORY_IDS);
export const SMALL_CATEGORY_KEY = "__small__";

export interface CategoryTone {
  readonly id: ContextCategoryId;
  readonly label: string;
  readonly shortLabel: string;
  /** Primary indicator color for share bar, mini-bar fill, and temporal bar. */
  readonly dotColor: string;
  /** High-contrast icon tint harmonized with T3's active theme. */
  readonly iconColor: string;
  /** Soft theme-harmonized treemap tile surface. */
  readonly tileBg: string;
  /** Dimmed tile surface during hover focus on another category. */
  readonly tileDimHoverBg: string;
  /** Dimmed tile surface when another category is pinned. */
  readonly tileDimSelBg: string;
}

export interface ContextPalette {
  readonly dark: boolean;
  readonly textStrong: string;
  readonly textMuted: string;
  readonly textFaint: string;
  readonly warningColor: string;
  readonly dangerColor: string;
  readonly cats: Readonly<Record<ContextCategoryId, CategoryTone>>;
}

function makeTone(
  id: ContextCategoryId,
  label: string,
  shortLabel: string,
  accentVar: string,
  dark: boolean,
  washPct = 13,
): CategoryTone {
  const baseCard = "color-mix(in oklab, var(--card) 70%, var(--background))";
  const dotColor = `color-mix(in oklab, ${accentVar} ${dark ? 78 : 84}%, var(--foreground))`;
  const iconColor = `color-mix(in oklab, ${accentVar} ${dark ? 72 : 82}%, var(--foreground))`;
  const tileBg = `color-mix(in oklab, ${accentVar} ${dark ? washPct : Math.round(washPct * 0.85)}%, ${baseCard})`;
  const tileDimHoverBg = `color-mix(in oklab, ${tileBg} 64%, var(--background))`;
  const tileDimSelBg = `color-mix(in oklab, ${tileBg} 44%, var(--background))`;
  return {
    id,
    label,
    shortLabel,
    dotColor,
    iconColor,
    tileBg,
    tileDimHoverBg,
    tileDimSelBg,
  };
}

function buildPalette(dark: boolean): ContextPalette {
  const neutralAccent = "color-mix(in oklab, var(--foreground) 68%, var(--muted-foreground))";
  const slateAccent = "color-mix(in oklab, var(--primary) 55%, var(--muted-foreground))";
  const indigoAccent = dark ? "oklch(0.72 0.13 275)" : "oklch(0.52 0.15 275)";
  const pinkAccent = dark ? "oklch(0.74 0.12 345)" : "oklch(0.54 0.15 345)";
  const cyanAccent = dark ? "oklch(0.75 0.11 205)" : "oklch(0.52 0.12 205)";
  const tealAccent = dark ? "oklch(0.76 0.11 182)" : "oklch(0.50 0.12 182)";
  const orangeAccent = dark ? "oklch(0.76 0.12 58)" : "oklch(0.56 0.14 55)";
  const amberAccent = dark ? "oklch(0.79 0.13 84)" : "oklch(0.58 0.14 78)";

  return {
    dark,
    textStrong: "var(--foreground)",
    textMuted: "var(--muted-foreground)",
    textFaint: "color-mix(in oklab, var(--muted-foreground) 72%, var(--background))",
    warningColor: "var(--warning)",
    dangerColor: "var(--error)",
    cats: {
      compaction: makeTone(
        "compaction",
        msg("Checkpoint"),
        msg("Checkpoint"),
        slateAccent,
        dark,
        12,
      ),
      reasoning: makeTone(
        "reasoning",
        msg("Thinking"),
        msg("Thinking"),
        "var(--warning)",
        dark,
        12,
      ),
      shell: makeTone("shell", msg("Shell"), msg("Shell"), "var(--success)", dark, 12),
      read: makeTone("read", msg("Read & search"), msg("Read"), tealAccent, dark, 12),
      files: makeTone("files", msg("File edits"), msg("Files"), "var(--info)", dark, 13),
      agents: makeTone("agents", msg("Subagents"), msg("Subagents"), indigoAccent, dark, 13),
      tools: makeTone("tools", msg("Tools"), msg("Tools"), slateAccent, dark, 10),
      media: makeTone("media", msg("Images"), msg("Images"), orangeAccent, dark, 12),
      chat: makeTone("chat", msg("Messages"), msg("Messages"), neutralAccent, dark, 9),
      notices: makeTone(
        "notices",
        msg("Notices"),
        msg("Notices"),
        "var(--muted-foreground)",
        dark,
        8,
      ),
      skills: makeTone("skills", msg("Skills"), msg("Skills"), pinkAccent, dark, 13),
      rules: makeTone("rules", msg("Rules & AGENTS.md"), msg("Rules"), amberAccent, dark, 12),
      mcp: makeTone("mcp", msg("MCP"), msg("MCP"), cyanAccent, dark, 13),
      system: makeTone("system", msg("System"), msg("System"), "var(--muted-foreground)", dark, 8),
      unattributed: makeTone(
        "unattributed",
        msg("System & unattributed"),
        msg("System & overhead"),
        "var(--muted-foreground)",
        dark,
        6,
      ),
    },
  };
}

const DARK_PALETTE = buildPalette(true);
const LIGHT_PALETTE = buildPalette(false);

export function resolveContextPalette(theme: "light" | "dark"): ContextPalette {
  return theme === "dark" ? DARK_PALETTE : LIGHT_PALETTE;
}
