import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Chat, type ChatProps } from ".";
import type { Capabilities, SessionView } from "../client";
import { FakeServer, JONAS, MIRA, NOOR, PEOPLE, sharedSession, type Content, type FakePerson } from "../fake";
import { fakeLayout } from "./fake-layout";

beforeEach(fakeLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const shared = (session: Partial<SessionView> = {}, people: FakePerson[] = PEOPLE): FakeServer => {
  const server = new FakeServer(sharedSession(), session);
  server.people = people;
  return server;
};

/** The chat as this person sees it. */
async function showTo({ id, teams = [] }: FakePerson, server: FakeServer, props: Partial<ChatProps> = {}) {
  const capabilities: Capabilities = { user_id: id, features: ["notes", "authors"], visibility: ["private", "team", "public"], teams };
  const { container } = render(
    <Chat baseUrl="http://fake" sessionId="demo" getToken={() => id} fetch={server.fetch} capabilities={capabilities} {...props} />,
  );
  const view = within(container);
  await view.findByRole("feed");
  await view.findAllByRole("article");
  const field = () => view.getByRole("textbox", { name: "Message" });
  const write = (value: string) => {
    fireEvent.change(field(), { target: { value } });
    fireEvent.keyDown(field(), { key: "Enter" });
  };
  return { ...view, field, write, skip: () => view.getByRole("checkbox", { name: "Skip AI reaction" }) };
}

const question = (answered?: Partial<Extract<Content, { kind: "question" }>>): Content => ({
  kind: "question",
  questions: [{ question: "Which day?", options: ["Monday", "Friday"] }],
  answers: null,
  ...answered,
});
const permission: Content = {
  kind: "permission",
  title: "Delete the file",
  options: [{ id: "yes", name: "Allow once", kind: "allow_once" }],
  answer: null,
  answered_by: null,
};

test("two people see live who wrote what, each their own as today", async () => {
  const server = shared();
  const mira = await showTo(MIRA, server);
  const jonas = await showTo(JONAS, server);
  jonas.write("Shall we run it again?");
  const atMira = await mira.findByText("Shall we run it again?");
  const row = atMira.closest<HTMLElement>("[role=article]");
  expect(row).toHaveAccessibleName("Jonas Feld");
  expect(row && within(row).getByText("Jonas Feld")).toBeVisible();
  expect(row?.querySelector("time")).not.toBeNull();
  const own = (await jonas.findByText("Shall we run it again?")).closest("[role=article]");
  expect(own).toHaveAccessibleName("You");
  expect(own).not.toHaveTextContent("Jonas Feld");
});

test("consecutive messages of one person name them once", async () => {
  const mira = await showTo(MIRA, shared());
  expect(mira.getAllByRole("article", { name: "Jonas Feld" })).toHaveLength(2);
  expect(mira.getAllByText("Jonas Feld")).toHaveLength(1);
});

test("a name is text, and two people with the same one can be told apart", async () => {
  const wrote = (id: string, name: string, text: string): Content => ({
    kind: "user",
    text,
    attachments: [],
    delivery: "sent",
    author: { id, name },
  });
  const server = shared();
  server.add(wrote("u-1111", "Kim Lund", "one"));
  server.add(wrote("u-2222", "Kim Lund", "two"));
  server.add(wrote("u-3", "<b>Bo</b>", "three"));
  const mira = await showTo(MIRA, server);
  for (const name of ["Kim Lund (1111)", "Kim Lund (2222)", "<b>Bo</b>"]) expect(mira.getByText(name)).toBeVisible();
});

test("a note is for the people only, and the tick is gone afterwards", async () => {
  const server = shared({ state: "working" });
  const onMessage = vi.fn();
  server.onMessage = onMessage;
  const mira = await showTo(MIRA, server);
  const jonas = await showTo(JONAS, server);
  expect(mira.field()).toHaveAccessibleDescription("Everybody in this chat sees the answer.");
  expect(mira.getByRole("button", { name: "Interrupt and send" })).toBeVisible();
  fireEvent.click(mira.skip());
  expect(mira.field()).toHaveAccessibleDescription("Only the people in this chat see it. The AI never gets it.");
  expect(mira.queryByRole("button", { name: "Interrupt and send" })).not.toBeInTheDocument();
  expect(mira.getByRole("button", { name: "Stop" })).toBeVisible();
  fireEvent.change(mira.field(), { target: { value: "Lunch?" } });
  fireEvent.click(mira.getByRole("button", { name: "Add note" }));
  const note = (await jonas.findByText("Lunch?")).closest("[role=article]");
  expect(note).toHaveAccessibleName("Mira Sand, note");
  expect(note).toHaveTextContent("Note, not sent to the AI");
  await waitFor(() => {
    expect(mira.skip()).not.toBeChecked();
  });
  expect(mira.field()).toHaveValue("");
  expect(server.posts).toMatchObject([{ path: "/messages", body: { text: "Lunch?", note: true } }]);
  expect(onMessage).not.toHaveBeenCalled();
  mira.write("Go on");
  await waitFor(() => {
    expect(onMessage).toHaveBeenCalledOnce();
  });
  expect(server.posts.at(-1)?.body).not.toHaveProperty("note");
});

test("a note that was refused stays one", async () => {
  const server = shared();
  const mira = await showTo(MIRA, server);
  fireEvent.click(mira.skip());
  server.failures.push(422);
  mira.write("Lunch?");
  expect(await mira.findByRole("alert")).toHaveTextContent("failed with 422");
  expect(mira.skip()).toBeChecked();
  expect(mira.field()).toHaveValue("Lunch?");
});

test("notes work without quota, and not in a closed chat", async () => {
  const server = shared({ state: "out_of_quota" });
  const mira = await showTo(MIRA, server);
  fireEvent.click(mira.skip());
  mira.write("Back at noon");
  expect(await mira.findByText("Back at noon")).toBeVisible();
  act(() => {
    server.setState("closed");
  });
  expect(await mira.findByText("This chat is closed.")).toBeVisible();
  expect(mira.queryByRole("textbox")).not.toBeInTheDocument();
});

test("who may not talk to the AI writes notes only, and is told why", async () => {
  const server = shared();
  const noor = await showTo(NOOR, server);
  expect(noor.skip()).toBeChecked();
  expect(noor.skip()).toBeDisabled();
  expect(noor.getByText("Your role has no access to the assistant.")).toBeVisible();
  noor.write("Just so you know");
  expect(await noor.findByText("Just so you know")).toBeVisible();
  expect(noor.skip()).toBeChecked();
  expect(server.posts).toMatchObject([{ body: { note: true } }]);
});

test("what was typed as a note stays one when its writer may talk to the AI again", async () => {
  const server = shared();
  const noor = await showTo(NOOR, server);
  fireEvent.change(noor.field(), { target: { value: "Do not tell the AI" } });
  server.people = [MIRA, { id: "noor", name: "Noor Amari", teams: NOOR.teams ?? [] }];
  server.hangUp();
  act(() => {
    server.restart();
  });
  await waitFor(() => {
    expect(noor.skip()).toBeEnabled();
  }, { timeout: 4_000 });
  expect(noor.skip()).toBeChecked();
  fireEvent.keyDown(noor.field(), { key: "Enter" });
  await waitFor(() => {
    expect(server.posts).toMatchObject([{ body: { note: true } }]);
  });
});

test("a note that was not sent is still one when the chat is opened again", async () => {
  const server = shared();
  const kept = vi.fn();
  const before = await showTo(MIRA, server, { onTextChange: kept });
  fireEvent.change(before.field(), { target: { value: "Do not tell the AI" } });
  fireEvent.click(before.skip());
  expect(kept).toHaveBeenLastCalledWith("Do not tell the AI", true);
  cleanup();

  const mira = await showTo(MIRA, server, { initialText: "Do not tell the AI", isInitialNote: true, onTextChange: kept });
  expect(mira.skip()).toBeChecked();
  fireEvent.keyDown(mira.field(), { key: "Enter" });
  await waitFor(() => {
    expect(server.posts).toMatchObject([{ body: { text: "Do not tell the AI", note: true } }]);
  });
  await waitFor(() => {
    expect(kept).toHaveBeenLastCalledWith("", false);
  });
});

test("a note does not go to the AI because the chat was made private, only when it is unticked", async () => {
  const server = shared();
  const mira = await showTo(MIRA, server);
  fireEvent.click(mira.skip());
  fireEvent.change(mira.field(), { target: { value: "Do not tell" } });
  act(() => {
    server.update({ visibility: "private" });
  });
  await waitFor(() => {
    expect(mira.field()).toHaveAccessibleDescription(/this chat has no notes now/);
  });
  mira.write("Do not tell the AI");
  expect(mira.getByRole("button", { name: "Add note" })).toBeDisabled();
  expect(server.posts).toHaveLength(0);
  fireEvent.click(mira.skip());
  expect(mira.queryByRole("checkbox")).not.toBeInTheDocument();
  fireEvent.click(mira.getByRole("button", { name: "Send" }));
  await waitFor(() => {
    expect(server.posts).toHaveLength(1);
  });
  expect(server.posts[0]?.body).not.toHaveProperty("note");
});

test("what is typed while a note is on its way is a note as well", async () => {
  const server = shared();
  const fetch: typeof server.fetch = async (input, init) => {
    if (init?.method === "POST") await new Promise((resolve) => setTimeout(resolve, 100));
    return server.fetch(input, init);
  };
  const mira = await showTo(MIRA, server, { fetch });
  fireEvent.click(mira.skip());
  mira.write("Lunch?");
  fireEvent.change(mira.field(), { target: { value: "Lunch? Not for the AI" } });
  expect(await mira.findByText("Lunch?", { selector: "article *, [role=article] *" })).toBeVisible();
  await waitFor(() => {
    expect(mira.getByRole("button", { name: "Add note" })).toBeEnabled();
  });
  expect(mira.skip()).toBeChecked();
});

test("who may only read has no field, but the reason", async () => {
  const reader = { ...NOOR, isReader: true };
  const noor = await showTo(reader, shared({}, [MIRA, reader]));
  expect(noor.queryByRole("textbox")).not.toBeInTheDocument();
  expect(noor.getByText("Your role has no access to the assistant.")).toBeVisible();
});

test("a private chat has no notes and nothing to say about who sees the answer", async () => {
  const mira = await showTo(MIRA, shared({ visibility: "private" }));
  expect(mira.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(mira.queryByText(/Everybody in this chat/)).not.toBeInTheDocument();
});

test("everybody sees who has answered", async () => {
  const server = shared();
  server.entries = [];
  server.add(question());
  const mira = await showTo(MIRA, server);
  const jonas = await showTo(JONAS, server);
  fireEvent.click(jonas.getByRole("radio", { name: "Friday" }));
  fireEvent.click(jonas.getByRole("button", { name: "Answer" }));
  const answered = (view: typeof mira) => view.findByText("Answered by", { exact: false });
  expect(await answered(mira)).toHaveTextContent("Answered by Jonas Feld");
  expect(await answered(jonas)).toHaveTextContent("Answered by you");
});

test.each([
  ["a permission", permission, "Allow once"],
  ["a question", question(), "Answer"],
])("the second answer to %s is told who was first, and not as a failure", async (_, content, button) => {
  const server = shared();
  const { id } = server.add(content);
  const jonas = await showTo(JONAS, server);
  // Answered, and this page has not heard of it yet.
  server.skip(() => {
    const answered_by = { id: MIRA.id, name: MIRA.name };
    server.change(id, (entry) => {
      if (entry.kind === "permission") return { ...entry, answer: "yes", answered_by };
      return entry.kind === "question" ? { ...entry, answers: ["Monday"], answered_by } : entry;
    });
  });
  if (content.kind === "question") fireEvent.click(jonas.getByRole("radio", { name: "Friday" }));
  fireEvent.click(jonas.getByRole("button", { name: button }));
  expect(await jonas.findByText("Your answer was not used: Mira Sand has already answered")).toBeVisible();
  expect(jonas.queryByRole("alert")).not.toBeInTheDocument();
});

test("who may not talk to the AI cannot answer it either, and is not asked to", async () => {
  const server = shared({ state: "needs_you" });
  server.add(question());
  server.add(permission);
  const onNeedsYou = vi.fn();
  const noor = await showTo(NOOR, server, { onNeedsYou });
  for (const name of ["Answer", "Allow once"]) expect(noor.getByRole("button", { name })).toBeDisabled();
  expect(noor.getByRole("radio", { name: "Monday" })).toBeDisabled();
  expect(noor.getAllByText("You cannot answer this. Your role has no access to the assistant.")).toHaveLength(2);
  expect(noor.getByText("Needed: an answer")).toBeVisible();
  expect(noor.queryByText(/Needs you/)).not.toBeInTheDocument();
  expect(onNeedsYou).not.toHaveBeenCalled();
});

test("the owner opens the chat further only after hearing what that means", async () => {
  const server = shared({ visibility: "private", team_id: null });
  const onSessionChanged = vi.fn();
  const mira = await showTo(MIRA, server, { onSessionChanged });
  fireEvent.click(mira.getByRole("button", { name: "Who can see it: Private. Change" }));
  const dialog = within(mira.getByRole("dialog", { name: "Who can see this chat" }));
  const choose = (value: string) => fireEvent.change(dialog.getByRole("combobox", { name: "Who can see it" }), { target: { value } });
  expect(dialog.getByRole("button", { name: "Make it private" })).toBeDisabled();
  choose("public");
  expect(dialog.getByText("They can read the whole conversation so far, including what tools returned.")).toBeVisible();
  choose("team");
  fireEvent.change(dialog.getByRole("combobox", { name: "Which team" }), { target: { value: "team-docs" } });
  expect(server.session.visibility).toBe("private");
  fireEvent.click(dialog.getByRole("button", { name: "Open it to the team" }));
  expect(await mira.findByRole("button", { name: "Who can see it: Team Docs. Change" })).toBeVisible();
  expect(mira.queryByRole("dialog")).not.toBeInTheDocument();
  expect(server.session).toMatchObject({ visibility: "team", team_id: "team-docs" });
  expect(onSessionChanged).toHaveBeenLastCalledWith(expect.objectContaining({ visibility: "team" }));
});

test("others see who it is open to and whose it is, and cannot change that", async () => {
  const jonas = await showTo(JONAS, shared());
  const banner = within(jonas.getByRole("banner"));
  expect(banner.getByText("Team Tools")).toBeVisible();
  expect(banner.getByText("Mira Sand")).toBeVisible();
  expect(banner.queryByRole("button")).not.toBeInTheDocument();
});

test("a refused change is told in the dialog, and nothing has changed", async () => {
  const server = shared();
  const mira = await showTo(MIRA, server);
  fireEvent.click(mira.getByRole("button", { name: /^Who can see it/ }));
  const dialog = within(mira.getByRole("dialog"));
  fireEvent.change(dialog.getByRole("combobox", { name: "Who can see it" }), { target: { value: "public" } });
  server.failures.push(403);
  fireEvent.click(dialog.getByRole("button", { name: "Make it public" }));
  expect(await dialog.findByRole("alert")).toHaveTextContent("failed with 403");
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(mira.getByRole("button", { name: "Who can see it: Team Tools. Change" })).toBeVisible();
});

test("made private, the others lose it: one sentence, no more requests, and what was typed can be copied", async () => {
  const server = shared();
  const onLost = vi.fn();
  const mira = await showTo(MIRA, server);
  const jonas = await showTo(JONAS, server, { onLost });
  fireEvent.change(jonas.field(), { target: { value: "Half a thought" } });
  fireEvent.click(mira.getByRole("button", { name: /^Who can see it/ }));
  const dialog = within(mira.getByRole("dialog"));
  fireEvent.change(dialog.getByRole("combobox", { name: "Who can see it" }), { target: { value: "private" } });
  expect(dialog.getByText(/^The others lose this chat at once/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Make it private" }));

  expect(await jonas.findByRole("alert")).toHaveTextContent("You cannot see this chat any more. It was made private, or it is gone.");
  expect(jonas.field()).toHaveValue("Half a thought");
  expect(jonas.field()).toHaveAttribute("readonly");
  expect(jonas.field()).toHaveAccessibleDescription("This was not sent. You can still copy it.");
  for (const role of ["feed", "button", "banner"]) expect(jonas.queryByRole(role)).not.toBeInTheDocument();
  expect(onLost).toHaveBeenCalledOnce();
  const asked = server.requests.length;
  await act(() => new Promise((resolve) => setTimeout(resolve, 1_500)));
  expect(server.requests).toHaveLength(asked);
  expect(mira.getByRole("feed")).toBeVisible();
});

test("with an older carrier nothing of this is there", async () => {
  const contents: Content[] = [
    { kind: "user", text: "hello", attachments: [], delivery: "sent" },
    { kind: "permission", title: "x", options: [], answer: "yes", answered_by: "some-id" },
  ];
  const server = new FakeServer({ plan: sharedSession().plan, entries: [] }, { visibility: "private" });
  for (const content of contents) server.add(content);
  const capabilities = { user_id: "me", features: ["assistant"], visibility: ["private" as const] };
  render(<Chat baseUrl="http://fake" sessionId="demo" getToken={() => null} fetch={server.fetch} capabilities={capabilities} />);
  expect(await screen.findByRole("article", { name: "You" })).toHaveTextContent("hello");
  expect(screen.queryByText(/Answered by|some-id|Private|Everybody/)).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Send"]);
  expect(screen.getByRole("textbox", { name: "Message" })).not.toHaveAccessibleDescription();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "more" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => {
    expect(server.posts.map(({ body }) => Object.keys(body))).toEqual([["op_id", "text", "attachments", "mode"]]);
  });
});
