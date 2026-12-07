import { describe, expect, it } from "vitest";
import { lastOrgKey, pickInitialOrg } from "./initialOrg";

const ORGS = ["dark-forest", "mountain-peaks", "plains"];

describe("pickInitialOrg", () => {
  it("reopens the last-used org", () => {
    expect(pickInitialOrg(ORGS, "plains", new Set(["mountain-peaks"]))).toBe(
      "plains",
    );
  });

  it("ignores a last-used org the member no longer belongs to", () => {
    expect(pickInitialOrg(ORGS, "gone", new Set(["mountain-peaks"]))).toBe(
      "mountain-peaks",
    );
  });

  it("falls back to the first org with data", () => {
    expect(
      pickInitialOrg(ORGS, null, new Set(["plains", "mountain-peaks"])),
    ).toBe("mountain-peaks");
  });

  it("falls back to the first org when none has data", () => {
    expect(pickInitialOrg(ORGS, null, new Set())).toBe("dark-forest");
  });

  it("returns null with no orgs", () => {
    expect(pickInitialOrg([], "plains", new Set())).toBeNull();
  });

  it("keys the memory per user", () => {
    expect(lastOrgKey("u1")).not.toBe(lastOrgKey("u2"));
  });
});
