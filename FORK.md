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

1. Fork code lives in new files under a `fork/` folder in the package it belongs to, such as `apps/web/src/fork/`, `apps/server/src/fork/`, or `packages/contracts/src/fork/`. An upstream file gets only the smallest hook that calls into it, ideally one import and one call. Native iOS code that would otherwise patch an upstream module lives in the fork-owned Expo module `apps/mobile/modules/t3-fork/`.
2. Prefer an existing extension point (settings, providers, MCP servers, themes, skills) over patching core code.
3. Never reformat, rename, or move upstream files. Never edit `.repos/` or upstream workflows. Each extra touched line is a future merge conflict.
4. Every customization gets an entry under Customizations, in the same PR.
5. Every customization gets a behavior test next to its code (`vp test run <file>`). Pure UI with no testable logic gets a written manual check in its entry instead.
6. Upstream's `AGENTS.md` rules still apply to fork code.
7. Something generic, such as a missing setting or hook, goes under Upstream candidates. Each one upstream accepts removes a patch.

## Customizations

Use this template:

```md
### <name>

- Why: <what the developer wanted and why upstream doesn't cover it>
- Code: `apps/web/src/fork/<name>/`
- Upstream touchpoints: `apps/web/src/<file>.tsx` (one-line hook in `<Component>`)
- Check: `vp test run apps/web/src/fork/<name>/<name>.test.ts`; manual: <steps>
- Drop when: <upstream change that makes this obsolete>
```

### iPad Pencil annotations

- Why: draw with the Apple Pencil on a thread's streamed browser and squeeze to send the annotated screenshot into that thread, with REF snips from other sites. Upstream's stream treats the Pencil as a mouse.
- Code:
  - Native (iOS only): `apps/mobile/modules/t3-fork/ios/`. `T3PencilStreamView.swift` wraps the stream view, removes the Pencil from WebKit's recognizers, guards against the palm and composites the screenshot. `T3PencilInk.swift` holds the unsent draft. `T3PencilReferenceView.swift` is the REF pane.
  - JS: `apps/mobile/src/fork/pencil/`. `PencilStream.tsx` is the stage and the REF split. `sendPencilNote.ts` and `pencilNote.ts` queue the note through the thread outbox. `openPencilPreview.ts` and `pencilTab.ts` open a tapped localhost link as a streamed tab.
  - Rules: ink stays fixed to the screen, strokes clear when the tab's origin, path or viewport setting changes, and nothing tracks a sent note. The screenshot is always what was on screen. The viewport size and arrow positions in the note's text are exact only while the iPad controls the tab, because the server resizes the page to the iPad only then.
- Upstream touchpoints:
  - `apps/mobile/src/features/browser/BrowserPreviewRouteScreen.tsx`: the import, the `usePencilStream` call, `{pencil.toggle}` in `trailing`, and `pencil.stage(...)` around the page's render function.
  - `apps/mobile/src/features/threads/ThreadFeed.tsx`: the import, the `useOpenPencilPreview` call, and the link press that calls `openPencilPreview`. `apps/mobile/src/lib/filePreview.test.ts` renders the feed and mocks the fork module.
  - `apps/mobile/src/features/layout/workspace-pane-divider.tsx`: the `showGrip` option.
- Check: `vp test run apps/mobile/src/fork/pencil/pencilNote.test.ts apps/mobile/src/fork/pencil/pencilTab.test.ts`. No check compiles the Swift, so build the iOS app. Manual on an iPad with a Pencil Pro: tap a localhost link in a thread and draw. The page must not click, hover or start Scribble. A finger scrolls, a trackpad clicks and a resting palm does nothing. Double-tap undoes. Squeeze. The ink fades and one message arrives whose `pencil-page.jpg` shows the page and the ink. Open REF, snip, drop the chip on the page, draw an arrow from it and squeeze. The message lists REF 1. Background the app and return. The ink is still there.
- Drop when: upstream ships Pencil annotations on the streamed browser.

### iPad inspector resize grip

- Why: resize the inspector at the split-view seam and let it grow past 60% of the width.
- Code: `apps/mobile/src/fork/inspector/InspectorResizeHandle.tsx` and `apps/mobile/modules/t3-fork/ios/T3InspectorResizeView.swift`.
- Upstream touchpoints: `apps/mobile/src/features/layout/createWorkspaceStackNavigator.ios.tsx`: `<InspectorResizeHandle>` is the inspector's `overlay` in place of upstream's `WorkspacePaneDivider` overlay, which is removed with its ref, `useGT` call and imports. `apps/mobile/src/lib/layout.ts` drops the 60% cap.
- Check: manual. Drag the inspector's left grip from either side of the seam, and past 60% of the window width.
- Drop when: upstream takes the candidate below.

### Compact iPad thread sidebar

- Why: fit more threads in the iPad sidebar and show the same project and machine details as the desktop list.
- Code: `apps/mobile/src/fork/sidebar/`.
- Upstream touchpoints: the mobile home list and thread row renderer use the sidebar presentation. The thread row settings and list share the desktop default layout, `DEFAULT_STORED_SIDEBAR_ROW_LAYOUT` from `@t3tools/shared/sidebarRowLayout`, through `useThreadRowLayoutDefaults()`. A thread group's tint fills the full row width as one card, and the row renderer draws the selection inside it. Upstream removed the tint and its setting in #69000, so the fork owns both in `ThreadGroupTint.tsx`: `thread-list-items.tsx` draws it in the group heading and grouped rows, `SettingsThreadRowsRouteScreen.tsx` shows its switch, and `apps/mobile/src/persistence/mobile-preferences.ts` keeps the `sidebarThreadGroupTint` preference.
- Check: open the sidebar alongside a conversation on iPad. Check that the visible space around the selected row's content looks even. Check that project and time appear above an idle thread's title, with machine and provider below it. With Group color background on in the thread row settings, check that a group's tint reads as one card with even edges, and that the selected row sits inside it with nothing spilling past. Select a thread, search, filter by project and environment, enter and cancel multi-select with the bar's Select button, create a thread, and switch tabs. In Settings, change the thread row layout and reset it. Check the list again in a narrow window.
- Drop when: upstream offers a desktop-density thread sidebar for iPad.

### Cloud dictation on the main Voice page

- Why: desktop lists API-key transcription beside the other destinations. Upstream mobile hides it under Voice > Advanced, and only after a machine is chosen.
- Code: `apps/mobile/src/fork/voice/CloudVoiceDestinations.tsx`. It opens upstream's own `CloudVoiceSheet`.
- Upstream touchpoints: `apps/mobile/src/features/settings/SettingsVoiceRouteScreen.tsx`: the import, `<CloudVoiceDestinations />` after the Transcribe on section, and the machine row's `selected`, which is false while a cloud provider is active so that tapping it switches back to local transcription.
- Check: manual. In Settings > Voice, tap a machine under Cloud providers, pick a provider, add a key and enable it. That row alone is checked. Dictate in a thread. Tap the same machine under Transcribe on and confirm: the check moves back.
- Drop when: upstream lists cloud providers on the main mobile Voice page.

### iPad thread details panel

- Why: make the iPad thread screen read like desktop. A details card sits beside the conversation, like desktop's right card, and the chat text is two points smaller, near desktop's 14px.
- Code: `apps/mobile/src/fork/thread-panel/`. `ThreadPanelScope.tsx` decides where the panel goes, holds the hide/show choice for the app session, adds the header toggle, and lowers the base font size for the thread screen on a regular-width iPad, and one step further inside the 260-point panel. `ThreadDetailsPanel.tsx` shows these rows: the machine, the branch (opens the Git sheet with push, commit, and PR actions), changes vs the base branch (opens the review), linked PRs with their check status, the thread's automations with on/off switches, and usage limits. `threadPanelModel.ts` decides when the panel fits and works out the font size and the change counts. The panel shows only on a regular-width iPad when the thread column is at least 780 points wide. It hides while the native inspector is open, and on drafts and threads shown in the inspector. The Git rows read the same status query as the thread header. The automations row opens the environment's live scheduled task subscription, which the thread otherwise opens only for automation messages. The branch row opens the Git sheet, not the inspector column, so the panel stays visible.
- Upstream touchpoints:
  - `apps/mobile/src/features/threads/ThreadScreenHost.tsx`: `ThreadScreenOutlet` wraps the header and body in `ThreadPanelScope` and the screen in `ThreadPanelLayout`. Its test mocks the fork module.
  - `apps/mobile/src/features/threads/ThreadHeader.tsx`: appends `useThreadPanelToggleAction()` to the bar's actions.
  - `apps/mobile/src/features/settings/appearance/AppearancePreferencesProvider.tsx`: exports `AppearancePreferencesOverride`, which provides a changed appearance to a subtree.
- Check: `vp test run apps/mobile/src/fork/thread-panel/threadPanelModel.test.ts`; manual on an 11" iPad in landscape with the sidebar open: open a thread in a git worktree that has a linked PR and an automation. The panel appears at the top right with the machine, branch, changes, PR, automation, and usage rows. Chat body, headings, and composer text are visibly smaller than on a phone, and the sidebar is unchanged. Tap the header's sidebar button to hide the panel, open another thread (it stays hidden), and tap again to show it. Open the files inspector: the panel and its button go away and come back when the inspector closes. Toggle an automation and check Settings > Scheduled tasks agrees. Tap the branch, changes, and PR rows. Put the app in a narrow Split View or Slide Over: there is no panel, no button, and phone-size text. On an iPhone nothing changes.
- Drop when: upstream ships a thread details panel and desktop-density text on iPad.

## Upstream candidates

- Handle iOS inspector resizing at the split-view seam and let the column expand to the available width after reserving 320 points for the main pane.

## Syncing upstream

The scheduled T3 Code task "Sync T3 Code fork" runs this daily. It also works by hand.

1. Run `fork/sync-upstream.sh` from the main checkout. It merges `upstream/main` into a fresh `fork/sync-upstream` branch in the sibling worktree `../t3code-sync`.
   - "up to date": stop.
   - "merged cleanly": go to step 3.
   - "conflicts" or "merge in progress": go to step 2.
2. Resolve each conflicted file in `../t3code-sync`. Keep upstream's version of their code and re-apply our touchpoint on top, using the customization's entry. If upstream rewrote the area, move the hook to the new equivalent spot and update the entry. If upstream now ships the feature, delete our version and its entry. Then `git commit --no-edit`. `rerere` is on, so a resolution recorded once replays in later syncs.
3. In `../t3code-sync`, run `vp i`, `vp run check` (type check, lint, and format), and every Check under Customizations. Fix breakage in fork code, not in upstream code.
4. Push with `git push --force-with-lease origin fork/sync-upstream`. Open the PR with `gh pr create --repo flybyflo/t3code --base main --head fork/sync-upstream --title "chore(fork): sync upstream"`, or edit the open one. The body lists the upstream range, each conflict and how it was resolved, the check results, and any customization that changed or was dropped.
5. Always merge the PR with `gh pr merge --repo flybyflo/t3code --merge fork/sync-upstream`, even if a check failed. The next run's script removes the old worktree.

If a check fails and the fix isn't clear, put the failure at the top of the PR body and merge anyway.
