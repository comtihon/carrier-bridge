import { fromHtml } from "hast-util-from-html";
import { raw } from "hast-util-raw";
import { expect, it } from "vitest";

it("reads the canvas zoom from the computed transform using native DOMMatrixReadOnly", () => {
  const viewport = document.createElement("div");
  viewport.style.transform = "matrix(2, 0, 0, 2, 40, 60)";
  document.body.append(viewport);
  try {
    const matrix = new window.DOMMatrixReadOnly(window.getComputedStyle(viewport).transform);
    expect(matrix.m22).toBe(2);
  } finally {
    viewport.remove();
  }
});

it("parses HTML fragments and raw Markdown HTML with the shared parser", () => {
  const html = "<strong>Usage &amp; limits</strong>";
  const expected = expect.objectContaining({
    type: "root",
    children: [
      expect.objectContaining({
        type: "element",
        tagName: "strong",
        children: [expect.objectContaining({ type: "text", value: "Usage & limits" })],
      }),
    ],
  });

  expect(fromHtml(html, { fragment: true })).toEqual(expected);
  expect(raw({ type: "root", children: [{ type: "raw", value: html }] })).toEqual(expected);
});
