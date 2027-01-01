const SAFE = new Set(["http:", "https:", "mailto:"]);

/**
 * The address, when it is one an agent may link to. Relative ones are refused
 * as well: they would lead into the page of the host.
 */
export function safeLink(href: string): string | null {
  try {
    return SAFE.has(new URL(href).protocol) ? href : null;
  } catch {
    return null;
  }
}
