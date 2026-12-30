/**
 * The rules editor's copy of the GitHub policy: list filters are kept as the
 * text somebody types, and everything the form does not show is kept as it is.
 */
import { groupsText, listText, parseGroups, parseList } from "./githubIntegration";
import { queueDraft, queueOf, type QueueDraft } from "./githubMergeQueue";
import type { GitHubAutoMergePolicy, GitHubPolicy, GitHubPolicyView, GitHubRule } from "./types";

export const RULE_LIST_FIELDS = ["events", "conclusions", "branches", "authors", "update_types", "repos", "actions"] as const;
export type RuleListField = (typeof RULE_LIST_FIELDS)[number];
type AutoMergeListField = "base_branches" | "authors" | "update_types";

export interface RuleDraft extends Omit<GitHubRule, RuleListField> {
  /** Which rule it is, also after it was renamed. Not stored. */
  key: string;
  lists: Record<RuleListField, string>;
}

export interface PolicyDraft {
  rules: RuleDraft[];
  autoMerge: Record<AutoMergeListField, string> & { merge_method: GitHubAutoMergePolicy["merge_method"] };
  groups: string;
  /** `research_in_public_repos`. */
  research: string;
  /** `research_repositories`. */
  lookup: string;
  queue: QueueDraft;
}

function ruleDraft(rule: GitHubRule, key: string): RuleDraft {
  const lists = Object.fromEntries(RULE_LIST_FIELDS.map((field) => [field, listText(rule[field])]));
  return { ...rule, key, lists: lists as Record<RuleListField, string> };
}

let added = 0;

/** A draft of a rule that is not stored yet. */
export function addedRule(rule: GitHubRule): RuleDraft {
  added += 1;
  return ruleDraft(rule, `added:${added}`);
}

export function toDraft(policy: GitHubPolicy): PolicyDraft {
  const origins = new Set<string>();
  return {
    rules: policy.rules.map((rule) => {
      // The origin outlives a new name, but nothing makes it unique.
      if (!rule.origin || origins.has(rule.origin)) return ruleDraft(rule, `name:${rule.name}`);
      origins.add(rule.origin);
      return ruleDraft(rule, `origin:${rule.origin}`);
    }),
    autoMerge: {
      base_branches: listText(policy.auto_merge.base_branches),
      authors: listText(policy.auto_merge.authors),
      update_types: listText(policy.auto_merge.update_types),
      merge_method: policy.auto_merge.merge_method,
    },
    groups: groupsText(policy.dependabot_groups),
    research: listText(policy.research_in_public_repos),
    lookup: listText(policy.research_repositories),
    queue: queueDraft(policy.merge_queue),
  };
}

export function ruleOf({ key: _key, lists, restart_ignores_labels, ...rest }: RuleDraft): GitHubRule {
  return {
    ...rest,
    // Refused without restart_on_conflict; the draft keeps them in case it is switched on again.
    ...(rest.restart_on_conflict && restart_ignores_labels ? { restart_ignores_labels } : {}),
    name: rest.name.trim(),
    workflow_id: rest.action === "workflow" ? rest.workflow_id.trim() : "",
    ...(Object.fromEntries(RULE_LIST_FIELDS.map((field) => [field, parseList(lists[field])])) as Record<RuleListField, string[]>),
  };
}

/** What to store: the draft on top of the policy it was made from, whose `revision` goes along. */
export function fromDraft(draft: PolicyDraft, base: GitHubPolicyView): GitHubPolicy {
  const { editable: _editable, known_events: _events, updated_by: _by, updated_at: _at, research_in_public_repos: _research, research_repositories: _lookup, merge_queue: storedQueue, ...stored } = base;
  const research = parseList(draft.research);
  const lookup = parseList(draft.lookup);
  const queue = queueOf(draft.queue, storedQueue);
  return {
    ...stored,
    rules: draft.rules.map(ruleOf),
    auto_merge: {
      ...stored.auto_merge,
      base_branches: parseList(draft.autoMerge.base_branches),
      authors: parseList(draft.autoMerge.authors),
      update_types: parseList(draft.autoMerge.update_types),
      merge_method: draft.autoMerge.merge_method,
    },
    dependabot_groups: parseGroups(draft.groups),
    ...(research.length ? { research_in_public_repos: research } : {}),
    ...(lookup.length ? { research_repositories: lookup } : {}),
    ...(queue ? { merge_queue: queue } : {}),
  };
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Whether both are the same version of the same policy. */
export function samePolicy(a: GitHubPolicyView, b: GitHubPolicyView): boolean {
  return same(a, b);
}

/** Field by field: mine where I changed it, else theirs. */
function mergeFields<T extends object>(base: T, mine: T, theirs: T): { value: T; clash: boolean } {
  const value: Partial<T> = {};
  let clash = false;
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)]) as Set<keyof T>) {
    const changed = !same(mine[key], base[key]);
    clash ||= changed && !same(theirs[key], base[key]) && !same(theirs[key], mine[key]);
    const kept = changed ? mine[key] : theirs[key];
    if (kept !== undefined) value[key] = kept;
  }
  return { value: value as T, clash };
}

function mergeRule(base: RuleDraft, mine: RuleDraft, theirs: RuleDraft): { value: RuleDraft; clash: boolean } {
  const lists = mergeFields(base.lists, mine.lists, theirs.lists);
  const rest = mergeFields({ ...base, lists: null }, { ...mine, lists: null }, { ...theirs, lists: null });
  return { value: { ...rest.value, lists: lists.value }, clash: lists.clash || rest.clash };
}

/** The keys of `lead`, and each other one of `rest` behind the one it follows there. */
function mergeOrder(lead: string[], rest: string[]): string[] {
  const order = [...lead];
  rest.forEach((key, i) => {
    if (order.includes(key)) return;
    const before = rest.slice(0, i).reverse().find((k) => order.includes(k));
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, key);
  });
  return order;
}

/**
 * The edits that made `mine` out of `base`, applied to `theirs`. `clashes`
 * names what both changed, where mine was kept.
 */
export function rebaseDraft(base: PolicyDraft, mine: PolicyDraft, theirs: PolicyDraft): { draft: PolicyDraft; clashes: string[] } {
  const clashes: string[] = [];
  const byKey = (draft: PolicyDraft) => new Map(draft.rules.map((rule) => [rule.key, rule]));
  const [was, kept, now] = [byKey(base), byKey(mine), byKey(theirs)];
  const rules = new Map<string, RuleDraft>();
  for (const rule of mine.rules) {
    const before = was.get(rule.key);
    const other = now.get(rule.key);
    if (before && other) {
      const { value, clash } = mergeRule(before, rule, other);
      rules.set(rule.key, value);
      if (clash) clashes.push(`rule "${rule.name}"`);
    } else if (!before || !same(before, rule)) {
      rules.set(rule.key, rule);
      // Deleted there, or added there as well.
      if (before || other) clashes.push(`rule "${rule.name}"`);
    }
  }
  for (const rule of theirs.rules) {
    const before = was.get(rule.key);
    if (kept.has(rule.key)) continue;
    if (!before) rules.set(rule.key, rule);
    else if (!same(before, rule)) clashes.push(`rule "${rule.name}", which you deleted`);
  }

  const keys = (draft: PolicyDraft) => draft.rules.map((rule) => rule.key);
  const moved = !same(keys(base).filter((k) => kept.has(k)), keys(mine).filter((k) => was.has(k)));
  const order = moved ? mergeOrder(keys(mine), keys(theirs)) : mergeOrder(keys(theirs), keys(mine));

  const autoMerge = mergeFields(base.autoMerge, mine.autoMerge, theirs.autoMerge);
  if (autoMerge.clash) clashes.push("auto-merge guards");
  const groups = mergeFields({ groups: base.groups }, { groups: mine.groups }, { groups: theirs.groups });
  if (groups.clash) clashes.push("Dependabot groups");
  const research = mergeFields({ research: base.research }, { research: mine.research }, { research: theirs.research });
  if (research.clash) clashes.push("public repositories");
  const lookup = mergeFields({ lookup: base.lookup }, { lookup: mine.lookup }, { lookup: theirs.lookup });
  if (lookup.clash) clashes.push("lookup repositories");
  // One value: the mode of one and the repositories of the other are a queue nobody has seen.
  const queue = mergeFields({ queue: base.queue }, { queue: mine.queue }, { queue: theirs.queue });
  if (queue.clash) clashes.push("merge queue");
  return {
    draft: { ...groups.value, ...research.value, ...lookup.value, ...queue.value, autoMerge: autoMerge.value, rules: order.flatMap((key) => rules.get(key) ?? []) },
    clashes,
  };
}
