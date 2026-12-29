/** Bringing items back from a backup repository (super admins). */
import { request } from "./api";

export interface RestoreItem {
  /** `agent`, `workflow` or `script`; empty for a file that cannot be read. */
  kind: string;
  id: string;
  name: string;
  path: string;
  action: "create" | "replace" | "same" | "blocked";
  reason: string | null;
  /** A workflow that was on when it was backed up. */
  was_enabled: boolean;
}

export interface RestorePreview {
  commit: string;
  items: RestoreItem[];
}

export interface RestoreResult {
  /** `<kind>:<id>` */
  restored: string[];
  failed: { path: string; error: string }[];
}

const restorePath = (repoId: string) => `/definition-repos/${encodeURIComponent(repoId)}/restore`;

export async function previewRestore(repoId: string): Promise<RestorePreview> {
  return request<RestorePreview>(restorePath(repoId));
}

/** Only what was shown: 409 when git has a newer commit than the preview. */
export async function restoreFromRepo(
  repoId: string, body: { commit: string; items: string[]; enable_workflows: boolean },
): Promise<RestoreResult> {
  return request<RestoreResult>(restorePath(repoId), { method: "POST", body: JSON.stringify(body) });
}
