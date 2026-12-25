import { expect, it } from "vitest";
import { returnHash } from "./oidc";

it("brings a person back to the link carrier sent them to, and nowhere else", () => {
  for (const hash of ["#approve-runner", "#connect-app=0a1b2c.482913"]) {
    expect(returnHash({ hash })).toBe(hash);
  }
  for (const state of [null, {}, { hash: 1 }, { hash: "https://evil.test" }, { hash: "#a/../b" }]) {
    expect(returnHash(state)).toBe("");
  }
});
