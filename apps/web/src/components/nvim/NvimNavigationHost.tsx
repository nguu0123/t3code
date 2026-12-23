import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { dispatchCommandPalette } from "~/commandPaletteStore";
import { TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR } from "~/components/chat/composerFocusRedirect";
import { useSidebar } from "~/components/ui/sidebar";
import { isEditableFocused } from "~/lib/editableFocus";
import { getTerminalFocusOwner } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";

import { getNvimChatActions, registerNvimHostMount } from "./nvimActionBus";
import {
  formatNvimToken,
  keyboardEventToNvimToken,
  matchNvimChord,
  readNvimConfig,
  resolveNvimBindings,
  subscribeNvimConfig,
  writeNvimConfig,
  type NvimActionId,
  type NvimMode,
  type NvimPane,
  type NvimStoredConfig,
} from "./nvimConfig";
import { NvimHelpDialog } from "./NvimHelpDialog";
import { activateHintElement, collectVisibleHintTargets, type HintTarget } from "./nvimHints";

const AMBIGUOUS_CHORD_TIMEOUT_MS = 2_500;
const PANE_SCROLL_STEP_PX = 96;

interface WhichKeyCandidate {
  readonly nextToken: string;
  readonly label: string;
  readonly isGroup: boolean;
}

function isFloatingOverlayOpen(doc: Document): boolean {
  if (isCommandPaletteOpen(doc.defaultView ?? undefined)) return true;
  return doc.querySelector(TYPE_TO_FOCUS_FLOATING_LAYER_SELECTOR) !== null;
}

function findBestScrollableIn(root: Element | null): HTMLElement | null {
  if (!root) return null;
  if (root instanceof HTMLElement && root.scrollHeight > root.clientHeight + 4) {
    return root;
  }
  const viewports = root.querySelectorAll<HTMLElement>(
    '[data-slot="scroll-area-viewport"], [data-timeline-scroll], .overflow-y-auto, .overflow-auto',
  );
  let best: HTMLElement | null = null;
  let bestHeight = 0;
  for (const el of viewports) {
    if (el.offsetParent === null) continue;
    if (el.scrollHeight <= el.clientHeight + 4) continue;
    if (el.clientHeight > bestHeight) {
      bestHeight = el.clientHeight;
      best = el;
    }
  }
  return best;
}

function resolvePaneRoot(doc: Document, pane: NvimPane): Element | null {
  switch (pane) {
    case "sidebar":
      return doc.querySelector('[data-slot="sidebar"]');
    case "rightPanel":
      return (
        doc.querySelector("[data-right-panel-surface-content]") ??
        doc.querySelector("[data-right-panel-tabbar]")?.parentElement ??
        null
      );
    case "terminal":
      return (
        doc.querySelector('[data-terminal-owner="drawer"]') ??
        doc.querySelector('[data-terminal-owner="right-panel"]')
      );
    case "chat": {
      const timelineRow = doc.querySelector("[data-timeline-row-id]");
      if (timelineRow) {
        let cur: HTMLElement | null = timelineRow.parentElement;
        while (cur) {
          if (cur.scrollHeight > cur.clientHeight + 4) return cur;
          cur = cur.parentElement;
        }
      }
      return doc.querySelector('[data-slot="sidebar-inset"]');
    }
  }
}

function visibleSidebarThreads(doc: Document): ReadonlyArray<HTMLElement> {
  const sidebar = doc.querySelector('[data-slot="sidebar"]');
  if (!sidebar) return [];
  const items = sidebar.querySelectorAll<HTMLElement>("[data-thread-item]");
  const visible: HTMLElement[] = [];
  for (const el of items) {
    if (el.offsetParent !== null) visible.push(el);
  }
  return visible;
}

function stepSidebarThread(
  doc: Document,
  direction: "previous" | "next",
  openNow: boolean,
): boolean {
  const items = visibleSidebarThreads(doc);
  if (items.length === 0) return false;
  const activeEl = doc.activeElement;
  let idx = items.findIndex(
    (item) =>
      item === activeEl ||
      (activeEl instanceof Node && item.contains(activeEl)) ||
      item.getAttribute("data-active") === "true" ||
      item.getAttribute("aria-current") === "page",
  );
  if (idx < 0) idx = direction === "next" ? -1 : items.length;
  const nextIdx =
    direction === "next"
      ? (idx + 1 + items.length) % items.length
      : (idx - 1 + items.length) % items.length;
  const target = items[nextIdx];
  if (!target) return false;
  const focusable = target.matches("button, a[href], [tabindex]")
    ? target
    : (target.querySelector<HTMLElement>("button, a[href], [tabindex]") ?? target);
  focusable.scrollIntoView({ block: "nearest" });
  focusable.focus({ preventScroll: true });
  if (openNow) focusable.click();
  return true;
}

function isSidebarVisible(doc: Document): boolean {
  const sidebar = doc.querySelector<HTMLElement>('[data-slot="sidebar"]');
  if (!sidebar) return false;
  return sidebar.offsetWidth > 40 && sidebar.offsetHeight > 40;
}

function countRightPanelTabs(doc: Document): number {
  const tabList = doc.querySelector("[data-right-panel-tab-list]");
  if (!tabList) return 0;
  return tabList.querySelectorAll('[role="tab"]').length;
}

function focusPaneElement(doc: Document, pane: NvimPane): void {
  const active = doc.activeElement;
  if (
    active instanceof HTMLElement &&
    (isEditableFocused(active) || getTerminalFocusOwner(doc) !== null)
  ) {
    active.blur();
  }
  if (pane === "sidebar") {
    const items = visibleSidebarThreads(doc);
    const activeItem =
      items.find(
        (item) =>
          item.getAttribute("data-active") === "true" ||
          item.getAttribute("aria-current") === "page",
      ) ?? items[0];
    if (activeItem) {
      const target = activeItem.matches("button, a[href], [tabindex]")
        ? activeItem
        : (activeItem.querySelector<HTMLElement>("button, a[href], [tabindex]") ?? activeItem);
      target.focus({ preventScroll: true });
    }
  }
}

function focusInsertTargetForPane(
  doc: Document,
  pane: NvimPane,
  focusComposer: (() => void) | undefined,
): void {
  if (pane === "terminal") {
    const termRoot = resolvePaneRoot(doc, "terminal");
    const termInput = termRoot?.querySelector<HTMLElement>("textarea, .xterm-helper-textarea");
    if (termInput) {
      termInput.focus();
      return;
    }
  }
  if (pane === "rightPanel") {
    const panelRoot = resolvePaneRoot(doc, "rightPanel");
    const editable = panelRoot?.querySelector<HTMLElement>(
      'textarea:not([disabled]), input:not([type="hidden"]):not([disabled]), [contenteditable="true"]',
    );
    if (editable) {
      const rect = editable.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        editable.focus();
        return;
      }
    }
  }
  focusComposer?.();
}

export function NvimNavigationHost() {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const sidebar = useSidebar();
  const config = useSyncExternalStore(subscribeNvimConfig, readNvimConfig, readNvimConfig);

  const [mode, setMode] = useState<NvimMode>("normal");
  const [activePane, setActivePane] = useState<NvimPane>("chat");
  const prevPaneRef = useRef<NvimPane>("sidebar");
  const [pendingTokens, setPendingTokens] = useState<ReadonlyArray<string>>([]);
  const [whichKey, setWhichKey] = useState<ReadonlyArray<WhichKeyCandidate>>([]);
  const [hints, setHints] = useState<ReadonlyArray<HintTarget>>([]);
  const [hintQuery, setHintQuery] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);

  const chordTimerRef = useRef<number | null>(null);
  const pendingFallbackRef = useRef<NvimActionId | null>(null);
  const suppressAutoInsertUntilRef = useRef<number>(0);

  const resolvedBindings = resolveNvimBindings(config);

  const suppressAutoInsert = (ms = 450) => {
    suppressAutoInsertUntilRef.current = Date.now() + ms;
  };

  const clearPendingChord = () => {
    if (chordTimerRef.current !== null) {
      window.clearTimeout(chordTimerRef.current);
      chordTimerRef.current = null;
    }
    pendingFallbackRef.current = null;
    setPendingTokens([]);
    setWhichKey([]);
  };

  const exitHints = () => {
    setHints([]);
    setHintQuery("");
    setMode("normal");
  };

  const switchPane = (next: NvimPane) => {
    if (next !== activePane) {
      prevPaneRef.current = activePane;
    }
    suppressAutoInsert();
    setMode("normal");
    setActivePane(next);
    focusPaneElement(document, next);
  };

  const scrollActivePane = (kind: "down" | "up" | "halfDown" | "halfUp" | "top" | "bottom") => {
    const pane = activePane;
    if (pane === "sidebar" && (kind === "down" || kind === "up")) {
      if (stepSidebarThread(document, kind === "down" ? "next" : "previous", false)) {
        return;
      }
    }
    const root = resolvePaneRoot(document, pane) ?? resolvePaneRoot(document, "chat");
    const scroller = findBestScrollableIn(root);
    if (!scroller) return;
    if (kind === "top") {
      scroller.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (kind === "bottom") {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
      return;
    }
    const half = Math.max(160, Math.round(scroller.clientHeight * 0.45));
    const delta =
      kind === "down"
        ? PANE_SCROLL_STEP_PX
        : kind === "up"
          ? -PANE_SCROLL_STEP_PX
          : kind === "halfDown"
            ? half
            : -half;
    scroller.scrollBy({ top: delta, behavior: "instant" });
  };

  const executeAction = useEffectEvent((actionId: NvimActionId) => {
    const chat = getNvimChatActions();
    const rightOpen = chat?.isRightPanelOpen() ?? resolvePaneRoot(document, "rightPanel") !== null;
    const termOpen = chat?.isTerminalOpen() ?? resolvePaneRoot(document, "terminal") !== null;
    const sideOpen = isSidebarVisible(document);

    switch (actionId) {
      case "mode.insert": {
        suppressAutoInsertUntilRef.current = 0;
        if (activePane === "sidebar") setActivePane("chat");
        setMode("insert");
        focusInsertTargetForPane(document, activePane, chat?.focusComposer);
        return;
      }
      case "mode.toggleEnabled": {
        writeNvimConfig({ ...config, enabled: !config.enabled });
        return;
      }
      case "scroll.down":
        scrollActivePane("down");
        return;
      case "scroll.up":
        scrollActivePane("up");
        return;
      case "scroll.halfDown":
        scrollActivePane("halfDown");
        return;
      case "scroll.halfUp":
        scrollActivePane("halfUp");
        return;
      case "scroll.top":
        scrollActivePane("top");
        return;
      case "scroll.bottom":
        scrollActivePane("bottom");
        return;
      case "turn.prev":
        chat?.stepTurn("previous");
        return;
      case "turn.next":
        chat?.stepTurn("next");
        return;
      case "chat.find":
        chat?.openThreadFind();
        return;
      case "find.next":
        chat?.stepFind("next");
        return;
      case "find.prev":
        chat?.stepFind("previous");
        return;
      case "pane.left": {
        const order: NvimPane[] = [];
        if (sideOpen) order.push("sidebar");
        order.push("chat");
        if (rightOpen) order.push("rightPanel");
        const cur = activePane === "terminal" ? "chat" : activePane;
        const idx = order.indexOf(cur);
        const next = order[(idx - 1 + order.length) % order.length] ?? "chat";
        switchPane(next);
        return;
      }
      case "pane.right": {
        const order: NvimPane[] = [];
        if (sideOpen) order.push("sidebar");
        order.push("chat");
        if (rightOpen) order.push("rightPanel");
        const cur = activePane === "terminal" ? "chat" : activePane;
        const idx = order.indexOf(cur);
        const next = order[(idx + 1) % order.length] ?? "chat";
        switchPane(next);
        return;
      }
      case "pane.down": {
        if (termOpen) {
          switchPane(activePane === "terminal" ? "chat" : "terminal");
        }
        return;
      }
      case "pane.up": {
        if (termOpen) {
          switchPane(activePane === "terminal" ? "chat" : "terminal");
        }
        return;
      }
      case "pane.previous": {
        const target = prevPaneRef.current;
        if (
          (target === "sidebar" && sideOpen) ||
          (target === "rightPanel" && rightOpen) ||
          (target === "terminal" && termOpen) ||
          target === "chat"
        ) {
          switchPane(target);
        }
        return;
      }
      case "rightPanel.tabPrev": {
        suppressAutoInsert();
        if (activePane === "rightPanel" && rightOpen && countRightPanelTabs(document) >= 2) {
          chat?.cycleRightPanelTab("previous");
          return;
        }
        const order: NvimPane[] = [];
        if (sideOpen) order.push("sidebar");
        order.push("chat");
        if (rightOpen) order.push("rightPanel");
        const cur = activePane === "terminal" ? "chat" : activePane;
        const idx = order.indexOf(cur);
        switchPane(order[(idx - 1 + order.length) % order.length] ?? "chat");
        return;
      }
      case "rightPanel.tabNext": {
        suppressAutoInsert();
        if (activePane === "rightPanel" && rightOpen && countRightPanelTabs(document) >= 2) {
          chat?.cycleRightPanelTab("next");
          return;
        }
        const order: NvimPane[] = [];
        if (sideOpen) order.push("sidebar");
        order.push("chat");
        if (rightOpen) order.push("rightPanel");
        const cur = activePane === "terminal" ? "chat" : activePane;
        const idx = order.indexOf(cur);
        switchPane(order[(idx + 1) % order.length] ?? "chat");
        return;
      }
      case "rightPanel.openFiles":
        suppressAutoInsert();
        chat?.openFiles();
        setMode("normal");
        setActivePane("rightPanel");
        return;
      case "rightPanel.openContext":
        suppressAutoInsert();
        chat?.openContext();
        setMode("normal");
        setActivePane("rightPanel");
        return;
      case "rightPanel.toggleDiff":
        suppressAutoInsert();
        chat?.toggleDiff();
        return;
      case "rightPanel.toggle":
        suppressAutoInsert();
        chat?.toggleRightPanel();
        return;
      case "rightPanel.close":
        suppressAutoInsert();
        chat?.closeRightPanel();
        return;
      case "rightPanel.toggleMaximized":
        chat?.toggleRightPanelMaximized();
        return;
      case "palette.open":
        dispatchCommandPalette({ _tag: "SetOpen", open: true });
        return;
      case "filePicker.open":
        dispatchCommandPalette({ _tag: "ToggleMode", mode: "files" });
        return;
      case "projectSearch.open":
        dispatchCommandPalette({ _tag: "ToggleMode", mode: "content" });
        return;
      case "sidebar.toggle":
        sidebar.toggleSidebar();
        return;
      case "terminal.toggle":
        suppressAutoInsert();
        chat?.toggleTerminal();
        return;
      case "modelPicker.toggle":
        chat?.toggleModelPicker();
        return;
      case "thread.new":
        dispatchCommandPalette({ _tag: "OpenNewThreadIn" });
        return;
      case "thread.prev":
        suppressAutoInsert();
        stepSidebarThread(document, "previous", true);
        return;
      case "thread.next":
        suppressAutoInsert();
        stepSidebarThread(document, "next", true);
        return;
      case "thread.stop":
        chat?.stopThread();
        return;
      case "usage.open":
        void navigate({ to: "/usage" });
        return;
      case "theme.select":
        dispatchCommandPalette({ _tag: "OpenChangeTheme" });
        return;
      case "hints.start": {
        const targets = collectVisibleHintTargets(document);
        if (targets.length === 0) return;
        setHints(targets);
        setHintQuery("");
        setMode("hints");
        return;
      }
      case "help.open":
        setHelpOpen(true);
        return;
    }
  });

  const handleFocusIn = useEffectEvent((event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest("[data-nvim-ui]")) return;
    const isTerminal = getTerminalFocusOwner(document) !== null;
    const isEditable = isEditableFocused(target);
    // Keep Normal mode when T3 Code tries to auto-focus an input or terminal during pane/tab switches.
    if (
      (isEditable || isTerminal) &&
      !isFloatingOverlayOpen(document) &&
      Date.now() < suppressAutoInsertUntilRef.current
    ) {
      target.blur();
      setMode("normal");
      return;
    }
    if (isTerminal) {
      setActivePane("terminal");
      setMode("insert");
      return;
    }
    if (isEditable) {
      setMode("insert");
      return;
    }
    if (mode === "insert") {
      setMode("normal");
    }
    if (target.closest('[data-slot="sidebar"]')) {
      setActivePane("sidebar");
    } else if (target.closest("[data-right-panel-surface-content]")) {
      setActivePane("rightPanel");
    }
  });

  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (helpOpen) return;

    // Allow Alt+Shift+V even while paused to resume Neovim mode from keyboard.
    if (!config.enabled) {
      if (event.altKey && event.shiftKey && event.key.toLowerCase() === "v") {
        event.preventDefault();
        event.stopPropagation();
        writeNvimConfig({ ...config, enabled: true });
      }
      return;
    }

    // Hint mode owns all plain keys until resolved or cancelled.
    if (mode === "hints") {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        exitHints();
        return;
      }
      if (event.key === "Backspace") {
        event.preventDefault();
        event.stopPropagation();
        setHintQuery((prev) => prev.slice(0, -1));
        return;
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        const nextQuery = `${hintQuery}${event.key.toLowerCase()}`;
        const matches = hints.filter((h) => h.code.startsWith(nextQuery));
        const exact = matches.find((h) => h.code === nextQuery);
        if (exact) {
          exitHints();
          activateHintElement(exact.element);
        } else if (matches.length === 0) {
          exitHints();
        } else {
          setHintQuery(nextQuery);
        }
      }
      return;
    }

    // Never intercept inside dialogs, popovers, command palette, or context menus.
    if (isFloatingOverlayOpen(document)) return;

    const token = keyboardEventToNvimToken(event);
    const inTerminal = getTerminalFocusOwner(document) !== null;

    // In embedded terminal, pass everything through EXCEPT vim-tmux-navigator pane jumps.
    if (inTerminal) {
      if (
        token === "C-h" ||
        token === "C-j" ||
        token === "C-k" ||
        token === "C-l" ||
        token === "C-\\"
      ) {
        const match = matchNvimChord([token], resolvedBindings);
        if (match.kind === "exact") {
          event.preventDefault();
          event.stopPropagation();
          executeAction(match.binding.actionId);
        }
      }
      return;
    }

    const activeEl = document.activeElement;
    const inEditable = isEditableFocused(activeEl);

    // In Insert mode (composer or input): Esc leaves Insert -> Normal without stopping agent,
    // and Ctrl-h/j/k/l/\ switches panes directly in Normal mode.
    if (inEditable) {
      if (event.key === "Escape" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        suppressAutoInsert(250);
        if (activeEl instanceof HTMLElement) activeEl.blur();
        setMode("normal");
        clearPendingChord();
        return;
      }
      if (
        token === "C-h" ||
        token === "C-j" ||
        token === "C-k" ||
        token === "C-l" ||
        token === "C-\\"
      ) {
        const match = matchNvimChord([token], resolvedBindings);
        if (match.kind === "exact") {
          event.preventDefault();
          event.stopPropagation();
          executeAction(match.binding.actionId);
        }
      }
      return;
    }

    // Normal mode: Esc cancels pending chord, Enter confirms an ambiguous fallback immediately.
    if (pendingTokens.length > 0) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        clearPendingChord();
        return;
      }
      if (event.key === "Enter" && pendingFallbackRef.current !== null) {
        event.preventDefault();
        event.stopPropagation();
        const fallbackAction = pendingFallbackRef.current;
        clearPendingChord();
        executeAction(fallbackAction);
        return;
      }
    }

    // Enter inside sidebar opens the focused thread row and keeps Normal mode.
    if (
      event.key === "Enter" &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      activePane === "sidebar" &&
      activeEl instanceof HTMLElement &&
      activeEl.closest('[data-slot="sidebar"]')
    ) {
      suppressAutoInsert(600);
      return;
    }

    if (token === null) return;

    const nextSeq = [...pendingTokens, token];
    const match = matchNvimChord(nextSeq, resolvedBindings);

    if (match.kind === "exact") {
      event.preventDefault();
      event.stopPropagation();
      clearPendingChord();
      executeAction(match.binding.actionId);
      return;
    }

    if (match.kind === "prefix") {
      event.preventDefault();
      event.stopPropagation();
      if (chordTimerRef.current !== null) {
        window.clearTimeout(chordTimerRef.current);
        chordTimerRef.current = null;
      }
      pendingFallbackRef.current = match.exactFallback?.actionId ?? null;
      setPendingTokens(nextSeq);
      setWhichKey(match.candidates);
      // Only auto-resolve when a prefix also has an exact fallback (e.g. `<leader> t` vs `<leader> t h`).
      // Pure prefixes like `<Space>` stay open until you press the next key, click, or press Esc.
      if (match.exactFallback !== null) {
        chordTimerRef.current = window.setTimeout(() => {
          const fallbackAction = pendingFallbackRef.current;
          clearPendingChord();
          if (fallbackAction) {
            executeAction(fallbackAction);
          }
        }, AMBIGUOUS_CHORD_TIMEOUT_MS);
      }
      return;
    }

    // No match on a pending chord -> clear it cleanly.
    if (pendingTokens.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      clearPendingChord();
    }
  });

  const handlePointerDown = useEffectEvent((event: PointerEvent) => {
    if (pendingTokens.length === 0) return;
    if (event.target instanceof HTMLElement && event.target.closest("[data-nvim-ui]")) return;
    clearPendingChord();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers global capture-phase keyboard and focus listeners for Neovim modal navigation
  useEffect(() => {
    const unmountHost = registerNvimHostMount();
    window.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("focusin", handleFocusIn, true);
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      unmountHost();
      window.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("focusin", handleFocusIn, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      if (chordTimerRef.current !== null) {
        window.clearTimeout(chordTimerRef.current);
      }
    };
  }, []);

  const paneLabel =
    activePane === "sidebar"
      ? gt`SIDEBAR`
      : activePane === "rightPanel"
        ? gt`PANEL`
        : activePane === "terminal"
          ? gt`TERM`
          : gt`CHAT`;

  const modeLabel = !config.enabled
    ? gt`NVIM OFF`
    : mode === "insert"
      ? gt`INSERT`
      : mode === "hints"
        ? gt`HINTS`
        : gt`NORMAL`;

  const pendingDisplay = pendingTokens.map((tok) => formatNvimToken(tok, config.leader)).join(" ");

  const visibleHints = mode === "hints" ? hints.filter((h) => h.code.startsWith(hintQuery)) : [];

  return (
    <>
      {/* Hint overlay badges */}
      {mode === "hints" ? (
        <div
          className="pointer-events-none fixed inset-0 z-50"
          data-nvim-ui="true"
          aria-hidden="true"
        >
          {visibleHints.map((hint) => (
            <span
              key={hint.code}
              style={{ top: hint.top, left: hint.left }}
              className="fixed inline-flex items-center rounded-sm border border-primary/50 bg-primary px-1 py-0.5 font-mono text-3xs leading-none font-semibold uppercase text-primary-foreground shadow-sm"
            >
              {hintQuery.length > 0 ? (
                <>
                  <span className="opacity-50">{hint.code.slice(0, hintQuery.length)}</span>
                  <span>{hint.code.slice(hintQuery.length)}</span>
                </>
              ) : (
                hint.code
              )}
            </span>
          ))}
        </div>
      ) : null}

      {/* LazyVim-style Which-Key popup */}
      {config.enabled && whichKey.length > 0 ? (
        <div
          data-nvim-ui="true"
          className="fixed right-3 bottom-10 z-50 w-72 rounded-xl border border-border/80 bg-popover/95 p-2.5 shadow-lg backdrop-blur-md"
        >
          <div className="mb-1.5 flex items-center justify-between border-b border-border/50 pb-1">
            <span className="font-mono text-2xs font-semibold text-primary">{pendingDisplay}</span>
            <span className="text-3xs text-muted-foreground">{gt`Esc to cancel`}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {whichKey.map((item) => (
              <div key={item.nextToken} className="flex min-w-0 items-center gap-1.5 text-2xs">
                <span className="shrink-0 rounded-sm border border-border/70 bg-muted/60 px-1 py-0.5 font-mono text-3xs font-medium text-foreground">
                  {formatNvimToken(item.nextToken, config.leader)}
                </span>
                <span
                  className={cn(
                    "truncate",
                    item.isGroup ? "font-medium text-primary" : "text-muted-foreground",
                  )}
                >
                  {m(item.label)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Compact statusline pill */}
      <button
        type="button"
        data-nvim-ui="true"
        onClick={() => setHelpOpen(true)}
        className={cn(
          "fixed right-3 bottom-2 z-40 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-3xs leading-4 shadow-xs backdrop-blur-sm transition-colors outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
          !config.enabled
            ? "border-border/50 bg-background/70 text-muted-foreground/70 hover:text-foreground"
            : mode === "insert"
              ? "border-success/40 bg-success/15 text-success"
              : mode === "hints"
                ? "border-warning/50 bg-warning-surface/85 text-warning-foreground"
                : "border-border/75 bg-card/85 text-foreground hover:bg-accent/70",
        )}
        aria-label={gt`Neovim mode (press ? for keymaps)`}
      >
        <span className="font-semibold tracking-wide">{modeLabel}</span>
        {config.enabled && mode === "normal" ? (
          <span className="text-muted-foreground">· {paneLabel}</span>
        ) : null}
        {pendingDisplay ? (
          <span className="rounded-sm bg-primary/15 px-1 text-primary">{pendingDisplay}</span>
        ) : null}
        {mode === "hints" && hintQuery ? <span className="uppercase">{hintQuery}</span> : null}
      </button>

      <NvimHelpDialog
        open={helpOpen}
        onOpenChange={setHelpOpen}
        config={config}
        onChangeConfig={(next: NvimStoredConfig) => writeNvimConfig(next)}
      />
    </>
  );
}
