#!/bin/sh
# Build a release ZIP from tracked files (git archive) and check it.
# Usage: sh scripts/make-zip.sh
set -eu

cd "$(git rev-parse --show-toplevel)"

NAME="coverwell-hk"
OUT="$NAME.zip"

if [ -n "$(git status --porcelain)" ]; then
  echo "FAIL: uncommitted changes. git archive packs HEAD only. Commit first." >&2
  exit 1
fi

rm -f "$OUT"
git archive --format=zip --prefix="$NAME/" -o "$OUT" HEAD

fail=0

# 1. Forbidden paths must not be in the ZIP.
bad=$(unzip -Z1 "$OUT" \
  | grep -E '(^|/)(\.git|node_modules)/|(^|/)\.DS_Store$|(^|/)\.env($|\.)|\.zip$' \
  | grep -v -E '(^|/)\.env\.example$' || true)
if [ -n "$bad" ]; then
  echo "FAIL: forbidden paths in ZIP:" >&2
  echo "$bad" >&2
  fail=1
fi

TMP=$(mktemp -d "${TMPDIR:-/tmp}/zipcheck.XXXXXX")
trap 'rm -rf "$TMP"' EXIT
unzip -q "$OUT" -d "$TMP"

# 2. Template placeholders. Skip this script, which holds the patterns.
placeholders=$(find "$TMP" -type f \
  ! -path "*/$NAME/scripts/make-zip.sh" \
  -exec grep -In -E '\[Your |\[Year/Event|\[Describe |\[describe |\[YYYY-MM-DD\]|\[Team |\[Member |\[link if available\]|\[Technology |\[Feature |\[command' {} + || true)
if [ -n "$placeholders" ]; then
  echo "FAIL: template placeholders found:" >&2
  echo "$placeholders" | sed "s#$TMP/##" >&2
  fail=1
fi

# 3. Unfinished sections in the documents that judges read first.
for doc in README.md PROJECT_SUMMARY.md bob_task.md; do
  if grep -nw 'TBD' "$TMP/$NAME/$doc" >&2; then
    echo "FAIL: $doc still has TBD sections" >&2
    fail=1
  fi
done

# 4. Secret-like strings. Skip this script, which holds the patterns.
secrets=$(find "$TMP" -type f \
  ! -path "*/$NAME/scripts/make-zip.sh" \
  -exec grep -In -E 'gh[pousr]_[A-Za-z0-9]{20,}|sk[-_][A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----' {} + || true)
if [ -n "$secrets" ]; then
  echo "FAIL: secret-like strings found:" >&2
  echo "$secrets" | sed "s#$TMP/##" >&2
  fail=1
fi

echo "ZIP contents of $OUT:"
unzip -Z1 "$OUT"

if [ "$fail" -ne 0 ]; then
  echo "RESULT: FAIL" >&2
  exit 1
fi
echo "RESULT: OK"
