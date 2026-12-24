/** Reads proposed and checked changes out of step results, whose shape an older or newer backend may vary. */

export interface ChangeEdit { path: string; find: string; replace: string; all: boolean }
export interface ProposedChange { reason: string; edits: ChangeEdit[] }
export interface ChangeVerdict { status: string; reason: string; diff: string }

type Json = Record<string, unknown>;

function object(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null;
}

function text(value: unknown): string {
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join("\n");
  return typeof value === "string" ? value : "";
}

/** The verdict in the result of a `check_change` or `commit_change` step. */
export function changeVerdict(value: unknown): ChangeVerdict | null {
  const record = object(value);
  if (record?.operation !== "check_change" && record?.operation !== "commit_change") return null;
  const result = object(record.result);
  if (!result || typeof result.status !== "string") return null;
  return { status: result.status, reason: text(result.reason), diff: text(result.diff) };
}

/** The `proposed_change` in the result of a `dynamic` step. */
export function proposedChange(value: unknown): ProposedChange | null {
  const change = object(object(value)?.proposed_change);
  if (!change || !Array.isArray(change.edits)) return null;
  const edits = change.edits.map(object).filter((edit) => edit !== null).map((edit) => ({
    path: text(edit.path), find: text(edit.find), replace: text(edit.replace), all: edit.all === true,
  }));
  return { reason: text(change.reason), edits };
}

/** An edit as the lines it takes away and puts in. */
export function editDiff(edit: ChangeEdit): string {
  const lines = (sign: string, part: string) => (part ? part.replace(/\n$/, "").split("\n").map((line) => `${sign}${line}`) : []);
  return [...lines("-", edit.find), ...lines("+", edit.replace)].join("\n");
}
