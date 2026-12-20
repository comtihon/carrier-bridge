import mermaid from "mermaid";
import { expect, it } from "vitest";

it("renders a flowchart with a KaTeX label", async () => {
  // jsdom does not measure SVG geometry.
  Object.defineProperty(SVGElement.prototype, "getBBox", {
    configurable: true,
    value: () => ({ x: 0, y: 0, width: 100, height: 20 }),
  });
  const container = document.createElement("div");
  document.body.append(container);

  try {
    mermaid.initialize({ startOnLoad: false, legacyMathML: true });
    const { svg } = await mermaid.render(
      "math-flowchart",
      String.raw`flowchart LR
        formula["$$\frac{1}{2}$$"] --> result[Result]`,
      container,
    );
    container.innerHTML = svg;

    expect(container.querySelector("math mfrac")).toHaveTextContent("12");
    expect(container.querySelector("svg")).toHaveTextContent("Result");
  } finally {
    container.remove();
    Reflect.deleteProperty(SVGElement.prototype, "getBBox");
  }
});
