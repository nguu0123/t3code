import { msg } from "gt-react";

export type ContextCategoryId =
  | "compaction"
  | "reasoning"
  | "shell"
  | "files"
  | "agents"
  | "tools"
  | "media"
  | "chat"
  | "notices"
  | "skills"
  | "mcp"
  | "tool_catalog"
  | "system"
  | "unattributed";

export const SESSION_CATEGORY_IDS: ReadonlyArray<ContextCategoryId> = [
  "compaction",
  "reasoning",
  "shell",
  "files",
  "agents",
  "tools",
  "media",
  "chat",
  "notices",
];

export const SETUP_CATEGORY_IDS: ReadonlyArray<ContextCategoryId> = [
  "skills",
  "tool_catalog",
  "mcp",
  "system",
];

export const SESSION_CATEGORY_SET: ReadonlySet<ContextCategoryId> = new Set(SESSION_CATEGORY_IDS);
export const SETUP_CATEGORY_SET: ReadonlySet<ContextCategoryId> = new Set(SETUP_CATEGORY_IDS);
export const SMALL_CATEGORY_KEY = "__small__";

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface CategoryTone {
  readonly id: ContextCategoryId;
  readonly label: string;
  readonly shortLabel: string;
  readonly dotHex: string;
  readonly iconHex: string;
  readonly fillHex: string;
  readonly fillDimHoverHex: string;
  readonly fillDimSelHex: string;
  readonly edgeHex: string;
}

export interface ContextPalette {
  readonly dark: boolean;
  readonly bgHex: string;
  readonly layer1Hex: string;
  readonly layer2Hex: string;
  readonly layer3Hex: string;
  readonly borderWeakHex: string;
  readonly borderBaseHex: string;
  readonly borderStrongHex: string;
  readonly borderDimHoverHex: string;
  readonly borderDimSelHex: string;
  readonly trackDimHoverHex: string;
  readonly trackDimSelHex: string;
  readonly textStrongHex: string;
  readonly textMutedHex: string;
  readonly textFaintHex: string;
  readonly warningHex: string;
  readonly dangerHex: string;
  readonly cats: Readonly<Record<ContextCategoryId, CategoryTone>>;
}

function clampByte(x: number): number {
  if (x <= 0) return 0;
  if (x >= 255) return 255;
  return Math.round(x);
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const u = Math.max(0, Math.min(1, t));
  const inv = 1 - u;
  return {
    r: clampByte(a.r * inv + b.r * u),
    g: clampByte(a.g * inv + b.g * u),
    b: clampByte(a.b * inv + b.b * u),
  };
}

function rgbToHex(c: Rgb): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, "0");
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
}

function srgbLinear(channel: number): number {
  const u = Math.max(0, Math.min(1, channel / 255));
  return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
}

function relativeLuminance(c: Rgb): number {
  return 0.2126 * srgbLinear(c.r) + 0.7152 * srgbLinear(c.g) + 0.0722 * srgbLinear(c.b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function ensureContrast(fg: Rgb, bg: Rgb, target: Rgb, minRatio: number): Rgb {
  if (contrastRatio(fg, bg) >= minRatio) return fg;
  let lo = 0;
  let hi = 1;
  let best = target;
  for (let i = 0; i < 10; i += 1) {
    const mid = (lo + hi) * 0.5;
    const candidate = mixRgb(fg, target, mid);
    if (contrastRatio(candidate, bg) >= minRatio) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

const WHITE: Rgb = { r: 255, g: 255, b: 255 };

function buildPalette(dark: boolean): ContextPalette {
  const bg: Rgb = dark ? { r: 19, g: 19, b: 21 } : { r: 250, g: 250, b: 250 };
  const layer1: Rgb = dark ? { r: 27, g: 27, b: 30 } : { r: 243, g: 243, b: 245 };
  const layer2: Rgb = dark ? { r: 36, g: 36, b: 40 } : { r: 235, g: 235, b: 239 };
  const layer3: Rgb = dark ? { r: 52, g: 52, b: 58 } : { r: 218, g: 218, b: 224 };
  const borderWeak: Rgb = dark ? { r: 44, g: 44, b: 49 } : { r: 226, g: 226, b: 232 };
  const borderBase: Rgb = dark ? { r: 62, g: 62, b: 68 } : { r: 206, g: 206, b: 214 };
  const borderStrong: Rgb = dark ? { r: 132, g: 132, b: 142 } : { r: 112, g: 112, b: 124 };
  const textStrong: Rgb = dark ? { r: 236, g: 236, b: 240 } : { r: 24, g: 24, b: 28 };
  const textMuted: Rgb = dark ? { r: 162, g: 162, b: 172 } : { r: 96, g: 96, b: 108 };
  const textFaint: Rgb = dark ? { r: 118, g: 118, b: 128 } : { r: 132, g: 132, b: 144 };

  const success: Rgb = dark ? { r: 74, g: 196, b: 130 } : { r: 26, g: 138, b: 82 };
  const info: Rgb = dark ? { r: 102, g: 166, b: 244 } : { r: 38, g: 104, b: 200 };
  const warning: Rgb = dark ? { r: 226, g: 176, b: 86 } : { r: 184, g: 120, b: 18 };
  const danger: Rgb = dark ? { r: 234, g: 106, b: 106 } : { r: 196, g: 48, b: 48 };
  const purple: Rgb = dark ? { r: 174, g: 136, b: 244 } : { r: 116, g: 72, b: 196 };
  const pink: Rgb = dark ? { r: 228, g: 136, b: 174 } : { r: 182, g: 68, b: 122 };
  const cyan: Rgb = dark ? { r: 96, g: 196, b: 208 } : { r: 22, g: 136, b: 152 };
  const blue: Rgb = dark ? { r: 118, g: 148, b: 236 } : { r: 58, g: 88, b: 188 };
  const orange: Rgb = dark ? { r: 228, g: 152, b: 96 } : { r: 188, g: 98, b: 36 };

  const dotLift: Rgb = dark ? textStrong : { r: 22, g: 22, b: 24 };

  function tone(seed: Rgb, lift: number, wash: number): readonly [Rgb, Rgb, Rgb] {
    const dot = mixRgb(seed, dotLift, dark ? lift : lift * 0.25);
    const base = dark ? mixRgb(layer1, layer2, 0.45) : layer1;
    const fill = mixRgb(base, dot, dark ? wash : wash * 0.72);
    const edge = mixRgb(borderBase, dot, dark ? 0.22 : 0.18);
    return [dot, fill, edge] as const;
  }

  function makeCategory(
    id: ContextCategoryId,
    label: string,
    shortLabel: string,
    dot: Rgb,
    fill: Rgb,
    edge: Rgb,
    minIconContrast = 6.2,
  ): CategoryTone {
    const topBg = dark ? mixRgb(fill, WHITE, 0.06) : fill;
    const icon = ensureContrast(dot, topBg, dotLift, minIconContrast);
    const fillDimHover = mixRgb(layer1, fill, 0.62);
    const fillDimSel = mixRgb(layer1, fill, 0.42);
    return {
      id,
      label,
      shortLabel,
      dotHex: rgbToHex(dot),
      iconHex: rgbToHex(icon),
      fillHex: rgbToHex(fill),
      fillDimHoverHex: rgbToHex(fillDimHover),
      fillDimSelHex: rgbToHex(fillDimSel),
      edgeHex: rgbToHex(edge),
    };
  }

  const [cpDot, cpFill, cpEdge] = tone(mixRgb(textMuted, cyan, 0.22), 0.28, 0.12);
  const [rsDot, rsFill, rsEdge] = [
    mixRgb(warning, dotLift, dark ? 0.24 : 0.1),
    mixRgb(layer1, warning, dark ? 0.13 : 0.1),
    borderWeak,
  ] as const;
  const [shDot, shFill, shEdge] = tone(success, 0.1, 0.13);
  const [flDot, flFill, flEdge] = tone(info, 0.12, 0.13);
  const [agDot, agFill, agEdge] = tone(purple, 0.4, 0.14);
  const [tlDot, tlFill, tlEdge] = tone(mixRgb(textMuted, info, 0.35), 0.12, 0.12);
  const [mdDot, mdFill, mdEdge] = tone(orange, 0.28, 0.13);
  const [chDot, chFill, chEdge] = [
    mixRgb(textStrong, textMuted, 0.35),
    mixRgb(layer2, textStrong, dark ? 0.08 : 0.06),
    borderBase,
  ] as const;
  const [ntDot, ntFill, ntEdge] = tone(mixRgb(textFaint, textMuted, 0.5), 0.15, 0.08);
  const [skDot, skFill, skEdge] = tone(pink, 0.42, 0.15);
  const [ccDot, ccFill, ccEdge] = tone(blue, 0.4, 0.14);
  const [mcDot, mcFill, mcEdge] = tone(cyan, 0.38, 0.14);
  const [syDot, syFill, syEdge] = [textFaint, layer2, borderWeak] as const;
  const [unDot, unFill, unEdge] = [
    textFaint,
    dark ? mixRgb(bg, layer1, 0.85) : mixRgb(bg, layer1, 0.65),
    borderWeak,
  ] as const;

  return {
    dark,
    bgHex: rgbToHex(bg),
    layer1Hex: rgbToHex(layer1),
    layer2Hex: rgbToHex(layer2),
    layer3Hex: rgbToHex(layer3),
    borderWeakHex: rgbToHex(borderWeak),
    borderBaseHex: rgbToHex(borderBase),
    borderStrongHex: rgbToHex(borderStrong),
    borderDimHoverHex: rgbToHex(mixRgb(layer1, borderBase, 0.62)),
    borderDimSelHex: rgbToHex(mixRgb(layer1, borderBase, 0.42)),
    trackDimHoverHex: rgbToHex(mixRgb(bg, layer3, 0.7)),
    trackDimSelHex: rgbToHex(mixRgb(bg, layer3, 0.54)),
    textStrongHex: rgbToHex(textStrong),
    textMutedHex: rgbToHex(textMuted),
    textFaintHex: rgbToHex(textFaint),
    warningHex: rgbToHex(warning),
    dangerHex: rgbToHex(danger),
    cats: {
      compaction: makeCategory(
        "compaction",
        msg("Checkpoint"),
        msg("Checkpoint"),
        cpDot,
        cpFill,
        cpEdge,
        6.0,
      ),
      reasoning: makeCategory(
        "reasoning",
        msg("Thinking"),
        msg("Thinking"),
        rsDot,
        rsFill,
        rsEdge,
        6.4,
      ),
      shell: makeCategory("shell", msg("Shell"), msg("Shell"), shDot, shFill, shEdge, 6.4),
      files: makeCategory("files", msg("Files"), msg("Files"), flDot, flFill, flEdge, 6.4),
      agents: makeCategory(
        "agents",
        msg("Subagents"),
        msg("Subagents"),
        agDot,
        agFill,
        agEdge,
        6.4,
      ),
      tools: makeCategory("tools", msg("Tools"), msg("Tools"), tlDot, tlFill, tlEdge, 6.4),
      media: makeCategory("media", msg("Images"), msg("Images"), mdDot, mdFill, mdEdge, 6.4),
      chat: makeCategory("chat", msg("Messages"), msg("Messages"), chDot, chFill, chEdge, 6.8),
      notices: makeCategory("notices", msg("Notices"), msg("Notices"), ntDot, ntFill, ntEdge, 5.8),
      skills: makeCategory("skills", msg("Skills"), msg("Skills"), skDot, skFill, skEdge, 6.4),
      tool_catalog: makeCategory(
        "tool_catalog",
        msg("Tool catalog"),
        msg("Tools"),
        ccDot,
        ccFill,
        ccEdge,
        6.4,
      ),
      mcp: makeCategory("mcp", msg("MCP"), msg("MCP"), mcDot, mcFill, mcEdge, 6.4),
      system: makeCategory("system", msg("System"), msg("System"), syDot, syFill, syEdge, 5.8),
      unattributed: makeCategory(
        "unattributed",
        msg("System & unattributed"),
        msg("Other"),
        unDot,
        unFill,
        unEdge,
        6.2,
      ),
    },
  };
}

const DARK_PALETTE = buildPalette(true);
const LIGHT_PALETTE = buildPalette(false);

export function resolveContextPalette(theme: "light" | "dark"): ContextPalette {
  return theme === "dark" ? DARK_PALETTE : LIGHT_PALETTE;
}
