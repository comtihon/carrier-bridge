import { describe, it, expect } from "vitest";
import type { QuotaMeter } from "./api";
import { percentText, quotaLeft, quotaTone, windowMinutes } from "./quota";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const meter = (over: Partial<QuotaMeter>): QuotaMeter => ({
  id: "plan/five_hour", label: "5-hour limit", used_percent: 62, window: "PT5H",
  resets_at: "2026-12-29T15:00:00Z", status: "ok", seen_at: "2026-12-29T11:48:00Z", ...over,
});

describe("quotaLeft", () => {
  it("turns what was used into what is left", () => {
    const [five, week] = quotaLeft([meter({}), meter({ id: "plan/seven_day", window: "P7D", used_percent: 4 })], NOW);
    expect(five).toMatchObject({ left: 38, tone: "yellow" });
    expect(five.title).toMatch(/^5-hour limit: 38% left, resets .+, seen 12m ago$/);
    expect(week).toMatchObject({ left: 96, tone: "green" });
  });

  it("knows nothing without a meter, without a number, or after the reset", () => {
    for (const meters of [undefined, [], [meter({ used_percent: null })], [meter({ resets_at: "2026-12-29T11:59:00Z" })]]) {
      expect(quotaLeft(meters, NOW)[0]).toMatchObject({ left: null, tone: "unknown" });
    }
  });

  it("has nothing left when the limit is exceeded", () => {
    expect(quotaLeft([meter({ used_percent: null, status: "exceeded" })], NOW)[0]).toMatchObject({ left: 0, tone: "red" });
    expect(quotaLeft([meter({ used_percent: 140 })], NOW)[0].left).toBe(0);
  });

  it("shows the account's week and names a model's own on hover", () => {
    const [, week] = quotaLeft([
      meter({ id: "plan/seven_day_opus", label: "Opus weekly limit", window: "P7D", used_percent: 90 }),
      meter({ id: "plan/seven_day", label: "Weekly limit", window: "P7D", used_percent: 10 }),
    ], NOW);
    expect(week.left).toBe(90);
    expect(week.title).toContain("Opus weekly limit: 10% left");
  });

  it("changes colour toward zero", () => {
    expect([100, 51, 50, 20, 19, 5, 4.9, 0].map(quotaTone))
      .toEqual(["green", "green", "yellow", "yellow", "orange", "orange", "red", "red"]);
  });

  it("reads windows however they are written, and rounds honestly", () => {
    expect([windowMinutes("PT5H"), windowMinutes("PT300M"), windowMinutes("P7D"), windowMinutes("P1W"), windowMinutes("PT168H")])
      .toEqual([300, 300, 10080, 10080, 10080]);
    expect([windowMinutes(null), windowMinutes("soon")]).toEqual([null, null]);
    expect([percentText(0.4), percentText(99.6), percentText(0), percentText(100)]).toEqual(["<1%", "99%", "0%", "100%"]);
  });
});
