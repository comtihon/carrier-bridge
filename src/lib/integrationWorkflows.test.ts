import { describe, it, expect } from "vitest";
import type { CurrentUser } from "./api";
import {
  canAdminIntegrations, copyNameOf, integrationBadgeLabel, integrationOf, isManagedDefault, visibleWorkflows,
} from "./integrationWorkflows";

const user = (over: Partial<CurrentUser> = {}): CurrentUser =>
  ({ sub: "u", name: "U", is_admin: false, auth_enabled: true, ...over });

const managed = { id: "a", integration: "gbrain", managed_by: "integration:gbrain", default_key: "embed" };
const copy = { id: "b", integration: "gbrain", managed_by: null, default_key: null };
const plain: { id: string; integration?: string | null } = { id: "c" };

describe("integration workflows", () => {
  it("labels defaults and copies", () => {
    expect(integrationBadgeLabel(managed)).toBe("Default · gbrain");
    expect(integrationBadgeLabel(copy)).toBe("Copy · gbrain");
    expect(integrationBadgeLabel(plain)).toBeNull();
    expect(integrationBadgeLabel({ integration: "github" })).toBe("Copy · GitHub");
  });

  it("reads the integration from managed_by when integration is absent", () => {
    expect(integrationOf({ managed_by: "integration:sentry" })).toBe("sentry");
    expect(isManagedDefault({ managed_by: "integration:sentry" })).toBe(true);
    expect(isManagedDefault(copy)).toBe(false);
  });

  it("hides integration workflows from non-admins only", () => {
    const list = [managed, copy, plain];
    expect(visibleWorkflows(list, user())).toEqual([plain]);
    expect(visibleWorkflows(list, user({ is_super_admin: true }))).toEqual(list);
    // Unknown caller: the backend decides.
    expect(visibleWorkflows(list, null)).toEqual(list);
    // No auth on the backend: everyone is admin.
    expect(canAdminIntegrations(user({ auth_enabled: false }))).toBe(true);
  });

  it("names a copy", () => {
    expect(copyNameOf("Embed backfill")).toBe("Embed backfill (copy)");
    expect(copyNameOf("  ")).toBe("Workflow (copy)");
  });
});
