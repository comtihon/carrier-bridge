import type { Entry, LiveEvent, Plan } from "../client";
import { ASSISTANT, makeEntry, makeItem, makeJob, makePlan, makeWork, summarize, makeSession, type Content } from "./build";
import type { Recording } from "./server";

const tool = (n: number, more: Partial<Extract<Content, { kind: "tool" }>> = {}): Content => ({
  kind: "tool",
  title: `Read src/file${n}.rs`,
  tool_kind: "read",
  status: "completed",
  input: `src/file${n}.rs`,
  output: `line ${n}\n`.repeat(1 + (n % 7)),
  diff_files: [],
  ...more,
});

function content(n: number): Content {
  const turn = n % 20;
  if (turn === 1) return { kind: "user", text: `Request ${n}: look at part ${n}`, attachments: [], delivery: "sent" };
  if (turn === 2) return { kind: "thought", text: `Thinking about step ${n}.`, is_open: false };
  if (turn === 10) return { kind: "notice", level: "info", text: `Checkpoint ${n}` };
  if (turn === 3 || turn === 11 || turn === 0) {
    const text = `Entry **${n}**.\n\n${"Some words of the answer. ".repeat(1 + (n % 9))}\n\n- first\n- second\n`;
    return { kind: "agent", text, is_open: false };
  }
  return tool(n);
}

/** A session of any length, the same every time: for measuring. */
export function longSession(length: number): Recording {
  const entries = Array.from({ length }, (_, n) => makeEntry(n + 1, content(n + 1)));
  const items = [
    makeItem("1", "Beginning", { status: "done", result: "Done.", first_pos: 1, last_pos: Math.ceil(length / 2) }),
    makeItem("2", "The rest", { status: "in_progress", first_pos: Math.ceil(length / 2) }),
  ];
  return { plan: makePlan(`Go through ${length} entries`, items), entries, steps: [] };
}

/** A short session with everything the chat can show, which ends in a question. */
export function demoSession(): Recording {
  const items = [
    makeItem("1", "Find where runs are listed", {
      status: "done",
      details: "The route and the query behind it.",
      done_when: "Both are named.",
      result: "`list_runs` in `routes/runs.rs`.",
      files: ["crates/server/src/routes/runs.rs"],
      first_pos: 3,
      last_pos: 6,
    }),
    makeItem("2", "Add the filter", {
      status: "in_progress",
      details: "Filter by state, in the database.",
      done_when: "A test shows that only matching runs come back.",
      files: ["crates/server/src/routes/runs.rs"],
      commits: ["4f1c2ab"],
      first_pos: 7,
    }),
    makeItem("3", "Test it", { parent: "2" }),
    makeItem("4", "Cache the result", { status: "cancelled", reason: "The query takes 2 ms." }),
    makeItem("5", "Describe it in the README"),
  ];
  const plan = makePlan("Filter the list of runs by state", items);
  const contents: Content[] = [
    { kind: "user", text: "Let me filter the list of runs by state.", attachments: [], delivery: "sent" },
    { kind: "thought", text: "First find the route, then the query.", is_open: false },
    tool(1, { title: "Search `list_runs`", tool_kind: "search" }),
    tool(2),
    tool(3, { title: "cargo test runs", tool_kind: "execute", status: "failed", output: "1 test failed" }),
    {
      kind: "agent",
      text: "The list comes from `list_runs`, see [the docs](https://example.com/runs).\n\n| State | Runs |\n|---|---|\n| done | 12 |\n| failed | 3 |\n",
      is_open: false,
    },
    tool(4, { title: "Edit runs.rs", tool_kind: "edit", diff_files: ["crates/server/src/routes/runs.rs"] }),
    { kind: "notice", level: "warning", text: "Carrier was restarted. The session goes on." },
  ];
  const entries = contents.map((item, n) => makeEntry(n + 1, item, n < 6 ? "1" : "2"));
  return { plan, entries, steps: demoSteps(plan, entries.length) };
}

function demoSteps(plan: Plan, length: number): Recording["steps"] {
  const answer = makeEntry(length + 1, { kind: "agent", text: "", is_open: true }, "2");
  const words = "The filter is in place. Before I go on I need one decision from you.".split(/(?<= )/);
  let offset = 0;
  const writing = words.map((text, n) => {
    const event: LiveEvent = { event: "append", data: { entry: answer.id, rev: answer.rev + n + 1, offset, text } };
    offset += text.length;
    return { wait: 60, event };
  });
  const finished: Entry = { ...answer, kind: "agent", text: words.join(""), is_open: false, rev: words.length + 2 };
  const text = "Which state should be selected at first?";
  const question = makeEntry(
    length + 2,
    { kind: "question", questions: [{ question: text, options: ["All", "Running"] }], answers: null },
    "2",
  );
  const permission = makeEntry(
    length + 3,
    {
      kind: "permission",
      title: "Run `cargo test`",
      options: [
        { id: "once", name: "Allow once", kind: "allow_once" },
        { id: "no", name: "Reject", kind: "reject_once" },
      ],
      answer: null,
      answered_by: null,
    },
    "2",
  );
  const waiting: Plan = {
    ...plan,
    rev: plan.rev + 1,
    items: plan.items.map((item) => (item.id === "2" ? { ...item, status: "needs_human", question: text } : item)),
  };
  const session = makeSession(waiting, { state: "needs_you", plan_summary: summarize(waiting), rev: 10 });
  return [
    { wait: 500, event: { event: "session", data: makeSession(plan, { state: "working", rev: 5 }) } },
    { wait: 300, event: { event: "entry", data: answer } },
    ...writing,
    { wait: 60, event: { event: "entry", data: finished } },
    { wait: 300, event: { event: "entry", data: question } },
    { wait: 0, event: { event: "entry", data: permission } },
    { wait: 0, event: { event: "plan", data: waiting } },
    { wait: 0, event: { event: "session", data: session } },
  ];
}

/** Work the assistant gave to agents: a plan with who does what and where, a run, and a draft of a workflow. */
export function assistantSession(): Recording {
  const [reader, coder] = [
    { id: "reader", name: "Code reader" },
    { id: "coder", name: "Coder" },
  ];
  const items = [
    makeWork("1", "run-1", "Make the list of runs fast", { status: "in_progress" }),
    makeJob("2", "1", "run-1", "Find the slow query", reader, { status: "done", result: "It reads all runs to count them." }),
    makeJob("3", "1", "run-1", "Make it fast", coder, { status: "in_progress" }),
    makeJob("4", "1", "run-1", "Review the change", reader),
  ];
  const plan = makePlan("The list of runs opens in under a second", items);
  const contents: Content[] = [
    { kind: "user", text: "How many runs failed yesterday?", attachments: [], delivery: "sent" },
    { kind: "agent", text: "**3 of 41** runs failed, all in *Nightly import*.", is_open: false },
    { kind: "user", text: "The list of runs is slow. Make it fast, and remind me weekly.", attachments: [], delivery: "sent" },
    { kind: "agent", text: "I started the work. The reminder is a workflow of its own; I am drafting it.", is_open: false },
  ];
  const entries = contents.map((item, n) => makeEntry(n + 1, item));
  const definition = {
    name: "Weekly reminder",
    steps: [
      { id: "look", type: "llm", name: "Look at the runs", next: "tell" },
      { id: "tell", type: "llm", name: "Tell about slow ones", next: "END" },
    ],
  };
  const session = makeSession(plan, {
    ...ASSISTANT,
    title: "Slow list of runs",
    state: "working",
    work: [{ run_id: "run-1", title: "Make the list of runs fast", status: "running" }],
    rev: 5,
  });
  const draft: LiveEvent = {
    event: "draft",
    data: {
      workflow_id: "weekly-reminder",
      is_new: true,
      revision: 1,
      message: "Look first, then tell",
      changes: [
        { in: "steps", step_id: "look", change: "added" },
        { in: "steps", step_id: "tell", change: "added" },
      ],
      definition,
    },
  };
  return { plan, entries, steps: [{ wait: 0, event: { event: "session", data: session } }, { wait: 300, event: draft }] };
}

/** Several works as carrier tells of them: one each that is done, failed, goes on, asks, and waits for approval. */
export function workSession(): Recording {
  const agents = {
    coder: { id: "coder", name: "Coder" },
    reviewer: { id: "reviewer", name: "Reviewer" },
    tester: { id: "tester", name: "Tester" },
    writer: { id: "writer", name: "Technical writer" },
  };
  const question = "Should links that were shared before stay valid for a week, or end at once?";
  const wanted = [
    "Move the nightly import to the new API",
    "",
    "The plan has three jobs and may take an hour.",
    "- Map the old fields to the new ones (coder)",
    "- Change the import and its tests (coder)",
    "- Run it against last night's data and compare (tester)",
  ].join("\n");
  const items = [
    makeWork("1", "run-1", "Describe the login in the README", {
      status: "done",
      result: "The README has a section on the login: https://git.example/shop/pull/41",
    }),
    makeJob("2", "1", "run-1", "Write the section", agents.writer, { status: "done", result: "Pull request 41." }),
    makeWork("3", "run-2", "Update the packages", { status: "cancelled", reason: "The tests fail with the new versions." }),
    makeJob("4", "3", "run-2", "Raise the versions", agents.coder, { status: "done", result: "12 packages are newer." }),
    makeJob("5", "3", "run-2", "Run all tests", agents.tester, {
      status: "cancelled",
      reason: "failed: 3 of 212 tests fail: date formatting changed in the new version.",
    }),
    makeJob("6", "3", "run-2", "Open a pull request", agents.coder, {
      status: "cancelled",
      reason: "skipped: another job failed or was removed",
    }),
    makeWork("7", "run-3", "Add a page to share a report", { status: "needs_human", question }),
    makeJob("8", "7", "run-3", "Draw the page", agents.coder, { status: "done", result: "The page is there, without its logic." }),
    makeJob("9", "7", "run-3", "Make the links expire", agents.coder, { status: "needs_human", question }),
    makeJob("10", "7", "run-3", "Test it in a browser", agents.tester, { status: "in_progress" }),
    makeJob("11", "7", "run-3", "Review the change", agents.reviewer),
    makeWork("12", "run-4", "Move the nightly import to the new API", { status: "needs_human", question: wanted }),
    makeWork("13", "run-5", "Find out why the search is slow", { status: "in_progress" }),
  ];
  const plan = makePlan("", items);
  const said = (text: string): Content => ({ kind: "agent", text, is_open: false });
  const asked = (text: string): Content => ({ kind: "user", text, attachments: [], delivery: "sent" });
  const contents: [Content, string?][] = [
    [asked("Describe our login in the README, and update the packages.")],
    [said("I started both.")],
    [{ kind: "notice", level: "info", text: 'The work "Describe the login in the README" is done.' }, "1"],
    [said("The README describes the login now, see [pull request 41](https://git.example/shop/pull/41).")],
    [
      {
        kind: "notice",
        level: "error",
        text: 'The work "Update the packages" failed: The tests fail with the new versions.',
      },
      "3",
    ],
    [said("The packages are not updated: three tests fail because dates are formatted differently. Shall I have that fixed?")],
    [asked("Later. Add a page to share a report, move the nightly import to the new API, and find out why the search is slow.")],
    [said("Three works go on now. I tell you what comes of them.")],
    [{ kind: "question", questions: [{ question, options: [] }], answers: null }, "7"],
    [
      {
        kind: "permission",
        title: wanted,
        options: [
          { id: "approve", name: "Approve", kind: "allow_once" },
          { id: "reject", name: "Reject", kind: "reject_once" },
        ],
        answer: null,
        answered_by: null,
      },
      "12",
    ],
  ];
  const entries = contents.map(([content, item], n) => makeEntry(n + 1, content, item));
  const session = makeSession(plan, {
    ...ASSISTANT,
    title: "Login, packages and sharing",
    state: "needs_you",
    open_entries: ["e9", "e10"],
    work: [
      { run_id: "run-1", title: "Describe the login in the README", status: "completed" },
      { run_id: "run-2", title: "Update the packages", status: "failed" },
      { run_id: "run-3", title: "Add a page to share a report", status: "waiting_approval" },
      { run_id: "run-4", title: "Move the nightly import to the new API", status: "waiting_approval" },
      { run_id: "run-5", title: "Find out why the search is slow", status: "running" },
    ],
    rev: 5,
  });
  return { plan, entries, steps: [{ wait: 0, event: { event: "session", data: session } }] };
}
