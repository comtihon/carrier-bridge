import { useState, type ReactNode } from "react";
import type { Plan, PlanItem } from "../client";
import { ITEM } from "./looks";
import { Status } from "./Status";

interface PlanPanelProps {
  plan: Plan;
  /** Show this position of the transcript. */
  onShow: (pos: number) => void;
}

export function PlanPanel({ plan, onShow }: PlanPanelProps) {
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
            {openItem === item.id && <Details item={item} onShow={onShow} />}
            {list(item.id)}
          </li>
        ))}
      </ul>
    );
  };

  if (plan.items.length === 0) return <p className="cc-meta">No plan yet.</p>;
  return list(null);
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
