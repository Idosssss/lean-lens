#!/usr/bin/env bash
# Vercel runs this before each build (vercel.json, "ignoreCommand"): exit 0 skips the build, exit 1 builds.
# A build is skipped for a branch other than main, unless its last commit says [preview], and for a push
# that changes nothing the site serves. When unsure, it builds.
if [ "$VERCEL_GIT_COMMIT_REF" != "main" ]; then
  case "$VERCEL_GIT_COMMIT_MESSAGE" in
    *"[preview]"*) exit 1 ;;
    *) echo "Not main, and no [preview] in the commit message: skipped."; exit 0 ;;
  esac
fi
from="$VERCEL_GIT_PREVIOUS_SHA"
[ -n "$from" ] || exit 1
git cat-file -e "$from^{commit}" 2>/dev/null || exit 1
if git diff --quiet "$from" HEAD -- . ':(exclude)*.md' ':(exclude)bench' ':(exclude)test' ':(exclude)lean' ':(exclude)supabase' ':(exclude).github' ':(exclude)docs'; then
  echo "Nothing the site serves has changed since $from: skipped."
  exit 0
fi
exit 1
