// [crm] Which organization to open after sign-in. Upstream picked by
// `created_at`, which is identical for orgs created together (the seed) and
// was compared as strings → NaN, so multi-org members landed in an arbitrary,
// often empty, org. Now: the org the member last used on this browser, else
// the first org (in list order) that has conversations, else the first org.

const KEY_PREFIX = "crm:last-org:";

export function lastOrgKey(userId: string) {
  return KEY_PREFIX + userId;
}

export function pickInitialOrg(
  orgIds: string[],
  lastUsedId: string | null,
  orgsWithData: ReadonlySet<string>,
): string | null {
  if (lastUsedId && orgIds.includes(lastUsedId)) return lastUsedId;
  return orgIds.find((id) => orgsWithData.has(id)) ?? orgIds[0] ?? null;
}

export function readLastOrg(userId: string): string | null {
  try {
    return localStorage.getItem(lastOrgKey(userId));
  } catch {
    return null;
  }
}

export function writeLastOrg(userId: string, orgId: string) {
  try {
    localStorage.setItem(lastOrgKey(userId), orgId);
  } catch {
    // Storage unavailable (private mode, quota): fall back to the data rule.
  }
}
