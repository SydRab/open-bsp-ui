// [crm] P3-05b fix: a text field edited over a server value that may not have
// loaded yet. Keeping only the user's *draft* in state (null = untouched) and
// deriving the shown value means a hard refresh, where the query resolves
// after the first render, still shows the saved value instead of "".

export type DraftField = {
  /** What the input shows. */
  value: string;
  /** True once the user's edit differs from the saved value (trimmed). */
  dirty: boolean;
  /** False when the trimmed value is empty. */
  valid: boolean;
};

export function draftField(
  draft: string | null,
  saved: string | null | undefined,
): DraftField {
  const value = draft ?? saved ?? "";
  const trimmed = value.trim();
  return {
    value,
    dirty: draft !== null && trimmed !== (saved ?? ""),
    valid: trimmed !== "",
  };
}
