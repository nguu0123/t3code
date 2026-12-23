export interface HintTarget {
  readonly code: string;
  readonly element: HTMLElement;
  readonly top: number;
  readonly left: number;
}

const HINT_ALPHABET = "asdfghjklqwertyuiopzxcvbnm";

const CLICKABLE_SELECTOR = [
  "button:not([disabled])",
  "a[href]",
  '[role="button"]:not([aria-disabled="true"])',
  '[role="tab"]:not([aria-disabled="true"])',
  '[role="menuitem"]:not([aria-disabled="true"])',
  '[role="option"]:not([aria-disabled="true"])',
  '[data-slot="sidebar-menu-button"]',
  'input:not([type="hidden"]):not([disabled])',
  "textarea:not([disabled])",
  '[contenteditable="true"]',
].join(",");

/**
 * Generates prefix-free 1- and 2-letter ergonomic home-row hint codes so single-letter
 * hints activate immediately while two-letter hints narrow without ambiguity.
 */
export function generateHintCodes(count: number): ReadonlyArray<string> {
  if (count <= 0) return [];
  const chars = HINT_ALPHABET;
  const n = chars.length;
  if (count <= n) {
    return Array.from({ length: count }, (_, idx) => chars[idx]!);
  }
  const twoLetterPrefixes = Math.min(n, Math.ceil((count - n) / (n - 1)));
  const singleCount = Math.max(0, n - twoLetterPrefixes);
  const codes: string[] = [];
  for (let i = 0; i < singleCount && codes.length < count; i += 1) {
    codes.push(chars[i]!);
  }
  for (let p = singleCount; p < n && codes.length < count; p += 1) {
    for (let s = 0; s < n && codes.length < count; s += 1) {
      codes.push(`${chars[p]!}${chars[s]!}`);
    }
  }
  return codes;
}

export function collectVisibleHintTargets(doc: Document): ReadonlyArray<HintTarget> {
  const view = doc.defaultView;
  if (!view) return [];
  const vw = view.innerWidth;
  const vh = view.innerHeight;
  const nodes = doc.querySelectorAll<HTMLElement>(CLICKABLE_SELECTOR);
  const visible: Array<{ element: HTMLElement; top: number; left: number }> = [];

  for (const el of nodes) {
    if (el.closest("[data-nvim-ui]")) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 6 || rect.height < 6) continue;
    if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) continue;
    const style = view.getComputedStyle(el);
    if (
      style.visibility === "hidden" ||
      style.display === "none" ||
      Number.parseFloat(style.opacity) < 0.05 ||
      style.pointerEvents === "none"
    ) {
      continue;
    }
    visible.push({
      element: el,
      top: Math.max(2, Math.min(vh - 18, Math.round(rect.top))),
      left: Math.max(2, Math.min(vw - 24, Math.round(rect.left))),
    });
  }

  // Sort top-to-bottom, left-to-right for natural scanning order.
  visible.sort((a, b) => (Math.abs(a.top - b.top) > 8 ? a.top - b.top : a.left - b.left));
  const capped = visible.slice(0, 140);
  const codes = generateHintCodes(capped.length);
  return capped.map((item, idx) => ({
    code: codes[idx]!,
    element: item.element,
    top: item.top,
    left: item.left,
  }));
}

export function activateHintElement(el: HTMLElement): void {
  const tag = el.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || el.isContentEditable) {
    el.focus();
    return;
  }
  el.focus({ preventScroll: true });
  el.click();
}
