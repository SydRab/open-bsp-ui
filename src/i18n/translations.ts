const cache = new Map<string, Record<string, string>>();

// The app's native literal text is English; Hindi is the only other UI
// language (public/locales/hi.json). "en" needs no lookup: the in-code
// literal already IS the English text.
export async function loadTranslations(lang: string): Promise<void> {
  if (lang === "en" || cache.has(lang)) return;

  const res = await fetch(`/locales/${lang}.json`);
  if (res.ok) {
    cache.set(lang, (await res.json()) as Record<string, string>);
  }
}

export function getTranslation(key: string, lang: string): string {
  if (lang === "en") return key;
  return cache.get(lang)?.[key] || key;
}
