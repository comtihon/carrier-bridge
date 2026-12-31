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
