#!/usr/bin/env bash
# Merges upstream/main into a fresh fork/sync-upstream branch in a sibling worktree.
# Exit 0: up to date, or merged cleanly. Exit 1: conflicts left in the worktree for an agent to resolve.
set -euo pipefail

branch=fork/sync-upstream
root=$(git rev-parse --show-toplevel)
worktree=$(dirname "$root")/t3code-sync

git -C "$root" fetch --quiet upstream main
git -C "$root" fetch --quiet origin main

if [ -d "$worktree" ]; then
  if git -C "$worktree" rev-parse -q --verify MERGE_HEAD >/dev/null; then
    echo "merge in progress in $worktree"
    git -C "$worktree" diff --name-only --diff-filter=U
    exit 1
  fi
  git -C "$root" worktree remove "$worktree"
fi

if git -C "$root" merge-base --is-ancestor upstream/main origin/main; then
  echo "up to date with upstream $(git -C "$root" rev-parse --short upstream/main)"
  exit 0
fi

git -C "$root" worktree add --quiet -B "$branch" "$worktree" origin/main
old=$(git -C "$root" merge-base origin/main upstream/main)
new=$(git -C "$root" rev-parse upstream/main)
echo "worktree: $worktree"
echo "upstream range: ${old:0:10}..${new:0:10} ($(git -C "$root" rev-list --count "$old..$new") commits)"

if git -C "$worktree" merge --quiet --no-edit -m "chore(fork): merge upstream ${new:0:10}" upstream/main; then
  echo "merged cleanly"
else
  echo "conflicts:"
  git -C "$worktree" diff --name-only --diff-filter=U
  exit 1
fi
