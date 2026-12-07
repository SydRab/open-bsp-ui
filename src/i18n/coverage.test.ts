// [crm] Guards the English/Hindi-only UI: every t() string literal in src/
// must have an entry in both locale files, and no other locale may come back.
import { describe, expect, it } from "vitest";
import { normalizeLanguage, SUPPORTED_LANGUAGES } from "@/stores/uiSlice";

const sources = import.meta.glob<string>(
  ["/src/**/*.{ts,tsx}", "!/src/**/*.test.ts"],
  { query: "?raw", import: "default", eager: true },
);
const locales = import.meta.glob<Record<string, string>>(
  "/public/locales/*.json",
  { import: "default", eager: true },
);

// Format strings passed through t() that are not copy.
const NOT_COPY = new Set(["dddd", "HH:mm", "l", "m:ss"]);

function translationKeys(): string[] {
  const keys = new Set<string>();
  for (const text of Object.values(sources)) {
    for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"\s*[,)]/g)) {
      const key = JSON.parse(`"${m[1]}"`) as string;
      if (key.trim() && !NOT_COPY.has(key)) keys.add(key);
    }
  }
  return [...keys].sort();
}

describe("UI languages", () => {
  it("ships only English and Hindi", () => {
    expect(Object.keys(locales).sort()).toEqual([
      "/public/locales/en.json",
      "/public/locales/hi.json",
    ]);
    expect(SUPPORTED_LANGUAGES).toEqual(["en", "hi"]);
  });

  it("maps any other stored or browser language to English", () => {
    expect(normalizeLanguage("hi")).toBe("hi");
    expect(normalizeLanguage("es")).toBe("en");
    expect(normalizeLanguage("pt")).toBe("en");
    expect(normalizeLanguage(undefined)).toBe("en");
  });

  it("has a Hindi and English entry for every t() string", () => {
    const keys = translationKeys();
    expect(keys.length).toBeGreaterThan(500);
    const hi = locales["/public/locales/hi.json"];
    const en = locales["/public/locales/en.json"];
    expect(keys.filter((k) => !hi[k]?.trim())).toEqual([]);
    expect(keys.filter((k) => !(k in en))).toEqual([]);
  });
});
