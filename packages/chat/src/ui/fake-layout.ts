import { vi } from "vitest";

/**
 * jsdom has no layout: every height is 0 and nothing would be drawn. This makes
 * rows 50 pixels high in a list of 500. It is enough to see what the user
 * sees, and proves nothing about real sizes or the reading position.
 */
export function fakeLayout(): void {
  const prototype = HTMLElement.prototype;
  const isScroller = (element: Element) => element.classList.contains("cc-scroller");
  vi.spyOn(prototype, "offsetWidth", "get").mockReturnValue(800);
  vi.spyOn(prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? 500 : 50;
  });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(500);
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    return parseFloat(this.querySelector<HTMLElement>(".cc-sizer")?.style.height ?? "0");
  });
  prototype.scrollTo = function (this: HTMLElement, options?: ScrollToOptions | number) {
    if (typeof options !== "object") return;
    this.scrollTop = Math.max(0, Math.min(options.top ?? 0, this.scrollHeight - 500));
    this.dispatchEvent(new Event("scroll"));
  };
}
