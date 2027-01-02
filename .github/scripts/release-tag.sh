#!/usr/bin/env bash
# Makes the tag of a release that ci.yml is about to publish, dated so that
# the releases page shows the newest build first.
#
#   release-tag.sh <tag>
#
# GitHub lists releases by the day (UTC) their tag is from, and those of one
# day by their tags' names, whatever the time: there TitanGCS-* stands before
# development-build. So a development build that is newer than that day's
# release is dated the day after it. One of the same commit as the release is
# no newer, and stays under it. The page shows when a release was published,
# never this date.
set -euo pipefail

tag=${1:?usage: release-tag.sh <tag>}
if gh release view "$tag" > /dev/null 2>&1; then
  echo "$tag is published already" >&2
  exit 1
fi

at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
# what the page has at its top
newest=$(gh api "repos/$GH_REPO/releases?per_page=5" --jq '[.[] | select(.draft | not)][0] // empty | [.tag_name, .created_at] | @tsv')
if [ -n "$newest" ]; then
  IFS=$'\t' read -r top after <<< "$newest"
  if [ "$tag" = development-build ]; then
    git fetch --quiet --force origin "refs/tags/$top:refs/tags/$top"
    [ "$(git rev-parse "$top^{commit}")" = "$(git rev-parse HEAD)" ] || after=$(date -u -d "${after%T*} + 1 day" +%Y-%m-%dT%H:%M:%SZ)
  fi
  # both are ISO 8601 in UTC: as texts they sort by time
  if [[ "$after" > "$at" ]]; then at=$after; fi
fi

GIT_COMMITTER_DATE=$at git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  tag --annotate --force --message "$tag" "$tag" HEAD
git push --quiet --force origin "refs/tags/$tag"
echo "$tag is dated $at"
