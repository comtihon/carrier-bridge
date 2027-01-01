"use client";

import { Component, Suspense, type ErrorInfo, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { reportBoundaryError } from "@/lib/sentry";

/** Around what is loaded when it is needed: a download that fails must not take the page with it. */
export class LazyPart extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(err: Error, info: ErrorInfo) {
    reportBoundaryError(err, info);
  }

  render() {
    if (this.state.failed) {
      return (
        <p role="alert" className="p-4 text-center text-xs text-red-400">
          This part of the page could not be shown.{" "}
          <button type="button" onClick={() => window.location.reload()} className="text-sky-400 underline">Reload the page</button>
        </p>
      );
    }
    return (
      <Suspense fallback={<p role="status" className="flex items-center justify-center gap-2 p-4 text-xs text-slate-500">
        <Loader2 aria-hidden className="h-4 w-4 animate-spin" />Loading…
      </p>}>
        {this.props.children}
      </Suspense>
    );
  }
}
