#!/usr/bin/env bash
# sync-translations.sh — Report missing or stale translation keys in en.json and hi.json.
# [crm] English and Hindi are the only UI languages (the other upstream locales
# were removed). The same coverage check runs in CI as src/i18n/coverage.test.ts.
# Usage: ./scripts/sync-translations.sh
# Exit code 1 if any key is missing, 0 otherwise (stale keys only warn).

set -euo pipefail
export LC_ALL=C

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# ── 1. Extract all t("...") keys from source ────────────────────────────────
CODE_KEYS=$(grep -rohP '\bt\("[^"]*"\)' "$ROOT/src/" --include='*.tsx' --include='*.ts' --exclude='*.test.ts' \
  | sed 's/^t("//;s/")$//' \
  | sort -u)

# ── 2. Filter out non-translatable keys (date/time format strings) ──────────
FILTERED_KEYS=$(echo "$CODE_KEYS" | grep -Ev '^$|^ $|^dddd$|^HH:mm$|^l$|^m:ss$' || true)

json_keys() {
  grep -oP '^\s*"[^"]*"\s*:' "$1" | sed 's/^\s*"//;s/"\s*:$//' | sort -u
}

MISSING=0
for LANG_CODE in en hi; do
  FILE="$ROOT/public/locales/$LANG_CODE.json"
  KEYS=$(json_keys "$FILE")
  MISSING_KEYS=$(comm -23 <(echo "$FILTERED_KEYS") <(echo "$KEYS"))
  STALE_KEYS=$(comm -23 <(echo "$KEYS") <(echo "$FILTERED_KEYS"))

  if [[ -n "$MISSING_KEYS" ]]; then
    echo "❌ Missing from $LANG_CODE.json ($(echo "$MISSING_KEYS" | wc -l) keys):"
    echo "$MISSING_KEYS" | sed 's/^/  /'
    echo
    MISSING=1
  fi

  # Stale keys can be false positives: some strings reach t() through a
  # variable (e.g. settings entry titles), which this grep cannot see.
  if [[ -n "$STALE_KEYS" ]]; then
    echo "⚠️  Possibly stale in $LANG_CODE.json ($(echo "$STALE_KEYS" | wc -l) keys)"
  fi
done

if [[ "$MISSING" -eq 0 ]]; then
  echo "✅ Every t() key has an en and hi entry ($(echo "$FILTERED_KEYS" | wc -l) code keys)"
fi

exit "$MISSING"
