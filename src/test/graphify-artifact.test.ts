import { readFileSync } from "node:fs";
import { load } from "js-yaml";
import { expect, test } from "vitest";

test("Graphify uploads a ZIP for its artifact readers", () => {
  const workflow = load(readFileSync(".github/workflows/graphify.yml", "utf8")) as {
    jobs: { graph: { steps: { uses?: string; with?: { archive?: boolean | string } }[] } };
  };
  const upload = workflow.jobs.graph.steps.find((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );

  expect(upload).toBeDefined();
  // Both the restore and clean-skip steps open the download with zipfile.ZipFile.
  const archive = upload?.with?.archive ?? true;
  expect(String(archive).toLowerCase()).toBe("true");
});
