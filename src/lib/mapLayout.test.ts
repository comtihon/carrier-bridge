import { describe, expect, it } from "vitest";
import { layoutClusters, layoutTree } from "./mapLayout";

const item = { width: 200, height: 64 };
const heading = { width: 220, height: 84 };

describe("clusters", () => {
  const sizes = [60, 45, 30, 25, 20, 12, 7, 1, 0];
  const clusters = sizes.map((n, c) => ({ id: `c${c}`, items: Array.from({ length: n }, (_, i) => `c${c}-${i}`) }));
  const layout = layoutClusters(clusters, item, heading);

  it("places every item once and leaves out empty clusters", () => {
    expect(new Set(layout.items.map((b) => b.id)).size).toBe(200);
    expect(layout.headings).toHaveLength(8);
  });

  it("never lets two boxes overlap", () => {
    const boxes = [...layout.items.map((b) => ({ ...b, ...item })), ...layout.headings.map((b) => ({ ...b, ...heading }))];
    const overlaps = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).map((b) => [a.id, b.id]));
    expect(overlaps).toEqual([]);
  });

  it("is roughly as wide as a screen", () => {
    const width = Math.max(...layout.items.map((b) => b.x)) + item.width;
    const height = Math.max(...layout.items.map((b) => b.y)) + item.height;
    expect(width / height).toBeGreaterThan(1);
    expect(width / height).toBeLessThan(3);
  });
});

describe("tree", () => {
  const links: Record<string, string[]> = { e1: ["w1", "w2"], e2: ["w2"], e3: [], w1: ["a1"], w2: ["a1", "a2"] };
  const space = (id: string) => (id.startsWith("e") ? 90 : 60);
  const centres = layoutTree(["e1", "e2", "e3"], (id) => links[id] ?? [], space);

  it("places a shared node once, under its first parent, and centres parents", () => {
    expect([...centres.keys()].sort()).toEqual(["a1", "a2", "e1", "e2", "e3", "w1", "w2"]);
    expect(centres.get("e1")).toBe(((centres.get("w1") ?? 0) + (centres.get("w2") ?? 0)) / 2);
    expect(centres.get("w1")).toBe(centres.get("a1"));
  });

  it("keeps the nodes of a column apart", () => {
    for (const column of [["e1", "e2", "e3"], ["w1", "w2"], ["a1", "a2"]]) {
      const at = column.map((id) => centres.get(id) ?? 0);
      at.slice(1).forEach((y, i) => expect(y - at[i]).toBeGreaterThanOrEqual(space(column[0])));
    }
  });

  it("survives a circle", () => {
    expect(layoutTree(["a"], (id) => (id === "a" ? ["b"] : ["a"]), () => 10).size).toBe(2);
  });
});
