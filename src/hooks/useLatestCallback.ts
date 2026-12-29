"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * A callback with a stable identity that always runs the newest version of
 * `fn`: for handlers held by something that outlives a render (a stream, a
 * memoised context). Not for use while rendering.
 */
export function useLatestCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  useEffect(() => { latest.current = fn; });
  return useCallback((...args: A) => latest.current(...args), []);
}
