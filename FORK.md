# flybyflo/t3code

This is a fork of [pingdotgg/t3code](https://github.com/pingdotgg/t3code), maintained by agents. This file is their contract. Read it before changing anything, and keep it current in the same PR as the change.

## Remotes and GitHub

- `origin` is `flybyflo/t3code`. Push here.
- `upstream` is `pingdotgg/t3code`. Fetch only. Its push URL is disabled.
- `gh` defaults to the fork, but pass `--repo flybyflo/t3code` to every `gh pr` and `gh issue` command anyway. Never open PRs, issues, or comments on `pingdotgg/t3code` unless the developer asks for an upstream contribution.
- GitHub Actions are off on the fork, because the upstream release and deploy workflows would run here. Checks run locally.
- PRs merge with a merge commit. Squash and rebase merges are disabled on the repo, because squashing a sync PR drops upstream history and breaks the next sync.
- The `AGENTS.md` rule "never make a PR unless asked" holds, except that the scheduled upstream sync is asked to open its PR.

## Rules for customizations

1. Fork code lives in new files under a `fork/` folder in the package it belongs to, such as `apps/web/src/fork/`, `apps/server/src/fork/`, or `packages/contracts/src/fork/`. An upstream file gets only the smallest hook that calls into it, ideally one import and one call.
2. Prefer an existing extension point (settings, providers, MCP servers, themes, skills) over patching core code.
3. Never reformat, rename, or move upstream files. Never edit `.repos/` or upstream workflows. Each extra touched line is a future merge conflict.
4. Every customization gets an entry under Customizations, in the same PR.
5. Every customization gets a behavior test next to its code (`vp test run <file>`). Pure UI with no testable logic gets a written manual check in its entry instead.
6. Upstream's `AGENTS.md` rules still apply to fork code.
7. Something generic, such as a missing setting or hook, goes under Upstream candidates. Each one upstream accepts removes a patch.

## Customizations

None yet. Use this template:

```md
### <name>

- Why: <what the developer wanted and why upstream doesn't cover it>
- Code: `apps/web/src/fork/<name>/`
- Upstream touchpoints: `apps/web/src/<file>.tsx` (one-line hook in `<Component>`)
- Check: `vp test run apps/web/src/fork/<name>/<name>.test.ts`; manual: <steps>
- Drop when: <upstream change that makes this obsolete>
```

## Upstream candidates

None yet.

## Syncing upstream

The scheduled T3 Code task "Sync T3 Code fork" runs this daily. It also works by hand.

1. Run `fork/sync-upstream.sh` from the main checkout. It merges `upstream/main` into a fresh `fork/sync-upstream` branch in the sibling worktree `../t3code-sync`.
   - "up to date": stop.
   - "merged cleanly": go to step 3.
   - "conflicts" or "merge in progress": go to step 2.
2. Resolve each conflicted file in `../t3code-sync`. Keep upstream's version of their code and re-apply our touchpoint on top, using the customization's entry. If upstream rewrote the area, move the hook to the new equivalent spot and update the entry. If upstream now ships the feature, delete our version and its entry. Then `git commit --no-edit`. `rerere` is on, so a resolution recorded once replays in later syncs.
3. In `../t3code-sync`, run `vp i`, `vp run typecheck`, `vp run lint`, and every Check under Customizations. Fix breakage in fork code, not in upstream code.
4. Push with `git push --force-with-lease origin fork/sync-upstream`. Open the PR with `gh pr create --repo flybyflo/t3code --base main --head fork/sync-upstream --title "chore(fork): sync upstream"`, or edit the open one. The body lists the upstream range, each conflict and how it was resolved, the check results, and any customization that changed or was dropped.
5. Do not merge. The developer merges the PR. The next run's script removes the old worktree.

If a check fails and the fix isn't clear, push anyway, open the PR as a draft, and put the failure at the top of the body.
