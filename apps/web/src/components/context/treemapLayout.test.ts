import { describe, expect, it } from "vite-plus/test";

import {
  layoutTreemap,
  layoutTreemapWithTrailing,
  type TreemapLeaf,
  type TreemapNode,
} from "./treemapLayout";

function collectLeaves<T>(node: TreemapNode<T> | null): Array<TreemapLeaf<T>> {
  if (!node) return [];
  if (node.kind === "leaf") return [node];
  return node.children.flatMap((child) => collectLeaves(child));
}

function assertNormalizedWeights<T>(node: TreemapNode<T>): void {
  if (node.kind === "leaf") return;
  const sum = node.children.reduce((acc, child) => acc + child.weight, 0);
  expect(sum).toBeCloseTo(1, 6);
  for (const child of node.children) {
    assertNormalizedWeights(child);
  }
}

describe("treemapLayout", () => {
  it("returns null for empty or zero-value inputs", () => {
    expect(layoutTreemap([])).toBeNull();
    expect(layoutTreemap([{ id: "a", value: 0, data: "a" }])).toBeNull();
  });

  it("partitions the unit square with normalized sibling weights and non-overlapping leaves", () => {
    const root = layoutTreemap([
      { id: "checkpoint", value: 21_000, data: "checkpoint" },
      { id: "skills", value: 9_800, data: "skills" },
      { id: "catalog", value: 6_000, data: "catalog" },
      { id: "thinking", value: 5_000, data: "thinking" },
      { id: "shell", value: 1_400, data: "shell" },
      { id: "system", value: 991, data: "system" },
    ]);

    expect(root).not.toBeNull();
    assertNormalizedWeights(root!);

    const leaves = collectLeaves(root);
    expect(leaves).toHaveLength(6);

    const areaSum = leaves.reduce((sum, leaf) => sum + leaf.rw * leaf.rh, 0);
    expect(areaSum).toBeCloseTo(1, 4);

    // Every leaf stays strictly inside [0, 1] x [0, 1].
    for (const leaf of leaves) {
      expect(leaf.rx).toBeGreaterThanOrEqual(-1e-6);
      expect(leaf.ry).toBeGreaterThanOrEqual(-1e-6);
      expect(leaf.rx + leaf.rw).toBeLessThanOrEqual(1 + 1e-6);
      expect(leaf.ry + leaf.rh).toBeLessThanOrEqual(1 + 1e-6);
    }

    // No pairwise area overlap between leaves.
    for (let i = 0; i < leaves.length; i += 1) {
      for (let j = i + 1; j < leaves.length; j += 1) {
        const a = leaves[i]!;
        const b = leaves[j]!;
        const xOverlap = Math.min(a.rx + a.rw, b.rx + b.rw) - Math.max(a.rx, b.rx);
        const yOverlap = Math.min(a.ry + a.rh, b.ry + b.rh) - Math.max(a.ry, b.ry);
        expect(xOverlap <= 1e-6 || yOverlap <= 1e-6).toBe(true);
      }
    }
  });

  it("pins trailing unattributed item to the right edge with full height", () => {
    const root = layoutTreemapWithTrailing(
      [
        { id: "chat", value: 10_000, data: "chat" },
        { id: "shell", value: 5_000, data: "shell" },
      ],
      { id: "unattributed", value: 5_000, data: "unattributed" },
    );

    expect(root).not.toBeNull();
    assertNormalizedWeights(root!);

    const leaves = collectLeaves(root);
    const trailing = leaves.find((leaf) => leaf.item.id === "unattributed");
    expect(trailing).toBeDefined();
    expect(trailing!.rx).toBeCloseTo(0.75, 4);
    expect(trailing!.rw).toBeCloseTo(0.25, 4);
    expect(trailing!.ry).toBe(0);
    expect(trailing!.rh).toBe(1);
  });
});
