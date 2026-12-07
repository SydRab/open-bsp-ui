import { describe, expect, it } from "vitest";
import { draftField } from "./draftField";

describe("draftField", () => {
  it("shows the saved value once it loads after the first render", () => {
    // Hard refresh: first render has no data yet, then the query resolves.
    expect(draftField(null, undefined)).toEqual({
      value: "",
      dirty: false,
      valid: false,
    });
    expect(draftField(null, "Sales")).toEqual({
      value: "Sales",
      dirty: false,
      valid: true,
    });
  });

  it("is not dirty while untouched, even before data loads", () => {
    expect(draftField(null, undefined).dirty).toBe(false);
  });

  it("is dirty when the edit differs from the saved value", () => {
    expect(draftField("Sales India", "Sales")).toMatchObject({
      value: "Sales India",
      dirty: true,
      valid: true,
    });
  });

  it("ignores surrounding whitespace when comparing", () => {
    expect(draftField("  Sales ", "Sales").dirty).toBe(false);
  });

  it("flags an emptied name as invalid", () => {
    expect(draftField("   ", "Sales")).toMatchObject({
      dirty: true,
      valid: false,
    });
  });
});
