/** Step types that fail the run on an error unless their `ignore_errors` is set, and get the shared checkbox for it. */
const TYPES = new Set(["llm", "python", "data_source", "workflow", "http_call"]);

export function canIgnoreErrors(type: string): boolean {
  return TYPES.has(type);
}

/** A switch as the backend reads it: null and "" are "not set". */
function choice(value: unknown): boolean | undefined {
  return value === undefined || value === null || value === "" ? undefined : Boolean(value);
}

/**
 * Whether a stored step goes on after an error; undefined when it does not say.
 * `python` has an older spelling, `fail_on_error: false`, which `ignore_errors` overrules.
 */
export function readIgnoreErrors(step: Record<string, unknown>): boolean | undefined {
  if (step.type !== "python") return step.ignore_errors as boolean | undefined;
  return choice(step.ignore_errors) ?? (choice(step.fail_on_error) === false ? true : undefined);
}
