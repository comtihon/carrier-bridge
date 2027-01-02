import { vi } from "vitest";

/** Of the list. */
let height = 500;
const observed = new Map<Element, Set<() => void>>();

class FakeResizeObserver {
  constructor(private readonly changed: () => void) {}
  observe(element: Element): void {
    observed.set(element, new Set([...(observed.get(element) ?? []), this.changed]));
  }
  unobserve(element: Element): void {
    observed.get(element)?.delete(this.changed);
  }
  disconnect(): void {
    for (const listeners of observed.values()) listeners.delete(this.changed);
  }
}

/** Something around the list takes more room, or less. */
export function resizeList(feed: HTMLElement, next: number): void {
  height = next;
  for (const changed of observed.get(feed) ?? []) changed();
}

/**
 * jsdom has no layout: every height is 0 and nothing would be drawn. This makes
 * rows 50 pixels high in a list of 500. It is enough to see what the user
 * sees, and proves nothing about real sizes or the reading position.
 */
export function fakeLayout(): void {
  height = 500;
  observed.clear();
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  const prototype = HTMLElement.prototype;
  const isScroller = (element: Element) => element.classList.contains("cc-scroller");
  vi.spyOn(prototype, "offsetWidth", "get").mockReturnValue(800);
  vi.spyOn(prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? height : 50;
  });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(() => height);
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    return parseFloat(this.querySelector<HTMLElement>(".cc-sizer")?.style.height ?? "0");
  });
  // No dialogs either.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  prototype.scrollTo = function (this: HTMLElement, options?: ScrollToOptions | number) {
    if (typeof options !== "object") return;
    this.scrollTop = Math.max(0, Math.min(options.top ?? 0, this.scrollHeight - height));
    this.dispatchEvent(new Event("scroll"));
  };
}
