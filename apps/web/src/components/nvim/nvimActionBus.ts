import { isNvimModeEnabled } from "./nvimConfig";

export interface NvimChatActionHandlers {
  readonly focusComposer: () => void;
  readonly openContext: () => void;
  readonly openFiles: () => void;
  readonly toggleDiff: () => void;
  readonly toggleRightPanel: () => void;
  readonly closeRightPanel: () => void;
  readonly toggleRightPanelMaximized: () => void;
  readonly cycleRightPanelTab: (direction: "previous" | "next") => void;
  readonly toggleTerminal: () => void;
  readonly openThreadFind: () => void;
  readonly stepFind: (direction: "previous" | "next") => boolean;
  readonly stepTurn: (direction: "previous" | "next") => boolean;
  readonly toggleModelPicker: () => void;
  readonly stopThread: () => void;
  readonly isRightPanelOpen: () => boolean;
  readonly isTerminalOpen: () => boolean;
}

let activeChatHandlers: NvimChatActionHandlers | null = null;
let mountedNvimHosts = 0;

export function registerNvimHostMount(): () => void {
  mountedNvimHosts += 1;
  return () => {
    mountedNvimHosts = Math.max(0, mountedNvimHosts - 1);
  };
}

export function isNvimModeActive(): boolean {
  return mountedNvimHosts > 0 && isNvimModeEnabled();
}

export function registerNvimChatActions(handlers: NvimChatActionHandlers): () => void {
  activeChatHandlers = handlers;
  return () => {
    if (activeChatHandlers === handlers) {
      activeChatHandlers = null;
    }
  };
}

export function getNvimChatActions(): NvimChatActionHandlers | null {
  return activeChatHandlers;
}
