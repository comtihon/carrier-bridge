import { useState, type ReactNode } from "react";
import type { Plan, PlanItem, Work } from "../client";
import { useChat } from "./host";
import { Link } from "./Link";
import { ITEM } from "./looks";
import { approvalOf, isWork, reasonOf, shownStatus } from "./plan";
import { Status } from "./Status";

interface PlanPanelProps {
  plan: Plan;
  /** The runs that were started for it. */
  work: readonly Work[];
  /** Show this position of the transcript. */
  onShow: (pos: number) => void;
}

export function PlanPanel({ plan, work, onShow }: PlanPanelProps) {
  const [openItems, setOpenItems] = useState<ReadonlySet<string>>(new Set());
  const tops = topItems(plan.items);
  const isOver = (item: PlanItem) => isWork(item) && (item.status === "done" || item.status === "cancelled");
  // What goes on comes first; what is over lies folded below it, the latest on top.
  const first = plan.items.filter((item) => tops.has(item.id) && !isOver(item));
  const over = plan.items.filter((item) => tops.has(item.id) && isOver(item)).reverse();
  const isFolded = (item: PlanItem) => isOver(item) && (first.length > 0 || item !== over[0]) && !openItems.has(item.id);
  const planned = new Set(plan.items.map((item) => item.run_id));
  const unplanned = work.filter(({ run_id }) => !planned.has(run_id));

  const toggle = (id: string) => {
    const next = new Set(openItems);
    if (!next.delete(id)) next.add(id);
    setOpenItems(next);
  };

  const list = (parent: string | null): ReactNode => {
    const items =
      parent === null ? [...first, ...over] : plan.items.filter((item) => item.parent === parent && !tops.has(item.id));
    if (items.length === 0) return null;
    return (
      <ul>
        {items.map((item) => {
          const status = shownStatus(item, work);
          return (
            <li key={item.id}>
              <button
                type="button"
                className="cc-fold cc-item"
                data-status={status}
                aria-expanded={openItems.has(item.id)}
                onClick={() => {
                  toggle(item.id);
                }}
              >
                <span>{item.title}</span>
                <Status look={ITEM[status]} status={status} />
              </button>
              <Worker item={item} jobs={plan.items.filter(({ parent }) => parent === item.id)} />
              {openItems.has(item.id) && <Details item={item} hasFailed={status === "failed"} onShow={onShow} />}
              {!isFolded(item) && list(item.id)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <>
      {unplanned.length > 0 && <Runs work={unplanned} />}
      {list(null)}
    </>
  );
}

/** Runs the plan has no item for: not yet, or because it is full. */
function Runs({ work }: { work: readonly Work[] }) {
  const { runLink } = useChat();
  return (
    <ul className="cc-runs" aria-label="Runs">
      {work.map(({ run_id, title, status }) => (
        <li key={run_id}>
          <Link href={runLink(run_id)}>{title}</Link> <span className="cc-meta">{status.replaceAll("_", " ")}</span>
        </li>
      ))}
    </ul>
  );
}

/** Who works on an item or how far its jobs are, and where that can be watched. */
function Worker({ item, jobs }: { item: PlanItem; jobs: readonly PlanItem[] }) {
  const { runLink } = useChat();
  const { title, agent, run_id } = item;
  // Once is enough for a work: its jobs are in the same run.
  const href = run_id && isWork(item) ? runLink(run_id) : undefined;
  const progress = isWork(item) ? progressOf(item, jobs) : null;
  if (!agent && progress === null && href === undefined) return null;
  return (
    <p className="cc-worker cc-meta">
      {agent && <span>{agent.name}</span>}
      {progress !== null && <span>{progress}</span>}
      {href !== undefined && (
        <Link href={href} label={`Open run: ${title}`}>
          Open run
        </Link>
      )}
    </p>
  );
}

function progressOf({ status }: PlanItem, jobs: readonly PlanItem[]): string | null {
  if (jobs.length === 0) return status === "in_progress" ? "Planning the jobs" : null;
  const done = jobs.filter((job) => job.status === "done").length;
  return `${done} of ${jobs.length} ${jobs.length === 1 ? "job" : "jobs"} done`;
}

/** Where the lists begin: items without a parent here, and one of each circle, so that every item is drawn. */
function topItems(items: readonly PlanItem[]): Set<string> {
  const parents = new Map(items.map(({ id, parent }) => [id, parent]));
  const tops = new Set<string>();
  for (const { id } of items) {
    const passed = new Set<string>();
    let top = id;
    while (!tops.has(top)) {
      passed.add(top);
      const parent = parents.get(top) ?? null;
      if (parent === null || !parents.has(parent) || passed.has(parent)) tops.add(top);
      else top = parent;
    }
  }
  return tops;
}

interface DetailsProps {
  item: PlanItem;
  hasFailed: boolean;
  onShow: (pos: number) => void;
}

function Details({ item, hasFailed, onShow }: DetailsProps) {
  const { first_pos } = item;
  const approval = item.question === null || !isWork(item) ? null : approvalOf(item.title, item.question);
  const texts: [string, string | null][] = [
    approval === null ? ["Question for you", item.question] : ["Waits for your approval", approval],
    ["What is required", item.details],
    ["Done when", item.done_when],
    ["Result", item.result],
    [hasFailed ? "Why it failed" : "Why it was cancelled", reasonOf(item)],
  ];
  const lists: [string, string[]][] = [
    ["Files", item.files],
    ["Commits", item.commits],
  ];
  return (
    <div className="cc-details">
      <dl>
        {texts.map(
          ([name, text]) =>
            text !== null &&
            text !== "" && (
              <div key={name}>
                <dt>{name}</dt>
                <dd className="cc-plain">{text}</dd>
              </div>
            ),
        )}
        {lists.map(
          ([name, values]) =>
            values.length > 0 && (
              <div key={name}>
                <dt>{name}</dt>
                {values.map((value) => (
                  <dd key={value}>
                    <code>{value}</code>
                  </dd>
                ))}
              </div>
            ),
        )}
      </dl>
      {first_pos !== null && (
        <button
          type="button"
          onClick={() => {
            onShow(first_pos);
          }}
        >
          Show in the conversation
        </button>
      )}
    </div>
  );
}
