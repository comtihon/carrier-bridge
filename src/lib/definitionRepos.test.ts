import { describe, it, expect } from "vitest";
import { ApiError } from "./api";
import type { DefinitionRepo, ItemSource } from "./types";
import {
  countsText, isSourceReadOnly, newRepoDraft, repoDraftOf, repoPayload, repoSecretInput, shortCommit,
  sourceHint, sourceSaveErrorMessage, sourceTooltip, validateRepoDraft,
} from "./definitionRepos";

function repo(over: Partial<DefinitionRepo> = {}): DefinitionRepo {
  return {
    id: "shared", name: "Shared", url: "https://git.example.com/org/defs.git", ref: "main", path: "carrier",
    mode: "read_only", visibility: "public", team_id: null, owner_id: null, trusted: false, prune: true,
    enabled: true, poll_interval_s: 300, auth: { kind: "token", username: "x-access-token", token_set: true },
    ...over,
  };
}

describe("repo form payload", () => {
  it("omits an empty secret on edit so the stored one is kept", () => {
    const draft = repoDraftOf(repo());
    expect(validateRepoDraft(draft, repo())).toEqual({});
    const body = repoPayload(draft, false);
    expect(body.auth).toEqual({ kind: "token", username: "x-access-token" });
    expect(body).not.toHaveProperty("id");
  });

  it("sends a replacement secret in the chosen form", () => {
    const base = repoDraftOf(repo());
    expect(repoPayload({ ...base, token: { mode: "value", text: "tok" } }, false).auth)
      .toEqual({ kind: "token", username: "x-access-token", token: { value: "tok" } });
    expect(repoPayload({ ...base, token: { mode: "secret_ref", text: " projects/p/secrets/s " } }, false).auth)
      .toEqual({ kind: "token", username: "x-access-token", token: { secret_ref: "projects/p/secrets/s" } });
    expect(repoPayload({ ...base, token: { mode: "from_config", text: "GIT_TOKEN" } }, false).auth)
      .toEqual({ kind: "token", username: "x-access-token", token: { from_config: "GIT_TOKEN" } });
  });

  it("keeps a typed private key verbatim", () => {
    expect(repoSecretInput({ mode: "value", text: "-----KEY-----\n" })).toEqual({ value: "-----KEY-----\n" });
    expect(repoSecretInput({ mode: "value", text: "   " })).toBeUndefined();
  });

  it("requires a secret that is not stored yet", () => {
    // New repository: nothing stored.
    const fresh = { ...newRepoDraft("u-me"), id: "defs", name: "Defs", url: "git@git.example.com:org/defs.git", authKind: "ssh" as const };
    expect(validateRepoDraft(fresh, null)).toMatchObject({
      privateKey: expect.any(String), knownHosts: expect.any(String),
    });
    // Switching an existing token repository to SSH: no key stored for SSH.
    const switched = { ...repoDraftOf(repo()), authKind: "ssh" as const, knownHosts: "host ssh-ed25519 AAAA" };
    expect(validateRepoDraft(switched, repo())).toHaveProperty("privateKey");
    // SSH with a stored key: empty keeps it.
    const ssh = repo({ auth: { kind: "ssh", private_key_set: true, known_hosts: "host ssh-ed25519 AAAA" } });
    expect(validateRepoDraft(repoDraftOf(ssh), ssh)).toEqual({});
    expect(repoPayload(repoDraftOf(ssh), false).auth).toEqual({ kind: "ssh", known_hosts: "host ssh-ed25519 AAAA" });
  });

  it("validates id, url, path, poll interval and scope", () => {
    const d = {
      ...newRepoDraft(null), id: "Bad_ID", name: "", url: "file:///etc", path: "../up", pollInterval: "30",
      visibility: "team" as const,
    };
    expect(Object.keys(validateRepoDraft(d, null)).sort())
      .toEqual(["id", "name", "path", "pollInterval", "teamId", "url"]);
    expect(validateRepoDraft({ ...d, visibility: "private" }, null)).toHaveProperty("ownerId");
    expect(validateRepoDraft({ ...d, pollInterval: "86401" }, null)).toHaveProperty("pollInterval");
  });

  it("builds a create body with id, defaults and scope", () => {
    const d = { ...newRepoDraft("u-me"), id: "defs", name: " Defs ", url: "https://h.example/o/r.git", path: "./carrier/", visibility: "private" as const };
    expect(validateRepoDraft(d, null)).toEqual({});
    expect(repoPayload(d, true)).toEqual({
      id: "defs", name: "Defs", url: "https://h.example/o/r.git", ref: "main", path: "carrier", mode: "read_only",
      visibility: "private", team_id: null, owner_id: "u-me", trusted: false, prune: true, enabled: true,
      poll_interval_s: 300, auth: { kind: "none" },
    });
  });
});

describe("status and source helpers", () => {
  const ro: ItemSource = { repo_id: "shared", repo_name: "Shared", path: "agents/a.yaml", commit: "0123456789abcdef", mode: "read_only" };
  const rw: ItemSource = { ...ro, mode: "read_write" };

  it("formats commits and counts", () => {
    expect(shortCommit("0123456789abcdef")).toBe("0123456");
    expect(shortCommit(null)).toBe("");
    expect(countsText({ agents: 3, workflows: 1, pools: 0 })).toBe("3 agents · 1 workflow");
    expect(countsText({ agents: 1, scripts: 2 })).toBe("1 agent · 2 scripts");
  });

  it("describes a source", () => {
    expect(sourceTooltip(ro)).toBe("agents/a.yaml@0123456 · read-only");
    expect(isSourceReadOnly(ro)).toBe(true);
    expect(isSourceReadOnly(rw)).toBe(false);
    expect(isSourceReadOnly(null)).toBe(false);
    expect(sourceHint(ro)).toBe("Managed by repository Shared (read-only). Duplicate it to customise.");
    expect(sourceHint(rw)).toBe("Saving commits to repository Shared.");
  });

  it("explains 409 and 502 from saving a read-write item", () => {
    expect(sourceSaveErrorMessage(new ApiError(409, "stale"), rw, "x"))
      .toBe("The file changed in git since the last sync — sync the repository and edit again.");
    expect(sourceSaveErrorMessage(new ApiError(502, "protected branch"), rw, "x"))
      .toBe("Repository Shared refused the change: protected branch");
    expect(sourceSaveErrorMessage(new ApiError(409, "name taken"), null, "x")).toBe("name taken");
    expect(sourceSaveErrorMessage("??", rw, "fallback")).toBe("fallback");
  });
});
