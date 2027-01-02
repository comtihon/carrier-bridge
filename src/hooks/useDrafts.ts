"use client";

import { useCallback, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  getWorkflowDraft, isMissingRoute, listWorkflowDrafts, type WorkflowDraft, type WorkflowDraftSummary,
} from "@/lib/chatApi";
import type { Draft } from "@/lib/chatSessionsApi";
import type { DraftEdit } from "@/lib/draftCanvas";

const DRAFTS_KEY = "/drafts/workflows";
const draftKey = (workflowId: string) => `${DRAFTS_KEY}/${workflowId}`;

/** The caller's workflow drafts; empty on a backend without them. */
export function useWorkflowDrafts(): WorkflowDraftSummary[] {
  const { data } = useSWR<WorkflowDraftSummary[], unknown>(DRAFTS_KEY, listWorkflowDrafts, {
    // An older backend stays one: asking again would only fill its log.
    shouldRetryOnError: (err: unknown) => !isMissingRoute(err),
  });
  return data ?? [];
}

/** One draft; `draft` is null when there is none (any more). */
export function useWorkflowDraft(workflowId: string) {
  const { data, error, mutate } = useSWR<WorkflowDraft | null, unknown>(draftKey(workflowId), () => getWorkflowDraft(workflowId));
  return { draft: data, error: data === undefined && error ? (error instanceof Error ? error.message : "Failed to load") : null, reload: mutate };
}

/** After a draft was published or discarded: it is gone everywhere on this page. */
export function useForgetDraft(): (workflowId: string) => void {
  const { mutate } = useSWRConfig();
  return useCallback((workflowId) => {
    void mutate<WorkflowDraft | null>(draftKey(workflowId), null, { revalidate: false });
    void mutate<WorkflowDraftSummary[]>(DRAFTS_KEY, (drafts) => drafts?.filter((d) => d.workflow_id !== workflowId));
  }, [mutate]);
}

/** The draft as an event of the chat describes it, on top of what was known. */
function draftOf(event: Draft, before: WorkflowDraft | null | undefined): WorkflowDraft {
  const { workflow_id, is_new, revision, definition } = event;
  return {
    live_changed: false,
    ...before,
    workflow_id, is_new, revision, definition,
    name: typeof definition.name === "string" && definition.name ? definition.name : workflow_id,
    notes: [...(before?.notes ?? []), { revision, text: event.message }],
    // They were about the revision before; read again when the turn ends.
    problems: [],
  };
}

/** What an open chat does to drafts while it is watched, by workflow, the latest last. */
export function useLiveDrafts() {
  const { mutate, cache } = useSWRConfig();
  /** What the latest turn changed in each. */
  const [edits, setEdits] = useState<ReadonlyMap<string, DraftEdit[]>>(new Map());
  /** Those this turn has edited. */
  const turn = useRef(new Set<string>());

  function drafted(event: Draft) {
    const { workflow_id: id, revision, message, changes } = event;
    // The first edit of a turn replaces what the last turn changed.
    const isFirst = !turn.current.has(id);
    turn.current.add(id);
    setEdits((before) => {
      const others = [...before].filter(([other]) => other !== id);
      return new Map([...others, [id, [...(isFirst ? [] : before.get(id) ?? []), { revision, message, changes }]]]);
    });
    void mutate<WorkflowDraft | null>(draftKey(id), (before) => draftOf(event, before), { revalidate: false });
    const known = cache.get(DRAFTS_KEY)?.data as WorkflowDraftSummary[] | undefined;
    if (!known?.some((draft) => draft.workflow_id === id)) void mutate(DRAFTS_KEY);
  }

  function turnEnded() {
    if (turn.current.size > 0) void mutate(DRAFTS_KEY);
    for (const id of turn.current) void mutate(draftKey(id));
    turn.current.clear();
  }

  /** The draft was published or discarded. */
  function drop(id: string) {
    turn.current.delete(id);
    setEdits((before) => new Map([...before].filter(([other]) => other !== id)));
  }

  return { edits, drafted, turnEnded, drop };
}
