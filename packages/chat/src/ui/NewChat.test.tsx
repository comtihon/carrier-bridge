import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { NewChat, type NewChatProps } from ".";
import { FakeChats } from "../fake";

const begins = (chats: FakeChats) => chats.sent("POST", "/chat2/sessions").map(({ body }) => body);

function show(chats: FakeChats, props: Partial<NewChatProps> = {}) {
  const onBegun = vi.fn();
  const host = { baseUrl: "http://fake/chat2", getToken: () => null, fetch: chats.fetch };
  render(<NewChat {...host} onBegun={onBegun} {...props} />);
  const field = screen.getByRole("textbox", { name: "Message" });
  const write = (value: string) => {
    fireEvent.change(field, { target: { value } });
    fireEvent.keyDown(field, { key: "Enter" });
  };
  return { onBegun, field, write };
}

test("begins with the first message, and asks for nothing else", async () => {
  const chats = new FakeChats();
  const { field, write, onBegun } = show(chats, { visibilities: ["private"] });
  expect(field).toHaveFocus();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  write("  ");
  expect(chats.requests).toHaveLength(0);
  write("How many runs failed?");
  await waitFor(() => {
    expect(onBegun).toHaveBeenCalledOnce();
  });
  expect(begins(chats)).toEqual([{ op_id: expect.stringMatching(/^\w{32}$/) as string, visibility: "private" }]);
  const chat = chats.chats.get("new-1");
  expect(chat?.posts.map(({ path, body }) => [path, body.text])).toEqual([["/messages", "How many runs failed?"]]);
  expect(chat?.session.title).toBe("How many runs failed?");
});

test("offers who may see it, only as far as the backend allows", async () => {
  const chats = new FakeChats();
  const { write, onBegun } = show(chats, { visibilities: ["private", "team"] });
  const choice = screen.getByRole("combobox", { name: "Who can see it" });
  expect(choice).toHaveDisplayValue("Private");
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Private", "Team"]);
  fireEvent.change(choice, { target: { value: "team" } });
  write("hello");
  await waitFor(() => {
    expect(onBegun).toHaveBeenCalledOnce();
  });
  expect(begins(chats)).toMatchObject([{ visibility: "team" }]);
});

const TEAMS = [
  { id: "t1", name: "Tools" },
  { id: "t2", name: "Docs" },
];

test("says what the choice means, and asks which team only when there is more than one", async () => {
  const chats = new FakeChats();
  const { write, onBegun } = show(chats, { visibilities: ["private", "team", "public"], teams: TEAMS });
  const choice = screen.getByRole("combobox", { name: "Who can see it" });
  const choose = (value: string) => fireEvent.change(choice, { target: { value } });
  expect(choice).toHaveAccessibleDescription("Only you can read it and write in it.");
  expect(screen.queryByRole("combobox", { name: "Which team" })).not.toBeInTheDocument();
  choose("public");
  expect(choice).toHaveAccessibleDescription("Everybody who can sign in here can read it and write in it.");
  choose("team");
  expect(choice).toHaveAccessibleDescription("Everybody in the team Tools can read it and write in it.");
  fireEvent.change(screen.getByRole("combobox", { name: "Which team" }), { target: { value: "t2" } });
  expect(choice).toHaveAccessibleDescription("Everybody in the team Docs can read it and write in it.");
  write("hello");
  await waitFor(() => {
    expect(onBegun).toHaveBeenCalledOnce();
  });
  expect(begins(chats)).toMatchObject([{ visibility: "team", team_id: "t2" }]);
});

test("with one team there is no question which", async () => {
  const chats = new FakeChats();
  const { write, onBegun } = show(chats, { visibilities: ["private", "team"], teams: TEAMS.slice(0, 1) });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "team" } });
  expect(screen.getAllByRole("combobox")).toHaveLength(1);
  write("hello");
  await waitFor(() => {
    expect(onBegun).toHaveBeenCalledOnce();
  });
  expect(begins(chats)).toMatchObject([{ visibility: "team", team_id: "t1" }]);
});

test("a session whose message was refused is not begun a second time", async () => {
  const chats = new FakeChats();
  chats.onBegin = (chat) => {
    chat.failures.push(422);
  };
  const { field, write, onBegun } = show(chats);
  write("hello");
  expect(await screen.findByRole("alert")).toHaveTextContent("failed with 422");
  expect(field).toHaveValue("hello");
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => {
    expect(onBegun).toHaveBeenCalledOnce();
  });
  expect(begins(chats)).toHaveLength(1);
  expect(chats.chats.get("new-1")?.entries).toHaveLength(1);
});

test("a lost answer begins one session, and a refusal is told", async () => {
  const chats = new FakeChats();
  chats.beginFailures.push(403, "lost");
  const { write, onBegun } = show(chats);
  write("hello");
  expect(await screen.findByRole("alert")).toHaveTextContent("refused with 403");
  write("hello");
  // It is asked again after a second.
  await waitFor(
    () => {
      expect(onBegun).toHaveBeenCalledOnce();
    },
    { timeout: 4_000 },
  );
  expect(begins(chats)).toHaveLength(3);
  expect(chats.chats.size).toBe(1);
});

test("an answer that breaks off begins no second session", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
  try {
    const chats = new FakeChats();
    chats.beginFailures.push("cut", "cut", "cut");
    const { write, onBegun } = show(chats);
    write("hello");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await screen.findByRole("alert")).toHaveTextContent("network error");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => {
      expect(onBegun).toHaveBeenCalledOnce();
    });
    expect(chats.chats.size).toBe(1);
    expect(new Set(begins(chats).map((body) => body?.op_id)).size).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

const examples = () => within(screen.getByRole("list", { name: "Examples" })).getAllByRole("button");

test("an example fills the field and is not sent", () => {
  const chats = new FakeChats();
  const onTextChange = vi.fn();
  const { field } = show(chats, { canWork: true, onTextChange });
  const example = examples().at(-1);
  if (!example) throw new Error("no example");
  field.blur();
  fireEvent.click(example);
  expect(field).toHaveValue(example.textContent);
  expect(field).toHaveFocus();
  expect(onTextChange).toHaveBeenLastCalledWith(example.textContent, false);
  expect(chats.requests).toHaveLength(0);
  // Nothing that is written can be replaced by one.
  expect(screen.queryByRole("list", { name: "Examples" })).not.toBeInTheDocument();
  fireEvent.change(field, { target: { value: "" } });
  expect(examples()).toHaveLength(3);
});

test("an example of work is there only where the assistant can have it done", () => {
  show(new FakeChats());
  expect(examples().map((example) => example.textContent)).toEqual([
    "Which runs failed this week, and why?",
    "What do my workflows do?",
  ]);
  expect(screen.queryByText(/finds the agents/)).not.toBeInTheDocument();
});

test("who may see it stays as it is while the chat may have begun unheard", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
  try {
    const chats = new FakeChats();
    // The last one says nothing about the first.
    chats.beginFailures.push("lost", 503, 401);
    const { write, onBegun } = show(chats, { visibilities: ["private", "team"] });
    const choice = screen.getByRole("combobox", { name: "Who can see it" });
    fireEvent.change(choice, { target: { value: "team" } });
    write("hello");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await screen.findByRole("alert")).toHaveTextContent("refused with 401");
    expect(choice).toBeDisabled();
    expect(choice).toHaveDisplayValue("Team");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => {
      expect(onBegun).toHaveBeenCalledOnce();
    });
    expect(chats.chats.size).toBe(1);
    expect(new Set(begins(chats).map((body) => body?.op_id)).size).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

test.each([401, 422])("after a %i nothing has begun, and who may see it can be chosen again", async (status) => {
  const chats = new FakeChats();
  chats.beginFailures.push(status);
  const { write, onBegun } = show(chats, { visibilities: ["private", "team"] });
  const choice = screen.getByRole("combobox", { name: "Who can see it" });
  fireEvent.change(choice, { target: { value: "team" } });
  write("hello");
  expect(await screen.findByRole("alert")).toHaveTextContent(`refused with ${status}`);
  expect(choice).toBeEnabled();
  fireEvent.change(choice, { target: { value: "private" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => {
    expect(onBegun).toHaveBeenCalledOnce();
  });
  expect(begins(chats)).toMatchObject([{ visibility: "team" }, { visibility: "private" }]);
  expect(chats.chats.size).toBe(1);
});

test("gives the host what is typed, to have it back later", () => {
  const onTextChange = vi.fn();
  const { field } = show(new FakeChats(), { initialText: "half a", onTextChange });
  expect(field).toHaveValue("half a");
  fireEvent.change(field, { target: { value: "half a message" } });
  expect(onTextChange).toHaveBeenLastCalledWith("half a message", false);
});
