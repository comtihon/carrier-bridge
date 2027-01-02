/** The ways of belts as corner points: what is drawn is also what can be checked. */

export interface Point { x: number; y: number }
export interface Rect extends Point { width: number; height: number }

const CORNER = 14;

/** Without points that do not change the direction. */
export function straightened(points: Point[]): Point[] {
  return points.reduce<Point[]>((kept, point) => {
    const [a, b] = kept.slice(-2);
    if (b && b.x === point.x && b.y === point.y) return kept;
    const onLine = b && ((a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y));
    return [...(onLine ? kept.slice(0, -1) : kept), point];
  }, []);
}

/** Whether a way goes through the inside of a box; along its side is fine. */
export function runsThrough(points: Point[], box: Rect): boolean {
  return points.slice(1).some((b, i) => {
    const a = points[i];
    return Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.width
      && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.height;
  });
}

/** An SVG path along the points, with round corners. */
export function wayPath(points: Point[]): string {
  const towards = (from: Point, to: Point, by: number): Point => {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return { x: from.x + ((to.x - from.x) * by) / length, y: from.y + ((to.y - from.y) * by) / length };
  };
  return points.map((point, i) => {
    const before = points[i - 1];
    const after = points[i + 1];
    if (!before) return `M${point.x},${point.y}`;
    if (!after) return `L${point.x},${point.y}`;
    const reach = (end: Point) => Math.hypot(end.x - point.x, end.y - point.y) / 2;
    const by = Math.min(CORNER, reach(before), reach(after));
    const begin = towards(point, before, by);
    const end = towards(point, after, by);
    return `L${begin.x},${begin.y}Q${point.x},${point.y} ${end.x},${end.y}`;
  }).join("");
}
