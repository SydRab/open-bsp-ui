import { describe, expect, it } from "vitest";
import { workingHoursDirty } from "./workingHours";

const saved = { days: ["mon", "tue", "wed"], start: "09:00", end: "18:00" };

describe("workingHoursDirty", () => {
  it("is clean with no draft", () => {
    expect(workingHoursDirty(null, saved)).toBe(false);
  });

  it("is clean when a day is ticked off and on again", () => {
    expect(
      workingHoursDirty({ ...saved, days: ["tue", "wed", "mon"] }, saved),
    ).toBe(false);
  });

  it("is dirty when days change", () => {
    expect(workingHoursDirty({ ...saved, days: ["mon", "tue"] }, saved)).toBe(
      true,
    );
    expect(
      workingHoursDirty({ ...saved, days: ["mon", "tue", "thu"] }, saved),
    ).toBe(true);
  });

  it("is dirty when start or end changes", () => {
    expect(workingHoursDirty({ ...saved, start: "10:00" }, saved)).toBe(true);
    expect(workingHoursDirty({ ...saved, end: "17:30" }, saved)).toBe(true);
  });
});
