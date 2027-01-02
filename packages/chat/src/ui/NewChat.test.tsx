import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

test("gives the host what is typed, to have it back later", () => {
  const onTextChange = vi.fn();
  const { field } = show(new FakeChats(), { initialText: "half a", onTextChange });
  expect(field).toHaveValue("half a");
  fireEvent.change(field, { target: { value: "half a message" } });
  expect(onTextChange).toHaveBeenLastCalledWith("half a message");
});
