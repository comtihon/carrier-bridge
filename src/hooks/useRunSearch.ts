"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import useSWRInfinite from "swr/infinite";
import { listWorkflowRuns } from "@/lib/api";
import type { PaginatedRunsResponse, WorkflowRun, WorkflowStatus } from "@/lib/types";

const TYPING_MS = 300;
const PAGE = 100;
/** Of a long search only so many words are looked up, the longest. */
const MOST_WORDS = 5;

/**
 * The runs that have a word of the search in their input, a page for each word:
 * the backend looks for one piece of text, while here every word counts by itself.
 */
async function readByInput(workflowId: string, search: string): Promise<{ runs: WorkflowRun[]; cutOff: boolean }> {
  const words = [...new Set(search.toLowerCase().split(/\s+/))].sort((a, b) => b.length - a.length);
  const pages = await Promise.all(words.slice(0, MOST_WORDS).map((word) => listWorkflowRuns(PAGE, 0, workflowId, undefined, { search: word })));
  return {
    runs: pages.flatMap(({ runs }) => runs),
    cutOff: words.length > MOST_WORDS || pages.some(({ runs, total }) => total > runs.length),
  };
}

/** What was typed, once the typing pauses. */
function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), TYPING_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

/** One page of a workflow's runs, newest first; the backend searches their input. */
export function useRunPage({ workflowId, page, pageSize, status, search }: {
  workflowId: string;
  page: number;
  pageSize: number;
  status?: WorkflowStatus;
  search: string;
}) {
  const asked = useSettled(search.trim());
  const { data, error, isLoading } = useSWR<PaginatedRunsResponse, unknown>(
    ["workflow-run-page", workflowId, page, pageSize, status, asked],
    () => listWorkflowRuns(pageSize, page * pageSize, workflowId, undefined, { status, search: asked || undefined }),
    { revalidateOnFocus: false, keepPreviousData: true },
  );
  return { runs: data?.runs ?? [], total: data?.total ?? 0, error, isLoading };
}

/**
 * The newest runs of a workflow for a search in the browser, more of them on
 * request, and with them what the backend finds by input in all runs: no single
 * question to it covers date, name, input and step. Read each time the list is opened.
 */
export function useRecentRuns(workflowId: string, search: string) {
  const asked = useSettled(search.trim());
  const recent = useSWRInfinite<PaginatedRunsResponse, unknown>(
    (index, before) => (before && (before as PaginatedRunsResponse).runs.length < PAGE ? null : ["workflow-recent-runs", workflowId, index]),
    ([, , index]: [string, string, number]) => listWorkflowRuns(PAGE, index * PAGE, workflowId),
    // Looking further back reads only the new page, opening the list again reads all of them.
    { revalidateOnFocus: false, revalidateFirstPage: false, revalidateOnMount: true },
  );
  const byInput = useSWR<Awaited<ReturnType<typeof readByInput>>, unknown>(
    asked ? ["workflow-runs-by-input", workflowId, asked] : null,
    () => readByInput(workflowId, asked),
    { revalidateOnFocus: false },
  );
  const pages = recent.data ?? [];
  const looked = pages.flatMap((page) => page.runs);
  const runs = new Map<string, WorkflowRun>([...looked, ...(asked && byInput.data ? byInput.data.runs : [])].map((run) => [run.id, run]));
  return {
    runs: [...runs.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    /** Whether any were read, and how many of the newest are here, of how many there are. */
    read: pages.length > 0,
    looked: looked.length,
    total: pages.at(-1)?.total ?? 0,
    /** Whether the runs with a word of the search in their input are here, and if only some of them. */
    inputSearched: !!asked && asked === search.trim() && !!byInput.data,
    inputCutOff: !!byInput.data?.cutOff,
    loading: recent.isLoading || recent.isValidating || byInput.isLoading || asked !== search.trim(),
    error: recent.error ?? byInput.error,
    lookFurther: () => void recent.setSize((size) => size + 1),
  };
}
