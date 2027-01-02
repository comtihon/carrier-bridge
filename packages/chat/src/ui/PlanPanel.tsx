import { useState, type ReactNode } from "react";
import type { Plan, PlanItem, Work } from "../client";
import { useChat } from "./host";
import { Link } from "./Link";
import { ITEM } from "./looks";
import { Status } from "./Status";

interface PlanPanelProps {
  plan: Plan;
  /** The runs that were started for it. */
  work: readonly Work[];
  /** Show this position of the transcript. */
  onShow: (pos: number) => void;
}

export function PlanPanel({ plan, work, onShow }: PlanPanelProps) {
  const [openItem, setOpenItem] = useState<string | null>(null);
  const tops = topItems(plan.items);

  const list = (parent: string | null): ReactNode => {
    const items = plan.items.filter((item) =>
      parent === null ? tops.has(item.id) : item.parent === parent && !tops.has(item.id),
    );
    if (items.length === 0) return null;
    return (
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="cc-fold cc-item"
              data-status={item.status}
              aria-expanded={openItem === item.id}
              onClick={() => {
                setOpenItem(openItem === item.id ? null : item.id);
              }}
            >
              <span>{item.title}</span>
              <Status look={ITEM[item.status]} status={item.status} />
            </button>
            <Worker item={item} />
            {openItem === item.id && <Details item={item} onShow={onShow} />}
            {list(item.id)}
          </li>
        ))}
      </ul>
    );
  };

  return (
    <>
      {work.length > 0 && <Runs work={work} />}
      {list(null)}
    </>
  );
}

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

/** Who works on an item, and where that can be watched. */
function Worker({ item: { title, agent, run_id } }: { item: PlanItem }) {
  const { runLink } = useChat();
  const href = run_id ? runLink(run_id) : undefined;
  if (!agent && href === undefined) return null;
  return (
    <p className="cc-worker cc-meta">
      {agent && <span>{agent.name}</span>}
      {href !== undefined && (
        <Link href={href} label={`Open run: ${title}`}>
          Open run
        </Link>
      )}
    </p>
  );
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

function Details({ item, onShow }: { item: PlanItem; onShow: (pos: number) => void }) {
  const { first_pos } = item;
  const texts: [string, string | null][] = [
    ["Question for you", item.question],
    ["What is required", item.details],
    ["Done when", item.done_when],
    ["Result", item.result],
    ["Why it was cancelled", item.reason],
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
