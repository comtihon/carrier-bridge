/** The source system a datasource belongs to: detected by carrier, or named in the editor. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import type { DataSourceDefinition } from "@/lib/api";

vi.mock("@/lib/api", async () => ({
  ...await vi.importActual<typeof import("@/lib/api")>("@/lib/api"),
  listConfigKeys: vi.fn(async () => []),
  listServiceIdentities: vi.fn(async () => ({ enabled: false, identities: [], default_identity: null, error: null })),
  listDatasources: vi.fn(async () => []),
  probeDatasource: vi.fn(async () => ({ url_status: "ok", auth_status: "skipped", error: null, discovered: null })),
  updateDatasource: vi.fn(async (_id: string, payload: unknown) => payload),
}));
vi.mock("@/lib/statisticsApi", () => ({ getStatistics: vi.fn() }));

import { ApiError, updateDatasource } from "@/lib/api";
import { getStatistics } from "@/lib/statisticsApi";
import { DatasourceEditor } from "./WorkflowEditor";

const stored = {
  id: "orders", name: "Orders", description: "", kind: "http", base_url: "https://api.example.com",
  auth: { type: "none" }, default_headers: {}, operations: [], can_edit: true,
} as unknown as DataSourceDefinition;

function open(datasource: DataSourceDefinition) {
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <DatasourceEditor datasource={datasource} onSave={() => {}} onClose={() => {}} />
    </SWRConfig>,
  );
}

async function save() {
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(updateDatasource).toHaveBeenCalled());
  return vi.mocked(updateDatasource).mock.calls[0][1];
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getStatistics).mockResolvedValue({
    datasources: [{ id: "orders", cluster: "example.com", cluster_override: null }], clusters: [{ name: "example.com" }, { name: "CRM" }],
  } as never);
});

describe("the system of a datasource", () => {
  it("shows the detected one and saves another", async () => {
    open(stored);
    const field = await screen.findByLabelText("System");
    expect(field).toHaveAttribute("placeholder", "Detected: example.com");
    fireEvent.change(field, { target: { value: " CRM " } });
    expect(await save()).toMatchObject({ cluster: "CRM" });
  });

  it("goes back to the detected one when emptied", async () => {
    open({ ...stored, cluster: "CRM" });
    fireEvent.change(await screen.findByLabelText("System"), { target: { value: "" } });
    expect(await save()).toMatchObject({ cluster: "" });
  });

  it("is not offered, and not sent, with an older backend", async () => {
    vi.mocked(getStatistics).mockRejectedValue(new ApiError(404, "Not Found"));
    open(stored);
    await waitFor(() => expect(getStatistics).toHaveBeenCalled());
    expect(screen.queryByLabelText("System")).toBeNull();
    expect(await save()).not.toHaveProperty("cluster");
  });
});
