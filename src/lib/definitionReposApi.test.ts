import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("./oidc", () => ({ getAccessToken: vi.fn(async () => "tok") }));

import { listDefinitionRepos } from "./api";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("listDefinitionRepos", () => {
  it.each([
    ["carrier's {repos: [...]}", { repos: [{ id: "shared" }] }],
    ["a bare list", [{ id: "shared" }]],
  ])("reads %s", async (_name, body) => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status: 200 }));
    expect(await listDefinitionRepos()).toEqual([{ id: "shared" }]);
  });
});
