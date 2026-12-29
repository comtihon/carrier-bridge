/** Places boxes on a canvas: clusters around a heading, and trees from left to right. */

export interface Box { id: string; x: number; y: number }
export interface Size { width: number; height: number }

export interface ClusterLayout {
  headings: Box[];
  items: Box[];
}

const GAP = { x: 28, y: 14, cluster: 90 };

/**
 * Each cluster as a small mind map: the heading in the middle, its items in
 * columns right and left of it. Clusters fill rows, the largest first, so that
 * the whole map is about as wide as a screen. Every item has the same size.
 */
export function layoutClusters(clusters: { id: string; items: string[] }[], item: Size, heading: Size): ClusterLayout {
  const cell = { width: item.width + GAP.x, height: item.height + GAP.y };
  const placed = clusters.filter((c) => c.items.length > 0)
    .sort((a, b) => b.items.length - a.items.length)
    .map((cluster) => {
      const count = cluster.items.length;
      const rows = count <= 3 ? count : Math.ceil(Math.sqrt((count * cell.width) / cell.height / 1.3));
      const columns = Math.ceil(count / rows);
      const left = Math.floor(columns / 2);
      const height = Math.max(rows * cell.height - GAP.y, heading.height);
      const middle = left * cell.width;
      // Right, left, second right, second left: the nearest columns first.
      const items = cluster.items.map((id, i) => {
        const column = Math.floor(i / rows);
        const outward = Math.floor(column / 2);
        const inColumn = Math.min(rows, count - column * rows);
        const top = (height - (inColumn * cell.height - GAP.y)) / 2;
        return {
          id,
          x: column % 2 === 0 ? middle + heading.width + GAP.x + outward * cell.width : middle - (outward + 1) * cell.width,
          y: top + (i % rows) * cell.height,
        };
      });
      return {
        id: cluster.id, items, height, middle,
        width: middle + heading.width + (columns - left) * cell.width,
      };
    });
  const area = placed.reduce((n, c) => n + (c.width + GAP.cluster) * (c.height + GAP.cluster), 0);
  const rowWidth = Math.max(Math.sqrt(area * 1.7), ...placed.map((c) => c.width));

  const result: ClusterLayout = { headings: [], items: [] };
  let x = 0, y = 0, rowHeight = 0;
  for (const cluster of placed) {
    if (x > 0 && x + cluster.width > rowWidth) {
      x = 0;
      y += rowHeight + GAP.cluster;
      rowHeight = 0;
    }
    result.headings.push({ id: cluster.id, x: x + cluster.middle, y: y + (cluster.height - heading.height) / 2 });
    result.items.push(...cluster.items.map((box) => ({ id: box.id, x: x + box.x, y: y + box.y })));
    x += cluster.width + GAP.cluster;
    rowHeight = Math.max(rowHeight, cluster.height);
  }
  return result;
}

/**
 * The vertical centre of every node of a graph drawn in columns from left to
 * right. `space` is the height a node needs, with its gap. One reached from
 * several parents hangs under the first of them; a parent is in the middle of
 * the nodes that hang under it.
 */
export function layoutTree(roots: string[], children: (id: string) => string[], space: (id: string) => number): Map<string, number> {
  const centres = new Map<string, number>();
  let next = 0;
  const place = (id: string): string[] => {
    const top = next;
    centres.set(id, top); // Known from here on, which also ends a circle.
    const own: string[] = [];
    const below: string[] = [];
    for (const child of children(id)) {
      if (centres.has(child)) continue;
      own.push(child);
      below.push(...place(child));
    }
    const spare = space(id) - (next - top);
    if (spare > 0) {
      for (const other of below) centres.set(other, (centres.get(other) ?? 0) + spare / 2);
      next = top + space(id);
    }
    const middle = (of: string | undefined) => (of === undefined ? top + space(id) / 2 : centres.get(of) ?? 0);
    centres.set(id, (middle(own[0]) + middle(own[own.length - 1])) / 2);
    return [id, ...below];
  };
  for (const root of roots) if (!centres.has(root)) place(root);
  return centres;
}
