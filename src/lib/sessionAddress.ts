import { useEffect, useRef } from "react";
import { useLatestCallback } from "@/hooks/useLatestCallback";

const PREFIX = "#session=";

export const sessionHash = (id: string) => `${PREFIX}${id}`;

/** The session id in a `#session=<id>` hash, or null. */
export function sessionIdFromHash(hash: string): string | null {
  const id = hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : "";
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null;
}

/**
 * Keeps the open agent session in the address, so that a reload, a shared link
 * and the browser's Back lead to it. Unlike `#run=`, which is dropped once it
 * is opened.
 */
export function useSessionAddress(openId: string | null, { onOpen, onLeave }: {
  onOpen: (id: string) => void;
  onLeave: () => void;
}) {
  const shown = useRef(openId);
  const open = useLatestCallback(onOpen);
  const leave = useLatestCallback(onLeave);

  useEffect(() => {
    const openAddressed = () => {
      const id = sessionIdFromHash(window.location.hash);
      if (id && id !== shown.current) open(id);
    };
    const onHashChange = (e: HashChangeEvent) => {
      // By the event, not by the address: other links drop their hash at once.
      if (shown.current && new URL(e.newURL).hash === "") leave();
      else openAddressed();
    };
    openAddressed();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [open, leave]);

  useEffect(() => {
    if (shown.current === openId) return;
    shown.current = openId;
    const { hash, pathname, search } = window.location;
    if (sessionIdFromHash(hash) === openId) return;
    window.history.pushState(null, "", `${pathname}${search}${openId ? sessionHash(openId) : ""}`);
  }, [openId]);
}
