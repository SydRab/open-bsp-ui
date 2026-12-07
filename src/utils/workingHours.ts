// [crm] Pre-pilot polish: is a working-hours draft different from what's
// saved? Day order doesn't matter (ticking Fri off and on again reorders the
// array), so days compare as sets.

export type WorkingHoursValue = {
  days: string[];
  start: string;
  end: string;
};

export function workingHoursDirty(
  draft: WorkingHoursValue | null,
  saved: WorkingHoursValue,
): boolean {
  if (draft === null) return false;
  if (draft.start !== saved.start || draft.end !== saved.end) return true;
  const a = new Set(draft.days);
  const b = new Set(saved.days);
  if (a.size !== b.size) return true;
  for (const d of a) if (!b.has(d)) return true;
  return false;
}
