import type { Entry, LiveEvent, Plan } from "../client";
import { ASSISTANT, makeEntry, makeItem, makePlan, summarize, makeSession, type Content } from "./build";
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
  const items = [
    makeItem("1", "Find the slow query", {
      status: "done",
      result: "It reads all runs to count them.",
      agent: { id: "reader", name: "Code reader" },
      run_id: "run-1",
    }),
    makeItem("2", "Make it fast", { status: "in_progress", agent: { id: "coder", name: "Coder" }, run_id: "run-1" }),
    makeItem("3", "Review the change"),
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
