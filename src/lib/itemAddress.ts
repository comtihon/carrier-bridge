import { useEffect, useRef } from "react";
import { useLatestCallback } from "@/hooks/useLatestCallback";

/** What has an address of its own, and its name there: `#<kind>=<id>`. */
export type AddressedKind = "session" | "workflow-runs";

export interface AddressedItem {
  kind: AddressedKind;
  id: string;
}

const KINDS: readonly AddressedKind[] = ["session", "workflow-runs"];

/**
 * Dots too: workflows from a definition repository may have them in their id.
 * But `.` and `..` would lead a request to another path.
 */
const ID = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,128}$/;

export const itemHash = ({ kind, id }: AddressedItem) => `#${kind}=${id}`;

/** The item a hash names, or null. */
export function itemFromHash(hash: string): AddressedItem | null {
  const kind = KINDS.find((k) => hash.startsWith(`#${k}=`));
  const id = kind ? hash.slice(kind.length + 2) : "";
  return kind && ID.test(id) ? { kind, id } : null;
}

const same = (a: AddressedItem | null, b: AddressedItem | null) => a?.kind === b?.kind && a?.id === b?.id;

/**
 * Keeps the open item in the address, so that a reload, a shared link and the
 * browser's Back lead to it. Unlike `#run=`, which is dropped once it is opened.
 */
export function useItemAddress(item: AddressedItem | null, { onOpen, onLeave }: {
  onOpen: (item: AddressedItem) => void;
  /** Back to an address without an item, from one of this kind. */
  onLeave: (kind: AddressedKind) => void;
}) {
  const shown = useRef(item);
  const open = useLatestCallback(onOpen);
  const leave = useLatestCallback(onLeave);

  useEffect(() => {
    const openAddressed = () => {
      const addressed = itemFromHash(window.location.hash);
      if (addressed && !same(addressed, shown.current)) open(addressed);
    };
    const onHashChange = (e: HashChangeEvent) => {
      // By the event, not by the address: other links drop their hash at once.
      if (shown.current && new URL(e.newURL).hash === "") leave(shown.current.kind);
      else openAddressed();
    };
    openAddressed();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [open, leave]);

  // No dependencies: an item is a new object each time, and nothing happens while it is the same.
  useEffect(() => {
    if (same(shown.current, item)) return;
    shown.current = item;
    const { hash, pathname, search } = window.location;
    if (same(itemFromHash(hash), item)) return;
    window.history.pushState(null, "", `${pathname}${search}${item && ID.test(item.id) ? itemHash(item) : ""}`);
  });
}
