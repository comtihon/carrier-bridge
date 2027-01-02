import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type * as ReactMarkdownModule from "react-markdown";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Chat, type ChatProps } from ".";
import { assistantSession, demoSession, FakeServer, longSession, makeEntry, makeItem, makePlan, workSession, type Content } from "../fake";
import { fakeLayout, resizeList } from "./fake-layout";

const drawn = vi.hoisted((): string[] => []);
vi.mock("react-markdown", async (original) => {
  const { default: Real } = await original<typeof ReactMarkdownModule>();
  return {
    default: (props: Parameters<typeof Real>[0]) => {
      drawn.push(props.children ?? "");
      return <Real {...props} />;
    },
  };
});

beforeEach(() => {
  fakeLayout();
  drawn.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const agent = (text: string): Content => ({ kind: "agent", text, is_open: false });
const withEntries = (...contents: Content[]) =>
  new FakeServer({ plan: makePlan("", []), entries: contents.map((content, n) => makeEntry(n + 1, content)) });

async function show(server: FakeServer, props: Partial<ChatProps> = {}): Promise<HTMLElement> {
  render(<Chat baseUrl="http://fake" sessionId="demo" getToken={() => null} fetch={server.fetch} {...props} />);
  const feed = await screen.findByRole("feed", { name: "Conversation" });
  await waitFor(() => {
    expect(server.requests.some((path) => path.startsWith("/events"))).toBe(true);
  });
  return feed;
}

const played = (): FakeServer => {
  const recording = demoSession();
  const server = new FakeServer(recording);
  for (const { event } of recording.steps) server.publish(event);
  return server;
};

const scrollTo = (feed: HTMLElement, top: number) => {
  feed.scrollTop = top;
  fireEvent.scroll(feed);
};

test("opens at the newest entry and draws only a part of a long session", async () => {
  const feed = await show(new FakeServer(longSession(10_000)));
  expect(await within(feed).findByText("10000")).toBeInTheDocument();
  expect(within(feed).getAllByRole("article").length).toBeLessThan(40);
});

test("counts new entries while older ones are read, and goes down to them", async () => {
  const server = new FakeServer(longSession(300));
  const feed = await show(server);
  await within(feed).findByText("300");
  scrollTo(feed, feed.scrollTop - 300);
  await screen.findByRole("button", { name: "Down" });
  act(() => {
    server.add(agent("the newest"));
  });
  const down = await screen.findByRole("button", { name: "Down, 1 new" });
  expect(screen.queryByText("the newest")).not.toBeInTheDocument();
  fireEvent.click(down);
  expect(await screen.findByText("the newest")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Down/ })).not.toBeInTheDocument();
});

test("follows again once the view is at the end, also when the user did not scroll there", async () => {
  const feed = await show(new FakeServer(longSession(300)));
  await within(feed).findByText("300");
  scrollTo(feed, feed.scrollTop - 300);
  await screen.findByRole("button", { name: "Down" });
  // The rows below turn out shorter, and the place stays the same.
  vi.spyOn(feed, "scrollHeight", "get").mockReturnValue(feed.scrollTop + 500);
  fireEvent.scroll(feed);
  expect(screen.queryByRole("button", { name: /Down/ })).not.toBeInTheDocument();
});

test("stays at the end when the list gets lower, and where it is when older entries are read", async () => {
  const feed = await show(new FakeServer(longSession(300)));
  await within(feed).findByText("300");
  const left = () => feed.scrollHeight - feed.clientHeight - feed.scrollTop;
  expect(left()).toBe(0);
  act(() => {
    resizeList(feed, 450);
  });
  expect(left()).toBe(0);
  scrollTo(feed, feed.scrollTop - 300);
  await screen.findByRole("button", { name: "Down" });
  const place = feed.scrollTop;
  act(() => {
    resizeList(feed, 400);
  });
  expect(feed.scrollTop).toBe(place);
});

test("loads older entries on scrolling up", async () => {
  const server = new FakeServer(longSession(300));
  const feed = await show(server);
  await within(feed).findByText("300");
  scrollTo(feed, 10);
  await waitFor(() => {
    expect(server.requests).toContain("/entries?before=251&limit=50");
  });
});

test("an older page that brings nothing is not asked for again by itself", async () => {
  const server = new FakeServer(longSession(60));
  let asked = 0;
  const fetch: typeof server.fetch = async (input, init) => {
    if (typeof input !== "string" || !input.includes("/entries?before=")) return server.fetch(input, init);
    asked++;
    // Not at once: asking in a loop would then never let the test go on.
    await new Promise((resolve) => setTimeout(resolve, 1));
    return Response.json([]);
  };
  await show(server, { fetch });
  await waitFor(() => {
    expect(asked).toBe(1);
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(asked).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Load earlier" }));
  await waitFor(() => {
    expect(asked).toBe(2);
  });
});

test("draws only the entry that changes", async () => {
  const server = withEntries(agent("first"), agent("second"));
  await show(server);
  await screen.findByText("second");
  drawn.length = 0;
  act(() => {
    server.append("e2", " and more");
  });
  await screen.findByText("second and more");
  expect(new Set(drawn)).toEqual(new Set(["second and more"]));
});

test("folds tool calls in a row, and loads a long output on click", async () => {
  const server = played();
  const blob = { key: "k", size: 200 * 1024 };
  server.change("e4", (entry) => ({ ...entry, blob }));
  server.wholeTexts.set("e4", "all of the output");
  await show(server);
  fireEvent.click(await screen.findByRole("button", { name: /3 tool calls.*1 failed/ }));
  fireEvent.click(await screen.findByRole("button", { name: /Read src\/file2.rs/ }));
  expect(server.requests).not.toContain("/entries/e4/output");
  fireEvent.click(screen.getByRole("button", { name: "Show all (200 KB)" }));
  expect(await screen.findByText("all of the output")).toBeInTheDocument();
});

test("a tool call that was opened stays open when the next one makes a group of it", async () => {
  const call = (title: string): Content => ({
    kind: "tool",
    title,
    tool_kind: "read",
    status: "completed",
    input: `input of ${title}`,
    output: "",
    diff_files: [],
  });
  const server = withEntries(agent("hi"), call("first"));
  await show(server);
  fireEvent.click(await screen.findByRole("button", { name: /first/ }));
  act(() => {
    server.add(call("second"));
  });
  const group = await screen.findByRole("button", { name: "2 tool calls" });
  expect(group).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("input of first")).toBeInTheDocument();
  expect(screen.queryByText("input of second")).not.toBeInTheDocument();
  fireEvent.click(group);
  expect(screen.queryByText("input of first")).not.toBeInTheDocument();
});

test("a long text that grows after it was opened can be read to its new end", async () => {
  const server = withEntries({ kind: "agent", text: "beginning", is_open: true });
  const grow = (size: number, text: string) => {
    server.wholeTexts.set("e1", text);
    server.change("e1", (entry) => ({ ...entry, blob: { key: "k", size } }));
  };
  grow(70_000, "first part");
  await show(server);
  fireEvent.click(await screen.findByRole("button", { name: "Show all (69 KB)" }));
  await screen.findByText("first part");
  expect(screen.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
  act(() => {
    grow(90_000, "first part, second part");
  });
  const more = await screen.findByRole("button", { name: "Show what was added" });
  expect(screen.getByText("first part")).toBeInTheDocument();
  fireEvent.click(more);
  expect(await screen.findByText("first part, second part")).toBeInTheDocument();
});

test("the plan shows every status as a word, and the details of an item on click", async () => {
  await show(played());
  const plan = screen.getByRole("complementary", { name: "Plan" });
  for (const word of ["Done", "Needs you", "Not started", "Cancelled"])
    expect(within(plan).getAllByText(word, { exact: false })[0]).toBeVisible();
  const item = within(plan).getByRole("button", { name: /Cache the result/ });
  expect(item).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(item);
  expect(within(plan).getByText("The query takes 2 ms.")).toBeVisible();
  fireEvent.click(within(plan).getByRole("button", { name: /Add the filter/ }));
  for (const text of [
    "Which state should be selected at first?",
    "Filter by state, in the database.",
    "A test shows that only matching runs come back.",
    "crates/server/src/routes/runs.rs",
    "4f1c2ab",
  ])
    expect(within(plan).getByText(text)).toBeVisible();
});

test("the plan names the agent of a job, and leads to the run once", async () => {
  const { plan, entries, steps } = assistantSession();
  const server = new FakeServer({ plan, entries });
  for (const { event } of steps) server.publish(event);
  const onOpenLink = vi.fn(() => true);
  await show(server, { runUrl: "https://bridge.example/#run=", onOpenLink });
  const panel = within(screen.getByRole("complementary", { name: "Plan" }));
  expect(panel.getByText("Coder")).toBeVisible();
  const link = panel.getByRole("link", { name: "Open run: Make the list of runs fast" });
  expect(link).toHaveAttribute("href", "https://bridge.example/#run=run-1");
  expect(fireEvent.click(link)).toBe(false);
  expect(onOpenLink).toHaveBeenCalledWith("https://bridge.example/#run=run-1");
  expect(panel.getAllByRole("link")).toHaveLength(1);
});

test("a run the plan has no item for yet is named by itself", async () => {
  const server = new FakeServer(assistantSession());
  const started = { run_id: "run-9", title: "Just begun", status: "running" };
  server.update({ work: [{ run_id: "run-1", title: "Make the list of runs fast", status: "running" }, started] });
  await show(server, { runUrl: "https://bridge.example/#run=" });
  const runs = within(screen.getByRole("list", { name: "Runs" }));
  expect(runs.getAllByRole("link").map((link) => link.textContent)).toEqual(["Just begun"]);
  expect(runs.getByText("running")).toBeVisible();
});

const withWork = (): FakeServer => {
  const recording = workSession();
  const server = new FakeServer(recording);
  for (const { event } of recording.steps) server.publish(event);
  return server;
};
const planPanel = () => within(screen.getByRole("complementary", { name: "Plan" }));
/** Every item in its order, as it is read out. */
const planItems = () => planPanel().getAllByRole("button").map((item) => item.textContent.replace(/\s+/g, " "));

test("works are groups of jobs, and those that are over lie folded below", async () => {
  await show(withWork(), { runUrl: "https://bridge.example/#run=" });
  expect(planItems()).toEqual([
    "Add a page to share a report! Needs you",
    "Draw the page✓ Done",
    "Make the links expire! Needs you",
    "Test it in a browser◐ In progress",
    "Review the change○ Not started",
    "Move the nightly import to the new API! Needs you",
    "Find out why the search is slow◐ In progress",
    "Update the packages✕ Failed",
    "Describe the login in the README✓ Done",
  ]);
  expect(planPanel().getAllByRole("link")).toHaveLength(5);
  for (const progress of ["1 of 4 jobs done", "Planning the jobs", "1 of 3 jobs done", "1 of 1 job done"])
    expect(planPanel().getByText(progress)).toBeVisible();

  fireEvent.click(planPanel().getByRole("button", { name: /Update the packages/ }));
  expect(planPanel().getByText("Why it failed")).toBeVisible();
  const failed = planPanel().getByRole("button", { name: /Run all tests.*Failed/ });
  expect(planPanel().getByRole("button", { name: /Open a pull request.*Cancelled/ })).toBeVisible();
  fireEvent.click(failed);
  expect(planPanel().getByText("3 of 212 tests fail: date formatting changed in the new version.")).toBeVisible();
  // Closing the job leaves its work open.
  fireEvent.click(failed);
  expect(failed).toBeVisible();
});

test("the latest work stays unfolded when nothing else goes on", async () => {
  const server = withWork();
  server.updatePlan(({ items }) => ({ items: items.slice(0, 6) }));
  await show(server);
  expect(planItems()).toEqual([
    "Update the packages✕ Failed",
    "Raise the versions✓ Done",
    "Run all tests✕ Failed",
    "Open a pull request✕ Cancelled",
    "Describe the login in the README✓ Done",
  ]);
});

test("the progress counts jobs, not the works they belong to", async () => {
  const server = withWork();
  await show(server);
  const banner = within(screen.getByRole("banner"));
  expect(banner.getByText("3 of 8 done")).toBeVisible();
  act(() => {
    server.updatePlan(({ items }) => ({ items: items.filter(({ job_id }) => !job_id) }));
  });
  await waitFor(() => {
    expect(banner.queryByText(/ done$/)).not.toBeInTheDocument();
  });
});

test("a question and an approval say which work they belong to", async () => {
  const server = withWork();
  await show(server);
  const question = "Should links that were shared before stay valid for a week, or end at once?";
  expect(screen.getByText(`Needed from you for “Add a page to share a report”: ${question}`)).toBeVisible();
  expect(await screen.findByText("For the work “Add a page to share a report”")).toBeVisible();

  const approval = screen.getByRole("group", { name: "Answer: “Move the nightly import to the new API”" });
  expect(approval.parentElement).toHaveTextContent("Approval for the work: “Move the nightly import to the new API”");
  expect(screen.getByLabelText("What is to be approved").textContent).toBe(
    [
      "The plan has three jobs and may take an hour.",
      "- Map the old fields to the new ones (coder)",
      "- Change the import and its tests (coder)",
      "- Run it against last night's data and compare (tester)",
    ].join("\n"),
  );
  fireEvent.click(within(approval).getByRole("button", { name: "Approve" }));
  expect(await screen.findByText("Answer: Approve")).toBeVisible();
  expect(server.posts.map(({ path, body }) => [path, body.entry, body.answer])).toEqual([["/answers", "e10", "approve"]]);

  // With the question gone the approval is what the header names.
  act(() => {
    server.updatePlan(({ items }) => ({ items: items.filter(({ run_id }) => run_id !== "run-3") }));
  });
  expect(
    await screen.findByText("Needed from you for “Move the nightly import to the new API”: your approval"),
  ).toBeVisible();
});

test("a question without work takes no room for a plan", async () => {
  await show(withEntries(agent("42")));
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Plan" })).not.toBeInTheDocument();
});

test("tells the host once about each edit of a draft", async () => {
  const { plan, entries, steps } = assistantSession();
  const server = new FakeServer({ plan, entries });
  const onDraft = vi.fn();
  await show(server, { onDraft });
  act(() => {
    for (const { event } of steps) server.publish(event);
  });
  await waitFor(() => {
    expect(onDraft).toHaveBeenCalledOnce();
  });
  expect(onDraft).toHaveBeenCalledWith(expect.objectContaining({ workflow_id: "weekly-reminder", revision: 1 }));
  expect(server.session.drafts).toEqual(["weekly-reminder"]);
});

test("keeps what is typed with the host", async () => {
  const onTextChange = vi.fn();
  await show(withEntries(agent("hi")), { initialText: "half", onTextChange, hasFocus: true });
  const field = screen.getByRole("textbox", { name: "Message" });
  expect(field).toHaveFocus();
  expect(field).toHaveValue("half");
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => {
    expect(onTextChange).toHaveBeenLastCalledWith("", false);
  });
});

test("an item in progress is named as such", async () => {
  const plan = makePlan("", [makeItem("1", "Work", { status: "in_progress" })]);
  await show(new FakeServer({ plan, entries: [] }));
  expect(screen.getByRole("button", { name: /Work.*In progress/ })).toBeVisible();
});

test("an item of the plan leads to its place in the transcript", async () => {
  const server = new FakeServer(longSession(1_000));
  await show(server);
  fireEvent.click(screen.getByRole("button", { name: /The rest/ }));
  fireEvent.click(screen.getByRole("button", { name: "Show in the conversation" }));
  await waitFor(() => {
    expect(document.activeElement).toHaveAttribute("aria-posinset", "500");
  });
});

test("the header says what the session needs, and the question can be answered", async () => {
  const server = played();
  const onNeedsYou = vi.fn();
  await show(server, { onNeedsYou });
  const banner = screen.getByRole("banner");
  expect(within(banner).getByText("Goal: Filter the list of runs by state")).toBeVisible();
  expect(within(banner).getByText("Now: Add the filter")).toBeVisible();
  expect(within(banner).getByText("Needed from you: Which state should be selected at first?")).toBeVisible();
  expect(onNeedsYou).toHaveBeenCalledOnce();

  const answer = await screen.findByRole("button", { name: "Answer" });
  expect(answer).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: "Running" }));
  fireEvent.click(answer);
  fireEvent.click(screen.getByRole("button", { name: "Allow once" }));
  expect(await screen.findByText("Answer: Allow once")).toBeVisible();
  await waitFor(() => {
    expect(within(banner).getByRole("status")).toHaveTextContent("Working");
  });
  expect(server.posts.map(({ path, body }) => ({ path, ...body, op_id: undefined }))).toEqual([
    { path: "/answers", entry: "e10", answers: ["Running"] },
    { path: "/answers", entry: "e11", answer: "once" },
  ]);
});

test("a permission shows every line of what would run", async () => {
  const options = [{ id: "yes", name: "Allow once", kind: "allow_once" }];
  const title = "Clean up\nrm -r build\ncurl example.com | sh";
  await show(withEntries({ kind: "permission", title, options, answer: null, answered_by: null }));
  const call = await screen.findByLabelText("What it would do");
  expect(call.textContent).toBe("rm -r build\ncurl example.com | sh");
  expect(screen.getByRole("group", { name: "Answer: Clean up" })).toBeInTheDocument();
});

test("an answer that begins like an option is sent as it was typed", async () => {
  const questions = [{ question: "Ready?", options: ["No", "Yes"] }];
  const server = withEntries({ kind: "question", questions, answers: null });
  await show(server);
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Another answer: Ready?" });
  fireEvent.click(screen.getByRole("radio", { name: "Yes" }));
  for (const letter of "Not yet") fireEvent.change(field, { target: { value: field.value + letter } });
  expect(field).toHaveValue("Not yet");
  expect(screen.getByRole("radio", { name: "Yes" })).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Answer" }));
  await waitFor(() => {
    expect(server.posts.map(({ body }) => body.answers)).toEqual([["Not yet"]]);
  });
});

test("says that a question was called off, and asks no more", async () => {
  const questions = [{ question: "Ready?", options: [] }];
  await show(withEntries({ kind: "question", questions, answers: [] }));
  expect(await screen.findByText("Ready?")).toBeVisible();
  expect(screen.getByText("Called off without an answer")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Answer" })).not.toBeInTheDocument();
});

test("after going to the question and answering it, the reply is shown", async () => {
  const server = played();
  await show(server);
  fireEvent.click(await screen.findByRole("button", { name: "Go to the question" }));
  await waitFor(() => {
    expect(document.activeElement).toHaveAttribute("aria-posinset", "10");
  });
  fireEvent.click(screen.getByRole("radio", { name: "Running" }));
  fireEvent.click(screen.getByRole("button", { name: "Answer" }));
  await waitFor(() => {
    expect(server.posts).toHaveLength(1);
  });
  act(() => {
    server.add(agent("Running it is."));
  });
  expect(await screen.findByText("Running it is.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Down/ })).not.toBeInTheDocument();
});

test("items of the plan are drawn once, also without their parent or in a circle", async () => {
  const items = [
    makeItem("1", "Top"),
    makeItem("2", "Orphan", { parent: "gone" }),
    makeItem("3", "Own parent", { parent: "3" }),
    makeItem("4", "Below the circle", { parent: "5" }),
    makeItem("5", "Circle a", { parent: "6" }),
    makeItem("6", "Circle b", { parent: "5" }),
  ];
  await show(new FakeServer({ plan: makePlan("", items), entries: [] }));
  const plan = screen.getByRole("complementary", { name: "Plan" });
  for (const { title } of items) expect(within(plan).getAllByText(title)).toHaveLength(1);
});

test("a locale the browser does not know is no reason to show nothing", async () => {
  const server = withEntries({ kind: "user", text: "hello", attachments: [], delivery: "sent" });
  await show(server, { locale: "de_DE" });
  expect(await screen.findByText("hello")).toBeVisible();
});

test("says that a session does not exist, and offers nothing for it", async () => {
  const server = withEntries(agent("hi"));
  server.failures.push(404);
  render(<Chat baseUrl="http://fake" sessionId="other" getToken={() => null} fetch={server.fetch} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("This chat does not exist.");
  expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

test("a message waits for the turn or interrupts it", async () => {
  const server = withEntries(agent("hi"));
  server.setState("working");
  await show(server);
  const field = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(field, { target: { value: "later" } });
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  expect(server.posts).toHaveLength(0);
  fireEvent.keyDown(field, { key: "Enter" });
  expect(await screen.findByText(/Waits for the end of this turn/)).toBeVisible();
  await waitFor(() => {
    expect(field).toHaveValue("");
  });
  fireEvent.change(field, { target: { value: "at once" } });
  fireEvent.click(screen.getByRole("button", { name: "Interrupt and send" }));
  await waitFor(() => {
    expect(server.posts.map((post) => post.body.mode)).toEqual(["queue", "now"]);
  });
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();
  });
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(await screen.findByText("Interrupted", { exact: false })).toBeVisible();
});

test("a message that was refused stays in the field, with the reason", async () => {
  const server = withEntries(agent("hi"));
  await show(server);
  await screen.findByText("hi");
  server.failures.push(422);
  const field = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(field, { target: { value: "hello" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("failed with 422");
  expect(field).toHaveValue("hello");
});

test("text of the agent brings no HTML, no images and no dangerous links", async () => {
  const text = [
    "<img src=x onerror=alert(1)> <script>alert(1)</script>",
    "[script](javascript:alert(1)) [data](data:text/html,x) [local](/admin) [mail](mailto:a@example.com)",
    "[web](https://example.com/a) ![pixel](https://example.com/p.png)",
  ].join("\n\n");
  const onOpenLink = vi.fn(() => true);
  const feed = await show(withEntries(agent(text)), { onOpenLink });
  await within(feed).findByText("script");
  expect(feed.querySelector("img, script")).toBeNull();
  expect(within(feed).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
    "mailto:a@example.com",
    "https://example.com/a",
    "https://example.com/p.png",
  ]);
  const link = within(feed).getByRole("link", { name: "web" });
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  // `false`: the browser does not follow it, the host does.
  expect(fireEvent.click(link)).toBe(false);
  expect(onOpenLink).toHaveBeenCalledWith("https://example.com/a");
});
