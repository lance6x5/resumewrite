#!/usr/bin/env bash
# After `release.py` and pushing main + the tag: wait for CI on the release commit, retry the deploy once with a fresh run
# if only the Pages deploy hit its temporary "artifact metadata" failure, then publish the GitHub release.
#   scripts/ship.sh v1.23.0
set -u
TAG="$1"; cd "$(dirname "$0")/.."
SHA=$(git rev-list -n1 "$TAG")
id=""
for i in $(seq 1 30); do
  id=$(gh run list --workflow ci.yml --branch main --json databaseId,headSha --jq ".[]|select(.headSha==\"$SHA\")|.databaseId" | head -1)
  [ -n "$id" ] && break; sleep 6
done
[ -z "$id" ] && { echo "no CI run found for $TAG"; exit 1; }
gh run watch "$id" --exit-status >/dev/null 2>&1
res=$(gh run view "$id" --json jobs --jq '[.jobs[]|"\(.name)=\(.conclusion)"]|join(" ")')
echo "run $id: $res"
if [ "$res" = "test=success deploy=failure" ]; then
  echo "deploy hit the temporary Pages error; running again"
  gh workflow run ci.yml --ref main; sleep 10
  id=$(gh run list --workflow ci.yml --branch main --event workflow_dispatch --limit 1 --json databaseId --jq '.[0].databaseId')
  gh run watch "$id" --exit-status >/dev/null 2>&1
  res=$(gh run view "$id" --json jobs --jq '[.jobs[]|"\(.name)=\(.conclusion)"]|join(" ")'); echo "retry $id: $res"
fi
[ "$res" = "test=success deploy=success" ] || { echo "NOT published: $res"; exit 1; }
python - "$TAG" > "${TMPDIR:-/tmp}/notes-$TAG.md" <<'PYEOF'
import re, sys
v = sys.argv[1].lstrip("v")
s = open("CHANGELOG.md", encoding="utf-8").read()
print(re.search(r"## \[" + re.escape(v) + r"\][^\n]*\n(.*?)(?=\n## \[)", s, re.S).group(1).strip())
PYEOF
gh release create "$TAG" --verify-tag --title "$TAG" --notes-file "${TMPDIR:-/tmp}/notes-$TAG.md"
