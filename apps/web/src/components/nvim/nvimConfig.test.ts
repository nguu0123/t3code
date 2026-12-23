import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_NVIM_CONFIG,
  formatNvimChord,
  keyboardEventToNvimToken,
  matchNvimChord,
  resolveNvimBindings,
} from "./nvimConfig";
import { generateHintCodes } from "./nvimHints";

function makeKeyEvent(init: KeyboardEventInit): KeyboardEvent {
  return {
    key: init.key ?? "",
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    altKey: init.altKey ?? false,
    shiftKey: init.shiftKey ?? false,
  } as KeyboardEvent;
}

describe("nvimConfig", () => {
  it("normalizes keyboard events into canonical Neovim tokens", () => {
    expect(keyboardEventToNvimToken(makeKeyEvent({ key: " " }))).toBe("Space");
    expect(keyboardEventToNvimToken(makeKeyEvent({ key: "d", ctrlKey: true }))).toBe("C-d");
    expect(keyboardEventToNvimToken(makeKeyEvent({ key: "H", shiftKey: true }))).toBe("H");
    expect(keyboardEventToNvimToken(makeKeyEvent({ key: "k", metaKey: true }))).toBeNull();
    expect(keyboardEventToNvimToken(makeKeyEvent({ key: "Shift" }))).toBeNull();
  });

  it("matches single keys, multi-key chords, leader prefixes, and fallback exact matches", () => {
    const bindings = resolveNvimBindings(DEFAULT_NVIM_CONFIG);

    const down = matchNvimChord(["j"], bindings);
    expect(down.kind).toBe("exact");
    if (down.kind === "exact") expect(down.binding.actionId).toBe("scroll.down");

    const leaderPrefix = matchNvimChord(["Space"], bindings);
    expect(leaderPrefix.kind).toBe("prefix");
    if (leaderPrefix.kind === "prefix") {
      expect(leaderPrefix.candidates.some((c) => c.nextToken === "c")).toBe(true);
      expect(leaderPrefix.candidates.some((c) => c.nextToken === "Space")).toBe(true);
    }

    const openContext = matchNvimChord(["Space", "c"], bindings);
    expect(openContext.kind).toBe("exact");
    if (openContext.kind === "exact")
      expect(openContext.binding.actionId).toBe("rightPanel.openContext");

    const openFiles = matchNvimChord(["Space", "f", "f"], bindings);
    expect(openFiles.kind).toBe("exact");
    if (openFiles.kind === "exact") expect(openFiles.binding.actionId).toBe("filePicker.open");

    // `<leader> t` (terminal) shares prefix with `<leader> t h` (theme) and preserves exactFallback.
    const termPrefix = matchNvimChord(["Space", "t"], bindings);
    expect(termPrefix.kind).toBe("prefix");
    if (termPrefix.kind === "prefix") {
      expect(termPrefix.exactFallback?.actionId).toBe("terminal.toggle");
      expect(termPrefix.candidates.some((c) => c.nextToken === "h")).toBe(true);
    }

    const theme = matchNvimChord(["Space", "t", "h"], bindings);
    expect(theme.kind).toBe("exact");
    if (theme.kind === "exact") expect(theme.binding.actionId).toBe("theme.select");

    const top = matchNvimChord(["g", "g"], bindings);
    expect(top.kind).toBe("exact");
    if (top.kind === "exact") expect(top.binding.actionId).toBe("scroll.top");
  });

  it("supports custom leader keys, binding overrides, and disabling bindings", () => {
    const bindings = resolveNvimBindings({
      enabled: true,
      leader: ",",
      overrides: {
        "rightPanel.openContext": "<leader> k",
        "hints.start": null,
      },
    });

    expect(formatNvimChord("<leader> c", ",")).toBe(", c");
    expect(formatNvimChord("<leader> c", " ")).toBe("SPC c");

    const customContext = matchNvimChord([",", "k"], bindings);
    expect(customContext.kind).toBe("exact");
    if (customContext.kind === "exact") {
      expect(customContext.binding.actionId).toBe("rightPanel.openContext");
    }

    expect(matchNvimChord(["f"], bindings).kind).toBe("none");
  });
});

describe("nvimHints", () => {
  it("generates prefix-free ergonomic hint codes for both small and large target counts", () => {
    const small = generateHintCodes(10);
    expect(small).toHaveLength(10);
    expect(new Set(small).size).toBe(10);
    expect(small.every((code) => code.length === 1)).toBe(true);

    const large = generateHintCodes(80);
    expect(large).toHaveLength(80);
    expect(new Set(large).size).toBe(80);
    // Prefix-free invariant: no code is a prefix of another code.
    for (let i = 0; i < large.length; i += 1) {
      for (let j = 0; j < large.length; j += 1) {
        if (i === j) continue;
        expect(large[j]!.startsWith(large[i]!)).toBe(false);
      }
    }
  });
});
