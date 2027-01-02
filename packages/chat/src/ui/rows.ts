import type { Entry } from "../client";

type ToolEntry = Extract<Entry, { kind: "tool" }>;

export type Row =
  | { type: "entry"; key: string; entry: Entry; isGrouped: boolean; /** The one before is by the same person. */ goesOn: boolean }
  | { type: "tools"; key: string; entries: readonly ToolEntry[] };

/**
 * Turns entries into rows: tool calls in a row become one, unless it is open.
 *
 * The key of a group stays the same while the window moves over it, although
 * its first entry changes; the reading position depends on that. A row that
 * did not change stays the same object, so it is not drawn again.
 */
export class RowBuilder {
  /** By tool entry. */
  private groups = new Map<string, string>();
  private rows = new Map<string, Row>();

  build(entries: readonly Entry[], open: ReadonlySet<string>): Row[] {
    const groups = new Map<string, string>();
    const rows: Row[] = [];
    for (let at = 0; at < entries.length; at++) {
      const entry = entries[at];
      if (!entry) break;
      if (entry.kind !== "tool") {
        rows.push(this.entryRow(entry.id, entry, false, isSameAuthor(entries[at - 1], entry)));
        continue;
      }
      const run: ToolEntry[] = [];
      for (let next = entries[at]; next?.kind === "tool"; next = entries[at + run.length]) run.push(next);
      at += run.length - 1;
      const known = run.find((tool) => this.groups.has(tool.id));
      const key = (known && this.groups.get(known.id)) ?? `tools-${entry.id}`;
      for (const tool of run) groups.set(tool.id, key);
      if (run.length === 1) {
        rows.push(this.entryRow(key, entry, false));
        continue;
      }
      rows.push(this.toolsRow(key, run));
      if (open.has(key)) rows.push(...run.map((tool) => this.entryRow(tool.id, tool, true)));
    }
    this.groups = groups;
    this.rows = new Map(rows.map((row) => [row.key, row]));
    return rows;
  }

  private entryRow(key: string, entry: Entry, isGrouped: boolean, goesOn = false): Row {
    const old = this.rows.get(key);
    const isSame = old?.type === "entry" && old.entry === entry && old.isGrouped === isGrouped && old.goesOn === goesOn;
    return isSame ? old : { type: "entry", key, entry, isGrouped, goesOn };
  }

  private toolsRow(key: string, entries: readonly ToolEntry[]): Row {
    const old = this.rows.get(key);
    const isSame =
      old?.type === "tools" &&
      old.entries.length === entries.length &&
      old.entries.every((entry, n) => entry === entries[n]);
    return isSame ? old : { type: "tools", key, entries };
  }
}

const isSameAuthor = (before: Entry | undefined, entry: Entry): boolean =>
  before?.kind === "user" && entry.kind === "user" && before.author?.id === entry.author?.id;

/** The row that shows position `pos`; the group when it is folded. */
export function rowOf(rows: readonly Row[], pos: number): number {
  const at = rows.findIndex((row) => row.type === "entry" && row.entry.pos === pos);
  return at >= 0 ? at : rows.findIndex((row) => row.type === "tools" && row.entries.some((entry) => entry.pos === pos));
}
