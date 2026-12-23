export const TREEMAP_CANON_W = 480;
export const TREEMAP_CANON_H = 96;
export const TREEMAP_FLEX_GROW_SCALE = 100;

export interface TreemapInputItem<T = unknown> {
  readonly id: string;
  readonly value: number;
  readonly data: T;
}

export interface TreemapLeaf<T = unknown> {
  readonly kind: "leaf";
  weight: number;
  flexGrow: number;
  readonly item: TreemapInputItem<T>;
  rx: number;
  ry: number;
  rw: number;
  rh: number;
}

export interface TreemapSplit<T = unknown> {
  readonly kind: "split";
  readonly dir: "row" | "col";
  weight: number;
  flexGrow: number;
  readonly children: Array<TreemapNode<T>>;
}

export type TreemapNode<T = unknown> = TreemapLeaf<T> | TreemapSplit<T>;

function worstAspect<T>(
  row: ReadonlyArray<TreemapInputItem<T>>,
  rowSum: number,
  side: number,
  remSum: number,
  remArea: number,
): number {
  if (rowSum <= 0 || side <= 0 || remSum <= 0 || remArea <= 0) return Infinity;
  const thickness = ((rowSum / remSum) * remArea) / side;
  if (thickness <= 0) return Infinity;
  let worst = 0;
  for (const item of row) {
    const length = ((item.value / remSum) * remArea) / thickness;
    const ratio = length > thickness ? length / thickness : thickness / Math.max(0.0001, length);
    if (ratio > worst) worst = ratio;
  }
  return worst;
}

function applyFlexGrow<T>(node: TreemapNode<T>): TreemapNode<T> {
  node.flexGrow = Math.max(1e-4, node.weight * TREEMAP_FLEX_GROW_SCALE);
  if (node.kind === "split") {
    for (const child of node.children) {
      applyFlexGrow(child);
    }
  }
  return node;
}

function scaleTreeX<T>(node: TreemapNode<T>, scale: number): void {
  if (node.kind === "leaf") {
    node.rx *= scale;
    node.rw *= scale;
    return;
  }
  for (const child of node.children) {
    scaleTreeX(child, scale);
  }
}

/**
 * Bruls-Huizing-van Wijk squarified treemap returned as a canonical flex split tree
 * with normalized sibling weights summing to 1.0 and coordinates in [0, 1].
 * Computing once at a fixed canonical aspect ratio ensures panel resizing never reshuffles tiles.
 */
export function layoutTreemap<T>(
  items: ReadonlyArray<TreemapInputItem<T>>,
  w0 = TREEMAP_CANON_W,
  h0 = TREEMAP_CANON_H,
): TreemapNode<T> | null {
  const list = items.filter((item) => item.value > 0).toSorted((a, b) => b.value - a.value);
  const total = list.reduce((sum, item) => sum + item.value, 0);
  if (list.length === 0 || total <= 0 || w0 <= 0 || h0 <= 0) return null;

  interface Strip {
    readonly dir: "row" | "col";
    readonly rowSum: number;
    readonly node: TreemapNode<T>;
  }

  const strips: Strip[] = [];
  let x = 0;
  let y = 0;
  let w = w0;
  let h = h0;
  let remSum = total;
  let idx = 0;

  while (idx < list.length) {
    const horiz = w >= h;
    const side = horiz ? h : w;
    const remArea = w * h;
    const first = list[idx]!;
    const row: Array<TreemapInputItem<T>> = [first];
    let rowSum = first.value;
    idx += 1;

    while (idx < list.length) {
      const candidate = list[idx]!;
      const curWorst = worstAspect(row, rowSum, side, remSum, remArea);
      row.push(candidate);
      if (worstAspect(row, rowSum + candidate.value, side, remSum, remArea) <= curWorst) {
        rowSum += candidate.value;
        idx += 1;
      } else {
        row.pop();
        break;
      }
    }

    if (remSum < rowSum) remSum = rowSum;
    const frac = remSum > 0 ? Math.max(0, Math.min(1, rowSum / remSum)) : 0;
    const leaves: Array<TreemapLeaf<T>> = [];

    if (horiz) {
      const stripW = w * frac;
      let cy = y;
      for (const item of row) {
        const weight = item.value / rowSum;
        const itemH = h * weight;
        leaves.push({
          kind: "leaf",
          weight,
          flexGrow: weight * TREEMAP_FLEX_GROW_SCALE,
          item,
          rx: x / w0,
          ry: cy / h0,
          rw: stripW / w0,
          rh: itemH / h0,
        });
        cy += itemH;
      }
      x += stripW;
      w = Math.max(0, w - stripW);
    } else {
      const stripH = h * frac;
      let cx = x;
      for (const item of row) {
        const weight = item.value / rowSum;
        const itemW = w * weight;
        leaves.push({
          kind: "leaf",
          weight,
          flexGrow: weight * TREEMAP_FLEX_GROW_SCALE,
          item,
          rx: cx / w0,
          ry: y / h0,
          rw: itemW / w0,
          rh: stripH / h0,
        });
        cx += itemW;
      }
      y += stripH;
      h = Math.max(0, h - stripH);
    }

    const stripNode: TreemapNode<T> =
      leaves.length === 1
        ? leaves[0]!
        : {
            kind: "split",
            dir: horiz ? "col" : "row",
            weight: 1,
            flexGrow: TREEMAP_FLEX_GROW_SCALE,
            children: leaves,
          };
    strips.push({ dir: horiz ? "row" : "col", rowSum, node: stripNode });
    remSum -= rowSum;
  }

  const suffix = new Array<number>(strips.length);
  let acc = 0;
  for (let i = strips.length - 1; i >= 0; i -= 1) {
    acc += strips[i]!.rowSum;
    suffix[i] = acc;
  }

  function buildSplit(start: number, parentWeight: number): TreemapNode<T> {
    const dir = strips[start]!.dir;
    let end = start + 1;
    while (end < strips.length && strips[end]!.dir === dir) {
      end += 1;
    }
    const groupTotal = suffix[start]!;
    const children: Array<TreemapNode<T>> = [];
    for (let i = start; i < end; i += 1) {
      const strip = strips[i]!;
      strip.node.weight = strip.rowSum / groupTotal;
      children.push(strip.node);
    }
    if (end < strips.length) {
      children.push(buildSplit(end, suffix[end]! / groupTotal));
    }
    if (children.length === 1) {
      children[0]!.weight = parentWeight;
      return children[0]!;
    }
    return {
      kind: "split",
      dir,
      weight: parentWeight,
      flexGrow: parentWeight * TREEMAP_FLEX_GROW_SCALE,
      children,
    };
  }

  return applyFlexGrow(buildSplit(0, 1));
}

/**
 * Layouts known items with an optional unattributed slice pinned to the right edge,
 * matching OpenCode's proportional map geometry.
 */
export function layoutTreemapWithTrailing<T>(
  knownItems: ReadonlyArray<TreemapInputItem<T>>,
  trailingItem: TreemapInputItem<T> | null,
  w0 = TREEMAP_CANON_W,
  h0 = TREEMAP_CANON_H,
): TreemapNode<T> | null {
  const knownSum = knownItems.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  const trailingVal = trailingItem && trailingItem.value > 0 ? trailingItem.value : 0;
  const grandSum = knownSum + trailingVal;
  if (grandSum <= 0) return null;

  const trailingFrac = trailingVal / grandSum;
  const trailingCanonW = w0 * trailingFrac;
  const includeTrailing = trailingItem !== null && trailingCanonW > 2;
  const knownCanonW = includeTrailing ? Math.max(0, w0 - trailingCanonW) : w0;
  const knownFrac = knownCanonW / w0;

  let root = layoutTreemap(knownItems, knownCanonW, h0);
  if (!includeTrailing || trailingItem === null) {
    return root;
  }

  if (root) {
    scaleTreeX(root, knownFrac);
  }

  const trailingLeaf: TreemapLeaf<T> = {
    kind: "leaf",
    weight: root ? trailingFrac : 1,
    flexGrow: (root ? trailingFrac : 1) * TREEMAP_FLEX_GROW_SCALE,
    item: trailingItem,
    rx: root ? knownFrac : 0,
    ry: 0,
    rw: root ? trailingFrac : 1,
    rh: 1,
  };

  if (!root) {
    return applyFlexGrow(trailingLeaf);
  }
  if (root.kind === "split" && root.dir === "row") {
    for (const child of root.children) {
      child.weight *= knownFrac;
    }
    root.children.push(trailingLeaf);
    root.weight = 1;
    return applyFlexGrow(root);
  }

  root.weight = knownFrac;
  return applyFlexGrow({
    kind: "split",
    dir: "row",
    weight: 1,
    flexGrow: TREEMAP_FLEX_GROW_SCALE,
    children: [root, trailingLeaf],
  });
}
