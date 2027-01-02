/** Chats of more than one person: the list, and what is offered around an open one. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import { FakeChats, JONAS, MIRA, NOOR, PEOPLE, sharedSession, type FakePerson } from "carrier-chat/fake";
import { useChatAvailable } from "@/hooks/useChatSessions";

const signedIn = vi.hoisted(() => ({ token: "mira" }));
vi.mock("@/lib/oidc", async () => ({
  ...await vi.importActual<typeof import("@/lib/oidc")>("@/lib/oidc"),
  getAccessToken: vi.fn(async () => signedIn.token),
}));

import { ChatScreen } from "./ChatScreen";
import { ChatsPanel } from "./ChatsPanel";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let server: FakeChats;
const nothing = () => {};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  server = new FakeChats();
  server.people = PEOPLE;
  server.add("import", sharedSession());
  server.add("mine", sharedSession(), { title: "Jonas' own", visibility: "private", owner: JONAS });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) =>
    String(input).includes("/chat2") ? server.fetch(input, init) : Response.json({ detail: "Not Found" }, { status: 404 })));
});
afterEach(() => vi.unstubAllGlobals());

function Page({ sessionId }: { sessionId: string | null }) {
  const availability = useChatAvailable();
  return (
    <>
      <ChatsPanel me={availability.capabilities?.user_id ?? null} selectedId={sessionId} earlierId={null}
        onOpen={nothing} onNew={nothing} onOpenEarlier={nothing} onOpenDraft={nothing} onClose={nothing} />
      {sessionId && <ChatScreen sessionId={sessionId} availability={availability} isNew={false} onBack={nothing} onPublished={nothing} />}
    </>
  );
}

function showTo({ id }: FakePerson, sessionId: string | null = null) {
  signedIn.token = id;
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Page sessionId={sessionId} /></SWRConfig>);
}
const rows = async () => within(await screen.findByRole("list", { name: "Chats" })).getAllByRole("link");
const toolbar = (name: string) => screen.queryByRole("button", { name });

it("says whose a chat is and who can see it, and filters", async () => {
  showTo(JONAS);
  const [theirs, own] = await rows();
  expect(theirs).toHaveTextContent(/Nightly import.*Team.*from Mira Sand/);
  expect(own).not.toHaveTextContent(/from|Team/);
  const filter = (name: string) => within(screen.getByRole("group", { name: "Which chats" })).getByRole("button", { name });
  expect(filter("All")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(filter("Mine"));
  expect((await rows()).map((row) => row.textContent)).toEqual([expect.stringContaining("Jonas' own")]);
  fireEvent.click(filter("From others"));
  expect((await rows()).map((row) => row.textContent)).toEqual([expect.stringContaining("Nightly import")]);
});

it("has no filter where nobody has shared anything", async () => {
  showTo(MIRA);
  expect(await rows()).toHaveLength(1);
  expect(screen.queryByRole("group", { name: "Which chats" })).toBeNull();
});

it("does not say that a chat needs somebody who may not answer", async () => {
  server.chats.get("import")?.update({ state: "needs_you", open_entries: ["e9"] });
  showTo(NOOR);
  const [row] = await rows();
  expect(row).toHaveTextContent("Needs an answer");
  expect(row).not.toHaveTextContent(/Needed:|Needs you/);
});

it("offers to rename and end a chat only to who manages it", async () => {
  showTo(JONAS, "import");
  await screen.findByRole("heading", { name: "Nightly import" });
  expect(toolbar("Rename")).toBeNull();
  expect(toolbar("End chat")).toBeNull();
});

it("offers both to its owner, and the list follows who can see it", async () => {
  showTo(MIRA, "import");
  await screen.findByRole("heading", { name: "Nightly import" });
  expect(toolbar("Rename")).toBeInTheDocument();
  expect(toolbar("End chat")).toBeInTheDocument();
  act(() => server.chats.get("import")?.update({ visibility: "public", team_id: null }));
  await waitFor(async () => expect((await rows())[0]).toHaveTextContent("Public"));
});

it("a chat that was made private is gone from the list, and nothing is offered for it", async () => {
  showTo(JONAS, "import");
  await screen.findByRole("heading", { name: "Nightly import" });
  act(() => server.chats.get("import")?.update({ visibility: "private", team_id: null }));
  expect(await screen.findByText(/You cannot see this chat any more/)).toBeInTheDocument();
  await waitFor(async () => expect(await rows()).toHaveLength(1));
  expect(screen.queryByRole("link", { name: /Nightly import/ })).toBeNull();
  expect(screen.getByRole("button", { name: "All chats" })).toBeInTheDocument();
});

it("a note that was not sent is still one after a look at another chat", async () => {
  signedIn.token = "mira";
  const page = (sessionId: string | null) =>
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Page sessionId={sessionId} /></SWRConfig>;
  const { rerender } = render(page("import"));
  const skip = () => screen.findByRole("checkbox", { name: "Skip AI reaction" }, { timeout: 5_000 });
  const field = () => screen.getByRole("textbox", { name: "Message" });
  fireEvent.click(await skip());
  fireEvent.change(field(), { target: { value: "Do not tell the AI" } });
  rerender(page(null));
  expect(screen.queryByRole("checkbox")).toBeNull();
  rerender(page("import"));
  expect(await skip()).toBeChecked();
  expect(field()).toHaveValue("Do not tell the AI");
  fireEvent.keyDown(field(), { key: "Enter" });
  await waitFor(() => {
    expect(server.chats.get("import")?.posts).toMatchObject([{ body: { text: "Do not tell the AI", note: true } }]);
  });
});
